import "server-only";

import type { McpServer } from "@modelcontextprotocol/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  connectManagedGitHubRepository,
  disconnectManagedRepository,
  getManagedRepository,
  getManagedRepositoryBacklog,
  listManagedGitHubInstallationRepositories,
  listManagedGitHubInstallations,
  listManagedRepositories,
  listManagedRepositoryBranches,
  moveManagedRepositoryCursor,
  RepositoryManagementError,
  resolveManagedRepositoryRef,
  setManagedRepositoryBranch,
  type ManagedRepository,
} from "@/lib/repository-management";

const UUID_SCHEMA = z.uuid();
const EXPECTED_UPDATED_AT_SCHEMA = z.iso
  .datetime()
  .describe("The exact updatedAt returned by the latest MCP read.");

const readOnlyLocalAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const readOnlyGitHubAnnotations = {
  ...readOnlyLocalAnnotations,
  openWorldHint: true,
} as const;

function appOrigin() {
  const configuredUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();

  try {
    return configuredUrl ? new URL(configuredUrl).origin : null;
  } catch {
    return null;
  }
}

function addRepositoryUrl<T extends ManagedRepository>(repository: T) {
  const path = `/admin/repositories/${repository.id}`;
  const origin = appOrigin();

  return {
    ...repository,
    adminUrl: origin ? new URL(path, origin).toString() : path,
  };
}

function successResult(value: Record<string, unknown>) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
    structuredContent: value,
  };
}

function repositoryErrorValue(error: RepositoryManagementError) {
  return { code: error.code, message: error.message };
}

function errorResult(error: unknown) {
  if (error instanceof RepositoryManagementError) {
    return {
      ...successResult({ error: repositoryErrorValue(error) }),
      isError: true,
    };
  }

  console.error("Unexpected Bump MCP repository failure", error);

  return {
    ...successResult({
      error: {
        code: "internal_error",
        message: "Bump could not complete that repository operation.",
      },
    }),
    isError: true,
  };
}

function revalidateRepository(repositoryId?: string) {
  revalidatePath("/admin");
  revalidatePath("/admin/new");
  revalidatePath("/admin/github/installations");
  revalidatePath("/admin/github/select");

  if (repositoryId) {
    revalidatePath(`/admin/repositories/${repositoryId}`);
  }
}

async function mapWithConcurrency<T, R>(
  values: T[],
  concurrency: number,
  mapper: (value: T) => Promise<R>,
) {
  const results = new Array<R>(values.length);
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < values.length) {
      const index = nextIndex++;
      results[index] = await mapper(values[index]);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, values.length) }, worker),
  );
  return results;
}

