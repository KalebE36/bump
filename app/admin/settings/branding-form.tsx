"use client";

import { Building2, Link2, Newspaper, Save } from "lucide-react";
import { useActionState, useState } from "react";
import { ToastFeedback } from "@/app/admin/_components/toast-feedback";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { Branding } from "@/lib/branding";
import {
  saveBrandingAction,
  type BrandingActionState,
  type BrandingFieldName,
  type BrandingFormValues,
} from "./actions";

type BrandingFormProps = {
  branding: Branding;
};

type FieldProps = {
  description?: string;
  disabled: boolean;
  error?: string;
  label: string;
  maximumLength: number;
  name: BrandingFieldName;
  onChange: (name: BrandingFieldName, value: string) => void;
  optional?: boolean;
  placeholder?: string;
  type?: "text" | "url";
  value: string;
};

const initialActionState: BrandingActionState = {
  status: "idle",
  message: null,
};

function toFormValues(branding: Branding): BrandingFormValues {
  return {
    appName: branding.appName,
    companyName: branding.companyName,
    companyLogoUrl: branding.companyLogoUrl ?? "",
    changelogTitle: branding.changelogTitle,
    changelogDescription: branding.changelogDescription,
    companyWebsiteUrl: branding.companyWebsiteUrl ?? "",
    docsUrl: branding.docsUrl ?? "",
    githubUrl: branding.githubUrl ?? "",
  };
}

