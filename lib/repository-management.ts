import "server-only";

import {
  and,
  desc,
  eq,
  ilike,
  isNotNull,
  isNull,
  or,
  sql,
} from "drizzle-orm";
import type { Octokit } from "octokit";
import { getDb } from "@/db";
import { repositories } from "@/db/schema";
import {
  getGitHubApp,
  getGitHubInstallation,
  getInstallationRepositories,
  getRepositoryBranches,
  type GitHubRepositoryOption,
} from "@/lib/github";
import {
  getRepositoryChangeSummary,
  getRepositoryCommitSummary,
  MAX_RELEASE_GENERATION_COMMITS,
  type RepositoryRangeCommit,
} from "@/lib/github-changes";
import { getDefaultProduct } from "@/lib/products";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CANONICAL_GITHUB_SHA_PATTERN = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i;
const MAX_REPOSITORY_PART_LENGTH = 255;
const MAX_BRANCH_NAME_LENGTH = 255;
const MAX_CURSOR_REF_LENGTH = 255;
const MAX_QUERY_LENGTH = 160;
const MAX_LIST_LIMIT = 100;
const DEFAULT_LIST_LIMIT = 50;
const DEFAULT_COMMIT_LIMIT = 25;
const MAX_COMMIT_LIMIT = 100;

export type RepositoryManagementErrorCode =
  | "invalid_input"
  | "not_found"
  | "disconnected"
  | "conflict"
  | "github_unavailable"
  | "installation_not_found"
  | "repository_unavailable"
  | "repository_identity_conflict"
  | "branch_not_found"
  | "ref_not_found"
  | "ref_not_on_branch"
  | "backlog_too_large_for_pull_request_count";

export class RepositoryManagementError extends Error {
  readonly code: RepositoryManagementErrorCode;

  constructor(code: RepositoryManagementErrorCode, message: string) {
    super(message);
    this.name = "RepositoryManagementError";
    this.code = code;
  }
}

export type ManagedRepository = {
  id: string;
  productId: string;
  provider: string;
  owner: string;
  name: string;
  fullName: string;
  defaultBranch: string;
  providerRepositoryId: string | null;
  installationId: number | null;
  changelogCursorSha: string;
  changelogCursorLabel: string | null;
  disconnectedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ManagedRepositoryListResult = {
  repositories: ManagedRepository[];
  hasMore: boolean;
};

export type ManagedRepositoryBranch = {
  name: string;
  sha: string;
  isProtected: boolean;
  isTracked: boolean;
};

export type ManagedRepositoryBranchListResult = {
  repository: ManagedRepository;
  branches: ManagedRepositoryBranch[];
  total: number;
  hasMore: boolean;
};

export type ManagedRepositoryBacklog = {
  repository: ManagedRepository;
  baseSha: string;
  headSha: string;
  generationHeadSha: string;
  mergeBaseSha: string;
  status: "ahead" | "behind" | "diverged" | "identical";
  aheadBy: number;
  behindBy: number;
  commitCount: number;
  pullRequestCount: number | null;
  pullRequestCountExact: boolean;
  changedFileCount: number;
  comparisonFilesComplete: boolean;
  url: string;
  commits: RepositoryRangeCommit[];
  commitsTruncated: boolean;
};

export type ResolvedManagedRepositoryRef = {
  repository: ManagedRepository;
  requestedRef: string;
  sha: string;
  shortSha: string;
  subject: string | null;
  committedAt: string | null;
  trackedBranch: string;
  branchHeadSha: string;
  isBranchHead: boolean;
};

export type ManagedGitHubInstallation = {
  id: number;
  accountName: string;
  manageUrl: string;
  activeRepositoryCount: number;
  disconnectedRepositoryCount: number;
};

export type ManagedGitHubInstallationListResult = {
  installations: ManagedGitHubInstallation[];
  unavailableInstallationIds: number[];
};

export type ManagedGitHubRepositoryConnectionStatus =
  | "available"
  | "connected"
  | "disconnected"
  | "identity_conflict";

export type ManagedGitHubRepositoryOption = Omit<
  GitHubRepositoryOption,
  "updatedAt"
> & {
  updatedAt: string | null;
  connectionStatus: ManagedGitHubRepositoryConnectionStatus;
  managedRepository: ManagedRepository | null;
};

export type ManagedGitHubInstallationRepositoriesResult = {
  installation: {
    id: number;
    accountName: string;
    manageUrl: string;
  };
  repositories: ManagedGitHubRepositoryOption[];
  total: number;
  hasMore: boolean;
};

type RepositoryRow = typeof repositories.$inferSelect;

type ActiveGitHubRepositoryRow = RepositoryRow & {
  installationIdNumber: number;
};

function invalidInput(message: string): never {
  throw new RepositoryManagementError("invalid_input", message);
}

function validateUuid(value: unknown, label: string): string {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    invalidInput(`${label} must be a UUID.`);
  }

  return value;
}

function normalizeText(
  value: unknown,
  label: string,
  maximumLength: number,
): string {
  if (typeof value !== "string" || value.length > maximumLength) {
    invalidInput(`${label} must be at most ${maximumLength} characters.`);
  }

  return value.trim();
}

