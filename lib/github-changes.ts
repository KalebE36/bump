import "server-only";

import type { Octokit } from "octokit";

import { getGitHubApp } from "@/lib/github";

type InstallationOctokit = Octokit;
type CompareResponse = Awaited<
  ReturnType<
    InstallationOctokit["rest"]["repos"]["compareCommitsWithBasehead"]
  >
>;
type GitHubComparisonCommit = CompareResponse["data"]["commits"][number];
type ListCommitsResponse = Awaited<
  ReturnType<InstallationOctokit["rest"]["repos"]["listCommits"]>
>;
type GitHubRepositoryCommit = ListCommitsResponse["data"][number];
type GitHubRangeCommit = GitHubComparisonCommit | GitHubRepositoryCommit;
type AssociatedPullRequestResponse = Awaited<
  ReturnType<
    InstallationOctokit["rest"]["repos"]["listPullRequestsAssociatedWithCommit"]
  >
>;
type AssociatedPullRequest = AssociatedPullRequestResponse["data"][number];
type MergedPullRequest = AssociatedPullRequest & { merged_at: string };
type PullRequestFilesResponse = Awaited<
  ReturnType<InstallationOctokit["rest"]["pulls"]["listFiles"]>
>;
type PullRequestFile = PullRequestFilesResponse["data"][number];

export type GitHubComparisonStatus =
  | "ahead"
  | "behind"
  | "diverged"
  | "identical";

export type GitHubChangeCollectionLimits = {
  associationConcurrency: number;
  pullRequestConcurrency: number;
  maxDetailedPullRequests: number;
  maxFilesPerPullRequest: number;
  maxPullRequestBodyChars: number;
  maxCommitMessageChars: number;
  maxPatchCharsPerFile: number;
  maxTotalPatchChars: number;
};

export type GitHubChangeFileEvidence = {
  path: string;
  previousPath: string | null;
  status: string;
  additions: number;
  deletions: number;
  changes: number;
  blobUrl: string | null;
  patch: string | null;
  patchTruncated: boolean;
  sourceIds: string[];
};

export type GitHubCommitEvidence = {
  sourceId: string;
  sha: string;
  shortSha: string;
  title: string;
  description: string | null;
  message: string;
  messageTruncated: boolean;
  url: string;
  author: string | null;
  committedAt: string | null;
  pullRequestSourceIds: string[];
};

export type GitHubPullRequestEvidence = {
  sourceId: string;
  number: number;
  title: string;
  description: string | null;
  descriptionTruncated: boolean;
  url: string;
  author: string | null;
  mergedAt: string;
  createdAt: string;
  updatedAt: string;
  baseRef: string;
  headRef: string;
  labels: string[];
  isDraft: boolean;
  additions: number | null;
  deletions: number | null;
  changedFileCount: number | null;
  commitCount: number | null;
  commitShas: string[];
  changedFilePaths: string[];
  detailsFetched: boolean;
  changedFilesTruncated: boolean;
};

export type GitHubReleaseEvidence = {
  repository: {
    installationId: number;
    owner: string;
    name: string;
    branch: string;
  };
  comparison: {
    baseSha: string;
    headSha: string;
    mergeBaseSha: string;
    status: GitHubComparisonStatus;
    aheadBy: number;
    behindBy: number;
    totalCommits: number;
    url: string;
  };
  counts: {
    commits: number;
    pullRequests: number;
    changedFiles: number;
    additions: number;
    deletions: number;
  };
  commits: GitHubCommitEvidence[];
  pullRequests: GitHubPullRequestEvidence[];
  files: GitHubChangeFileEvidence[];
  completeness: {
    commits: true;
    pullRequests: true;
    comparisonFiles: boolean;
    pullRequestDetails: boolean;
    pullRequestFiles: boolean;
    patches: boolean;
  };
};

export type RepositoryChangeSummary = {
  repository: {
    installationId: number;
    owner: string;
    name: string;
    branch: string;
  };
  baseSha: string;
  headSha: string;
  generationHeadSha: string;
  mergeBaseSha: string;
  status: GitHubComparisonStatus;
  aheadBy: number;
  behindBy: number;
  commitCount: number;
  pullRequestCount: number;
  changedFileCount: number;
  comparisonFilesComplete: boolean;
  url: string;
};

export type RepositoryCommitSummary = Omit<
  RepositoryChangeSummary,
  "pullRequestCount"
> & {
  /** Exact PR association is intentionally deferred to a selected repository. */
  pullRequestCount: null;
  rangeCommits: RepositoryRangeCommit[];
};

export type RepositoryRangeCommit = {
  sha: string;
  shortSha: string;
  subject: string;
  committedAt: string | null;
};

export type ReleaseGenerationSourceEvidence = {
  sourceId: string;
  kind: "pull_request" | "commit";
  title: string;
  description: string | null;
  url: string;
  author: string | null;
  occurredAt: string | null;
  labels: string[];
  commitShas: string[];
};

