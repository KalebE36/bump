import "server-only";

import type { McpServer } from "@modelcontextprotocol/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  getManagedProductSettings,
  ProductSettingsError,
  updateManagedProductSettings,
} from "@/lib/product-settings";

const optionalUrlSchema = z
  .string()
  .max(2_048)
  .nullable()
  .optional()
  .describe("Set null to remove this optional URL.");

const settingsPatchSchema = z
  .object({
    appName: z.string().max(100).optional(),
    companyName: z.string().max(100).optional(),
    companyLogoUrl: optionalUrlSchema.describe(
      "HTTP(S) URL, root-relative path beginning with /, or null to remove it.",
    ),
    changelogTitle: z.string().max(200).optional(),
    changelogDescription: z.string().max(2_000).optional(),
    companyWebsiteUrl: optionalUrlSchema,
    docsUrl: optionalUrlSchema,
    githubUrl: optionalUrlSchema,
  })
  .refine((patch) => Object.values(patch).some((value) => value !== undefined), {
    message: "Provide at least one setting to update.",
  });

function successResult(value: Record<string, unknown>) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
    structuredContent: value,
  };
}

function errorResult(error: unknown) {
  if (error instanceof ProductSettingsError) {
    return {
      ...successResult({
        error: {
          code: error.code,
          message: error.message,
          ...(Object.keys(error.fieldErrors).length > 0
            ? { fieldErrors: error.fieldErrors }
            : {}),
        },
      }),
      isError: true,
    };
  }

  console.error("Unexpected Bump MCP product settings failure", error);

  return {
    ...successResult({
      error: {
        code: "internal_error",
        message: "Bump could not complete that settings operation.",
      },
    }),
    isError: true,
  };
}

export function registerProductSettingsTools(server: McpServer) {
  server.registerTool(
    "get_product_settings",
    {
      title: "Get product settings",
      description:
        "Read the default product identity, public company and changelog branding, and its concurrency revision. Read this immediately before updating settings.",
      inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      try {
        return successResult({ settings: await getManagedProductSettings() });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "update_product_settings",
    {
      title: "Update product settings",
      description:
        "Update one or more public product/company branding fields. Pass the exact updatedAt returned by get_product_settings, or null when it reports legacy settings with no persisted row. Omitted fields are preserved.",
      inputSchema: z.object({
        expectedUpdatedAt: z.iso.datetime().nullable(),
        settings: settingsPatchSchema,
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ expectedUpdatedAt, settings }) => {
      try {
        const updated = await updateManagedProductSettings({
          patch: settings,
          expectedUpdatedAt,
        });

        revalidatePath("/", "layout");
        revalidatePath("/feed.xml");
        revalidatePath("/admin", "layout");
        revalidatePath("/admin/settings");

        return successResult({
          settings: updated,
          message: "Product settings updated.",
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );
}