function normalizeRequiredText(
  value: unknown,
  label: string,
  maximumLength: number,
): string {
  const normalized = normalizeText(value, label, maximumLength);

  if (!normalized) {
    invalidInput(`${label} is required.`);
  }

  return normalized;
}

function normalizeBoolean(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") {
    invalidInput(`${label} must be a boolean.`);
  }

  return value;
}

function normalizePositiveInteger(value: unknown, label: string): number {
  if (!Number.isSafeInteger(value) || (value as number) <= 0) {
    invalidInput(`${label} must be a positive integer.`);
  }

  return value as number;
}

function normalizeLimit(
  value: unknown,
  label: string,
  fallback: number,
  maximum = MAX_LIST_LIMIT,
  minimum = 1,
): number {
  if (value === undefined) {
    return fallback;
  }

  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < minimum ||
    value > maximum
  ) {
    invalidInput(`${label} must be an integer from ${minimum} to ${maximum}.`);
  }

  return value;
}

function normalizeExpectedUpdatedAt(value: unknown): string {
  const expectedUpdatedAt = normalizeText(
    value,
    "expectedUpdatedAt",
    64,
  );
  const parsedTimestamp = new Date(expectedUpdatedAt);

  if (
    !expectedUpdatedAt ||
    Number.isNaN(parsedTimestamp.getTime()) ||
    parsedTimestamp.toISOString() !== expectedUpdatedAt
  ) {
    invalidInput("expectedUpdatedAt must be an ISO timestamp returned by Bump.");
  }

  return expectedUpdatedAt;
}

function normalizeExpectedExistingUpdatedAt(value: unknown): string | null {
  if (value === null) {
    return null;
  }

  return normalizeExpectedUpdatedAt(value);
}

function installationIdFromRow(value: string | null): number | null {
  const installationId = Number(value);

  return Number.isSafeInteger(installationId) && installationId > 0
    ? installationId
    : null;
}

