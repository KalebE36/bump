"use server";

import { revalidatePath } from "next/cache";
import { requireAdminSession } from "@/lib/auth";
import {
  getManagedProductSettings,
  productSettingFieldNames,
  ProductSettingsError,
  updateManagedProductSettings,
  validateProductSettingsPatch,
  type ProductSettingFieldName,
} from "@/lib/product-settings";

export type BrandingFieldName = ProductSettingFieldName;

export type BrandingFormValues = Record<BrandingFieldName, string>;

export type BrandingActionState = {
  status: "idle" | "success" | "error";
  message: string | null;
  fieldErrors?: Partial<Record<BrandingFieldName, string>>;
  values?: BrandingFormValues;
  feedbackId?: string;
};

function parseBrandingForm(formData: FormData) {
  const values = {} as BrandingFormValues;
  const patch: Record<string, unknown> = {};

  for (const fieldName of productSettingFieldNames) {
    const submittedValue = formData.get(fieldName);

    if (typeof submittedValue !== "string") {
      values[fieldName] = "";
      // Keep the key present so shared validation reports this field as invalid.
      patch[fieldName] = undefined;
      continue;
    }

    const value = submittedValue.trim();
    values[fieldName] = value;
    patch[fieldName] = value;
  }

  return { values, patch };
}

export async function saveBrandingAction(
  _previousState: BrandingActionState,
  formData: FormData,
): Promise<BrandingActionState> {
  await requireAdminSession();

  const { values, patch: submittedPatch } = parseBrandingForm(formData);
  const feedbackId = crypto.randomUUID();

  try {
    // Validate before accessing storage so malformed forms retain field-level UX.
    const patch = validateProductSettingsPatch(submittedPatch);
    const current = await getManagedProductSettings();

    await updateManagedProductSettings({
      patch,
      expectedUpdatedAt: current.updatedAt,
    });
  } catch (error) {
    if (
      error instanceof ProductSettingsError &&
      Object.keys(error.fieldErrors).length > 0
    ) {
      return {
        status: "error",
        message: "Review the highlighted fields and try again.",
        fieldErrors: error.fieldErrors,
        values,
        feedbackId,
      };
    }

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