export type ReleaseGenerationFileEvidence = {
  path: string;
  previousPath: string | null;
  status: string;
  additions: number;
  deletions: number;
  patch: string | null;
  sourceIds: string[];
};

export type ReleaseGenerationEvidence = {
  repository: {
    owner: string;
    name: string;
    branch: string;
  };
  baseSha: string;
  headSha: string;
  sources: ReleaseGenerationSourceEvidence[];
  files: ReleaseGenerationFileEvidence[];
  omittedSourceCount: number;
  omittedFileCount: number;
};

const DEFAULT_LIMITS: GitHubChangeCollectionLimits = {
  associationConcurrency: 8,
  pullRequestConcurrency: 4,
  maxDetailedPullRequests: 250,
  maxFilesPerPullRequest: 500,
  maxPullRequestBodyChars: 8_000,
  maxCommitMessageChars: 4_000,
  maxPatchCharsPerFile: 12_000,
  maxTotalPatchChars: 120_000,
};

const COMPARE_PAGE_SIZE = 100;
const GITHUB_COMPARISON_FILE_LIMIT = 300;
const GITHUB_PULL_REQUEST_FILE_LIMIT = 3_000;
export const MAX_RELEASE_GENERATION_COMMITS = 250;
const MAX_HISTORICAL_RANGE_COMMITS = MAX_RELEASE_GENERATION_COMMITS + 1;

export class GitHubChangeRangeTooLargeError extends Error {
  readonly commitCount: number;

  constructor(commitCount: number) {
    super(
      `This range has ${commitCount} commits; the supported maximum is ${MAX_RELEASE_GENERATION_COMMITS}`,
    );
    this.name = "GitHubChangeRangeTooLargeError";
    this.commitCount = commitCount;
  }
}

async function getInstallationOctokit(installationId: number) {
  return (await getGitHubApp().getInstallationOctokit(
    installationId,
  )) as InstallationOctokit;
}

function assertInstallationId(installationId: number) {
  if (!Number.isSafeInteger(installationId) || installationId <= 0) {
    throw new TypeError("installationId must be a positive integer");
  }
}

function assertRepositoryPart(value: string, name: "owner" | "repo") {
  if (!value.trim() || value.length > 255) {
    throw new TypeError(`${name} must be a non-empty repository identifier`);
  }
}

function assertBranch(branch: string) {
  if (!branch.trim() || branch.length > 255) {
    throw new TypeError("branch must be a non-empty GitHub branch name");
  }
}

function assertSha(sha: string, name: "baseSha" | "headSha") {
  if (!/^[0-9a-f]{7,64}$/i.test(sha)) {
    throw new TypeError(`${name} must be a 7-64 character hexadecimal Git SHA`);
  }
}

function normalizeLimit(
  value: number | undefined,
  fallback: number,
  {
    minimum = 0,
    maximum = Number.MAX_SAFE_INTEGER,
  }: { minimum?: number; maximum?: number } = {},
) {
  if (value === undefined) {
    return fallback;
  }

  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new TypeError(
      `GitHub collection limit must be an integer from ${minimum} to ${maximum}`,
    );
  }

  return value;
}

function resolveLimits(
  limits: Partial<GitHubChangeCollectionLimits> | undefined,
): GitHubChangeCollectionLimits {
  return {
    associationConcurrency: normalizeLimit(
      limits?.associationConcurrency,
      DEFAULT_LIMITS.associationConcurrency,
      { minimum: 1, maximum: 16 },
    ),
    pullRequestConcurrency: normalizeLimit(
      limits?.pullRequestConcurrency,
      DEFAULT_LIMITS.pullRequestConcurrency,
      { minimum: 1, maximum: 12 },
    ),
    maxDetailedPullRequests: normalizeLimit(
      limits?.maxDetailedPullRequests,
      DEFAULT_LIMITS.maxDetailedPullRequests,
      { maximum: 1_000 },
    ),
    maxFilesPerPullRequest: normalizeLimit(
      limits?.maxFilesPerPullRequest,
      DEFAULT_LIMITS.maxFilesPerPullRequest,
      { maximum: GITHUB_PULL_REQUEST_FILE_LIMIT },
    ),
    maxPullRequestBodyChars: normalizeLimit(
      limits?.maxPullRequestBodyChars,
      DEFAULT_LIMITS.maxPullRequestBodyChars,
      { maximum: 100_000 },
    ),
    maxCommitMessageChars: normalizeLimit(
      limits?.maxCommitMessageChars,
      DEFAULT_LIMITS.maxCommitMessageChars,
      { maximum: 100_000 },
    ),
    maxPatchCharsPerFile: normalizeLimit(
      limits?.maxPatchCharsPerFile,
      DEFAULT_LIMITS.maxPatchCharsPerFile,
      { maximum: 1_000_000 },
    ),
    maxTotalPatchChars: normalizeLimit(
      limits?.maxTotalPatchChars,
      DEFAULT_LIMITS.maxTotalPatchChars,
      { maximum: 5_000_000 },
    ),
  };
}