function managedRepositoryFromRow(row: RepositoryRow): ManagedRepository {
  return {
    id: row.id,
    productId: row.productId,
    provider: row.provider,
    owner: row.owner,
    name: row.name,
    fullName: `${row.owner}/${row.name}`,
    defaultBranch: row.defaultBranch,
    providerRepositoryId: row.providerRepositoryId,
    installationId: installationIdFromRow(row.installationId),
    changelogCursorSha: row.changelogCursorSha,
    changelogCursorLabel: row.changelogCursorLabel,
    disconnectedAt: row.disconnectedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function nextUpdatedAt(previousUpdatedAt: Date): Date {
  return new Date(Math.max(Date.now(), previousUpdatedAt.getTime() + 1));
}

function updatedAtMatches(value: Date) {
  // PostgreSQL's default timestamps can contain microseconds, while JavaScript
  // Date and the public DTO carry milliseconds. Compare at the public token's
  // precision so a freshly-read row can be used as an atomic CAS token.
  return sql<boolean>`date_trunc('milliseconds', ${repositories.updatedAt}) = ${value}`;
}

function githubStatus(error: unknown): number | null {
  if (
    error &&
    typeof error === "object" &&
    "status" in error &&
    typeof error.status === "number"
  ) {
    return error.status;
  }

  return null;
}

function githubError(
  error: unknown,
  notFoundCode: Extract<
    RepositoryManagementErrorCode,
    | "installation_not_found"
    | "repository_unavailable"
    | "branch_not_found"
    | "ref_not_found"
  >,
  notFoundMessage: string,
): RepositoryManagementError {
  if (error instanceof RepositoryManagementError) {
    return error;
  }

  if (githubStatus(error) === 404) {
    return new RepositoryManagementError(notFoundCode, notFoundMessage);
  }

  return new RepositoryManagementError(
    "github_unavailable",
    "GitHub is unavailable or the GitHub App no longer has the required access.",
  );
}

function normalizeCanonicalGitHubSha(value: unknown, label: string): string {
  if (
    typeof value !== "string" ||
    !CANONICAL_GITHUB_SHA_PATTERN.test(value)
  ) {
    throw new RepositoryManagementError(
      "github_unavailable",
      `GitHub returned an invalid ${label}.`,
    );
  }

  return value.toLowerCase();
}

function cleanSubject(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const subject = value
    .split(/\r?\n/, 1)[0]
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, "")
    .trim()
    .slice(0, 160);

  return subject || null;
}

function assertCurrentVersion(
  repository: RepositoryRow,
  expectedUpdatedAt: string,
): void {
  if (repository.updatedAt.toISOString() !== expectedUpdatedAt) {
    throw new RepositoryManagementError(
      "conflict",
      "The repository changed after it was read. Fetch it again and retry.",
    );
  }
}

async function getRepositoryRow(
  repositoryId: string,
  { includeDisconnected }: { includeDisconnected: boolean },
): Promise<RepositoryRow> {
  const product = await getDefaultProduct();
  const [repository] = await getDb()
    .select()
    .from(repositories)
    .where(
      and(
        eq(repositories.id, repositoryId),
        eq(repositories.productId, product.id),
        includeDisconnected ? undefined : isNull(repositories.disconnectedAt),
      ),
    )
    .limit(1);

  if (!repository) {
    throw new RepositoryManagementError("not_found", "Repository not found.");
  }

  return repository;
}

async function getActiveGitHubRepositoryRow(
  repositoryId: string,
): Promise<ActiveGitHubRepositoryRow> {
  const product = await getDefaultProduct();
  const [repository] = await getDb()
    .select()
    .from(repositories)
    .where(
      and(
        eq(repositories.id, repositoryId),
        eq(repositories.productId, product.id),
        eq(repositories.provider, "github"),
      ),
    )
    .limit(1);

  if (!repository) {
    throw new RepositoryManagementError("not_found", "Repository not found.");
  }

  if (repository.disconnectedAt) {
    throw new RepositoryManagementError(
      "disconnected",
      "Repository is disconnected. Reconnect it before managing GitHub state.",
    );
  }

  const installationIdNumber = installationIdFromRow(
    repository.installationId,
  );

  if (installationIdNumber === null) {
    throw new RepositoryManagementError(
      "github_unavailable",
      "Repository does not have a valid GitHub App installation.",
    );
  }

  return { ...repository, installationIdNumber };
}

async function resolveRefForRepository(
  repository: ActiveGitHubRepositoryRow,
  requestedRef: string,
): Promise<Omit<ResolvedManagedRepositoryRef, "repository">> {
  let branchHeadSha: string;
  let commit: {
    sha: string;
    commit: {
      message: string;
      committer?: { date?: string | null } | null;
      author?: { date?: string | null } | null;
    };
  };
  let octokit: Octokit;

  try {
    octokit = (await getGitHubApp().getInstallationOctokit(
      repository.installationIdNumber,
    )) as Octokit;
  } catch (error) {
    throw githubError(
      error,
      "installation_not_found",
      "The GitHub App installation is no longer available.",
    );
  }

  try {
    const { data: branch } = await octokit.rest.repos.getBranch({
      owner: repository.owner,
      repo: repository.name,
      branch: repository.defaultBranch,
    });
    branchHeadSha = normalizeCanonicalGitHubSha(
      branch.commit.sha,
      "branch head SHA",
    );
  } catch (error) {
    throw githubError(
      error,
      "branch_not_found",
      `Tracked branch ${repository.defaultBranch} is not available on GitHub.`,
    );
  }

  try {
    const response = await octokit.rest.repos.getCommit({
      owner: repository.owner,
      repo: repository.name,
      ref: requestedRef,
    });
    commit = response.data;
  } catch (error) {
    throw githubError(
      error,
      "ref_not_found",
      `GitHub ref ${requestedRef} could not be resolved.`,
    );
  }

  const sha = normalizeCanonicalGitHubSha(commit.sha, "commit SHA");
  const isBranchHead = sha === branchHeadSha;

  if (!isBranchHead) {
    let isAncestor = false;

    try {
      const { data: comparison } =
        await octokit.rest.repos.compareCommitsWithBasehead({
          owner: repository.owner,
          repo: repository.name,
          basehead: `${sha}...${branchHeadSha}`,
          per_page: 1,
        });
      isAncestor = comparison.status === "ahead";
    } catch (error) {
      throw githubError(
        error,
        "ref_not_found",
        `GitHub ref ${requestedRef} could not be compared with ${repository.defaultBranch}.`,
      );
    }

    if (!isAncestor) {
      throw new RepositoryManagementError(
        "ref_not_on_branch",
        `GitHub ref ${requestedRef} is not an ancestor of ${repository.defaultBranch}.`,
      );
    }
  }

  return {
    requestedRef,
    sha,
    shortSha: sha.slice(0, 7),
    subject: cleanSubject(commit.commit.message),
    committedAt:
      commit.commit.committer?.date ?? commit.commit.author?.date ?? null,
    trackedBranch: repository.defaultBranch,
    branchHeadSha,
    isBranchHead,
  };
}

function repositorySearchCondition(query: string) {
  if (!query) {
    return undefined;
  }

  const pattern = `%${query}%`;

  return or(
    ilike(repositories.owner, pattern),
    ilike(repositories.name, pattern),
    ilike(
      sql<string>`${repositories.owner} || '/' || ${repositories.name}`,
      pattern,
    ),
  );
}

export async function listManagedRepositories({
  includeDisconnected = false,
  query = "",
  limit = DEFAULT_LIST_LIMIT,
}: {
  includeDisconnected?: boolean;
  query?: string;
  limit?: number;
} = {}): Promise<ManagedRepositoryListResult> {
  const normalizedIncludeDisconnected = normalizeBoolean(
    includeDisconnected,
    "includeDisconnected",
  );
  const normalizedQuery = normalizeText(query, "Query", MAX_QUERY_LENGTH);
  const normalizedLimit = normalizeLimit(
    limit,
    "Limit",
    DEFAULT_LIST_LIMIT,
  );
  const product = await getDefaultProduct();
  const rows = await getDb()
    .select()
    .from(repositories)
    .where(
      and(
        eq(repositories.productId, product.id),
        normalizedIncludeDisconnected
          ? undefined
          : isNull(repositories.disconnectedAt),
        repositorySearchCondition(normalizedQuery),
      ),
    )
    .orderBy(desc(repositories.updatedAt), desc(repositories.id))
    .limit(normalizedLimit + 1);

  return {
    repositories: rows
      .slice(0, normalizedLimit)
      .map(managedRepositoryFromRow),
    hasMore: rows.length > normalizedLimit,
  };
}

export async function getManagedRepository(
  id: string,
  { includeDisconnected = false }: { includeDisconnected?: boolean } = {},
): Promise<ManagedRepository> {
  const repositoryId = validateUuid(id, "Repository id");
  const normalizedIncludeDisconnected = normalizeBoolean(
    includeDisconnected,
    "includeDisconnected",
  );
  const repository = await getRepositoryRow(repositoryId, {
    includeDisconnected: normalizedIncludeDisconnected,
  });

  return managedRepositoryFromRow(repository);
}

export async function listManagedRepositoryBranches({
  id,
  query = "",
  limit = DEFAULT_LIST_LIMIT,
}: {
  id: string;
  query?: string;
  limit?: number;
}): Promise<ManagedRepositoryBranchListResult> {
  const repositoryId = validateUuid(id, "Repository id");
  const normalizedQuery = normalizeText(query, "Query", MAX_QUERY_LENGTH);
  const normalizedLimit = normalizeLimit(
    limit,
    "Limit",
    DEFAULT_LIST_LIMIT,
  );
  const repository = await getActiveGitHubRepositoryRow(repositoryId);
  let branchOptions: Awaited<ReturnType<typeof getRepositoryBranches>>;

  try {
    branchOptions = await getRepositoryBranches({
      installationId: repository.installationIdNumber,
      owner: repository.owner,
      name: repository.name,
    });
  } catch (error) {
    throw githubError(
      error,
      "repository_unavailable",
      "Repository branches are no longer available to the GitHub App installation.",
    );
  }

  const queryLowerCase = normalizedQuery.toLocaleLowerCase();
  const matchingBranches = queryLowerCase
    ? branchOptions.filter((branch) =>
        branch.name.toLocaleLowerCase().includes(queryLowerCase),
      )
    : branchOptions;

  return {
    repository: managedRepositoryFromRow(repository),
    branches: matchingBranches.slice(0, normalizedLimit).map((branch) => ({
      name: branch.name,
      sha: normalizeCanonicalGitHubSha(branch.sha, "branch SHA"),
      isProtected: branch.isProtected,
      isTracked: branch.name === repository.defaultBranch,
    })),
    total: matchingBranches.length,
    hasMore: matchingBranches.length > normalizedLimit,
  };
}

export async function getManagedRepositoryBacklog({
  id,
  commitLimit = DEFAULT_COMMIT_LIMIT,
  includePullRequestCount = false,
}: {
  id: string;
  commitLimit?: number;
  includePullRequestCount?: boolean;
}): Promise<ManagedRepositoryBacklog> {
  const repositoryId = validateUuid(id, "Repository id");
  const normalizedCommitLimit = normalizeLimit(
    commitLimit,
    "commitLimit",
    DEFAULT_COMMIT_LIMIT,
    MAX_COMMIT_LIMIT,
    0,
  );
  const normalizedIncludePullRequestCount = normalizeBoolean(
    includePullRequestCount,
    "includePullRequestCount",
  );
  const repository = await getActiveGitHubRepositoryRow(repositoryId);
  let summary: Awaited<ReturnType<typeof getRepositoryCommitSummary>>;

  try {
    summary = await getRepositoryCommitSummary({
      installationId: repository.installationIdNumber,
      owner: repository.owner,
      repo: repository.name,
      branch: repository.defaultBranch,
      baseSha: repository.changelogCursorSha,
      includeRangeCommits: normalizedCommitLimit > 0,
    });
  } catch (error) {
    throw githubError(
      error,
      "repository_unavailable",
      "Repository backlog is no longer available to the GitHub App installation.",
    );
  }

  let pullRequestCount: number | null = null;
  let changedFileCount = summary.changedFileCount;
  let comparisonFilesComplete = summary.comparisonFilesComplete;

  if (normalizedIncludePullRequestCount) {
    if (summary.commitCount > MAX_RELEASE_GENERATION_COMMITS) {
      throw new RepositoryManagementError(
        "backlog_too_large_for_pull_request_count",
        `Exact pull request counts are available for backlogs of at most ${MAX_RELEASE_GENERATION_COMMITS} commits.`,
      );
    }

    try {
      const detailedSummary = await getRepositoryChangeSummary({
        installationId: repository.installationIdNumber,
        owner: repository.owner,
        repo: repository.name,
        branch: repository.defaultBranch,
        baseSha: repository.changelogCursorSha,
      });
      pullRequestCount = detailedSummary.pullRequestCount;
      changedFileCount = detailedSummary.changedFileCount;
      comparisonFilesComplete = detailedSummary.comparisonFilesComplete;
    } catch (error) {
      throw githubError(
        error,
        "repository_unavailable",
        "GitHub could not calculate the exact pull request count for this backlog.",
      );
    }
  }

  return {
    repository: managedRepositoryFromRow(repository),
    baseSha: normalizeCanonicalGitHubSha(summary.baseSha, "base SHA"),
    headSha: normalizeCanonicalGitHubSha(summary.headSha, "head SHA"),
    generationHeadSha: normalizeCanonicalGitHubSha(
      summary.generationHeadSha,
      "generation head SHA",
    ),
    mergeBaseSha: normalizeCanonicalGitHubSha(
      summary.mergeBaseSha,
      "merge-base SHA",
    ),
    status: summary.status,
    aheadBy: summary.aheadBy,
    behindBy: summary.behindBy,
    commitCount: summary.commitCount,
    pullRequestCount,
    pullRequestCountExact: normalizedIncludePullRequestCount,
    changedFileCount,
    comparisonFilesComplete,
    url: summary.url,
    commits: summary.rangeCommits.slice(0, normalizedCommitLimit),
    commitsTruncated:
      summary.commitCount > normalizedCommitLimit ||
      summary.rangeCommits.length > normalizedCommitLimit,
  };
}

export async function resolveManagedRepositoryRef({
  id,
  ref,
}: {
  id: string;
  ref: string;
}): Promise<ResolvedManagedRepositoryRef> {
  const repositoryId = validateUuid(id, "Repository id");
  const requestedRef = normalizeRequiredText(
    ref,
    "Ref",
    MAX_CURSOR_REF_LENGTH,
  );
  const repository = await getActiveGitHubRepositoryRow(repositoryId);
  const resolved = await resolveRefForRepository(repository, requestedRef);

  return {
    repository: managedRepositoryFromRow(repository),
    ...resolved,
  };
}

export async function setManagedRepositoryBranch(input: {
  id: string;
  branch: string;
  expectedUpdatedAt: string;
}): Promise<ManagedRepository> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    invalidInput("Repository branch input is invalid.");
  }

  const repositoryId = validateUuid(input.id, "Repository id");
  const branch = normalizeRequiredText(
    input.branch,
    "Branch",
    MAX_BRANCH_NAME_LENGTH,
  );
  const expectedUpdatedAt = normalizeExpectedUpdatedAt(
    input.expectedUpdatedAt,
  );
  const repository = await getActiveGitHubRepositoryRow(repositoryId);
  assertCurrentVersion(repository, expectedUpdatedAt);
  let branchSha: string;

  try {
    const octokit = await getGitHubApp().getInstallationOctokit(
      repository.installationIdNumber,
    );
    const { data: branchResponse } = await octokit.rest.repos.getBranch({
      owner: repository.owner,
      repo: repository.name,
      branch,
    });
    branchSha = normalizeCanonicalGitHubSha(
      branchResponse.commit.sha,
      "branch head SHA",
    );
  } catch (error) {
    throw githubError(
      error,
      "branch_not_found",
      `Branch ${branch} is not available to the GitHub App installation.`,
    );
  }

  const [updatedRepository] = await getDb()
    .update(repositories)
    .set({
      defaultBranch: branch,
      changelogCursorSha: branchSha,
      changelogCursorLabel: `Switched to ${branch} at ${branchSha.slice(0, 7)}`,
      updatedAt: nextUpdatedAt(repository.updatedAt),
    })
    .where(
      and(
        eq(repositories.id, repository.id),
        eq(repositories.productId, repository.productId),
        eq(repositories.provider, "github"),
        isNull(repositories.disconnectedAt),
        updatedAtMatches(repository.updatedAt),
      ),
    )
    .returning();

  if (!updatedRepository) {
    throw new RepositoryManagementError(
      "conflict",
      "The repository changed while GitHub was being checked. Fetch it again and retry.",
    );
  }

  return managedRepositoryFromRow(updatedRepository);
}

