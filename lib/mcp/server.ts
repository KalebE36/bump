import "server-only";

import type { McpServer } from "@modelcontextprotocol/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { releaseItemCategories, releaseStatuses } from "@/db/schema";
import { registerReleaseGenerationTools } from "@/lib/mcp/generation-tools";
import { registerProductSettingsTools } from "@/lib/mcp/product-settings-tools";
import { registerRepositoryTools } from "@/lib/mcp/repository-tools";
import { getManagedProductSettings } from "@/lib/product-settings";
import {
  createManagedRelease,
  deleteManagedRelease,
  getManagedRelease,
  listManagedReleases,
  publishManagedRelease,
  ReleaseManagementError,
  updateManagedRelease,
} from "@/lib/release-management";

const UUID_SCHEMA = z.uuid();
const VERSION_SCHEMA = z
  .string()
  .max(80)
  .nullable()
  .describe(
    "Release version. Use null to leave a draft unversioned. Published versions cannot be changed.",
  );
const RELEASE_DATE_SCHEMA = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .nullable()
  .describe("Calendar date in YYYY-MM-DD format, or null for an incomplete draft.");
const NEW_ITEM_SCHEMA = z.object({
  category: z.enum(releaseItemCategories),
  title: z.string().max(200).nullable().optional(),
  description: z.string().min(1).max(4_000),
  isBreaking: z.boolean().optional().default(false),
});
const EDITABLE_ITEM_SCHEMA = NEW_ITEM_SCHEMA.extend({
  id: UUID_SCHEMA.optional().describe(
    "Keep the existing item ID when retaining or editing an item. Omit it to create a new item.",
  ),
});

const readOnlyAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

function appOrigin() {
  const configuredUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();

  if (!configuredUrl) {
    return null;
  }

  try {
    return new URL(configuredUrl).origin;
  } catch {
    return null;
  }
}

function addReleaseUrls<T extends {
  id: string;
  status: string;
  version: string | null;
}>(release: T) {
  const origin = appOrigin();
  const adminPath = `/admin/releases/${release.id}`;
  const publicPath =
    release.status === "published" && release.version
      ? `/releases/${encodeURIComponent(release.version)}`
      : null;

  return {
    ...release,
    adminUrl: origin ? new URL(adminPath, origin).toString() : adminPath,
    publicUrl:
      publicPath && origin
        ? new URL(publicPath, origin).toString()
        : publicPath,
  };
}

function successResult(value: Record<string, unknown>) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(value, null, 2),
      },
    ],
    structuredContent: value,
  };
}

function errorResult(error: unknown) {
  if (error instanceof ReleaseManagementError) {
    const value = {
      error: {
        code: error.code,
        message: error.message,
      },
    };

    return {
      ...successResult(value),
      isError: true,
    };
  }

  console.error("Unexpected Bump MCP tool failure", error);

  return {
    ...successResult({
      error: {
        code: "internal_error",
        message: "Bump could not complete that operation.",
      },
    }),
    isError: true,
  };
}

function revalidateManagedRelease({
  id,
  status,
  version,
  repositoryIds,
}: {
  id: string;
  status: string;
  version: string | null;
  repositoryIds: string[];
}) {
  revalidatePath("/");
  revalidatePath("/feed.xml");
  revalidatePath("/api/releases");
  revalidatePath("/admin");
  revalidatePath("/admin/new");
  revalidatePath("/admin/releases");
  revalidatePath(`/admin/releases/${id}`);

  if (status === "published" && version) {
    revalidatePath(`/releases/${encodeURIComponent(version)}`);
  }

  for (const repositoryId of repositoryIds) {
    revalidatePath(`/admin/repositories/${repositoryId}`);
  }
}

