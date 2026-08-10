"use server";

import { createHash } from "node:crypto";
import { and, asc, eq, inArray, isNull, lte } from "drizzle-orm";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { getDb } from "@/db";
import {
  products,
  releaseItems,
  releaseItemSources,
  releaseRepositoryRanges,
  releases,
  releaseSources,
  repositories,
  type NewReleaseSource,
  type Repository,
} from "@/db/schema";
import { requireAdminSession } from "@/lib/auth";
import {
  collectGitHubReleaseEvidence,
  GitHubChangeRangeTooLargeError,
  MAX_RELEASE_GENERATION_COMMITS,
  toReleaseGenerationEvidence,
  type GitHubReleaseEvidence,
} from "@/lib/github-changes";
import { getGitHubApp } from "@/lib/github";
import {
  generateReleaseDraft,
  ReleaseGenerationError,
  type GenerateReleaseDraftInput,
  type GeneratedReleaseSourceDecision,
} from "@/lib/release-generator";
import { getDefaultProduct } from "@/lib/products";
import {
  advanceReleaseGenerationProgress,
  appendReleaseGenerationTechnicalLog,
  failReleaseGenerationProgress,
  isReleaseGenerationTimestampStale,
  readReleaseGenerationProgress,
  RELEASE_GENERATION_INTERRUPTED_MESSAGE,
  RELEASE_GENERATION_STALE_AFTER_MS,
  startReleaseGenerationProgress,
  type ReleaseGenerationProgress,
} from "@/lib/release-generation-progress";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA_PATTERN = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i;
const MAX_SELECTED_REPOSITORIES = 50;
const MAX_GENERATION_SOURCES = 250;
const MAX_GENERATION_FILES = 300;
const MAX_PERSISTED_SOURCES = 1_000;
const SOURCE_INSERT_BATCH_SIZE = 200;
const GENERATION_HEARTBEAT_INTERVAL_MS = 30_000;
const MAX_GENERATION_FAILURE_DETAIL_LENGTH = 300;

const generationFailureMessages: Record<string, string> = {
  github_unavailable:
    "GitHub could not verify one or more selected repositories. Try again when GitHub is available.",
  github_compare_failed:
    "GitHub could not collect one or more selected repository ranges.",
  history_diverged:
    "The tracked branch no longer continues from the saved cursor. Review that repository before generating again.",
  invalid_range:
    "One of the selected commit ranges is no longer valid. Review the repository range and try again.",
  skip_not_acknowledged:
    "A custom range skips commits without the required acknowledgement.",
  no_changes: "Those commit boundaries do not select any changes.",
  range_too_large:
    "A selected range is too large. Generate a smaller checkpoint, then publish before continuing.",
  cursor_changed:
    "A release cursor changed while the draft was being generated. Review the latest repository state and try again.",
  save_failed:
    "The generated draft could not be saved. Return to release setup and try again.",
  generation_failed:
    "OpenAI could not generate this release draft. Return to release setup and try again.",
  generation_interrupted:
    RELEASE_GENERATION_INTERRUPTED_MESSAGE,
  openai_invalid_input:
    "The collected GitHub evidence was not valid for generation.",
  openai_evidence_too_large:
    "The combined evidence is too large for one generation. Select fewer repositories or publish a smaller checkpoint first.",
  openai_quota_exhausted:
    "The OpenAI project has no API credits remaining. Add billing credits, then try again.",
  openai_api_error:
    "OpenAI could not accept the generation request. Verify the API key and model, then try again.",
  openai_model_refusal:
    "OpenAI declined to generate a draft from this evidence.",
  openai_incomplete_response:
    "OpenAI ran out of room before it could finish the draft. Try again.",
  openai_invalid_response:
    "OpenAI returned a draft that did not pass Bump's evidence checks.",
};

type RepositoryGenerationErrorCode =
  | "github_unavailable"
  | "github_compare_failed"
  | "history_diverged"
  | "invalid_range"
  | "skip_not_acknowledged"
  | "no_changes"
  | "range_too_large";

type RequestedRepository = {
  repository: Repository;
  requestedBaseSha: string;
  requestedHeadSha: string;
  acknowledgedSkippedCommits: boolean;
};

type SelectedRepository = RequestedRepository & {
  rangeMode: "forward" | "historical";
  nextCursorSha: string;
};

type CollectedRepositoryEvidence = SelectedRepository & {
  evidence: GitHubReleaseEvidence;
};

type DraftRange = {
  repositoryId: string;
  branch: string;
  cursorSha: string;
  nextCursorSha: string;
  baseSha: string;
  headSha: string;
};

type DraftRangeRow = DraftRange & { releaseId: string };

type RequestedDraftRange = Omit<DraftRange, "nextCursorSha">;

type GenerationFailure = {
  code: string;
  message: string;
  repositoryId?: string;
  technicalDetail?: string;
};

type PendingReleaseSource = Omit<
  NewReleaseSource,
  "releaseId" | "releaseRepositoryRangeId"
> & {
  repositoryId: string;
};

class DraftBecameStaleError extends Error {}

class GenerationCancelledError extends Error {}

class GenerationPhaseError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "GenerationPhaseError";
  }
}

class RepositoryGenerationError extends Error {
  constructor(
    readonly repositoryId: string,
    readonly code: RepositoryGenerationErrorCode,
  ) {
    super(code);
    this.name = "RepositoryGenerationError";
  }
}

