"use server";

import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import {
  releaseItems,
  releaseItemSources,
  releases,
  releaseSources,
  repositories,
  type NewReleaseSource,
} from "@/db/schema";
import { requireAdminSession } from "@/lib/auth";
import {
  collectGitHubReleaseEvidence,
  toReleaseGenerationEvidence,
} from "@/lib/github-changes";
import { getGitHubApp } from "@/lib/github";
import {
  generateReleaseDraft,
  ReleaseGenerationError,
} from "@/lib/release-generator";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

class DraftBecameStaleError extends Error {}

function newReleaseUrl(repositoryId: string, error: string) {
  return `/admin/new?${new URLSearchParams({ repository: repositoryId, error })}`;
}

function sourceIdForRow(source: {
  kind: "pull_request" | "commit";
  externalId: string;
}) {
  return `${source.kind}:${source.externalId}`;
}

export async function generateReleaseAction(repositoryId: string) {
  await requireAdminSession();

  if (!UUID_PATTERN.test(repositoryId)) {
    redirect("/admin/new?error=invalid_repository");
  }

  const db = getDb();
  const [repository] = await db
    .select()
    .from(repositories)
    .where(eq(repositories.id, repositoryId))
    .limit(1);

  if (!repository) {
    redirect("/admin/new?error=invalid_repository");
  }

  const installationId = Number(repository.installationId);

  if (!Number.isSafeInteger(installationId) || installationId <= 0) {
    redirect(newReleaseUrl(repository.id, "github_unavailable"));
  }

  let headSha: string;

  try {
    const octokit = await getGitHubApp().getInstallationOctokit(installationId);
    const { data: branch } = await octokit.rest.repos.getBranch({
      owner: repository.owner,
      repo: repository.name,
      branch: repository.defaultBranch,
    });
    headSha = branch.commit.sha;
  } catch {
    redirect(newReleaseUrl(repository.id, "github_unavailable"));
  }

  if (headSha === repository.changelogCursorSha) {
    redirect(newReleaseUrl(repository.id, "no_changes"));
  }

  const [existingDraft] = await db
    .select({ id: releases.id })
    .from(releases)
    .where(
      and(
        eq(releases.repositoryId, repository.id),
        eq(releases.status, "draft"),
        eq(releases.baseSha, repository.changelogCursorSha),
        eq(releases.headSha, headSha),
      ),
    )
    .limit(1);

  if (existingDraft) {
    redirect(`/admin/releases/${existingDraft.id}?existing=1`);
  }

  let evidence: Awaited<ReturnType<typeof collectGitHubReleaseEvidence>>;

  try {
    evidence = await collectGitHubReleaseEvidence({
      installationId,
      owner: repository.owner,
      repo: repository.name,
      branch: repository.defaultBranch,
      baseSha: repository.changelogCursorSha,
      headSha,
    });
  } catch {
    redirect(newReleaseUrl(repository.id, "github_compare_failed"));
  }

  if (evidence.comparison.status !== "ahead") {
    redirect(
      newReleaseUrl(
        repository.id,
        evidence.comparison.status === "identical"
          ? "no_changes"
          : "history_diverged",
      ),
    );
  }

  const generationEvidence = toReleaseGenerationEvidence(evidence);
  let draft: Awaited<ReturnType<typeof generateReleaseDraft>>;

  try {
    draft = await generateReleaseDraft(generationEvidence);
  } catch (error) {
    redirect(
      newReleaseUrl(
        repository.id,
        error instanceof ReleaseGenerationError
          ? `openai_${error.code}`
          : "generation_failed",
      ),
    );
  }

  const referencedSourceIds = new Set(
    draft.items.flatMap((item) => item.sourceIds),
  );
  const generationInputSourceIds = new Set(
    generationEvidence.sources.map((source) => source.sourceId),
  );
  const sourceRows: NewReleaseSource[] = [
    ...evidence.pullRequests.map(
      (pullRequest): NewReleaseSource => ({
        releaseId: "",
        kind: "pull_request",
        externalId: String(pullRequest.number),
        number: pullRequest.number,
        title: pullRequest.title,
        description: pullRequest.description,
        url: pullRequest.url,
        author: pullRequest.author,
        disposition: referencedSourceIds.has(pullRequest.sourceId)
          ? "included"
          : "omitted",
        omissionReason: referencedSourceIds.has(pullRequest.sourceId)
          ? null
          : generationInputSourceIds.has(pullRequest.sourceId)
            ? "Not selected for customer-facing release notes."
            : "Excluded from the bounded generation input.",
        context: {
          sourceId: pullRequest.sourceId,
          mergedAt: pullRequest.mergedAt,
          createdAt: pullRequest.createdAt,
          updatedAt: pullRequest.updatedAt,
          baseRef: pullRequest.baseRef,
          headRef: pullRequest.headRef,
          labels: pullRequest.labels,
          isDraft: pullRequest.isDraft,
          additions: pullRequest.additions,
          deletions: pullRequest.deletions,
          changedFileCount: pullRequest.changedFileCount,
          commitCount: pullRequest.commitCount,
          commitShas: pullRequest.commitShas,
          changedFilePaths: pullRequest.changedFilePaths,
          detailsFetched: pullRequest.detailsFetched,
          changedFilesTruncated: pullRequest.changedFilesTruncated,
        },
      }),
    ),
    ...evidence.commits.map(
      (commit): NewReleaseSource => ({
        releaseId: "",
        kind: "commit",
        externalId: commit.sha,
        title: commit.title,
        description: commit.description,
        url: commit.url,
        author: commit.author,
        disposition: referencedSourceIds.has(commit.sourceId)
          ? "included"
          : "omitted",
        omissionReason: referencedSourceIds.has(commit.sourceId)
          ? null
          : generationInputSourceIds.has(commit.sourceId)
            ? "Not selected for customer-facing release notes."
            : "Excluded from the bounded generation input.",
        context: {
          sourceId: commit.sourceId,
          sha: commit.sha,
          shortSha: commit.shortSha,
          message: commit.message,
          committedAt: commit.committedAt,
          pullRequestSourceIds: commit.pullRequestSourceIds,
        },
      }),
    ),
  ];

  let draftId: string;

  try {
    draftId = await db.transaction(async (transaction) => {
      const [lockedRepository] = await transaction
        .select({ changelogCursorSha: repositories.changelogCursorSha })
        .from(repositories)
        .where(eq(repositories.id, repository.id))
        .for("update")
        .limit(1);

      if (
        !lockedRepository ||
        lockedRepository.changelogCursorSha !== evidence.comparison.baseSha
      ) {
        throw new DraftBecameStaleError();
      }

      const [duplicateDraft] = await transaction
        .select({ id: releases.id })
        .from(releases)
        .where(
          and(
            eq(releases.repositoryId, repository.id),
            eq(releases.status, "draft"),
            eq(releases.baseSha, evidence.comparison.baseSha),
            eq(releases.headSha, evidence.comparison.headSha),
          ),
        )
        .limit(1);

      if (duplicateDraft) {
        return duplicateDraft.id;
      }

      const [savedRelease] = await transaction
        .insert(releases)
        .values({
          repositoryId: repository.id,
          status: "draft",
          baseSha: evidence.comparison.baseSha,
          headSha: evidence.comparison.headSha,
          title: draft.title,
          summary: draft.summary,
          generationModel: draft.generation.model,
          promptVersion: draft.generation.promptVersion,
          generationContext: {
            responseId: draft.generation.responseId,
            usage: {
              inputTokens: draft.generation.inputTokens,
              outputTokens: draft.generation.outputTokens,
              totalTokens: draft.generation.totalTokens,
            },
            comparison: evidence.comparison,
            counts: evidence.counts,
            completeness: evidence.completeness,
            files: evidence.files,
            generationInput: {
              sourceCount: generationEvidence.sources.length,
              fileCount: generationEvidence.files.length,
              omittedSourceCount: generationEvidence.omittedSourceCount,
              omittedFileCount: generationEvidence.omittedFileCount,
            },
          },
        })
        .returning({ id: releases.id });

      const insertedSources = await transaction
        .insert(releaseSources)
        .values(
          sourceRows.map((source) => ({
            ...source,
            releaseId: savedRelease.id,
          })),
        )
        .returning({
          id: releaseSources.id,
          kind: releaseSources.kind,
          externalId: releaseSources.externalId,
        });
      const databaseSourceIdByEvidenceId = new Map(
        insertedSources.map((source) => [sourceIdForRow(source), source.id]),
      );

      for (const [sortOrder, item] of draft.items.entries()) {
        const [savedItem] = await transaction
          .insert(releaseItems)
          .values({
            releaseId: savedRelease.id,
            category: item.category,
            title: item.title,
            description: item.description,
            isBreaking: item.isBreaking,
            sortOrder,
          })
          .returning({ id: releaseItems.id });
        const databaseSourceIds = item.sourceIds.flatMap((sourceId) => {
          const databaseSourceId = databaseSourceIdByEvidenceId.get(sourceId);
          return databaseSourceId ? [databaseSourceId] : [];
        });

        if (databaseSourceIds.length !== item.sourceIds.length) {
          throw new Error("Generated item referenced an unsaved source");
        }

        await transaction.insert(releaseItemSources).values(
          databaseSourceIds.map((sourceId) => ({
            releaseItemId: savedItem.id,
            releaseSourceId: sourceId,
          })),
        );
      }

      return savedRelease.id;
    });
  } catch (error) {
    redirect(
      newReleaseUrl(
        repository.id,
        error instanceof DraftBecameStaleError
          ? "cursor_changed"
          : "save_failed",
      ),
    );
  }

  redirect(`/admin/releases/${draftId}?generated=1`);
}
