import "server-only";

import { and, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { productBranding } from "@/db/schema";
import { getDefaultProduct } from "@/lib/products";

export const productSettingFieldNames = [
  "appName",
  "companyName",
  "companyLogoUrl",
  "changelogTitle",
  "changelogDescription",
  "companyWebsiteUrl",
  "docsUrl",
  "githubUrl",
] as const;

export type ProductSettingFieldName =
  (typeof productSettingFieldNames)[number];

export type ProductSettings = {
  appName: string;
  companyName: string;
  companyLogoUrl: string | null;
  changelogTitle: string;
  changelogDescription: string;
  companyWebsiteUrl: string | null;
  docsUrl: string | null;
  githubUrl: string | null;
};

export type ProductSettingsPatch = Partial<ProductSettings>;

export type ManagedProductSettings = {
  productId: string;
  productSlug: string;
  productName: string;
  source: "persisted" | "legacy";
  /** The optimistic-concurrency revision. Null means no settings row exists yet. */
  updatedAt: string | null;
  settings: ProductSettings;
};

export type ProductSettingsErrorCode =
  | "invalid_input"
  | "validation_failed"
  | "conflict";

export class ProductSettingsError extends Error {
  readonly code: ProductSettingsErrorCode;
  readonly fieldErrors: Partial<Record<ProductSettingFieldName, string>>;

  constructor(
    code: ProductSettingsErrorCode,
    message: string,
    fieldErrors: Partial<Record<ProductSettingFieldName, string>> = {},
  ) {
    super(message);
    this.name = "ProductSettingsError";
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

type FieldDefinition = {
  label: string;
  maximumLength: number;
  required: boolean;
  rootRelativeUrl?: boolean;
  url?: boolean;
};

const fieldDefinitions: Record<ProductSettingFieldName, FieldDefinition> = {
  appName: {
    label: "App name",
    maximumLength: 100,
    required: true,
  },
  companyName: {
    label: "Company name",
    maximumLength: 100,
    required: true,
  },
  companyLogoUrl: {
    label: "Company logo URL",
    maximumLength: 2_048,
    required: false,
    rootRelativeUrl: true,
    url: true,
  },
  changelogTitle: {
    label: "Changelog title",
    maximumLength: 200,
    required: true,
  },
  changelogDescription: {
    label: "Changelog description",
    maximumLength: 2_000,
    required: true,
  },
  companyWebsiteUrl: {
    label: "Company website URL",
    maximumLength: 2_048,
    required: false,
    url: true,
  },
  docsUrl: {
    label: "Documentation URL",
    maximumLength: 2_048,
    required: false,
    url: true,
  },
  githubUrl: {
    label: "GitHub URL",
    maximumLength: 2_048,
    required: false,
    url: true,
  },
};

const fieldNameSet = new Set<string>(productSettingFieldNames);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isHttpUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function isRootRelativeUrl(value: string) {
  if (!value.startsWith("/") || value.startsWith("//")) {
    return false;
  }

  try {
    return (
      new URL(value, "https://branding.invalid").origin ===
      "https://branding.invalid"
    );
  } catch {
    return false;
  }
}

function invalidFieldValue(definition: FieldDefinition) {
  return `Enter a valid ${definition.label.toLowerCase()}.`;
}

/**
 * Validates and normalizes a partial settings payload without touching storage.
 * Optional URL fields accept null or an empty string to clear their value.
 */
export function validateProductSettingsPatch(
  patch: unknown,
): ProductSettingsPatch {
  if (!isRecord(patch)) {
    throw new ProductSettingsError(
      "invalid_input",
      "Settings patch must be an object.",
    );
  }

  const submittedFieldNames = Object.keys(patch);
  const unknownFieldNames = submittedFieldNames.filter(
    (fieldName) => !fieldNameSet.has(fieldName),
  );

  if (unknownFieldNames.length > 0) {
    throw new ProductSettingsError(
      "invalid_input",
      `Unknown product setting${unknownFieldNames.length === 1 ? "" : "s"}: ${unknownFieldNames.join(", ")}.`,
    );
  }

  if (submittedFieldNames.length === 0) {
    throw new ProductSettingsError(
      "invalid_input",
      "Provide at least one product setting to update.",
    );
  }

  const normalizedPatch: Partial<Record<ProductSettingFieldName, string | null>> =
    {};
  const fieldErrors: Partial<Record<ProductSettingFieldName, string>> = {};

  for (const fieldName of submittedFieldNames as ProductSettingFieldName[]) {
    const definition = fieldDefinitions[fieldName];
    const submittedValue = patch[fieldName];

    if (submittedValue === null && !definition.required) {
      normalizedPatch[fieldName] = null;
      continue;
    }

    if (typeof submittedValue !== "string") {
      fieldErrors[fieldName] = invalidFieldValue(definition);
      continue;
    }

    const value = submittedValue.trim();

    if (definition.required && !value) {
      fieldErrors[fieldName] = `${definition.label} is required.`;
      continue;
    }

    if (value.length > definition.maximumLength) {
      fieldErrors[fieldName] =
        `${definition.label} must be ${definition.maximumLength.toLocaleString("en-US")} characters or fewer.`;
      continue;
    }

    if (
      definition.url &&
      value &&
      !isHttpUrl(value) &&
      !(definition.rootRelativeUrl && isRootRelativeUrl(value))
    ) {
      fieldErrors[fieldName] = definition.rootRelativeUrl
        ? "Enter an HTTP(S) URL or a root-relative path beginning with /."
        : "Enter a complete URL beginning with http:// or https://.";
      continue;
    }

    normalizedPatch[fieldName] =
      definition.required || value ? value : null;
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new ProductSettingsError(
      "validation_failed",
      "Review the invalid product settings and try again.",
      fieldErrors,
    );
  }

  return normalizedPatch as ProductSettingsPatch;
}

function runtimeEnvironmentValue(name: string) {
  return process.env[name];
}

function legacyValueOrDefault(name: string, fallback: string) {
  return runtimeEnvironmentValue(name)?.trim() || fallback;
}

function legacyOptionalValue(name: string) {
  return runtimeEnvironmentValue(name)?.trim() || null;
}

function getLegacyProductSettings(): ProductSettings {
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

const brandingSelection = {
  appName: productBranding.appName,
  companyName: productBranding.companyName,
  companyLogoUrl: productBranding.companyLogoUrl,
  changelogTitle: productBranding.changelogTitle,
  changelogDescription: productBranding.changelogDescription,
  companyWebsiteUrl: productBranding.companyWebsiteUrl,
  docsUrl: productBranding.docsUrl,
  githubUrl: productBranding.githubUrl,
  updatedAt: productBranding.updatedAt,
};

type PersistedProductSettings = ProductSettings & { updatedAt: Date };

function managedProductSettings(
  product: { id: string; slug: string; name: string },
  persisted: PersistedProductSettings | undefined,
): ManagedProductSettings {
  if (!persisted) {
    return {
      productId: product.id,
      productSlug: product.slug,
      productName: product.name,
      source: "legacy",
      updatedAt: null,
      settings: getLegacyProductSettings(),
    };
  }

  const { updatedAt, ...settings } = persisted;

  return {
    productId: product.id,
    productSlug: product.slug,
    productName: product.name,
    source: "persisted",
    updatedAt: updatedAt.toISOString(),
    settings,
  };
}

async function loadPersistedProductSettings(productId: string) {
  const [persisted] = await getDb()
    .select(brandingSelection)
    .from(productBranding)
    .where(eq(productBranding.productId, productId))
    .limit(1);

  return persisted;
}

export async function getManagedProductSettings(): Promise<ManagedProductSettings> {
  const product = await getDefaultProduct();
  const persisted = await loadPersistedProductSettings(product.id);

  return managedProductSettings(product, persisted);
}

function normalizeExpectedUpdatedAt(value: unknown): string | null {
  if (value === null) {
    return null;
  }

  if (typeof value !== "string" || value.length > 64) {
    throw new ProductSettingsError(
      "invalid_input",
      "expectedUpdatedAt must be null or an ISO timestamp returned by Bump.",
    );
  }

  const parsedTimestamp = new Date(value);

  if (
    !value ||
    Number.isNaN(parsedTimestamp.getTime()) ||
    parsedTimestamp.toISOString() !== value
  ) {
    throw new ProductSettingsError(
      "invalid_input",
      "expectedUpdatedAt must be null or an ISO timestamp returned by Bump.",
    );
  }

  return value;
}

function nextRevision(previousRevision?: Date) {
  return new Date(
    Math.max(Date.now(), (previousRevision?.getTime() ?? -1) + 1),
  );
}

function updatedAtMatches(value: Date) {
  // PostgreSQL can retain microseconds that JavaScript Date and the public ISO
  // revision cannot represent. Compare at the precision exposed to clients.
  return sql<boolean>`date_trunc('milliseconds', ${productBranding.updatedAt}) = ${value}`;
}

function conflict(): never {
  throw new ProductSettingsError(
    "conflict",
    "Product settings changed after they were read. Fetch them again and retry.",
  );
}

export async function updateManagedProductSettings(input: {
  patch: ProductSettingsPatch;
  expectedUpdatedAt: string | null;
}): Promise<ManagedProductSettings> {
  if (!isRecord(input)) {
    throw new ProductSettingsError(
      "invalid_input",
      "Product settings input is invalid.",
    );
  }

  const normalizedPatch = validateProductSettingsPatch(input.patch);
  const expectedUpdatedAt = normalizeExpectedUpdatedAt(input.expectedUpdatedAt);
  const product = await getDefaultProduct();
  const persisted = await loadPersistedProductSettings(product.id);

  if (!persisted) {
    if (expectedUpdatedAt !== null) {
      conflict();
    }

    const settings = {
      ...getLegacyProductSettings(),
      ...normalizedPatch,
    };
    const normalizedSettings = validateProductSettingsPatch(
      settings,
    ) as ProductSettings;
    const updatedAt = nextRevision();
    const [created] = await getDb()
      .insert(productBranding)
      .values({
        productId: product.id,
        ...normalizedSettings,
        updatedAt,
      })
      .onConflictDoNothing({ target: productBranding.productId })
      .returning(brandingSelection);

    if (!created) {
      conflict();
    }

    return managedProductSettings(product, created);
  }

  if (expectedUpdatedAt !== persisted.updatedAt.toISOString()) {
    conflict();
  }

  const { updatedAt: previousUpdatedAt, ...persistedSettings } = persisted;
  const settings = {
    ...persistedSettings,
    ...normalizedPatch,
  };
  const normalizedSettings = validateProductSettingsPatch(
    settings,
  ) as ProductSettings;
  const updatedAt = nextRevision(previousUpdatedAt);
  const [updated] = await getDb()
    .update(productBranding)
    .set({ ...normalizedSettings, updatedAt })
    .where(
      and(
        eq(productBranding.productId, product.id),
        updatedAtMatches(new Date(expectedUpdatedAt)),
      ),
    )
    .returning(brandingSelection);

  if (!updated) {
    conflict();
  }

  return managedProductSettings(product, updated);
}