function cleanText(value: string) {
  const result: string[] = [];

  for (const character of value.replaceAll("\r\n", "\n")) {
    const codePoint = character.codePointAt(0) ?? 0;
    const isAllowedWhitespace =
      codePoint === 9 || codePoint === 10 || codePoint === 13;
    const isControlCharacter =
      (codePoint < 32 && !isAllowedWhitespace) ||
      (codePoint >= 127 && codePoint <= 159);

    if (!isControlCharacter) {
      result.push(character);
    }
  }

  return result.join("").trim();
}

function toRepositoryRangeCommit(
  commit: GitHubRangeCommit,
): RepositoryRangeCommit {
  const message = cleanText(commit.commit.message);
  const subject = message.split("\n", 1)[0].slice(0, 160);

  return {
    sha: commit.sha,
    shortSha: commit.sha.slice(0, 7),
    subject: subject || commit.sha.slice(0, 7),
    committedAt:
      commit.commit.committer?.date ?? commit.commit.author?.date ?? null,
  };
}

function boundedText(value: string | null | undefined, maximumChars: number) {
  if (!value) {
    return { value: null, truncated: false };
  }

  const cleaned = cleanText(value);

  if (!cleaned) {
    return { value: null, truncated: false };
  }

  return {
    value: cleaned.slice(0, maximumChars) || null,
    truncated: cleaned.length > maximumChars,
  };
}

async function mapWithConcurrency<T, Result>(
  values: readonly T[],
  concurrency: number,
  mapper: (value: T, index: number) => Promise<Result>,
) {
  const results = new Array<Result>(values.length);
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < values.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await mapper(values[index], index);
    }
  }

  await Promise.all(
    Array.from(
      { length: Math.min(concurrency, values.length) },
      async () => worker(),
    ),
  );

  return results;
}

function pullRequestSourceId(number: number) {
  return `pull_request:${number}`;
}

function commitSourceId(sha: string) {
  return `commit:${sha}`;
}

function isMergedPullRequestForRepository(
  pullRequest: AssociatedPullRequest,
  repositoryFullName: string,
): pullRequest is MergedPullRequest {
  return (
    pullRequest.merged_at !== null &&
    pullRequest.base.repo?.full_name.toLowerCase() ===
      repositoryFullName.toLowerCase()
  );
}

type PullRequestAssociation = {
  pullRequest: MergedPullRequest;
  commitShas: Set<string>;
};

type ComparisonCore = {
  response: CompareResponse["data"];
  commits: GitHubComparisonCommit[];
  pullRequests: Map<number, PullRequestAssociation>;
};

async function collectComparisonPages({
  octokit,
  owner,
  repo,
  baseSha,
  headSha,
  maximumCommits,
}: {
  octokit: InstallationOctokit;
  owner: string;
  repo: string;
  baseSha: string;
  headSha: string;
  maximumCommits?: number;
}) {
  const request = {
    owner,
    repo,
    basehead: `${baseSha}...${headSha}`,
    per_page: COMPARE_PAGE_SIZE,
  } as const;
  const firstPage = await octokit.rest.repos.compareCommitsWithBasehead({
    ...request,
    page: 1,
  });

  if (
    maximumCommits !== undefined &&
    firstPage.data.total_commits > maximumCommits
  ) {
    throw new GitHubChangeRangeTooLargeError(firstPage.data.total_commits);
  }

  const pageCount = Math.ceil(
    firstPage.data.total_commits / COMPARE_PAGE_SIZE,
  );
  const remainingPages = await mapWithConcurrency(
    Array.from({ length: Math.max(0, pageCount - 1) }, (_, index) => index + 2),
    4,
    async (page) =>
      octokit.rest.repos.compareCommitsWithBasehead({ ...request, page }),
  );
  const commitsBySha = new Map<string, GitHubComparisonCommit>();

  for (const commit of [
    ...firstPage.data.commits,
    ...remainingPages.flatMap((page) => page.data.commits),
  ]) {
    commitsBySha.set(commit.sha, commit);
  }

  const commits = [...commitsBySha.values()];

  if (commits.length !== firstPage.data.total_commits) {
    throw new Error(
      `GitHub returned ${commits.length} of ${firstPage.data.total_commits} commits for ${owner}/${repo}; refusing to report incomplete release counts`,
    );
  }

  return { response: firstPage.data, commits };
}