export async function moveManagedRepositoryCursor(input: {
  id: string;
  ref: string;
  expectedUpdatedAt: string;
}): Promise<ManagedRepository> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    invalidInput("Repository cursor input is invalid.");
  }

  const repositoryId = validateUuid(input.id, "Repository id");
  const requestedRef = normalizeRequiredText(
    input.ref,
    "Ref",
    MAX_CURSOR_REF_LENGTH,
  );
  const expectedUpdatedAt = normalizeExpectedUpdatedAt(
    input.expectedUpdatedAt,
  );
  const repository = await getActiveGitHubRepositoryRow(repositoryId);
  assertCurrentVersion(repository, expectedUpdatedAt);
  const resolved = await resolveRefForRepository(repository, requestedRef);
  const labelSuffix = resolved.subject
    ? ` · ${resolved.subject.slice(0, 120)}`
    : "";
  const [updatedRepository] = await getDb()
    .update(repositories)
    .set({
      changelogCursorSha: resolved.sha,
      changelogCursorLabel: `Moved manually to ${resolved.shortSha}${labelSuffix}`,
      updatedAt: nextUpdatedAt(repository.updatedAt),
    })
    .where(
      and(
        eq(repositories.id, repository.id),
        eq(repositories.productId, repository.productId),
        eq(repositories.provider, "github"),
        isNull(repositories.disconnectedAt),
        updatedAtMatches(repository.updatedAt),
      ),
    )
    .returning();

  if (!updatedRepository) {
    throw new RepositoryManagementError(
      "conflict",
      "The repository changed while GitHub was being checked. Fetch it again and retry.",
    );
  }

  return managedRepositoryFromRow(updatedRepository);
}

