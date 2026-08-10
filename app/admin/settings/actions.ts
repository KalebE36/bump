"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/db";
import { productBranding } from "@/db/schema";
import { requireAdminSession } from "@/lib/auth";
import { getDefaultProduct } from "@/lib/products";

export type BrandingFieldName =
  | "appName"
  | "companyName"
  | "companyLogoUrl"
  | "changelogTitle"
  | "changelogDescription"
  | "companyWebsiteUrl"
  | "docsUrl"
  | "githubUrl";

export type BrandingFormValues = Record<BrandingFieldName, string>;

export type BrandingActionState = {
  status: "idle" | "success" | "error";
  message: string | null;
  fieldErrors?: Partial<Record<BrandingFieldName, string>>;
  values?: BrandingFormValues;
  feedbackId?: string;
};

type FieldDefinition = {
  label: string;
  maximumLength: number;
  required: boolean;
  rootRelativeUrl?: boolean;
  url?: boolean;
};

const fieldDefinitions: Record<BrandingFieldName, FieldDefinition> = {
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

const fieldNames = Object.keys(fieldDefinitions) as BrandingFieldName[];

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
    return new URL(value, "https://branding.invalid").origin ===
      "https://branding.invalid";
  } catch {
    return false;
  }
}

function parseBrandingForm(formData: FormData) {
  const values = {} as BrandingFormValues;
  const fieldErrors: Partial<Record<BrandingFieldName, string>> = {};

  for (const fieldName of fieldNames) {
    const definition = fieldDefinitions[fieldName];
    const submittedValue = formData.get(fieldName);

    if (typeof submittedValue !== "string") {
      values[fieldName] = "";
      fieldErrors[fieldName] = `Enter a valid ${definition.label.toLowerCase()}.`;
      continue;
    }

    const value = submittedValue.trim();
    values[fieldName] = value;

    if (definition.required && !value) {
      fieldErrors[fieldName] = `${definition.label} is required.`;
      continue;
    }

    if (value.length > definition.maximumLength) {
      fieldErrors[fieldName] = `${definition.label} must be ${definition.maximumLength.toLocaleString("en-US")} characters or fewer.`;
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
    }
  }

  return { values, fieldErrors };
}

export async function saveBrandingAction(
  _previousState: BrandingActionState,
  formData: FormData,
): Promise<BrandingActionState> {
  await requireAdminSession();

  const { values, fieldErrors } = parseBrandingForm(formData);
  const feedbackId = crypto.randomUUID();

  if (Object.keys(fieldErrors).length > 0) {
    return {
      status: "error",
      message: "Review the highlighted fields and try again.",
      fieldErrors,
      values,
      feedbackId,
    };
  }

  const optionalUrl = (value: string) => value || null;
  const branding = {
    appName: values.appName,
    companyName: values.companyName,
    companyLogoUrl: optionalUrl(values.companyLogoUrl),
    changelogTitle: values.changelogTitle,
    changelogDescription: values.changelogDescription,
    companyWebsiteUrl: optionalUrl(values.companyWebsiteUrl),
    docsUrl: optionalUrl(values.docsUrl),
    githubUrl: optionalUrl(values.githubUrl),
  };

  try {
    const product = await getDefaultProduct();
    const updatedAt = new Date();

    await getDb()
      .insert(productBranding)
      .values({
        productId: product.id,
        ...branding,
        updatedAt,
      })
      .onConflictDoUpdate({
        target: productBranding.productId,
        set: {
          ...branding,
          updatedAt,
        },
      });
  } catch {
    return {
      status: "error",
      message: "Branding settings could not be saved. Try again.",
      values,
      feedbackId,
    };
  }

  revalidatePath("/", "layout");
  revalidatePath("/feed.xml");
  revalidatePath("/admin", "layout");
  revalidatePath("/admin/settings");

  return {
    status: "success",
    message: "Branding settings saved.",
    values,
    feedbackId,
  };
}
