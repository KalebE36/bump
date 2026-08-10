"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { requireAdminSession } from "@/lib/auth";
import {
  ReleaseGenerationManagementError,
  runManagedReleaseGeneration,
  startManagedReleaseGeneration,
  type ManagedReleaseGenerationRangeInput,
  type ManagedReleaseGenerationStartResult,
} from "@/lib/release-generation-management";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA_PATTERN = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i;
const MAX_SELECTED_REPOSITORIES = 50;

function newReleaseUrl(error: string, repositoryId?: string) {
  const searchParams = new URLSearchParams({ error });

  if (repositoryId) {
    searchParams.set("repository", repositoryId);
  }

  return `/admin/new?${searchParams}`;
}

function headFieldName(repositoryId: string) {
  return `headSha:${repositoryId}`;
}

function baseFieldName(repositoryId: string) {
  return `baseSha:${repositoryId}`;
}

function skippedCommitsAcknowledgementFieldName(repositoryId: string) {
  return `acknowledgeSkippedCommits:${repositoryId}`;
}

export async function generateReleaseAction(formData: FormData) {
  await requireAdminSession();

  const requestedRepositoryIds = [
    ...new Set(
      formData
        .getAll("repositoryIds")
        .filter((value): value is string => typeof value === "string"),
    ),
  ];

  if (
    requestedRepositoryIds.length === 0 ||
    requestedRepositoryIds.length > MAX_SELECTED_REPOSITORIES ||
    requestedRepositoryIds.some(
      (repositoryId) => !UUID_PATTERN.test(repositoryId),
    )
  ) {
    redirect(newReleaseUrl("invalid_selection"));
  }

  const ranges: ManagedReleaseGenerationRangeInput[] = [];

  for (const repositoryId of requestedRepositoryIds) {
    const requestedBaseValues = formData.getAll(baseFieldName(repositoryId));
    const requestedHeadValues = formData.getAll(headFieldName(repositoryId));
    const requestedBaseSha = requestedBaseValues[0];
    const requestedHeadSha = requestedHeadValues[0];

    if (
      requestedBaseValues.length !== 1 ||
      requestedHeadValues.length !== 1 ||
      typeof requestedBaseSha !== "string" ||
      typeof requestedHeadSha !== "string" ||
      !SHA_PATTERN.test(requestedBaseSha) ||
      !SHA_PATTERN.test(requestedHeadSha)
    ) {
      redirect(newReleaseUrl("invalid_range", repositoryId));
    }

    ranges.push({
      repositoryId,
      baseSha: requestedBaseSha,
      headSha: requestedHeadSha,
      acknowledgedSkippedCommits:
        formData.get(skippedCommitsAcknowledgementFieldName(repositoryId)) ===
        "yes",
    });
  }

  let generationTarget: ManagedReleaseGenerationStartResult | null = null;
  let generationError: ReleaseGenerationManagementError | null = null;

  try {
    generationTarget = await startManagedReleaseGeneration({ ranges });
  } catch (error) {
    if (!(error instanceof ReleaseGenerationManagementError)) {
      throw error;
    }

    generationError = error;
  }

  if (generationError) {
    redirect(
      newReleaseUrl(generationError.code, generationError.repositoryId),
    );
  }

  if (!generationTarget) {
    throw new Error("Release generation did not start");
  }

  if (generationTarget.existing) {
    redirect(`/admin/releases/${generationTarget.releaseId}?existing=1`);
  }

  after(() => runManagedReleaseGeneration(generationTarget.releaseId));
  redirect(`/admin/releases/${generationTarget.releaseId}`);
}