async function collectComparisonSummary({
  octokit,
  owner,
  repo,
  baseSha,
  headSha,
  includeRangeCommits,
}: {
  octokit: InstallationOctokit;
  owner: string;
  repo: string;
  baseSha: string;
  headSha: string;
  includeRangeCommits: boolean;
}): Promise<{
  response: CompareResponse["data"];
  commitCount: number;
  generationHeadSha: string;
  commits: GitHubRangeCommit[];
}> {
  const request = {
    owner,
    repo,
    basehead: `${baseSha}...${headSha}`,
    per_page: COMPARE_PAGE_SIZE,
  } as const;
  const firstPage = await octokit.rest.repos.compareCommitsWithBasehead({
    ...request,
    page: 1,
  });

  if (!includeRangeCommits) {
    let generationHeadSha = headSha;

    if (firstPage.data.total_commits > MAX_RELEASE_GENERATION_COMMITS) {
      const checkpointPageNumber = Math.ceil(
        MAX_RELEASE_GENERATION_COMMITS / COMPARE_PAGE_SIZE,
      );
      const checkpointPage =
        checkpointPageNumber === 1
          ? firstPage
          : await octokit.rest.repos.compareCommitsWithBasehead({
              ...request,
              page: checkpointPageNumber,
            });
      const checkpointIndex =
        (MAX_RELEASE_GENERATION_COMMITS - 1) % COMPARE_PAGE_SIZE;
      const checkpointCommit = checkpointPage.data.commits[checkpointIndex];

      if (!checkpointCommit) {
        throw new Error(
          `GitHub did not return commit ${MAX_RELEASE_GENERATION_COMMITS} for ${owner}/${repo}`,
        );
      }

      generationHeadSha = checkpointCommit.sha;
    }

    return {
      response: firstPage.data,
      commitCount: firstPage.data.total_commits,
      generationHeadSha,
      commits: [] as GitHubComparisonCommit[],
    };
  }

  if (firstPage.data.status === "identical") {
    const recentCommits = await collectHistoricalRangeCommits({
      octokit,
      owner,
      repo,
      headSha,
    });

    return {
      response: firstPage.data,
      commitCount: firstPage.data.total_commits,
      generationHeadSha: headSha,
      commits: recentCommits,
    };
  }

  if (firstPage.data.status !== "ahead") {
    return {
      response: firstPage.data,
      commitCount: firstPage.data.total_commits,
      generationHeadSha: headSha,
      commits: [],
    };
  }

  const selectableCommitCount = Math.min(
    firstPage.data.total_commits,
    MAX_RELEASE_GENERATION_COMMITS,
  );
  const selectablePageCount = Math.ceil(
    selectableCommitCount / COMPARE_PAGE_SIZE,
  );
  const remainingPages = await mapWithConcurrency(
    Array.from(
      { length: Math.max(0, selectablePageCount - 1) },
      (_, index) => index + 2,
    ),
    3,
    async (page) =>
      octokit.rest.repos.compareCommitsWithBasehead({ ...request, page }),
  );
  const commits = [
    ...firstPage.data.commits,
    ...remainingPages.flatMap((page) => page.data.commits),
  ].slice(0, selectableCommitCount);

  if (commits.length !== selectableCommitCount) {
    throw new Error(
      `GitHub returned ${commits.length} of ${selectableCommitCount} selectable commits for ${owner}/${repo}`,
    );
  }

  const generationHeadSha =
    firstPage.data.total_commits > MAX_RELEASE_GENERATION_COMMITS
      ? commits.at(-1)!.sha
      : headSha;

  return {
    response: firstPage.data,
    commitCount: firstPage.data.total_commits,
    generationHeadSha,
    commits,
  };
}

async function collectHistoricalRangeCommits({
  octokit,
  owner,
  repo,
  headSha,
}: {
  octokit: InstallationOctokit;
  owner: string;
  repo: string;
  headSha: string;
}) {
  const pageCount = Math.ceil(
    MAX_HISTORICAL_RANGE_COMMITS / COMPARE_PAGE_SIZE,
  );
  const firstPage = await octokit.rest.repos.listCommits({
    owner,
    repo,
    sha: headSha,
    per_page: COMPARE_PAGE_SIZE,
    page: 1,
  });

  if (firstPage.data.length < COMPARE_PAGE_SIZE) {
    return [...firstPage.data].reverse();
  }

  const remainingPages = await mapWithConcurrency(
    Array.from({ length: pageCount - 1 }, (_, index) => index + 2),
    pageCount - 1,
    async (page) =>
      octokit.rest.repos.listCommits({
        owner,
        repo,
        sha: headSha,
        per_page: COMPARE_PAGE_SIZE,
        page,
      }),
  );

  return [firstPage.data, ...remainingPages.map((page) => page.data)]
    .flat()
    .slice(0, MAX_HISTORICAL_RANGE_COMMITS)
    .reverse();
}