function newReleaseUrl(error: string, repositoryId?: string) {
  const searchParams = new URLSearchParams({ error });

  if (repositoryId) {
    searchParams.set("repository", repositoryId);
  }

  return `/admin/new?${searchParams}`;
}

function namespacedSourceId(repositoryId: string, sourceId: string) {
  return `repository:${repositoryId}:${sourceId}`;
}

function sourceIdForRow(
  repositoryId: string,
  source: { kind: "pull_request" | "commit"; externalId: string },
) {
  return namespacedSourceId(
    repositoryId,
    `${source.kind}:${source.externalId}`,
  );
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

async function mapWithConcurrency<T, Result>(
  values: T[],
  concurrency: number,
  mapper: (value: T) => Promise<Result>,
) {
  const results = new Array<Result>(values.length);
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < values.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await mapper(values[index]);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, values.length) }, worker),
  );

  return results;
}

function takeFairly<T>(groups: T[][], maximum: number) {
  const selected = groups.map((): T[] => []);
  let selectedCount = 0;
  let offset = 0;

  while (selectedCount < maximum) {
    let madeProgress = false;

    for (const [index, group] of groups.entries()) {
      const value = group[offset];

      if (value !== undefined && selectedCount < maximum) {
        selected[index].push(value);
        selectedCount += 1;
        madeProgress = true;
      }
    }

    if (!madeProgress) {
      break;
    }

    offset += 1;
  }

  return selected;
}

function rangeKey(range: DraftRange) {
  return JSON.stringify([
    range.repositoryId,
    range.branch,
    range.cursorSha,
    range.nextCursorSha,
    range.baseSha,
    range.headSha,
  ]);
}

function findMatchingDraftId(rows: DraftRangeRow[], ranges: DraftRange[]) {
  const targetKey = ranges.map(rangeKey).sort().join("|");
  const rowsByRelease = new Map<string, DraftRange[]>();

  for (const row of rows) {
    const existing = rowsByRelease.get(row.releaseId);
    const range = {
      repositoryId: row.repositoryId,
      branch: row.branch,
      cursorSha: row.cursorSha,
      nextCursorSha: row.nextCursorSha,
      baseSha: row.baseSha,
      headSha: row.headSha,
    };

    if (existing) {
      existing.push(range);
    } else {
      rowsByRelease.set(row.releaseId, [range]);
    }
  }

  for (const [releaseId, draftRanges] of rowsByRelease) {
    if (draftRanges.map(rangeKey).sort().join("|") === targetKey) {
      return releaseId;
    }
  }

  return null;
}

function requestedRangeKey(range: RequestedDraftRange) {
  return JSON.stringify([
    range.repositoryId,
    range.branch,
    range.cursorSha,
    range.baseSha,
    range.headSha,
  ]);
}

function findMatchingRequestedDraftId(
  rows: DraftRangeRow[],
  ranges: RequestedDraftRange[],
) {
  const targetKey = ranges.map(requestedRangeKey).sort().join("|");
  const rowsByRelease = new Map<string, RequestedDraftRange[]>();

  for (const row of rows) {
    const existing = rowsByRelease.get(row.releaseId);
    const range = {
      repositoryId: row.repositoryId,
      branch: row.branch,
      cursorSha: row.cursorSha,
      baseSha: row.baseSha,
      headSha: row.headSha,
    };

    if (existing) {
      existing.push(range);
    } else {
      rowsByRelease.set(row.releaseId, [range]);
    }
  }

  for (const [releaseId, draftRanges] of rowsByRelease) {
    if (
      draftRanges.map(requestedRangeKey).sort().join("|") === targetKey
    ) {
      return releaseId;
    }
  }

  return null;
}

function generationRequestKey(requestedRepositories: RequestedRepository[]) {
  const request = requestedRepositories
    .map(
      ({
        repository,
        requestedBaseSha,
        requestedHeadSha,
        acknowledgedSkippedCommits,
      }) => ({
        repositoryId: repository.id,
        branch: repository.defaultBranch,
        cursorSha: repository.changelogCursorSha,
        baseSha: requestedBaseSha,
        headSha: requestedHeadSha,
        acknowledgedSkippedCommits,
      }),
    )
    .sort((left, right) =>
      left.repositoryId.localeCompare(right.repositoryId),
    );

  return createHash("sha256").update(JSON.stringify(request)).digest("hex");
}

function generationLogValue(value: string) {
  return JSON.stringify(value);
}

function generationFailureDetail(value: string) {
  return value
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_GENERATION_FAILURE_DETAIL_LENGTH);
}

function shortGenerationSha(sha: string) {
  return sha.slice(0, 8);
}

function generationRepositoryName(repository: Repository) {
  return generationLogValue(`${repository.owner}/${repository.name}`);
}

async function persistGenerationProgress(
  db: ReturnType<typeof getDb>,
  releaseId: string,
  productId: string,
  progress: ReleaseGenerationProgress,
) {
  const [updatedRelease] = await db
    .update(releases)
    .set({
      generationContext: { generationProgress: progress },
      updatedAt: new Date(progress.updatedAt),
    })
    .where(
      and(
        eq(releases.id, releaseId),
        eq(releases.productId, productId),
        eq(releases.status, "generating"),
      ),
    )
    .returning({ id: releases.id });

  if (!updatedRelease) {
    throw new GenerationCancelledError();
  }
}