export function registerBumpMcpServer(server: McpServer) {
  server.registerResource(
    "bump-product",
    "bump://product",
    {
      title: "Bump product changelog",
      description:
        "Product identity, changelog URLs, and supported change categories.",
      mimeType: "application/json",
    },
    async (uri) => {
      const productSettings = await getManagedProductSettings();
      const origin = appOrigin();
      const value = {
        product: {
          id: productSettings.productId,
          slug: productSettings.productSlug,
          name: productSettings.productName,
        },
        branding: productSettings.settings,
        settingsSource: productSettings.source,
        settingsUpdatedAt: productSettings.updatedAt,
        categories: releaseItemCategories,
        changelogUrl: origin ? new URL("/", origin).toString() : "/",
        publishedApiUrl: origin
          ? new URL("/api/releases", origin).toString()
          : "/api/releases",
      };

      return {
        contents: [
          {
            uri: uri.toString(),
            mimeType: "application/json",
            text: JSON.stringify(value, null, 2),
          },
        ],
      };
    },
  );

  registerRepositoryTools(server);
  registerProductSettingsTools(server);
  registerReleaseGenerationTools(server);

  server.registerTool(
    "list_changelogs",
    {
      title: "List changelogs",
      description:
        "List Bump release drafts, in-progress generations, failures, and published changelogs for the configured product.",
      inputSchema: z.object({
        status: z.enum(releaseStatuses).optional(),
        query: z.string().max(160).optional(),
        limit: z.number().int().min(1).max(100).optional().default(20),
      }),
      annotations: readOnlyAnnotations,
    },
    async (input) => {
      try {
        const result = await listManagedReleases(input);
        return successResult({
          ...result,
          releases: result.releases.map(addReleaseUrls),
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "get_changelog",
    {
      title: "Get changelog",
      description:
        "Get one changelog with its editable items, source evidence, repository ranges, status, and concurrency timestamp.",
      inputSchema: z.object({ id: UUID_SCHEMA }),
      annotations: readOnlyAnnotations,
    },
    async ({ id }) => {
      try {
        const release = await getManagedRelease(id);

        if (!release) {
          throw new ReleaseManagementError(
            "not_found",
            "That changelog does not exist.",
          );
        }

        return successResult({ release: addReleaseUrls(release) });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "create_changelog",
    {
      title: "Create changelog draft",
      description:
        "Create a manual changelog draft. This never publishes it; review the returned draft before calling publish_changelog.",
      inputSchema: z.object({
        version: VERSION_SCHEMA.optional(),
        title: z.string().max(160).optional(),
        summary: z.string().max(4_000).optional(),
        releaseDate: RELEASE_DATE_SCHEMA.optional(),
        items: z.array(NEW_ITEM_SCHEMA).max(60).optional(),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (input) => {
      try {
        const result = await createManagedRelease(input);
        revalidateManagedRelease({
          ...result.release,
          repositoryIds: result.repositoryIds,
        });

        return successResult({
          release: addReleaseUrls(result.release),
          message: "Draft created. Review it before publishing.",
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "update_changelog",
    {
      title: "Update changelog",
      description:
        "Update a draft or published changelog using its updatedAt value for optimistic concurrency. When items is supplied, it replaces the complete ordered item list; retain existing IDs for items that should keep their source links.",
      inputSchema: z.object({
        id: UUID_SCHEMA,
        expectedUpdatedAt: z.iso.datetime(),
        version: VERSION_SCHEMA.optional(),
        title: z.string().max(160).optional(),
        summary: z.string().max(4_000).optional(),
        releaseDate: RELEASE_DATE_SCHEMA.optional(),
        items: z.array(EDITABLE_ITEM_SCHEMA).max(60).optional(),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (input) => {
      try {
        const result = await updateManagedRelease(input);
        revalidateManagedRelease({
          ...result.release,
          repositoryIds: result.repositoryIds,
        });

        return successResult({
          release: addReleaseUrls(result.release),
          message: "Changelog saved.",
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "publish_changelog",
    {
      title: "Publish changelog",
      description:
        "Publish a complete draft and make it public. Generated drafts are re-verified against GitHub and may advance tracked repository cursors. Set confirm to true only after reviewing the draft.",
      inputSchema: z.object({
        id: UUID_SCHEMA,
        expectedUpdatedAt: z.iso.datetime(),
        confirm: z.literal(true),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ id, expectedUpdatedAt }) => {
      try {
        const result = await publishManagedRelease({ id, expectedUpdatedAt });
        revalidateManagedRelease({
          ...result.release,
          repositoryIds: result.repositoryIds,
        });

        return successResult({
          release: addReleaseUrls(result.release),
          message: "Changelog published.",
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "delete_changelog",
    {
      title: "Delete changelog",
      description:
        "Permanently delete a changelog. Deleting a published changelog does not rewind repository cursors. Set confirm to true only after reviewing the target.",
      inputSchema: z.object({
        id: UUID_SCHEMA,
        expectedUpdatedAt: z.iso.datetime(),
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
        const result = await deleteManagedRelease({ id, expectedUpdatedAt });
        revalidateManagedRelease({
          ...result.release,
          repositoryIds: result.repositoryIds,
        });

        return successResult({
          deleted: addReleaseUrls(result.release),
          message:
            "Changelog permanently deleted. Repository cursors were not rewound.",
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );
}