export async function disconnectManagedRepository(input: {
  id: string;
  expectedUpdatedAt: string;
}): Promise<ManagedRepository> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    invalidInput("Repository disconnect input is invalid.");
  }

  const repositoryId = validateUuid(input.id, "Repository id");
  const expectedUpdatedAt = normalizeExpectedUpdatedAt(
    input.expectedUpdatedAt,
  );
  const repository = await getActiveGitHubRepositoryRow(repositoryId);
  assertCurrentVersion(repository, expectedUpdatedAt);
  const disconnectedAt = nextUpdatedAt(repository.updatedAt);
  const [updatedRepository] = await getDb()
    .update(repositories)
    .set({ disconnectedAt, updatedAt: disconnectedAt })
    .where(
      and(
        eq(repositories.id, repository.id),
        eq(repositories.productId, repository.productId),
        eq(repositories.provider, "github"),
        isNull(repositories.disconnectedAt),
        updatedAtMatches(repository.updatedAt),
      ),
    )
    .returning();

  if (!updatedRepository) {
    throw new RepositoryManagementError(
      "conflict",
      "The repository changed before it could be disconnected. Fetch it again and retry.",
    );
  }

  return managedRepositoryFromRow(updatedRepository);
}

export async function listManagedGitHubInstallations({
  includeDisconnected = true,
}: {
  includeDisconnected?: boolean;
} = {}): Promise<ManagedGitHubInstallationListResult> {
  const normalizedIncludeDisconnected = normalizeBoolean(
    includeDisconnected,
    "includeDisconnected",
  );
  const product = await getDefaultProduct();
  const rows = await getDb()
    .select({
      installationId: repositories.installationId,
      disconnectedAt: repositories.disconnectedAt,
    })
    .from(repositories)
    .where(
      and(
        eq(repositories.productId, product.id),
        eq(repositories.provider, "github"),
        isNotNull(repositories.installationId),
        normalizedIncludeDisconnected
          ? undefined
          : isNull(repositories.disconnectedAt),
      ),
    );
  const countsByInstallation = new Map<
    number,
    { active: number; disconnected: number }
  >();

  for (const row of rows) {
    const installationId = installationIdFromRow(row.installationId);

    if (installationId === null) {
      continue;
    }

    const counts = countsByInstallation.get(installationId) ?? {
      active: 0,
      disconnected: 0,
    };

    if (row.disconnectedAt) {
      counts.disconnected += 1;
    } else {
      counts.active += 1;
    }

    countsByInstallation.set(installationId, counts);
  }

  const installationIds = [...countsByInstallation.keys()].sort(
    (left, right) => left - right,
  );
  const results = await Promise.allSettled(
    installationIds.map(getGitHubInstallation),
  );
  const installations: ManagedGitHubInstallation[] = [];
  const unavailableInstallationIds: number[] = [];

  for (const [index, result] of results.entries()) {
    const installationId = installationIds[index];

    if (result.status === "rejected") {
      unavailableInstallationIds.push(installationId);
      continue;
    }

    const counts = countsByInstallation.get(installationId)!;
    installations.push({
      id: result.value.id,
      accountName: result.value.accountName,
      manageUrl: result.value.manageUrl,
      activeRepositoryCount: counts.active,
      disconnectedRepositoryCount: counts.disconnected,
    });
  }

  installations.sort((left, right) =>
    left.accountName.localeCompare(right.accountName, undefined, {
      sensitivity: "base",
    }),
  );

  return { installations, unavailableInstallationIds };
}