function describeGenerationFailure(
  error: unknown,
  fallbackCode: "github_unavailable" | "github_compare_failed" | "generation_failed" | "save_failed",
): GenerationFailure {
  if (error instanceof RepositoryGenerationError) {
    return {
      code: error.code,
      repositoryId: error.repositoryId,
      message:
        generationFailureMessages[error.code] ??
        generationFailureMessages[fallbackCode],
    };
  }

  if (error instanceof GitHubChangeRangeTooLargeError) {
    return {
      code: "range_too_large",
      message: generationFailureMessages.range_too_large,
    };
  }

  if (error instanceof ReleaseGenerationError) {
    const code = `openai_${error.code}`;

    return {
      code,
      message:
        generationFailureMessages[code] ??
        generationFailureMessages.generation_failed,
      technicalDetail: generationFailureDetail(error.message),
    };
  }

  if (error instanceof DraftBecameStaleError) {
    return {
      code: "cursor_changed",
      message: generationFailureMessages.cursor_changed,
    };
  }

  if (error instanceof GenerationPhaseError) {
    return {
      code: error.code,
      message:
        generationFailureMessages[error.code] ??
        generationFailureMessages[fallbackCode],
    };
  }

  return {
    code: fallbackCode,
    message: generationFailureMessages[fallbackCode],
  };
}

async function verifyRepositoryRange({
  repository,
  requestedBaseSha,
  requestedHeadSha,
  acknowledgedSkippedCommits,
}: RequestedRepository) {
  const installationId = Number(repository.installationId);

  if (!Number.isSafeInteger(installationId) || installationId <= 0) {
    throw new RepositoryGenerationError(
      repository.id,
      "github_unavailable",
    );
  }

  let trackedHeadSha: string;
  let baseToHeadStatus: string;
  let comparisonCommitCount: number;
  let cursorToBaseStatus = "identical";
  let cursorToTrackedStatus = "identical";
  let requestedHeadToTrackedStatus = "identical";

  try {
    const octokit = await getGitHubApp().getInstallationOctokit(installationId);
    const { data: branch } = await octokit.rest.repos.getBranch({
      owner: repository.owner,
      repo: repository.name,
      branch: repository.defaultBranch,
    });
    trackedHeadSha = branch.commit.sha.toLowerCase();
    const { data: comparison } =
      await octokit.rest.repos.compareCommitsWithBasehead({
        owner: repository.owner,
        repo: repository.name,
        basehead: `${requestedBaseSha}...${requestedHeadSha}`,
        per_page: 1,
        page: 1,
      });
    baseToHeadStatus = comparison.status;
    comparisonCommitCount = comparison.total_commits;

    if (repository.changelogCursorSha !== trackedHeadSha) {
      const { data: cursorToTrackedComparison } =
        await octokit.rest.repos.compareCommitsWithBasehead({
          owner: repository.owner,
          repo: repository.name,
          basehead: `${repository.changelogCursorSha}...${trackedHeadSha}`,
          per_page: 1,
          page: 1,
        });
      cursorToTrackedStatus = cursorToTrackedComparison.status;
    }

    if (requestedBaseSha !== repository.changelogCursorSha) {
      const { data: cursorComparison } =
        await octokit.rest.repos.compareCommitsWithBasehead({
          owner: repository.owner,
          repo: repository.name,
          basehead: `${repository.changelogCursorSha}...${requestedBaseSha}`,
          per_page: 1,
          page: 1,
        });
      cursorToBaseStatus = cursorComparison.status;
    }

    if (requestedHeadSha !== trackedHeadSha) {
      const { data: trackedComparison } =
        await octokit.rest.repos.compareCommitsWithBasehead({
          owner: repository.owner,
          repo: repository.name,
          basehead: `${requestedHeadSha}...${trackedHeadSha}`,
          per_page: 1,
          page: 1,
        });
      requestedHeadToTrackedStatus = trackedComparison.status;
    }
  } catch {
    throw new RepositoryGenerationError(
      repository.id,
      "github_unavailable",
    );
  }

  if (
    requestedHeadSha !== trackedHeadSha &&
    requestedHeadToTrackedStatus !== "ahead"
  ) {
    throw new RepositoryGenerationError(repository.id, "invalid_range");
  }

  if (baseToHeadStatus !== "ahead") {
    throw new RepositoryGenerationError(
      repository.id,
      baseToHeadStatus === "identical" ? "no_changes" : "invalid_range",
    );
  }

  if (comparisonCommitCount > MAX_RELEASE_GENERATION_COMMITS) {
    throw new RepositoryGenerationError(repository.id, "range_too_large");
  }

  if (cursorToTrackedStatus === "identical") {
    return {
      rangeMode: "historical" as const,
      nextCursorSha: repository.changelogCursorSha,
    };
  }

  if (cursorToTrackedStatus !== "ahead") {
    throw new RepositoryGenerationError(repository.id, "history_diverged");
  }

  if (
    requestedBaseSha !== repository.changelogCursorSha &&
    cursorToBaseStatus !== "ahead"
  ) {
    throw new RepositoryGenerationError(repository.id, "invalid_range");
  }

  if (
    requestedBaseSha !== repository.changelogCursorSha &&
    !acknowledgedSkippedCommits
  ) {
    throw new RepositoryGenerationError(
      repository.id,
      "skip_not_acknowledged",
    );
  }

  return {
    rangeMode: "forward" as const,
    nextCursorSha: requestedHeadSha,
  };
}