async function collectPullRequestAssociations({
  octokit,
  owner,
  repo,
  commits,
  concurrency,
}: {
  octokit: InstallationOctokit;
  owner: string;
  repo: string;
  commits: GitHubComparisonCommit[];
  concurrency: number;
}) {
  const repositoryFullName = `${owner}/${repo}`;
  const associations = await mapWithConcurrency(
    commits,
    concurrency,
    async (commit) => ({
      sha: commit.sha,
      pullRequests: await octokit.paginate(
        octokit.rest.repos.listPullRequestsAssociatedWithCommit,
        {
          owner,
          repo,
          commit_sha: commit.sha,
          per_page: 100,
        },
      ),
    }),
  );
  const pullRequests = new Map<number, PullRequestAssociation>();

  for (const association of associations) {
    for (const pullRequest of association.pullRequests) {
      if (!isMergedPullRequestForRepository(pullRequest, repositoryFullName)) {
        continue;
      }

      const existing = pullRequests.get(pullRequest.number);

      if (existing) {
        existing.commitShas.add(association.sha);
      } else {
        pullRequests.set(pullRequest.number, {
          pullRequest,
          commitShas: new Set([association.sha]),
        });
      }
    }
  }

  return pullRequests;
}

async function collectComparisonCore({
  octokit,
  owner,
  repo,
  baseSha,
  headSha,
  associationConcurrency,
}: {
  octokit: InstallationOctokit;
  owner: string;
  repo: string;
  baseSha: string;
  headSha: string;
  associationConcurrency: number;
}): Promise<ComparisonCore> {
  const comparison = await collectComparisonPages({
    octokit,
    owner,
    repo,
    baseSha,
    headSha,
    maximumCommits: MAX_RELEASE_GENERATION_COMMITS,
  });

  if (comparison.commits.length > MAX_RELEASE_GENERATION_COMMITS) {
    throw new GitHubChangeRangeTooLargeError(comparison.commits.length);
  }

  const pullRequests = await collectPullRequestAssociations({
    octokit,
    owner,
    repo,
    commits: comparison.commits,
    concurrency: associationConcurrency,
  });

  return { ...comparison, pullRequests };
}

function validateRepositoryInput({
  installationId,
  owner,
  repo,
  branch,
  baseSha,
  headSha,
}: {
  installationId: number;
  owner: string;
  repo: string;
  branch: string;
  baseSha: string;
  headSha?: string;
}) {
  assertInstallationId(installationId);
  assertRepositoryPart(owner, "owner");
  assertRepositoryPart(repo, "repo");
  assertBranch(branch);
  assertSha(baseSha, "baseSha");

  if (headSha !== undefined) {
    assertSha(headSha, "headSha");
  }
}

export async function getRepositoryChangeSummary({
  installationId,
  owner,
  repo,
  branch,
  baseSha,
  associationConcurrency,
}: {
  installationId: number;
  owner: string;
  repo: string;
  branch: string;
  baseSha: string;
  associationConcurrency?: number;
}): Promise<RepositoryChangeSummary> {
  validateRepositoryInput({ installationId, owner, repo, branch, baseSha });
  const concurrency = normalizeLimit(
    associationConcurrency,
    DEFAULT_LIMITS.associationConcurrency,
    { minimum: 1, maximum: 16 },
  );
  const octokit = await getInstallationOctokit(installationId);
  const branchResponse = await octokit.rest.repos.getBranch({
    owner,
    repo,
    branch,
  });
  const headSha = branchResponse.data.commit.sha;
  assertSha(headSha, "headSha");
  const comparison = await collectComparisonCore({
    octokit,
    owner,
    repo,
    baseSha,
    headSha,
    associationConcurrency: concurrency,
  });
  const changedFileCount = comparison.response.files?.length ?? 0;

  return {
    repository: { installationId, owner, name: repo, branch },
    baseSha,
    headSha,
    generationHeadSha:
      comparison.commits.length > MAX_RELEASE_GENERATION_COMMITS
        ? comparison.commits[MAX_RELEASE_GENERATION_COMMITS - 1].sha
        : headSha,
    mergeBaseSha: comparison.response.merge_base_commit.sha,
    status: comparison.response.status,
    aheadBy: comparison.response.ahead_by,
    behindBy: comparison.response.behind_by,
    commitCount: comparison.commits.length,
    pullRequestCount: comparison.pullRequests.size,
    changedFileCount,
    comparisonFilesComplete:
      changedFileCount < GITHUB_COMPARISON_FILE_LIMIT,
    url: comparison.response.html_url,
  };
}