function connectedRepositoryForOption(
  option: GitHubRepositoryOption,
  byProviderId: Map<string, RepositoryRow>,
  byFullName: Map<string, RepositoryRow>,
): {
  status: ManagedGitHubRepositoryConnectionStatus;
  repository: RepositoryRow | null;
} {
  const providerMatch = byProviderId.get(String(option.id));
  const fullNameMatch = byFullName.get(
    `${option.owner}/${option.name}`.toLocaleLowerCase(),
  );

  if (
    providerMatch &&
    fullNameMatch &&
    providerMatch.id !== fullNameMatch.id
  ) {
    return { status: "identity_conflict", repository: null };
  }

  const repository = providerMatch ?? fullNameMatch ?? null;

  if (!repository) {
    return { status: "available", repository: null };
  }

  return {
    status: repository.disconnectedAt ? "disconnected" : "connected",
    repository,
  };
}

export async function listManagedGitHubInstallationRepositories({
  installationId,
  query = "",
  limit = DEFAULT_LIST_LIMIT,
}: {
  installationId: number;
  query?: string;
  limit?: number;
}): Promise<ManagedGitHubInstallationRepositoriesResult> {
  const normalizedInstallationId = normalizePositiveInteger(
    installationId,
    "installationId",
  );
  const normalizedQuery = normalizeText(query, "Query", MAX_QUERY_LENGTH);
  const normalizedLimit = normalizeLimit(
    limit,
    "Limit",
    DEFAULT_LIST_LIMIT,
  );
  let installationData: Awaited<
    ReturnType<typeof getInstallationRepositories>
  >;

  try {
    installationData = await getInstallationRepositories(
      normalizedInstallationId,
    );
  } catch (error) {
    throw githubError(
      error,
      "installation_not_found",
      "The GitHub App installation is no longer available.",
    );
  }

  const product = await getDefaultProduct();
  const trackedRepositories = await getDb()
    .select()
    .from(repositories)
    .where(
      and(
        eq(repositories.productId, product.id),
        eq(repositories.provider, "github"),
      ),
    );
  const byProviderId = new Map<string, RepositoryRow>();
  const byFullName = new Map<string, RepositoryRow>();

  for (const repository of trackedRepositories) {
    if (repository.providerRepositoryId) {
      byProviderId.set(repository.providerRepositoryId, repository);
    }

    byFullName.set(
      `${repository.owner}/${repository.name}`.toLocaleLowerCase(),
      repository,
    );
  }

  const queryLowerCase = normalizedQuery.toLocaleLowerCase();
  const matchingRepositories = queryLowerCase
    ? installationData.repositories.filter((repository) =>
        repository.fullName.toLocaleLowerCase().includes(queryLowerCase),
      )
    : installationData.repositories;
  const options = matchingRepositories
    .slice(0, normalizedLimit)
    .map((repository): ManagedGitHubRepositoryOption => {
      const connection = connectedRepositoryForOption(
        repository,
        byProviderId,
        byFullName,
      );

      return {
        id: repository.id,
        owner: repository.owner,
        name: repository.name,
        fullName: repository.fullName,
        defaultBranch: repository.defaultBranch,
        isPrivate: repository.isPrivate,
        htmlUrl: repository.htmlUrl,
        updatedAt: repository.updatedAt,
        connectionStatus: connection.status,
        managedRepository: connection.repository
          ? managedRepositoryFromRow(connection.repository)
          : null,
      };
    });

  return {
    installation: {
      id: installationData.installation.id,
      accountName: installationData.installation.accountName,
      manageUrl: installationData.installation.manageUrl,
    },
    repositories: options,
    total: matchingRepositories.length,
    hasMore: matchingRepositories.length > normalizedLimit,
  };
}

