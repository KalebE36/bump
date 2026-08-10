import { countDistinct, desc, eq, sql } from "drizzle-orm";
import {
  ExternalLink,
  GitBranch,
  GitCommitHorizontal,
} from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ToastFeedback } from "@/app/admin/_components/toast-feedback";
import { getDb } from "@/db";
import {
  releaseRepositoryRanges,
  releases,
  repositories,
} from "@/db/schema";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requireAdminSession } from "@/lib/auth";
import {
  getRepositoryBranches,
  type GitHubBranchOption,
} from "@/lib/github";
import {
  getRepositoryCommitSummary,
  getRepositoryChangeSummary,
  MAX_RELEASE_GENERATION_COMMITS,
  type RepositoryCommitSummary,
  type RepositoryChangeSummary,
} from "@/lib/github-changes";
import { AdminShell } from "../../_components/admin-shell";
import { DeleteRepositoryButton } from "../_components/delete-repository-button";
import {
  moveChangelogCursorAction,
  updateTrackedBranchAction,
} from "../actions";

type RepositoryPageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    updated?: string | string[];
    error?: string | string[];
  }>;
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const detailDateFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

const recentReleaseSortDate = sql<string>`case
  when ${releases.status} = 'published' then coalesce(
    ${releases.releaseDate},
    (${releases.publishedAt} at time zone 'UTC')::date,
    (${releases.updatedAt} at time zone 'UTC')::date
  )
  else (${releases.updatedAt} at time zone 'UTC')::date
end`;
const recentReleaseSortTimestamp = sql<Date>`case
  when ${releases.status} = 'published'
    then coalesce(${releases.publishedAt}, ${releases.updatedAt})
  else ${releases.updatedAt}
end`;