export async function getRepositoryCommitSummary({
  installationId,
  owner,
  repo,
  branch,
  baseSha,
  includeRangeCommits = false,
}: {
  installationId: number;
  owner: string;
  repo: string;
  branch: string;
  baseSha: string;
  includeRangeCommits?: boolean;
}): Promise<RepositoryCommitSummary> {
  validateRepositoryInput({ installationId, owner, repo, branch, baseSha });
  const octokit = await getInstallationOctokit(installationId);
  const branchResponse = await octokit.rest.repos.getBranch({
    owner,
    repo,
    branch,
  });
  const headSha = branchResponse.data.commit.sha;
  assertSha(headSha, "headSha");

  if (
    includeRangeCommits &&
    baseSha.toLowerCase() === headSha.toLowerCase()
  ) {
    const historicalCommits = await collectHistoricalRangeCommits({
      octokit,
      owner,
      repo,
      headSha,
    });

    return {
      repository: { installationId, owner, name: repo, branch },
      baseSha,
      headSha,
      generationHeadSha: headSha,
      mergeBaseSha: headSha,
      status: "identical",
      aheadBy: 0,
      behindBy: 0,
      commitCount: 0,
      pullRequestCount: null,
      changedFileCount: 0,
      comparisonFilesComplete: true,
      url: `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/compare/${baseSha}...${headSha}`,
      rangeCommits: historicalCommits.map(toRepositoryRangeCommit),
    };
  }

  const comparison = await collectComparisonSummary({
    octokit,
    owner,
    repo,
    baseSha,
    headSha,
    includeRangeCommits,
  });
  const changedFileCount = comparison.response.files?.length ?? 0;

  return {
    repository: { installationId, owner, name: repo, branch },
    baseSha,
    headSha,
    generationHeadSha: comparison.generationHeadSha,
    mergeBaseSha: comparison.response.merge_base_commit.sha,
    status: comparison.response.status,
    aheadBy: comparison.response.ahead_by,
    behindBy: comparison.response.behind_by,
    commitCount: comparison.commitCount,
    pullRequestCount: null,
    changedFileCount,
    comparisonFilesComplete:
      changedFileCount < GITHUB_COMPARISON_FILE_LIMIT,
    url: comparison.response.html_url,
    rangeCommits: comparison.commits.map(toRepositoryRangeCommit),
  };
}

async function getPullRequestFiles({
  octokit,
  owner,
  repo,
  pullNumber,
  maximumFiles,
}: {
  octokit: InstallationOctokit;
  owner: string;
  repo: string;
  pullNumber: number;
  maximumFiles: number;
}) {
  if (maximumFiles === 0) {
    return [];
  }

  const files: PullRequestFile[] = [];
  const pageCount = Math.ceil(maximumFiles / 100);

  for (let page = 1; page <= pageCount; page += 1) {
    const response = await octokit.rest.pulls.listFiles({
      owner,
      repo,
      pull_number: pullNumber,
      per_page: 100,
      page,
    });
    const remaining = maximumFiles - files.length;
    files.push(...response.data.slice(0, remaining));

    if (response.data.length < 100 || files.length >= maximumFiles) {
      break;
    }
  }

  return files;
}

function commitEvidence(
  commit: GitHubComparisonCommit,
  pullRequestIdsByCommit: ReadonlyMap<string, string[]>,
  maximumMessageChars: number,
): GitHubCommitEvidence {
  const boundedMessage = boundedText(
    commit.commit.message,
    maximumMessageChars,
  );
  const message = boundedMessage.value ?? commit.sha;
  const [firstLine, ...remainingLines] = message.split("\n");
  const description = remainingLines.join("\n").trim() || null;

  return {
    sourceId: commitSourceId(commit.sha),
    sha: commit.sha,
    shortSha: commit.sha.slice(0, 7),
    title: firstLine.trim() || commit.sha.slice(0, 7),
    description,
    message,
    messageTruncated: boundedMessage.truncated,
    url: commit.html_url,
    author:
      boundedText(commit.author?.login, 255).value ??
      boundedText(commit.commit.author?.name, 255).value,
    committedAt:
      commit.commit.committer?.date ?? commit.commit.author?.date ?? null,
    pullRequestSourceIds: pullRequestIdsByCommit.get(commit.sha) ?? [],
  };
}

function pullRequestLabels(
  labels: Array<string | { name?: string | null }> | undefined,
) {
  return (labels ?? [])
    .map((label) => (typeof label === "string" ? label : label.name))
    .flatMap((label) => {
      const bounded = boundedText(label, 100).value;
      return bounded ? [bounded] : [];
    })
    .slice(0, 50);
}