function isUniqueViolation(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "23505",
  );
}

function normalizeGitHubRepositoryOption(
  repository: GitHubRepositoryOption,
): GitHubRepositoryOption {
  if (!Number.isSafeInteger(repository.id) || repository.id <= 0) {
    throw new RepositoryManagementError(
      "github_unavailable",
      "GitHub returned an invalid repository id.",
    );
  }

  const githubText = (value: unknown, label: string, maximumLength: number) => {
    if (typeof value !== "string") {
      throw new RepositoryManagementError(
        "github_unavailable",
        `GitHub returned an invalid ${label}.`,
      );
    }

    const normalized = value.trim();

    if (!normalized || value.length > maximumLength) {
      throw new RepositoryManagementError(
        "github_unavailable",
        `GitHub returned an invalid ${label}.`,
      );
    }

    return normalized;
  };
  const owner = githubText(
    repository.owner,
    "repository owner",
    MAX_REPOSITORY_PART_LENGTH,
  );
  const name = githubText(
    repository.name,
    "repository name",
    MAX_REPOSITORY_PART_LENGTH,
  );
  const defaultBranch = githubText(
    repository.defaultBranch,
    "default branch",
    MAX_BRANCH_NAME_LENGTH,
  );

  return {
    ...repository,
    owner,
    name,
    fullName: `${owner}/${name}`,
    defaultBranch,
  };
}