export function registerRepositoryTools(server: McpServer) {
  server.registerTool(
    "list_repositories",
    {
      title: "List repositories",
      description:
        "List repositories managed by Bump, including their tracked branch, exact changelog cursor SHA, connection state, and concurrency timestamp.",
      inputSchema: z.object({
        includeDisconnected: z.boolean().optional().default(false),
        query: z.string().max(160).optional().default(""),
        limit: z.number().int().min(1).max(100).optional().default(50),
      }),
      annotations: readOnlyLocalAnnotations,
    },
    async (input) => {
      try {
        const result = await listManagedRepositories(input);
        return successResult({
          ...result,
          repositories: result.repositories.map(addRepositoryUrl),
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "get_repository",
    {
      title: "Get repository",
      description:
        "Get one managed repository with its provider identity, tracked branch, cursor SHA and label, connection state, and concurrency timestamp.",
      inputSchema: z.object({
        id: UUID_SCHEMA,
        includeDisconnected: z.boolean().optional().default(false),
      }),
      annotations: readOnlyLocalAnnotations,
    },
    async ({ id, includeDisconnected }) => {
      try {
        const repository = await getManagedRepository(id, {
          includeDisconnected,
        });
        return successResult({ repository: addRepositoryUrl(repository) });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "list_changelog_candidates",
    {
      title: "List changelog candidates",
      description:
        "Inspect every active repository's live GitHub backlog with bounded commit SHAs. Results are partial when an individual repository is unavailable and provide the base/head boundaries needed by generate_changelog.",
      inputSchema: z.object({
        commitLimit: z.number().int().min(0).max(100).optional().default(25),
      }),
      annotations: readOnlyGitHubAnnotations,
    },
    async ({ commitLimit }) => {
      try {
        const repositoryResult = await listManagedRepositories({ limit: 100 });
        const candidates = await mapWithConcurrency(
          repositoryResult.repositories,
          3,
          async (repository) => {
            try {
              return {
                repository: addRepositoryUrl(repository),
                backlog: await getManagedRepositoryBacklog({
                  id: repository.id,
                  commitLimit,
                }),
                error: null,
              };
            } catch (error) {
              if (error instanceof RepositoryManagementError) {
                return {
                  repository: addRepositoryUrl(repository),
                  backlog: null,
                  error: repositoryErrorValue(error),
                };
              }

              console.error(
                "Unexpected Bump MCP changelog candidate failure",
                error,
              );
              return {
                repository: addRepositoryUrl(repository),
                backlog: null,
                error: {
                  code: "internal_error",
                  message: "Bump could not inspect this repository.",
                },
              };
            }
          },
        );

        return successResult({
          candidates,
          hasMoreRepositories: repositoryResult.hasMore,
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "get_repository_backlog",
    {
      title: "Get repository backlog",
      description:
        "Compare a repository's saved cursor with the live tracked branch and return canonical base, head, generation-checkpoint, merge-base, and bounded commit SHAs.",
      inputSchema: z.object({
        id: UUID_SCHEMA,
        commitLimit: z.number().int().min(0).max(100).optional().default(25),
        includePullRequestCount: z.boolean().optional().default(false),
      }),
      annotations: readOnlyGitHubAnnotations,
    },
    async (input) => {
      try {
        const backlog = await getManagedRepositoryBacklog(input);
        return successResult({
          backlog: {
            ...backlog,
            repository: addRepositoryUrl(backlog.repository),
          },
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "list_repository_branches",
    {
      title: "List repository branches",
      description:
        "List live GitHub branches and their canonical head SHAs for a connected repository.",
      inputSchema: z.object({
        id: UUID_SCHEMA,
        query: z.string().max(160).optional().default(""),
        limit: z.number().int().min(1).max(100).optional().default(50),
      }),
      annotations: readOnlyGitHubAnnotations,
    },
    async (input) => {
      try {
        const result = await listManagedRepositoryBranches(input);
        return successResult({
          ...result,
          repository: addRepositoryUrl(result.repository),
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "resolve_repository_ref",
    {
      title: "Resolve repository ref",
      description:
        "Resolve a commit SHA, branch, or Git ref to a canonical commit SHA and verify that it belongs to the tracked branch. Use this to preview a cursor target before moving it.",
      inputSchema: z.object({ id: UUID_SCHEMA, ref: z.string().min(1).max(255) }),
      annotations: readOnlyGitHubAnnotations,
    },
    async (input) => {
      try {
        const resolved = await resolveManagedRepositoryRef(input);
        return successResult({
          resolved: {
            ...resolved,
            repository: addRepositoryUrl(resolved.repository),
          },
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "set_repository_branch",
    {
      title: "Set tracked repository branch",
      description:
        "Change the tracked branch after resolving it on GitHub. This resets the changelog cursor to that branch's current HEAD, so confirm only after reviewing the repository and branch.",
      inputSchema: z.object({
        id: UUID_SCHEMA,
        branch: z.string().min(1).max(255),
        expectedUpdatedAt: EXPECTED_UPDATED_AT_SCHEMA,
        confirm: z.literal(true),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ id, branch, expectedUpdatedAt }) => {
      try {
        const repository = await setManagedRepositoryBranch({
          id,
          branch,
          expectedUpdatedAt,
        });
        revalidateRepository(repository.id);
        return successResult({
          repository: addRepositoryUrl(repository),
          message:
            "Tracked branch changed and changelog cursor reset to its current HEAD.",
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "move_repository_cursor",
    {
      title: "Move repository cursor",
      description:
        "Resolve a SHA or Git ref, verify it is on the tracked branch, and move the changelog cursor. Moving forward skips changes; moving backward makes changes eligible again.",
      inputSchema: z.object({
        id: UUID_SCHEMA,
        ref: z.string().min(1).max(255),
        expectedUpdatedAt: EXPECTED_UPDATED_AT_SCHEMA,
        confirm: z.literal(true),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ id, ref, expectedUpdatedAt }) => {
      try {
        const repository = await moveManagedRepositoryCursor({
          id,
          ref,
          expectedUpdatedAt,
        });
        revalidateRepository(repository.id);
        return successResult({
          repository: addRepositoryUrl(repository),
          message: "Changelog cursor moved to the verified commit.",
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "disconnect_repository",
    {
      title: "Disconnect repository",
      description:
        "Stop collecting future changes from a repository without deleting its release history. Existing generated drafts that reference it may no longer publish.",
      inputSchema: z.object({
        id: UUID_SCHEMA,
        expectedUpdatedAt: EXPECTED_UPDATED_AT_SCHEMA,
        confirm: z.literal(true),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ id, expectedUpdatedAt }) => {
      try {
        const repository = await disconnectManagedRepository({
          id,
          expectedUpdatedAt,
        });
        revalidateRepository(repository.id);
        return successResult({
          repository: addRepositoryUrl(repository),
          message:
            "Repository disconnected. Historical changelogs were preserved.",
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "list_github_installations",
    {
      title: "List known GitHub installations",
      description:
        "List GitHub App installations known from active or previously connected repositories. A brand-new installation must first be completed by a human in the Bump admin UI.",
      inputSchema: z.object({
        includeDisconnected: z.boolean().optional().default(true),
      }),
      annotations: readOnlyGitHubAnnotations,
    },
    async (input) => {
      try {
        return successResult(await listManagedGitHubInstallations(input));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "list_github_installation_repositories",
    {
      title: "List GitHub installation repositories",
      description:
        "List repositories accessible to a known GitHub App installation and show whether each is available, connected, disconnected, or has an identity conflict.",
      inputSchema: z.object({
        installationId: z.number().int().positive(),
        query: z.string().max(160).optional().default(""),
        limit: z.number().int().min(1).max(100).optional().default(50),
      }),
      annotations: readOnlyGitHubAnnotations,
    },
    async (input) => {
      try {
        const result =
          await listManagedGitHubInstallationRepositories(input);
        return successResult({
          ...result,
          repositories: result.repositories.map((repository) => ({
            ...repository,
            managedRepository: repository.managedRepository
              ? addRepositoryUrl(repository.managedRepository)
              : null,
          })),
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "connect_github_repository",
    {
      title: "Connect GitHub repository",
      description:
        "Connect, reconnect, or refresh a repository that is accessible to a GitHub App installation. Pass null when the listing says available, or the managed repository's updatedAt when it is already known. Reconnecting a disconnected repository resets its branch and cursor to the current GitHub default-branch HEAD, so explicit confirmation is always required.",
      inputSchema: z.object({
        installationId: z.number().int().positive(),
        repositoryId: z.number().int().positive(),
        expectedUpdatedAt: z.iso.datetime().nullable(),
        confirm: z.literal(true),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async (input) => {
      try {
        const repository = await connectManagedGitHubRepository(input);
        revalidateRepository(repository.id);
        return successResult({
          repository: addRepositoryUrl(repository),
          message: "Repository connection saved.",
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "start_github_connection",
    {
      title: "Start GitHub connection",
      description:
        "Return the admin URL a human must open to authorize a new GitHub App installation. Browser authorization and CSRF state intentionally cannot be completed by the MCP client.",
      inputSchema: z.object({}),
      annotations: readOnlyLocalAnnotations,
    },
    async () => {
      const path = "/admin/github/install?new=1";
      const origin = appOrigin();
      return successResult({
        authorizationUrl: origin ? new URL(path, origin).toString() : path,
        requiresHumanAuthorization: true,
      });
    },
  );
}