const repositoryErrors: Record<string, string> = {
  invalid_branch: "Choose a valid branch.",
  github_unavailable:
    "This repository no longer has a valid GitHub installation.",
  branch_update_failed:
    "Bump could not access that branch. Refresh the GitHub installation and try again.",
  invalid_cursor: "Enter a commit SHA or Git ref.",
  cursor_not_on_branch:
    "That commit is not in the tracked branch history. Choose a commit from the tracked branch.",
  cursor_update_failed:
    "Bump could not resolve that commit. Check the SHA or Git ref and try again.",
  delete_failed:
    "Bump could not remove this repository. No records were deleted.",
};

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function RepositoryPage({
  params,
  searchParams,
}: RepositoryPageProps) {
  await requireAdminSession();
  const [{ id }, resolvedSearchParams] = await Promise.all([
    params,
    searchParams,
  ]);

  if (!UUID_PATTERN.test(id)) {
    notFound();
  }

  const db = getDb();
  const [repository] = await db
    .select()
    .from(repositories)
    .where(eq(repositories.id, id))
    .limit(1);

  if (!repository || repository.disconnectedAt) {
    notFound();
  }

  const [recentReleases, [releaseCountResult]] = await Promise.all([
    db
      .select({
        id: releases.id,
        version: releases.version,
        status: releases.status,
        releaseDate: releases.releaseDate,
        publishedAt: releases.publishedAt,
        updatedAt: releases.updatedAt,
      })
      .from(releases)
      .innerJoin(
        releaseRepositoryRanges,
        eq(releaseRepositoryRanges.releaseId, releases.id),
      )
      .where(eq(releaseRepositoryRanges.repositoryId, repository.id))
      .orderBy(
        desc(recentReleaseSortDate),
        desc(recentReleaseSortTimestamp),
        desc(releases.id),
      )
      .limit(5),
    db
      .select({ count: countDistinct(releases.id) })
      .from(releases)
      .innerJoin(
        releaseRepositoryRanges,
        eq(releaseRepositoryRanges.releaseId, releases.id),
      )
      .where(eq(releaseRepositoryRanges.repositoryId, repository.id)),
  ]);
  const releaseCount = releaseCountResult?.count ?? 0;
  const installationId = Number(repository.installationId);
  let branches: GitHubBranchOption[] = [];
  let backlogSummary:
    | RepositoryChangeSummary
    | RepositoryCommitSummary
    | null = null;
  let githubAvailable = false;

  if (Number.isSafeInteger(installationId) && installationId > 0) {
    const [branchesResult, backlogResult] = await Promise.allSettled([
      getRepositoryBranches({
        installationId,
        owner: repository.owner,
        name: repository.name,
      }),
      getRepositoryCommitSummary({
        installationId,
        owner: repository.owner,
        repo: repository.name,
        branch: repository.defaultBranch,
        baseSha: repository.changelogCursorSha,
      }),
    ]);

    if (branchesResult.status === "fulfilled") {
      branches = branchesResult.value;
      githubAvailable = true;
    }

    if (backlogResult.status === "fulfilled") {
      backlogSummary = backlogResult.value;

      if (
        backlogResult.value.commitCount <= MAX_RELEASE_GENERATION_COMMITS
      ) {
        try {
          backlogSummary = await getRepositoryChangeSummary({
            installationId,
            owner: repository.owner,
            repo: repository.name,
            branch: repository.defaultBranch,
            baseSha: repository.changelogCursorSha,
          });
        } catch {
          // Preserve compare-only counts if PR association is unavailable.
        }
      }
    }
  }

  const updateBranchAction = updateTrackedBranchAction.bind(
    null,
    repository.id,
  );
  const moveCursorAction = moveChangelogCursorAction.bind(
    null,
    repository.id,
  );
  const branchIsAvailable = branches.some(
    (branch) => branch.name === repository.defaultBranch,
  );
  const error = firstValue(resolvedSearchParams.error);
  const branchUpdated = firstValue(resolvedSearchParams.updated) === "branch";
  const cursorUpdated = firstValue(resolvedSearchParams.updated) === "cursor";
  const fullName = `${repository.owner}/${repository.name}`;

  return (
    <AdminShell
      eyebrow="Repository"
      title={fullName}
      description="Connection details, tracked branch, and release history."
      actions={
        <a
          href={`https://github.com/${fullName}`}
          target="_blank"
          rel="noreferrer"
          className={buttonVariants({ variant: "outline" })}
        >
          View on GitHub
          <ExternalLink data-icon="inline-end" />
        </a>
      }
    >
      <Link
        href="/admin"
        className="mb-6 inline-flex text-sm text-muted-foreground hover:text-foreground"
      >
        ← Connected repositories
      </Link>

      {branchUpdated ? (
        <ToastFeedback
          id={`repository-branch-updated:${repository.id}:${repository.defaultBranch}`}
          title="Tracked branch updated"
          description={`Tracked branch updated to ${repository.defaultBranch}.`}
          variant="success"
          clearQueryParams={["updated"]}
        />
      ) : null}

      {cursorUpdated ? (
        <ToastFeedback
          id={`repository-cursor-updated:${repository.id}:${repository.changelogCursorSha}`}
          title="Changelog cursor moved"
          description={`The next changelog will start after ${repository.changelogCursorSha.slice(0, 7)}.`}
          variant="success"
          clearQueryParams={["updated"]}
        />
      ) : null}

      {error && repositoryErrors[error] ? (
        <ToastFeedback
          id={`repository-action-error:${repository.id}:${error}`}
          title="Repository action failed"
          description={repositoryErrors[error]}
          variant="error"
          duration={7000}
          clearQueryParams={["error"]}
        />
      ) : null}

      <div className="divide-y divide-border">
        <section className="grid gap-5 py-7 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-8">
          <div>
            <h2 className="text-sm font-semibold">Connection</h2>
            <Badge
              variant={githubAvailable ? "secondary" : "destructive"}
              className="mt-3"
            >
              {githubAvailable ? "GitHub connected" : "GitHub unavailable"}
            </Badge>
          </div>
          <dl className="grid grid-cols-[8rem_minmax(0,1fr)] gap-x-4 gap-y-4 text-sm">
            <dt className="text-muted-foreground">Provider</dt>
            <dd className="font-medium capitalize">{repository.provider}</dd>
            <dt className="text-muted-foreground">Repository ID</dt>
            <dd className="truncate font-mono text-xs">
              {repository.providerRepositoryId ?? "Not available"}
            </dd>
            <dt className="text-muted-foreground">Installation ID</dt>
            <dd className="truncate font-mono text-xs">
              {repository.installationId ?? "Not available"}
            </dd>
            <dt className="text-muted-foreground">Connected</dt>
            <dd>{detailDateFormatter.format(repository.createdAt)}</dd>
            <dt className="text-muted-foreground">Last updated</dt>
            <dd>{detailDateFormatter.format(repository.updatedAt)}</dd>
          </dl>
        </section>

        <section className="grid gap-5 py-7 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-8">
          <h2 className="text-sm font-semibold">Tracked branch</h2>
          <div>
            <p className="text-sm leading-6 text-muted-foreground">
              New changelogs compare changes from the saved cursor on this
              branch.
            </p>
            <form
              action={updateBranchAction}
              className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-end"
            >
              <input
                type="hidden"
                name="expectedUpdatedAt"
                value={repository.updatedAt.toISOString()}
              />
              <div className="min-w-0 flex-1 space-y-2">
                <label htmlFor="branch" className="text-sm font-medium">
                  Branch
                </label>
                <select
                  id="branch"
                  name="branch"
                  defaultValue={repository.defaultBranch}
                  disabled={!githubAvailable}
                  required
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {!branchIsAvailable ? (
                    <option value={repository.defaultBranch}>
                      {repository.defaultBranch} (currently unavailable)
                    </option>
                  ) : null}
                  {branches.map((branch) => (
                    <option key={branch.name} value={branch.name}>
                      {branch.name}
                      {branch.isProtected ? " · protected" : ""}
                    </option>
                  ))}
                </select>
              </div>
              <Button type="submit" disabled={!githubAvailable}>
                <GitBranch data-icon="inline-start" />
                Update tracked branch
              </Button>
            </form>
            <p className="mt-3 text-xs leading-5 text-muted-foreground">
              Changing branches resets the changelog cursor to the selected
              branch&apos;s current HEAD, so the next release starts from there.
            </p>
            <div className="mt-5 border-t border-border pt-5 text-sm">
              <p className="flex items-center gap-2 font-medium">
                <GitCommitHorizontal
                  className="size-4 text-muted-foreground"
                  aria-hidden="true"
                />
                Cursor {repository.changelogCursorSha.slice(0, 7)}
              </p>
              {repository.changelogCursorLabel ? (
                <p className="mt-1 text-muted-foreground">
                  {repository.changelogCursorLabel}
                </p>
              ) : null}
              <form action={moveCursorAction} className="mt-5 max-w-xl">
                <input
                  type="hidden"
                  name="expectedUpdatedAt"
                  value={repository.updatedAt.toISOString()}
                />
                <label htmlFor="cursorRef" className="text-sm font-medium">
                  Move changelog cursor
                </label>
                <div className="mt-2 flex flex-col gap-3 sm:flex-row">
                  <Input
                    id="cursorRef"
                    name="cursorRef"
                    placeholder={`Commit SHA or ${repository.defaultBranch}`}
                    maxLength={255}
                    disabled={!githubAvailable}
                    required
                  />
                  <Button
                    type="submit"
                    variant="outline"
                    disabled={!githubAvailable}
                    className="shrink-0"
                  >
                    Move cursor
                  </Button>
                </div>
                <p className="mt-2 text-xs leading-5 text-muted-foreground">
                  Enter a commit SHA from {repository.defaultBranch}, or enter
                  the branch name to reset to its current HEAD. Moving backward
                  makes old commits eligible again; moving forward skips them.
                </p>
              </form>
            </div>
          </div>
        </section>

        <section className="grid gap-5 py-7 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-8">
          <div>
            <h2 className="text-sm font-semibold">Release backlog</h2>
            {backlogSummary?.status === "identical" ? (
              <Badge variant="secondary" className="mt-3">
                Up to date
              </Badge>
            ) : null}
            {backlogSummary &&
            backlogSummary.status !== "ahead" &&
            backlogSummary.status !== "identical" ? (
              <Badge variant="destructive" className="mt-3">
                History diverged
              </Badge>
            ) : null}
          </div>
          <div>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
                Changes on {repository.defaultBranch} since the last published
                release cursor.
              </p>
              <Link
                href={`/admin/new?repository=${repository.id}`}
                className={buttonVariants({
                  variant:
                    backlogSummary?.status === "ahead"
                      ? "default"
                      : "outline",
                })}
              >
                Create release
              </Link>
            </div>
            {backlogSummary ? (
              <dl className="mt-5 grid max-w-md grid-cols-2 gap-6 border-t border-border pt-5">
                <div>
                  <dt className="text-xs text-muted-foreground">Commits</dt>
                  <dd className="mt-1 text-lg font-semibold tabular-nums">
                    {backlogSummary.commitCount}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">
                    Pull requests
                  </dt>
                  <dd className="mt-1 text-lg font-semibold tabular-nums">
                    {backlogSummary.pullRequestCount ?? "Unavailable"}
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="mt-5 text-sm text-muted-foreground">
                Backlog counts are temporarily unavailable from GitHub.
              </p>
            )}
          </div>
        </section>

        <section className="grid gap-5 py-7 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-8">
          <div>
            <h2 className="text-sm font-semibold">Recent releases</h2>
            <p className="mt-2 text-sm tabular-nums text-muted-foreground">
              {releaseCount} total
            </p>
          </div>
          {recentReleases.length > 0 ? (
            <ul className="divide-y divide-border">
              {recentReleases.map((release) => (
                <li key={release.id}>
                  <Link
                    href={`/admin/releases/${release.id}`}
                    className="flex items-center gap-4 py-4 transition-colors hover:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">
                      {release.version ?? "Untitled draft"}
                    </span>
                    <span className="hidden text-sm text-muted-foreground sm:inline">
                      {release.status === "published" && release.releaseDate
                        ? release.releaseDate
                        : detailDateFormatter.format(
                            release.status === "published"
                              ? (release.publishedAt ?? release.updatedAt)
                              : release.updatedAt,
                          )}
                    </span>
                    <Badge
                      variant={
                        release.status === "published"
                          ? "secondary"
                          : "outline"
                      }
                    >
                      {release.status}
                    </Badge>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              No releases have been created for this repository yet.
            </p>
          )}
        </section>
      </div>

      <section className="mt-10 grid gap-5 border-t border-destructive/30 py-7 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-8">
        <h2 className="text-sm font-semibold text-destructive">
          Danger zone
        </h2>
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
            Disconnecting stops this repository from appearing in future
            drafts. Existing product releases and the repository on GitHub are
            not changed.
          </p>
          <DeleteRepositoryButton
            repositoryId={repository.id}
            repositoryName={fullName}
            expectedUpdatedAt={repository.updatedAt.toISOString()}
          />
        </div>
      </section>
    </AdminShell>
  );
}
