import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { productBranding, products } from "../db/schema";
import {
  getManagedProductSettings,
  updateManagedProductSettings,
} from "../lib/product-settings";

const legacyEnvironmentNames = [
  "NEXT_PUBLIC_APP_NAME",
  "NEXT_PUBLIC_COMPANY_NAME",
  "NEXT_PUBLIC_COMPANY_LOGO_URL",
  "NEXT_PUBLIC_CHANGELOG_TITLE",
  "NEXT_PUBLIC_CHANGELOG_DESCRIPTION",
  "NEXT_PUBLIC_COMPANY_WEBSITE_URL",
  "NEXT_PUBLIC_DOCS_URL",
  "NEXT_PUBLIC_GITHUB_URL",
] as const;

type BrandingRow = typeof productBranding.$inferSelect;

let productId: string | undefined;
let originalBranding: BrandingRow | undefined;
const originalEnvironment = new Map<string, string | undefined>();

function requireTestDatabaseUrl() {
  const databaseUrl = process.env.TEST_DATABASE_URL?.trim();

  if (!databaseUrl) {
    throw new Error(
      "TEST_DATABASE_URL is required for the product-settings integration test. " +
        "Point it at an already migrated test database, then run `TEST_DATABASE_URL=postgresql://... pnpm test`.",
    );
  }

  return databaseUrl;
}

beforeAll(async () => {
  process.env.DATABASE_URL = requireTestDatabaseUrl();

  for (const name of legacyEnvironmentNames) {
    originalEnvironment.set(name, process.env[name]);
  }

  process.env.NEXT_PUBLIC_APP_NAME = "Legacy Bump";
  process.env.NEXT_PUBLIC_DOCS_URL = "https://legacy.example.com/docs";

  const [product] = await getDb()
    .select({ id: products.id })
    .from(products)
    .where(eq(products.slug, "default"))
    .limit(1);

  if (!product) {
    throw new Error("The migrated test database is missing the default product.");
  }

  productId = product.id;
  [originalBranding] = await getDb()
    .select()
    .from(productBranding)
    .where(eq(productBranding.productId, productId))
    .limit(1);
  await getDb()
    .delete(productBranding)
    .where(eq(productBranding.productId, productId));
});

afterAll(async () => {
  for (const [name, value] of originalEnvironment) {
    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  }

  if (!productId) {
    return;
  }

  await getDb()
    .delete(productBranding)
    .where(eq(productBranding.productId, productId));

  if (originalBranding) {
    await getDb().insert(productBranding).values(originalBranding);
  }
});

describe("product settings management integration", () => {
  it("merges the first patch over legacy values and rejects stale writes", async () => {
    const initial = await getManagedProductSettings();

    expect(initial).toMatchObject({
      productId,
      productSlug: "default",
      source: "legacy",
      updatedAt: null,
      settings: {
        appName: "Legacy Bump",
        docsUrl: "https://legacy.example.com/docs",
      },
    });

    const created = await updateManagedProductSettings({
      expectedUpdatedAt: null,
      patch: {
        companyName: "  Agent Company  ",
        docsUrl: "",
      },
    });

    expect(created).toMatchObject({
      source: "persisted",
      settings: {
        appName: "Legacy Bump",
        companyName: "Agent Company",
        docsUrl: null,
      },
    });
    expect(created.updatedAt).toEqual(expect.any(String));

    await expect(
      updateManagedProductSettings({
        expectedUpdatedAt: null,
        patch: { appName: "Stale first save" },
      }),
    ).rejects.toMatchObject({ code: "conflict" });

    const updated = await updateManagedProductSettings({
      expectedUpdatedAt: created.updatedAt,
      patch: {
        appName: "Bump for Agents",
        companyLogoUrl: "/brand/logo.svg",
      },
    });

    expect(updated.updatedAt).not.toBe(created.updatedAt);
    expect(updated.settings).toMatchObject({
      appName: "Bump for Agents",
      companyName: "Agent Company",
      companyLogoUrl: "/brand/logo.svg",
    });

    await expect(
      updateManagedProductSettings({
        expectedUpdatedAt: created.updatedAt,
        patch: { appName: "Stale update" },
      }),
    ).rejects.toMatchObject({ code: "conflict" });
  });

  it("accepts its public revision for a row stored with microseconds", async () => {
    if (!productId) {
      throw new Error("The test product was not initialized.");
    }

    await getDb()
      .delete(productBranding)
      .where(eq(productBranding.productId, productId));
    await getDb().insert(productBranding).values({
      productId,
      appName: "Microsecond Bump",
      companyName: "Agent Company",
      companyLogoUrl: null,
      changelogTitle: "Changelog",
      changelogDescription: "Microsecond concurrency test.",
      companyWebsiteUrl: null,
      docsUrl: null,
      githubUrl: null,
    });
    await getDb().execute(sql`
      update product_branding
      set updated_at = '2026-08-09T12:34:56.123456Z'::timestamptz
      where product_id = ${productId}
    `);

    const current = await getManagedProductSettings();
    expect(current.updatedAt).toBe("2026-08-09T12:34:56.123Z");

    await expect(
      updateManagedProductSettings({
        expectedUpdatedAt: current.updatedAt,
        patch: { appName: "Updated from public revision" },
      }),
    ).resolves.toMatchObject({
      settings: { appName: "Updated from public revision" },
    });
  });
});