function Field({
  description,
  disabled,
  error,
  label,
  maximumLength,
  name,
  onChange,
  optional = false,
  placeholder,
  type = "text",
  value,
}: FieldProps) {
  const inputId = `branding-${name}`;
  const descriptionId = description ? `${inputId}-description` : undefined;
  const errorId = error ? `${inputId}-error` : undefined;
  const describedBy = [descriptionId, errorId].filter(Boolean).join(" ");

  return (
    <div className="space-y-1.5">
      <label htmlFor={inputId} className="text-xs font-medium">
        {label}
        {optional ? (
          <span className="ml-1 font-normal text-muted-foreground">
            (optional)
          </span>
        ) : null}
      </label>
      <Input
        id={inputId}
        name={name}
        type={type}
        value={value}
        onChange={(event) => onChange(name, event.target.value)}
        placeholder={placeholder}
        required={!optional}
        maxLength={maximumLength}
        disabled={disabled}
        autoComplete={type === "url" ? "url" : "off"}
        autoCapitalize={type === "url" ? "none" : undefined}
        autoCorrect={type === "url" ? "off" : undefined}
        spellCheck={type === "url" ? false : undefined}
        inputMode={type === "url" ? "url" : undefined}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy || undefined}
      />
      {description ? (
        <p
          id={descriptionId}
          className="text-xs leading-5 text-muted-foreground"
        >
          {description}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="text-xs leading-5 text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function BrandingForm({ branding }: BrandingFormProps) {
  const [actionState, formAction, pending] = useActionState(
    saveBrandingAction,
    initialActionState,
  );
  const [draft, setDraft] = useState(() => ({
    feedbackId: undefined as string | undefined,
    values: toFormValues(branding),
  }));
  const values =
    actionState.feedbackId !== draft.feedbackId && actionState.values
      ? actionState.values
      : draft.values;

  function updateField(name: BrandingFieldName, value: string) {
    setDraft({
      feedbackId: actionState.feedbackId,
      values: { ...values, [name]: value },
    });
  }

  const fieldProps = (name: BrandingFieldName) => ({
    disabled: pending,
    error: actionState.fieldErrors?.[name],
    name,
    onChange: updateField,
    value: values[name],
  });

  return (
    <form action={formAction} aria-busy={pending}>
      {actionState.message ? (
        <ToastFeedback
          id="branding-settings-feedback"
          title={
            actionState.status === "success"
              ? "Branding updated"
              : "Branding could not be saved"
          }
          description={actionState.message}
          variant={actionState.status === "success" ? "success" : "error"}
          duration={actionState.status === "error" ? 10_000 : undefined}
          eventKey={actionState.feedbackId}
        />
      ) : null}

      {actionState.status === "error" && actionState.message ? (
        <div
          role="alert"
          className="mb-8 rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
        >
          {actionState.message}
        </div>
      ) : null}

      <section aria-labelledby="branding-identity-heading">
        <div className="grid gap-6 border-b border-border pb-8 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-10 sm:pb-10">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex size-7 items-center justify-center rounded-md bg-muted text-muted-foreground">
                <Building2 className="size-4" aria-hidden="true" />
              </span>
              <h2 id="branding-identity-heading" className="text-sm font-semibold">
                Identity
              </h2>
            </div>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">
              Names and artwork used throughout the site.
            </p>
          </div>
          <div className="grid max-w-3xl gap-5">
            <div className="grid gap-5 md:grid-cols-2">
              <Field
                {...fieldProps("appName")}
                label="App name"
                maximumLength={100}
                description="Used in page titles, metadata, and the admin experience."
                placeholder="Bump"
              />
              <Field
                {...fieldProps("companyName")}
                label="Company name"
                maximumLength={100}
                description="Shown as the owner of the public changelog."
                placeholder="Acme, Inc."
              />
            </div>
            <Field
              {...fieldProps("companyLogoUrl")}
              label="Company logo URL"
              maximumLength={2_048}
              description="Use a publicly reachable HTTP(S) image URL or a root-relative image from this app's public assets. The image itself is not uploaded here."
              placeholder="https://example.com/logo.png"
              optional
            />
          </div>
        </div>
      </section>

      <section aria-labelledby="branding-changelog-heading">
        <div className="grid gap-6 border-b border-border py-8 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-10 sm:py-10">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex size-7 items-center justify-center rounded-md bg-muted text-muted-foreground">
                <Newspaper className="size-4" aria-hidden="true" />
              </span>
              <h2
                id="branding-changelog-heading"
                className="text-sm font-semibold"
              >
                Changelog
              </h2>
            </div>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">
              Public heading and introductory copy.
            </p>
          </div>
          <div className="grid max-w-3xl gap-5">
            <Field
              {...fieldProps("changelogTitle")}
              label="Changelog title"
              maximumLength={200}
              description="The main heading used on the public release feed."
              placeholder="Changelog"
            />
            <div className="space-y-1.5">
              <label
                htmlFor="branding-changelogDescription"
                className="text-xs font-medium"
              >
                Changelog description
              </label>
              <Textarea
                id="branding-changelogDescription"
                name="changelogDescription"
                value={values.changelogDescription}
                onChange={(event) =>
                  updateField("changelogDescription", event.target.value)
                }
                className="min-h-24"
                placeholder="Latest product updates, improvements, and fixes."
                required
                maxLength={2_000}
                disabled={pending}
                aria-invalid={Boolean(
                  actionState.fieldErrors?.changelogDescription,
                )}
                aria-describedby={
                  actionState.fieldErrors?.changelogDescription
                    ? "branding-changelogDescription-description branding-changelogDescription-error"
                    : "branding-changelogDescription-description"
                }
              />
              <p
                id="branding-changelogDescription-description"
                className="text-xs leading-5 text-muted-foreground"
              >
                A concise introduction used on the homepage and in metadata.
              </p>
              {actionState.fieldErrors?.changelogDescription ? (
                <p
                  id="branding-changelogDescription-error"
                  className="text-xs leading-5 text-destructive"
                >
                  {actionState.fieldErrors.changelogDescription}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="branding-links-heading">
        <div className="grid gap-6 py-8 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-10 sm:py-10">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex size-7 items-center justify-center rounded-md bg-muted text-muted-foreground">
                <Link2 className="size-4" aria-hidden="true" />
              </span>
              <h2 id="branding-links-heading" className="text-sm font-semibold">
                Links
              </h2>
            </div>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">
              Optional destinations in public navigation.
            </p>
          </div>
          <div className="grid max-w-3xl gap-5">
            <Field
              {...fieldProps("companyWebsiteUrl")}
              label="Company website URL"
              maximumLength={2_048}
              placeholder="https://example.com"
              type="url"
              optional
            />
            <div className="grid gap-5 md:grid-cols-2">
              <Field
                {...fieldProps("docsUrl")}
                label="Documentation URL"
                maximumLength={2_048}
                placeholder="https://docs.example.com"
                type="url"
                optional
              />
              <Field
                {...fieldProps("githubUrl")}
                label="GitHub URL"
                maximumLength={2_048}
                placeholder="https://github.com/example"
                type="url"
                optional
              />
            </div>
          </div>
        </div>
      </section>

      <div className="flex flex-col gap-3 border-t border-border pt-6 sm:flex-row sm:items-center sm:justify-between">
        <p
          aria-live="polite"
          aria-atomic="true"
          className={
            actionState.status === "success" && !pending
              ? "text-sm text-emerald-700 dark:text-emerald-400"
              : "text-sm text-muted-foreground"
          }
        >
          {pending
            ? "Saving branding settings…"
            : actionState.status === "success"
              ? actionState.message
              : "Saved changes apply to public pages on their next request."}
        </p>
        <Button type="submit" size="lg" disabled={pending}>
          <Save data-icon="inline-start" />
          {pending ? "Saving…" : "Save branding"}
        </Button>
      </div>
    </form>
  );
}
