import "server-only";

import type { McpServer } from "@modelcontextprotocol/server";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import {
  getManagedReleaseGenerationStatus,
  ReleaseGenerationManagementError,
  runManagedReleaseGeneration,
  startManagedReleaseGeneration,
} from "@/lib/release-generation-management";
import { generationProgressView } from "@/lib/release-generation-progress";

const SHA_SCHEMA = z
  .string()
  .regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i)
  .describe("A full canonical Git commit SHA returned by Bump.");

const generationErrorMessages: Record<string, string> = {
  invalid_selection: "Select between 1 and 50 unique connected repositories.",
  invalid_range:
    "Every range must use full commit SHAs returned by Bump for that repository.",
  release_not_found: "That changelog generation does not exist.",
  generation_job_unavailable:
    "The saved generation job could not be resumed. Start a new generation request.",
};

function appOrigin() {
  const configuredUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();

  try {
    return configuredUrl ? new URL(configuredUrl).origin : null;
  } catch {
    return null;
  }
}

function releaseUrls(releaseId: string) {
  const adminPath = `/admin/releases/${releaseId}`;
  const origin = appOrigin();

  return {
    adminUrl: origin ? new URL(adminPath, origin).toString() : adminPath,
  };
}

function successResult(value: Record<string, unknown>) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
    structuredContent: value,
  };
}

function errorResult(error: unknown) {
  if (error instanceof ReleaseGenerationManagementError) {
    return {
      ...successResult({
        error: {
          code: error.code,
          message: generationErrorMessages[error.code] ?? error.message,
          ...(error.repositoryId
            ? { repositoryId: error.repositoryId }
            : {}),
        },
      }),
      isError: true,
    };
  }

  console.error("Unexpected Bump MCP release generation failure", error);

  return {
    ...successResult({
      error: {
        code: "internal_error",
        message: "Bump could not complete that generation operation.",
      },
    }),
    isError: true,
  };
}

function revalidateGeneration(releaseId: string) {
  revalidatePath("/admin");
  revalidatePath("/admin/new");
  revalidatePath("/admin/releases");
  revalidatePath(`/admin/releases/${releaseId}`);
}

function statusValue(
  status: Awaited<ReturnType<typeof getManagedReleaseGenerationStatus>>,
) {
  const view = generationProgressView(status.progress);

  return {
    ...status,
    ...releaseUrls(status.releaseId),
    currentStage: view.currentStage,
    completedStages: view.completedStages,
    technicalLogs: view.technicalLogs,
    error: view.error,
  };
}

export function registerReleaseGenerationTools(server: McpServer) {
  server.registerTool(
    "generate_changelog",
    {
      title: "Generate changelog draft",
      description:
        "Start an asynchronous AI-generated changelog draft from reviewed GitHub commit ranges. Use list_changelog_candidates or get_repository_backlog for canonical boundaries. If baseSha differs from the saved cursor, acknowledgedSkippedCommits must be true. This can incur GitHub and OpenAI usage.",
      inputSchema: z.object({
        ranges: z
          .array(
            z.object({
              repositoryId: z.uuid(),
              baseSha: SHA_SCHEMA,
              headSha: SHA_SCHEMA,
              acknowledgedSkippedCommits: z
                .boolean()
                .optional()
                .default(false),
            }),
          )
          .min(1)
          .max(50),
        confirm: z.literal(true),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ ranges }) => {
      try {
        const generation = await startManagedReleaseGeneration({ ranges });
        revalidateGeneration(generation.releaseId);

        if (!generation.existing && generation.status === "generating") {
          const releaseId = generation.releaseId;

          after(async () => {
            try {
              await runManagedReleaseGeneration(releaseId);
            } catch (error) {
              console.error("Bump MCP generation worker failed", error);
            } finally {
              revalidateGeneration(releaseId);
            }
          });
        }

        return successResult({
          generation: statusValue(generation),
          existing: generation.existing,
          message: generation.existing
            ? "An equivalent draft or generation already exists."
            : "Changelog generation started. Poll get_changelog_generation until it becomes draft or generation_failed.",
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "get_changelog_generation",
    {
      title: "Get changelog generation",
      description:
        "Poll one changelog's normalized generation status, stage history, technical logs, error, and concurrency timestamp. Polling atomically marks interrupted jobs stale for at least ten minutes as failed.",
      inputSchema: z.object({ id: z.uuid() }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id }) => {
      try {
        const generation = await getManagedReleaseGenerationStatus(id);
        return successResult({ generation: statusValue(generation) });
      } catch (error) {
        return errorResult(error);
      }
    },
  );
}