export async function connectManagedGitHubRepository(input: {
  installationId: number;
  repositoryId: number;
  /** null asserts a new connection; an ISO timestamp asserts an existing row. */
  expectedUpdatedAt: string | null;
}): Promise<ManagedRepository> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    invalidInput("GitHub repository connection input is invalid.");
  }

  const installationId = normalizePositiveInteger(
    input.installationId,
    "installationId",
  );
  const repositoryId = normalizePositiveInteger(
    input.repositoryId,
    "repositoryId",
  );
  const expectedUpdatedAt = normalizeExpectedExistingUpdatedAt(
    input.expectedUpdatedAt,
  );
  let installationData: Awaited<
    ReturnType<typeof getInstallationRepositories>
  >;

  try {
    installationData = await getInstallationRepositories(installationId);
  } catch (error) {
    throw githubError(
      error,
      "installation_not_found",
      "The GitHub App installation is no longer available.",
    );
  }

  const repositoryOption = installationData.repositories.find(
    (candidate) => candidate.id === repositoryId,
  );

  if (!repositoryOption) {
    throw new RepositoryManagementError(
      "repository_unavailable",
      "That repository is not accessible to this GitHub App installation.",
    );
  }

  const githubRepository = normalizeGitHubRepositoryOption(repositoryOption);
  let branchSha: string;

  try {
    const { data: branch } = await installationData.octokit.rest.repos.getBranch(
      {
        owner: githubRepository.owner,
        repo: githubRepository.name,
        branch: githubRepository.defaultBranch,
      },
    );
    branchSha = normalizeCanonicalGitHubSha(
      branch.commit.sha,
      "default branch head SHA",
    );
  } catch (error) {
    throw githubError(
      error,
      "branch_not_found",
      "The repository default branch is unavailable or has no commits.",
    );
  }

  const product = await getDefaultProduct();
  const providerRepositoryId = String(githubRepository.id);
  const installationIdValue = String(installationId);

  try {
    return await getDb().transaction(async (transaction) => {
      const identityCondition = and(
        eq(repositories.provider, "github"),
        or(
          eq(repositories.providerRepositoryId, providerRepositoryId),
          and(
            sql<boolean>`lower(${repositories.owner}) = lower(${githubRepository.owner})`,
            sql<boolean>`lower(${repositories.name}) = lower(${githubRepository.name})`,
          ),
        ),
      );
      let matchingRepositories = await transaction
        .select()
        .from(repositories)
        .where(identityCondition)
        .for("update");

      if (matchingRepositories.length > 1) {
        throw new RepositoryManagementError(
          "repository_identity_conflict",
          "The GitHub repository id and owner/name resolve to different Bump repositories.",
        );
      }

      let existingRepository = matchingRepositories[0];

      if (existingRepository && existingRepository.productId !== product.id) {
        throw new RepositoryManagementError(
          "repository_identity_conflict",
          "This GitHub repository is already assigned to another Bump product.",
        );
      }

      if (!existingRepository) {
        if (expectedUpdatedAt !== null) {
          throw new RepositoryManagementError(
            "conflict",
            "The repository connection no longer exists. List installation repositories and retry.",
          );
        }

        const [insertedRepository] = await transaction
          .insert(repositories)
          .values({
            productId: product.id,
            provider: "github",
            owner: githubRepository.owner,
            name: githubRepository.name,
            defaultBranch: githubRepository.defaultBranch,
            providerRepositoryId,
            installationId: installationIdValue,
            changelogCursorSha: branchSha,
            changelogCursorLabel: `Connected at ${branchSha.slice(0, 7)}`,
          })
          .onConflictDoNothing()
          .returning();

        if (insertedRepository) {
          return managedRepositoryFromRow(insertedRepository);
        }

        matchingRepositories = await transaction
          .select()
          .from(repositories)
          .where(identityCondition)
          .for("update");
        existingRepository = matchingRepositories[0];

        if (!existingRepository || matchingRepositories.length > 1) {
          throw new RepositoryManagementError(
            "repository_identity_conflict",
            "The GitHub repository identity conflicts with another Bump repository.",
          );
        }

        throw new RepositoryManagementError(
          "conflict",
          "The repository was connected concurrently. List installation repositories and retry.",
        );
      }

      if (
        expectedUpdatedAt === null ||
        existingRepository.updatedAt.toISOString() !== expectedUpdatedAt
      ) {
        throw new RepositoryManagementError(
          "conflict",
          "The repository connection changed after it was read. List installation repositories and retry.",
        );
      }

      const wasDisconnected = existingRepository.disconnectedAt !== null;
      const [updatedRepository] = await transaction
        .update(repositories)
        .set({
          owner: githubRepository.owner,
          name: githubRepository.name,
          providerRepositoryId,
          installationId: installationIdValue,
          disconnectedAt: null,
          ...(wasDisconnected
            ? {
                defaultBranch: githubRepository.defaultBranch,
                changelogCursorSha: branchSha,
                changelogCursorLabel: `Reconnected at ${branchSha.slice(0, 7)}`,
              }
            : {}),
          updatedAt: nextUpdatedAt(existingRepository.updatedAt),
        })
        .where(
          and(
            eq(repositories.id, existingRepository.id),
            eq(repositories.productId, product.id),
            eq(repositories.provider, "github"),
            updatedAtMatches(existingRepository.updatedAt),
          ),
        )
        .returning();

      if (!updatedRepository) {
        throw new RepositoryManagementError(
          "conflict",
          "The repository connection changed while GitHub was being checked. List installation repositories and retry.",
        );
      }

      return managedRepositoryFromRow(updatedRepository);
    });
  } catch (error) {
    if (error instanceof RepositoryManagementError) {
      throw error;
    }

    if (isUniqueViolation(error)) {
      throw new RepositoryManagementError(
        "repository_identity_conflict",
        "The GitHub repository identity conflicts with another Bump repository.",
      );
    }

    throw error;
  }
}