function prepareGenerationInput(
  collectedRepositories: CollectedRepositoryEvidence[],
) {
  const completeEvidence = collectedRepositories.map(
    ({ repository, evidence }) => {
      const generationEvidence = toReleaseGenerationEvidence(evidence, {
        maxSources: 5_000,
        maxFiles: 300,
      });

      return {
        repository,
        evidence: generationEvidence,
        sources: generationEvidence.sources.map((source) => ({
          ...source,
          sourceId: namespacedSourceId(repository.id, source.sourceId),
        })),
        files: generationEvidence.files.map((file) => ({
          ...file,
          sourceIds: file.sourceIds.map((sourceId) =>
            namespacedSourceId(repository.id, sourceId),
          ),
        })),
      };
    },
  );
  const selectedSources = takeFairly(
    completeEvidence.map((entry) => entry.sources),
    MAX_GENERATION_SOURCES,
  );
  const selectedFiles = takeFairly(
    completeEvidence.map((entry) => entry.files),
    MAX_GENERATION_FILES,
  );
  const repositoriesForGeneration: GenerateReleaseDraftInput["repositories"] =
    completeEvidence.map((entry, index) => {
      const sourceIds = new Set(
        selectedSources[index].map((source) => source.sourceId),
      );

      return {
        repositoryId: entry.repository.id,
        owner: entry.repository.owner,
        name: entry.repository.name,
        branch: entry.repository.defaultBranch,
        baseSha: entry.evidence.baseSha,
        headSha: entry.evidence.headSha,
        sources: selectedSources[index],
        files: selectedFiles[index].map((file) => ({
          ...file,
          sourceIds: file.sourceIds.filter((sourceId) =>
            sourceIds.has(sourceId),
          ),
        })),
      };
    });

  return {
    repositories: repositoriesForGeneration,
    completeness: completeEvidence.map((entry, index) => ({
      repositoryId: entry.repository.id,
      sourceCount: selectedSources[index].length,
      fileCount: selectedFiles[index].length,
      omittedSourceCount:
        entry.evidence.omittedSourceCount +
        entry.sources.length -
        selectedSources[index].length,
      omittedFileCount:
        entry.evidence.omittedFileCount +
        entry.files.length -
        selectedFiles[index].length,
    })),
  };
}