export async function collectGitHubReleaseEvidence({
  installationId,
  owner,
  repo,
  branch,
  baseSha,
  headSha,
  limits: limitOverrides,
}: {
  installationId: number;
  owner: string;
  repo: string;
  branch: string;
  baseSha: string;
  headSha: string;
  limits?: Partial<GitHubChangeCollectionLimits>;
}): Promise<GitHubReleaseEvidence> {
  validateRepositoryInput({
    installationId,
    owner,
    repo,
    branch,
    baseSha,
    headSha,
  });
  const limits = resolveLimits(limitOverrides);
  const octokit = await getInstallationOctokit(installationId);
  const comparison = await collectComparisonCore({
    octokit,
    owner,
    repo,
    baseSha,
    headSha,
    associationConcurrency: limits.associationConcurrency,
  });
  const sortedAssociations = [...comparison.pullRequests.values()].sort(
    (left, right) =>
      left.pullRequest.merged_at.localeCompare(right.pullRequest.merged_at) ||
      left.pullRequest.number - right.pullRequest.number,
  );
  const detailedAssociations = sortedAssociations.slice(
    0,
    limits.maxDetailedPullRequests,
  );
  const detailedPullRequests = await mapWithConcurrency(
    detailedAssociations,
    limits.pullRequestConcurrency,
    async (association) => {
      const response = await octokit.rest.pulls.get({
        owner,
        repo,
        pull_number: association.pullRequest.number,
      });
      const changedFiles = await getPullRequestFiles({
        octokit,
        owner,
        repo,
        pullNumber: association.pullRequest.number,
        maximumFiles: Math.min(
          limits.maxFilesPerPullRequest,
          response.data.changed_files,
        ),
      });

      return {
        association,
        pullRequest: response.data,
        changedFiles,
      };
    },
  );
  const detailsByPullRequestNumber = new Map(
    detailedPullRequests.map((detail) => [
      detail.association.pullRequest.number,
      detail,
    ]),
  );
  const fileSourceIds = new Map<string, Set<string>>();

  for (const detail of detailedPullRequests) {
    const sourceId = pullRequestSourceId(
      detail.association.pullRequest.number,
    );

    for (const file of detail.changedFiles) {
      for (const path of [file.filename, file.previous_filename]) {
        if (!path) {
          continue;
        }

        const sourceIds = fileSourceIds.get(path) ?? new Set<string>();
        sourceIds.add(sourceId);
        fileSourceIds.set(path, sourceIds);
      }
    }
  }

  let remainingPatchChars = limits.maxTotalPatchChars;
  const files: GitHubChangeFileEvidence[] = (
    comparison.response.files ?? []
  ).map((file) => {
    const maximumPatchChars = Math.min(
      limits.maxPatchCharsPerFile,
      remainingPatchChars,
    );
    const boundedPatch = boundedText(file.patch, maximumPatchChars);
    remainingPatchChars -= boundedPatch.value?.length ?? 0;
    const sourceIds = new Set([
      ...(fileSourceIds.get(file.filename) ?? []),
      ...(file.previous_filename
        ? (fileSourceIds.get(file.previous_filename) ?? [])
        : []),
    ]);

    return {
      path: boundedText(file.filename, 1_024).value ?? file.filename,
      previousPath: boundedText(file.previous_filename, 1_024).value,
      status: file.status,
      additions: file.additions,
      deletions: file.deletions,
      changes: file.changes,
      blobUrl: file.blob_url ?? null,
      patch: boundedPatch.value,
      patchTruncated: boundedPatch.truncated,
      sourceIds: [...sourceIds].sort(),
    };
  });
  const pullRequestIdsByCommit = new Map<string, string[]>();

  for (const association of sortedAssociations) {
    const sourceId = pullRequestSourceId(association.pullRequest.number);

    for (const sha of association.commitShas) {
      const sourceIds = pullRequestIdsByCommit.get(sha) ?? [];
      sourceIds.push(sourceId);
      pullRequestIdsByCommit.set(sha, sourceIds);
    }
  }

  const commits = comparison.commits.map((commit) =>
    commitEvidence(
      commit,
      pullRequestIdsByCommit,
      limits.maxCommitMessageChars,
    ),
  );
  const pullRequests = sortedAssociations.map(
    (association): GitHubPullRequestEvidence => {
      const detail = detailsByPullRequestNumber.get(
        association.pullRequest.number,
      );
      const pullRequest = detail?.pullRequest ?? association.pullRequest;
      const changedFileCount = detail?.pullRequest.changed_files ?? null;
      const boundedDescription = boundedText(
        pullRequest.body,
        limits.maxPullRequestBodyChars,
      );

      return {
        sourceId: pullRequestSourceId(association.pullRequest.number),
        number: association.pullRequest.number,
        title:
          boundedText(pullRequest.title, 500).value ??
          `Pull request #${association.pullRequest.number}`,
        description: boundedDescription.value,
        descriptionTruncated: boundedDescription.truncated,
        url: pullRequest.html_url,
        author: boundedText(pullRequest.user?.login, 255).value,
        mergedAt: association.pullRequest.merged_at,
        createdAt: pullRequest.created_at,
        updatedAt: pullRequest.updated_at,
        baseRef:
          boundedText(pullRequest.base.ref, 255).value ?? pullRequest.base.ref,
        headRef:
          boundedText(pullRequest.head.ref, 255).value ?? pullRequest.head.ref,
        labels: pullRequestLabels(pullRequest.labels),
        isDraft: pullRequest.draft ?? false,
        additions: detail?.pullRequest.additions ?? null,
        deletions: detail?.pullRequest.deletions ?? null,
        changedFileCount,
        commitCount: detail?.pullRequest.commits ?? null,
        commitShas: [...association.commitShas],
        changedFilePaths:
          detail?.changedFiles.map(
            (file) =>
              boundedText(file.filename, 1_024).value ?? file.filename,
          ) ?? [],
        detailsFetched: detail !== undefined,
        changedFilesTruncated:
          changedFileCount !== null &&
          (detail?.changedFiles.length ?? 0) < changedFileCount,
      };
    },
  );
  const additions = files.reduce((total, file) => total + file.additions, 0);
  const deletions = files.reduce((total, file) => total + file.deletions, 0);
  const pullRequestFilesComplete = pullRequests.every(
    (pullRequest) => !pullRequest.changedFilesTruncated,
  );

  return {
    repository: { installationId, owner, name: repo, branch },
    comparison: {
      baseSha,
      headSha,
      mergeBaseSha: comparison.response.merge_base_commit.sha,
      status: comparison.response.status,
      aheadBy: comparison.response.ahead_by,
      behindBy: comparison.response.behind_by,
      totalCommits: comparison.response.total_commits,
      url: comparison.response.html_url,
    },
    counts: {
      commits: commits.length,
      pullRequests: pullRequests.length,
      changedFiles: files.length,
      additions,
      deletions,
    },
    commits,
    pullRequests,
    files,
    completeness: {
      commits: true,
      pullRequests: true,
      comparisonFiles: files.length < GITHUB_COMPARISON_FILE_LIMIT,
      pullRequestDetails:
        detailedAssociations.length === sortedAssociations.length,
      pullRequestFiles:
        detailedAssociations.length === sortedAssociations.length &&
        pullRequestFilesComplete,
      patches: files.every((file) => !file.patchTruncated),
    },
  };
}

