import "server-only";

import { eq } from "drizzle-orm";
import { connection } from "next/server";
import { cache } from "react";
import { getDb } from "@/db";
import { productBranding } from "@/db/schema";
import { getDefaultProduct } from "@/lib/products";

export type Branding = {
  appName: string;
  companyName: string;
  companyLogoUrl: string | null;
  changelogTitle: string;
  changelogDescription: string;
  companyWebsiteUrl: string | null;
  docsUrl: string | null;
  githubUrl: string | null;
};

function runtimeEnvironmentValue(name: string) {
  return process.env[name];
}

function legacyValueOrDefault(name: string, fallback: string) {
  return runtimeEnvironmentValue(name)?.trim() || fallback;
}

function legacyOptionalValue(name: string) {
  return runtimeEnvironmentValue(name)?.trim() || null;
}

function getLegacyBranding(): Branding {
  return {
    appName: legacyValueOrDefault("NEXT_PUBLIC_APP_NAME", "Bump"),
    companyName: legacyValueOrDefault(
      "NEXT_PUBLIC_COMPANY_NAME",
      "Your Company",
    ),
    companyLogoUrl: legacyOptionalValue("NEXT_PUBLIC_COMPANY_LOGO_URL"),
    changelogTitle: legacyValueOrDefault(
      "NEXT_PUBLIC_CHANGELOG_TITLE",
      "Changelog",
    ),
    changelogDescription: legacyValueOrDefault(
      "NEXT_PUBLIC_CHANGELOG_DESCRIPTION",
      "Latest product updates, improvements, and fixes.",
    ),
    companyWebsiteUrl: legacyOptionalValue(
      "NEXT_PUBLIC_COMPANY_WEBSITE_URL",
    ),
    docsUrl: legacyOptionalValue("NEXT_PUBLIC_DOCS_URL"),
    githubUrl: legacyOptionalValue("NEXT_PUBLIC_GITHUB_URL"),
  };
}

export const getBranding = cache(async function getBranding(): Promise<Branding> {
  await connection();

  const product = await getDefaultProduct();
  const [branding] = await getDb()
    .select({
      appName: productBranding.appName,
      companyName: productBranding.companyName,
      companyLogoUrl: productBranding.companyLogoUrl,
      changelogTitle: productBranding.changelogTitle,
      changelogDescription: productBranding.changelogDescription,
      companyWebsiteUrl: productBranding.companyWebsiteUrl,
      docsUrl: productBranding.docsUrl,
      githubUrl: productBranding.githubUrl,
    })
    .from(productBranding)
    .where(eq(productBranding.productId, product.id))
    .limit(1);

  return branding ?? getLegacyBranding();
});