function buildPendingSources(
  collectedRepositories: CollectedRepositoryEvidence[],
  sourceDecisionsById: ReadonlyMap<string, GeneratedReleaseSourceDecision>,
  generationInputSourceIds: Set<string>,
) {
  function classification(evidenceSourceId: string) {
    const decision = sourceDecisionsById.get(evidenceSourceId);

    if (generationInputSourceIds.has(evidenceSourceId) && !decision) {
      throw new Error(`Missing source decision for ${evidenceSourceId}`);
    }

    return {
      decision,
      disposition:
        decision?.disposition === "included"
          ? ("included" as const)
          : ("omitted" as const),
      omissionReason:
        decision?.disposition === "included"
          ? null
          : decision?.reason ?? "Excluded from the bounded generation input.",
    };
  }

  return collectedRepositories.flatMap(({ repository, evidence }) => [
    ...evidence.pullRequests.map(
      (pullRequest): PendingReleaseSource => {
        const evidenceSourceId = namespacedSourceId(
          repository.id,
          pullRequest.sourceId,
        );
        const sourceClassification = classification(evidenceSourceId);

        return {
          repositoryId: repository.id,
          kind: "pull_request",
          externalId: String(pullRequest.number),
          number: pullRequest.number,
          title: pullRequest.title,
          description: pullRequest.description,
          url: pullRequest.url,
          author: pullRequest.author,
          disposition: sourceClassification.disposition,
          omissionReason: sourceClassification.omissionReason,
          context: {
            sourceId: evidenceSourceId,
            sourceDecision: sourceClassification.decision ?? null,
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
        };
      },
    ),
    ...evidence.commits.map((commit): PendingReleaseSource => {
      const evidenceSourceId = namespacedSourceId(
        repository.id,
        commit.sourceId,
      );
      const sourceClassification = classification(evidenceSourceId);

      return {
        repositoryId: repository.id,
        kind: "commit",
        externalId: commit.sha,
        title: commit.title,
        description: commit.description,
        url: commit.url,
        author: commit.author,
        disposition: sourceClassification.disposition,
        omissionReason: sourceClassification.omissionReason,
        context: {
          sourceId: evidenceSourceId,
          sourceDecision: sourceClassification.decision ?? null,
          sha: commit.sha,
          shortSha: commit.shortSha,
          message: commit.message,
          committedAt: commit.committedAt,
          pullRequestSourceIds: commit.pullRequestSourceIds.map((sourceId) =>
            namespacedSourceId(repository.id, sourceId),
          ),
        },
      };
    }),
  ]);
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
    requestedRepositoryIds.some((repositoryId) =>
      !UUID_PATTERN.test(repositoryId),
    )
  ) {
    redirect(newReleaseUrl("invalid_selection"));
  }

  const requestedRangeByRepositoryId = new Map<
    string,
    {
      baseSha: string;
      headSha: string;
      acknowledgedSkippedCommits: boolean;
    }
  >();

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

    requestedRangeByRepositoryId.set(repositoryId, {
      baseSha: requestedBaseSha.toLowerCase(),
      headSha: requestedHeadSha.toLowerCase(),
      acknowledgedSkippedCommits:
        formData.get(skippedCommitsAcknowledgementFieldName(repositoryId)) ===
        "yes",
    });
  }

  const db = getDb();
  const product = await getDefaultProduct();
  const selectedRepositoryRows = await db
    .select()
    .from(repositories)
    .where(
      and(
        inArray(repositories.id, requestedRepositoryIds),
        eq(repositories.productId, product.id),
        eq(repositories.provider, "github"),
        isNull(repositories.disconnectedAt),
      ),
    )
    .orderBy(asc(repositories.id));

  if (selectedRepositoryRows.length !== requestedRepositoryIds.length) {
    redirect(newReleaseUrl("invalid_selection"));
  }

  const productId = product.id;
  const requestedRepositories = selectedRepositoryRows.map(
    (repository): RequestedRepository => {
      const requestedRange = requestedRangeByRepositoryId.get(repository.id)!;

      return {
        repository,
        requestedBaseSha: requestedRange.baseSha,
        requestedHeadSha: requestedRange.headSha,
        acknowledgedSkippedCommits:
          requestedRange.acknowledgedSkippedCommits,
      };
    },
  );
  const requestedRangesForMatching = requestedRepositories.map(
    ({ repository, requestedBaseSha, requestedHeadSha }) => ({
      repositoryId: repository.id,
      branch: repository.defaultBranch,
      cursorSha: repository.changelogCursorSha,
      baseSha: requestedBaseSha,
      headSha: requestedHeadSha,
    }),
  );
  const requestKey = generationRequestKey(requestedRepositories);
  let initialProgress = startReleaseGenerationProgress({
    requestKey,
    requestedRepositoryCount: requestedRepositories.length,
  });
  for (const {
    repository,
    requestedBaseSha,
    requestedHeadSha,
  } of requestedRepositories) {
    initialProgress = appendReleaseGenerationTechnicalLog(initialProgress, {
      message: `range.selected repo=${generationRepositoryName(repository)} branch=${generationLogValue(repository.defaultBranch)} range=${shortGenerationSha(requestedBaseSha)}..${shortGenerationSha(requestedHeadSha)}`,
    });
  }
  const generationTarget = await db.transaction(async (transaction) => {
    const [lockedProduct] = await transaction
      .select({ id: products.id })
      .from(products)
      .where(eq(products.id, productId))
      .for("update")
      .limit(1);

    if (!lockedProduct) {
      redirect(newReleaseUrl("invalid_selection"));
    }

    const [draftRangeRows, activeGenerations] = await Promise.all([
      transaction
        .select({
          releaseId: releases.id,
          repositoryId: releaseRepositoryRanges.repositoryId,
          branch: releaseRepositoryRanges.branch,
          cursorSha: releaseRepositoryRanges.cursorSha,
          nextCursorSha: releaseRepositoryRanges.nextCursorSha,
          baseSha: releaseRepositoryRanges.baseSha,
          headSha: releaseRepositoryRanges.headSha,
        })
        .from(releases)
        .innerJoin(
          releaseRepositoryRanges,
          eq(releaseRepositoryRanges.releaseId, releases.id),
        )
        .where(
          and(
            eq(releases.productId, productId),
            eq(releases.status, "draft"),
          ),
        ),
      transaction
        .select({
          id: releases.id,
          generationContext: releases.generationContext,
          updatedAt: releases.updatedAt,
        })
        .from(releases)
        .where(
          and(
            eq(releases.productId, productId),
            eq(releases.status, "generating"),
          ),
        ),
    ]);
    const existingDraftId = findMatchingRequestedDraftId(
      draftRangeRows,
      requestedRangesForMatching,
    );
    let existingGenerationId: string | undefined;
    const staleBefore = new Date(
      Date.now() - RELEASE_GENERATION_STALE_AFTER_MS,
    );

    for (const release of activeGenerations) {
      const releaseProgress = readReleaseGenerationProgress(
        release.generationContext,
      );

      if (!releaseProgress) {
        continue;
      }

      if (isReleaseGenerationTimestampStale(release.updatedAt)) {
        const failedProgress = failReleaseGenerationProgress(
          releaseProgress,
          {
            code: "generation_interrupted",
            message: generationFailureMessages.generation_interrupted,
          },
        );
        const [recoveredRelease] = await transaction
          .update(releases)
          .set({
            status: "generation_failed",
            generationContext: {
              ...release.generationContext,
              generationProgress: failedProgress,
            },
            updatedAt: new Date(failedProgress.updatedAt),
          })
          .where(
            and(
              eq(releases.id, release.id),
              eq(releases.productId, productId),
              eq(releases.status, "generating"),
              lte(releases.updatedAt, staleBefore),
            ),
          )
          .returning({ id: releases.id });

        if (!recoveredRelease && releaseProgress.requestKey === requestKey) {
          existingGenerationId = release.id;
        }

        continue;
      }

      if (releaseProgress.requestKey === requestKey) {
        existingGenerationId = release.id;
      }
    }

    if (existingDraftId || existingGenerationId) {
      return {
        id: existingDraftId ?? existingGenerationId!,
        existing: true,
      };
    }

    const [release] = await transaction
      .insert(releases)
      .values({
        productId,
        status: "generating",
        generationContext: { generationProgress: initialProgress },
      })
      .returning({ id: releases.id });

    return { id: release.id, existing: false };
  });

  if (generationTarget.existing) {
    redirect(`/admin/releases/${generationTarget.id}?existing=1`);
  }

  after(async () => {
    let progress = initialProgress;
    let heartbeatUpdatePending = false;
    let heartbeatUpdate: Promise<void> | null = null;
    let fallbackCode:
      | "github_unavailable"
      | "github_compare_failed"
      | "generation_failed"
      | "save_failed" = "github_unavailable";
    const heartbeatInterval = setInterval(() => {
      if (heartbeatUpdatePending) {
        return;
      }

      heartbeatUpdatePending = true;
      heartbeatUpdate = (async () => {
        try {
          await db
            .update(releases)
            .set({ updatedAt: new Date() })
            .where(
              and(
                eq(releases.id, generationTarget.id),
                eq(releases.productId, productId),
                eq(releases.status, "generating"),
              ),
            );
        } catch {
          // The next stage write will surface a persistent database failure.
        } finally {
          heartbeatUpdatePending = false;
        }
      })();
    }, GENERATION_HEARTBEAT_INTERVAL_MS);

    try {
      progress = appendReleaseGenerationTechnicalLog(progress, {
        message: `worker.started job=${generationTarget.id.slice(0, 8)}`,
      });
      progress = advanceReleaseGenerationProgress(
        progress,
        "validating",
        `Validating ${requestedRepositories.length} selected repositor${requestedRepositories.length === 1 ? "y" : "ies"}`,
        {
          technicalMessage: `range.verify repositories=${requestedRepositories.length} concurrency=3`,
        },
      );
      await persistGenerationProgress(
        db,
        generationTarget.id,
        productId,
        progress,
      );

      const validations = await mapWithConcurrency(
        requestedRepositories,
        3,
        verifyRepositoryRange,
      );
      const selectedRepositories: SelectedRepository[] =
        requestedRepositories.map((repository, index) => ({
          ...repository,
          ...validations[index],
        }));

      const requestedRanges = selectedRepositories.map(
        ({
          repository,
          requestedBaseSha,
          requestedHeadSha,
          nextCursorSha,
        }): DraftRange => ({
          repositoryId: repository.id,
          branch: repository.defaultBranch,
          cursorSha: repository.changelogCursorSha,
          nextCursorSha,
          baseSha: requestedBaseSha,
          headSha: requestedHeadSha,
        }),
      );

      for (const {
        repository,
        rangeMode,
        nextCursorSha,
      } of selectedRepositories) {
        progress = appendReleaseGenerationTechnicalLog(progress, {
          level: "success",
          message: `range.verified repo=${generationRepositoryName(repository)} mode=${rangeMode} next=${shortGenerationSha(nextCursorSha)}`,
        });
      }

      fallbackCode = "github_compare_failed";
      progress = advanceReleaseGenerationProgress(
        progress,
        "collecting",
        "Parsing commits and pull requests",
        {
          technicalMessage: `github.collect repositories=${selectedRepositories.length} concurrency=2`,
        },
      );
      await persistGenerationProgress(
        db,
        generationTarget.id,
        productId,
        progress,
      );

      const collectedRepositories = await mapWithConcurrency(
        selectedRepositories,
        2,
        async (selectedRepository) => {
          const { repository, requestedBaseSha, requestedHeadSha } =
            selectedRepository;
          const installationId = Number(repository.installationId);
          const evidence = await collectGitHubReleaseEvidence({
            installationId,
            owner: repository.owner,
            repo: repository.name,
            branch: repository.defaultBranch,
            baseSha: requestedBaseSha,
            headSha: requestedHeadSha,
          });

          if (evidence.comparison.status !== "ahead") {
            throw new RepositoryGenerationError(
              repository.id,
              evidence.comparison.status === "identical"
                ? "no_changes"
                : "history_diverged",
            );
          }

          return { ...selectedRepository, evidence };
        },
      );

      const persistedSourceCount = collectedRepositories.reduce(
        (count, { evidence }) =>
          count + evidence.commits.length + evidence.pullRequests.length,
        0,
      );

      if (persistedSourceCount > MAX_PERSISTED_SOURCES) {
        throw new GenerationPhaseError("range_too_large");
      }

      for (const { repository, evidence } of collectedRepositories) {
        progress = appendReleaseGenerationTechnicalLog(progress, {
          level: "success",
          message: `github.collected repo=${generationRepositoryName(repository)} range=${shortGenerationSha(evidence.comparison.baseSha)}..${shortGenerationSha(evidence.comparison.headSha)} commits=${evidence.counts.commits} pull_requests=${evidence.counts.pullRequests} files=${evidence.counts.changedFiles} diff=+${evidence.counts.additions}/-${evidence.counts.deletions}`,
        });
      }

      const generationInput = prepareGenerationInput(collectedRepositories);
      const generationSourceCount = generationInput.repositories.reduce(
        (count, repository) => count + repository.sources.length,
        0,
      );
      const generationFileCount = generationInput.repositories.reduce(
        (count, repository) => count + repository.files.length,
        0,
      );
      const omittedSourceCount = generationInput.completeness.reduce(
        (count, repository) => count + repository.omittedSourceCount,
        0,
      );
      const omittedFileCount = generationInput.completeness.reduce(
        (count, repository) => count + repository.omittedFileCount,
        0,
      );

      fallbackCode = "generation_failed";
      progress = advanceReleaseGenerationProgress(
        progress,
        "analyzing",
        "Analyzing customer-facing changes",
        {
          technicalMessage: `model.request repositories=${generationInput.repositories.length} sources=${generationSourceCount} files=${generationFileCount} omitted_sources=${omittedSourceCount} omitted_files=${omittedFileCount}`,
        },
      );
      await persistGenerationProgress(
        db,
        generationTarget.id,
        productId,
        progress,
      );

      const draft = await generateReleaseDraft({
        repositories: generationInput.repositories,
      });
      const includedDecisionCount = draft.sourceDecisions.filter(
        (decision) => decision.disposition === "included",
      ).length;
      const duplicateDecisionCount = draft.sourceDecisions.filter(
        (decision) => decision.disposition === "duplicate",
      ).length;
      const internalDecisionCount = draft.sourceDecisions.filter(
        (decision) => decision.disposition === "internal",
      ).length;
      progress = appendReleaseGenerationTechnicalLog(progress, {
        level: "success",
        message: `model.completed model=${generationLogValue(draft.generation.model)} items=${draft.items.length} decisions=${draft.sourceDecisions.length} attempts=${draft.generation.attempts} tokens=${draft.generation.totalTokens ?? "unavailable"}`,
      });
      progress = appendReleaseGenerationTechnicalLog(progress, {
        level: "success",
        message: `sources.classified included=${includedDecisionCount} duplicate=${duplicateDecisionCount} internal=${internalDecisionCount}`,
      });

      const sourceDecisionsById = new Map(
        draft.sourceDecisions.map((decision) => [decision.sourceId, decision]),
      );
      const generationInputSourceIds = new Set(
        generationInput.repositories.flatMap((repository) =>
          repository.sources.map((source) => source.sourceId),
        ),
      );
      const sourceRows = buildPendingSources(
        collectedRepositories,
        sourceDecisionsById,
        generationInputSourceIds,
      );

      fallbackCode = "save_failed";
      progress = advanceReleaseGenerationProgress(
        progress,
        "saving",
        "Wrapping up your editor",
        {
          technicalMessage: `draft.persist repositories=${collectedRepositories.length} items=${draft.items.length} sources=${sourceRows.length}`,
        },
      );
      await persistGenerationProgress(
        db,
        generationTarget.id,
        productId,
        progress,
      );
      const completedProgress = advanceReleaseGenerationProgress(
        progress,
        "completed",
        "Draft ready",
        {
          technicalMessage: `draft.ready items=${draft.items.length} sources=${sourceRows.length}`,
        },
      );

      await db.transaction(async (transaction) => {
        const [lockedProduct] = await transaction
          .select({ id: products.id })
          .from(products)
          .where(eq(products.id, productId))
          .for("update")
          .limit(1);

        if (!lockedProduct) {
          throw new DraftBecameStaleError();
        }

        const lockedRepositories = await transaction
          .select({
            id: repositories.id,
            defaultBranch: repositories.defaultBranch,
            changelogCursorSha: repositories.changelogCursorSha,
            disconnectedAt: repositories.disconnectedAt,
          })
          .from(repositories)
          .where(
            and(
              eq(repositories.productId, productId),
              inArray(repositories.id, requestedRepositoryIds),
            ),
          )
          .orderBy(asc(repositories.id))
          .for("update");
        const cursorShaByRepositoryId = new Map(
          requestedRanges.map((range) => [range.repositoryId, range.cursorSha]),
        );
        const branchByRepositoryId = new Map(
          requestedRanges.map((range) => [range.repositoryId, range.branch]),
        );

        if (
          lockedRepositories.length !== requestedRepositoryIds.length ||
          lockedRepositories.some(
            (repository) =>
              repository.disconnectedAt !== null ||
              repository.defaultBranch !==
                branchByRepositoryId.get(repository.id) ||
              repository.changelogCursorSha !==
                cursorShaByRepositoryId.get(repository.id),
          )
        ) {
          throw new DraftBecameStaleError();
        }

        const duplicateRows = await transaction
          .select({
            releaseId: releases.id,
            repositoryId: releaseRepositoryRanges.repositoryId,
            branch: releaseRepositoryRanges.branch,
            cursorSha: releaseRepositoryRanges.cursorSha,
            nextCursorSha: releaseRepositoryRanges.nextCursorSha,
            baseSha: releaseRepositoryRanges.baseSha,
            headSha: releaseRepositoryRanges.headSha,
          })
          .from(releases)
          .innerJoin(
            releaseRepositoryRanges,
            eq(releaseRepositoryRanges.releaseId, releases.id),
          )
          .where(
            and(
              eq(releases.productId, productId),
              eq(releases.status, "draft"),
            ),
          );
        const duplicateDraftId = findMatchingDraftId(
          duplicateRows,
          requestedRanges,
        );

        if (duplicateDraftId) {
          throw new GenerationPhaseError("save_failed");
        }

        const [savedRelease] = await transaction
          .update(releases)
          .set({
            status: "draft",
            title: draft.title,
            summary: draft.summary,
            generationModel: draft.generation.model,
            promptVersion: draft.generation.promptVersion,
            generationContext: {
              generationProgress: completedProgress,
              responseId: draft.generation.responseId,
              responseIds: draft.generation.responseIds,
              attempts: draft.generation.attempts,
              usage: {
                inputTokens: draft.generation.inputTokens,
                outputTokens: draft.generation.outputTokens,
                totalTokens: draft.generation.totalTokens,
              },
              sourceCoverage: {
                collected: sourceRows.length,
                evaluated: draft.sourceDecisions.length,
                included: draft.sourceDecisions.filter(
                  (decision) => decision.disposition === "included",
                ).length,
                duplicate: draft.sourceDecisions.filter(
                  (decision) => decision.disposition === "duplicate",
                ).length,
                internal: draft.sourceDecisions.filter(
                  (decision) => decision.disposition === "internal",
                ).length,
                excludedFromGeneration:
                  sourceRows.length - generationInputSourceIds.size,
              },
              repositories: collectedRepositories.map(
                ({ repository, evidence, nextCursorSha, rangeMode }) => ({
                  repositoryId: repository.id,
                  owner: repository.owner,
                  name: repository.name,
                  branch: repository.defaultBranch,
                  cursorSha: repository.changelogCursorSha,
                  nextCursorSha,
                  rangeMode,
                  comparison: evidence.comparison,
                  counts: evidence.counts,
                  completeness: evidence.completeness,
                  files: evidence.files.map((file) => ({
                    ...file,
                    sourceIds: file.sourceIds.map((sourceId) =>
                      namespacedSourceId(repository.id, sourceId),
                    ),
                  })),
                  generationInput: generationInput.completeness.find(
                    (entry) => entry.repositoryId === repository.id,
                  ),
                }),
              ),
            },
            updatedAt: new Date(completedProgress.updatedAt),
          })
          .where(
            and(
              eq(releases.id, generationTarget.id),
              eq(releases.productId, productId),
              eq(releases.status, "generating"),
            ),
          )
          .returning({ id: releases.id });

        if (!savedRelease) {
          throw new GenerationCancelledError();
        }

        const savedRanges = await transaction
          .insert(releaseRepositoryRanges)
          .values(
            collectedRepositories.map(
              ({ repository, evidence, nextCursorSha }) => ({
                releaseId: savedRelease.id,
                repositoryId: repository.id,
                branch: repository.defaultBranch,
                cursorSha: repository.changelogCursorSha,
                nextCursorSha,
                baseSha: evidence.comparison.baseSha,
                headSha: evidence.comparison.headSha,
              }),
            ),
          )
          .returning({
            id: releaseRepositoryRanges.id,
            repositoryId: releaseRepositoryRanges.repositoryId,
          });
        const rangeIdByRepositoryId = new Map(
          savedRanges.map((range) => [range.repositoryId, range.id]),
        );
        const repositoryIdByRangeId = new Map(
          savedRanges.map((range) => [range.id, range.repositoryId]),
        );
        const insertedSources: Array<{
          id: string;
          releaseRepositoryRangeId: string;
          kind: "pull_request" | "commit";
          externalId: string;
        }> = [];

        for (
          let offset = 0;
          offset < sourceRows.length;
          offset += SOURCE_INSERT_BATCH_SIZE
        ) {
          const insertedBatch = await transaction
            .insert(releaseSources)
            .values(
              sourceRows
                .slice(offset, offset + SOURCE_INSERT_BATCH_SIZE)
                .map((source) => ({
                    kind: source.kind,
                    externalId: source.externalId,
                    number: source.number,
                    title: source.title,
                    description: source.description,
                    url: source.url,
                    author: source.author,
                    disposition: source.disposition,
                    omissionReason: source.omissionReason,
                    context: source.context,
                    releaseId: savedRelease.id,
                    releaseRepositoryRangeId:
                      rangeIdByRepositoryId.get(source.repositoryId)!,
                  })),
            )
            .returning({
              id: releaseSources.id,
              releaseRepositoryRangeId:
                releaseSources.releaseRepositoryRangeId,
              kind: releaseSources.kind,
              externalId: releaseSources.externalId,
            });
          insertedSources.push(...insertedBatch);
        }

        const databaseSourceIdByEvidenceId = new Map(
          insertedSources.map((source) => [
            sourceIdForRow(
              repositoryIdByRangeId.get(source.releaseRepositoryRangeId)!,
              source,
            ),
            source.id,
          ]),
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
      });
    } catch (error) {
      if (error instanceof GenerationCancelledError) {
        return;
      }

      const failure = describeGenerationFailure(error, fallbackCode);
      const failedRepository = failure.repositoryId
        ? requestedRepositories.find(
            ({ repository }) => repository.id === failure.repositoryId,
          )?.repository
        : undefined;
      const failedProgress = failReleaseGenerationProgress(progress, {
        ...failure,
        technicalMessage: `generation.failed code=${failure.code}${failedRepository ? ` repo=${generationRepositoryName(failedRepository)}` : ""}${failure.technicalDetail ? ` detail=${generationLogValue(failure.technicalDetail)}` : ""}`,
      });
      const generationFailureContext =
        error instanceof ReleaseGenerationError
          ? {
              attempts: error.attemptCount,
              responseIds: error.responseIds,
              validationError:
                failure.technicalDetail ?? generationFailureDetail(error.message),
            }
          : {};

      await db
        .update(releases)
        .set({
          status: "generation_failed",
          generationContext: {
            generationProgress: failedProgress,
            ...generationFailureContext,
          },
          updatedAt: new Date(failedProgress.updatedAt),
        })
        .where(
          and(
            eq(releases.id, generationTarget.id),
            eq(releases.productId, productId),
            eq(releases.status, "generating"),
          ),
        );
    } finally {
      clearInterval(heartbeatInterval);
      await heartbeatUpdate;
    }
  });

  redirect(`/admin/releases/${generationTarget.id}`);
}