export function toReleaseGenerationEvidence(
  evidence: GitHubReleaseEvidence,
  {
    maxSources = 250,
    maxFiles = GITHUB_COMPARISON_FILE_LIMIT,
  }: { maxSources?: number; maxFiles?: number } = {},
): ReleaseGenerationEvidence {
  const normalizedMaxSources = normalizeLimit(maxSources, 250, {
    maximum: 5_000,
  });
  const normalizedMaxFiles = normalizeLimit(
    maxFiles,
    GITHUB_COMPARISON_FILE_LIMIT,
    { maximum: GITHUB_COMPARISON_FILE_LIMIT },
  );
  const pullRequestSources = evidence.pullRequests.map(
    (pullRequest): ReleaseGenerationSourceEvidence => ({
      sourceId: pullRequest.sourceId,
      kind: "pull_request",
      title: pullRequest.title,
      description: pullRequest.description,
      url: pullRequest.url,
      author: pullRequest.author,
      occurredAt: pullRequest.mergedAt,
      labels: pullRequest.labels,
      commitShas: pullRequest.commitShas,
    }),
  );
  const commitSources = evidence.commits.map(
    (commit): ReleaseGenerationSourceEvidence => ({
      sourceId: commit.sourceId,
      kind: "commit",
      title: commit.title,
      description: commit.description,
      url: commit.url,
      author: commit.author,
      occurredAt: commit.committedAt,
      labels: [],
      commitShas: [commit.sha],
    }),
  );
  const standaloneCommitSources = commitSources.filter(
    (_, index) => evidence.commits[index].pullRequestSourceIds.length === 0,
  );
  const associatedCommitSources = commitSources.filter(
    (_, index) => evidence.commits[index].pullRequestSourceIds.length > 0,
  );
  const allSources = [
    ...pullRequestSources,
    ...standaloneCommitSources,
    ...associatedCommitSources,
  ];
  const sources = allSources.slice(0, normalizedMaxSources);
  const includedSourceIds = new Set(sources.map((source) => source.sourceId));
  const allFiles = evidence.files.map(
    (file): ReleaseGenerationFileEvidence => ({
      path: file.path,
      previousPath: file.previousPath,
      status: file.status,
      additions: file.additions,
      deletions: file.deletions,
      patch: file.patch,
      sourceIds: file.sourceIds.filter((sourceId) =>
        includedSourceIds.has(sourceId),
      ),
    }),
  );

  return {
    repository: {
      owner: evidence.repository.owner,
      name: evidence.repository.name,
      branch: evidence.repository.branch,
    },
    baseSha: evidence.comparison.baseSha,
    headSha: evidence.comparison.headSha,
    sources,
    files: allFiles.slice(0, normalizedMaxFiles),
    omittedSourceCount: allSources.length - sources.length,
    omittedFileCount:
      allFiles.length - Math.min(allFiles.length, normalizedMaxFiles),
  };
}
