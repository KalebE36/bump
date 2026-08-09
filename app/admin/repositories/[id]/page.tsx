import { countDistinct, desc, eq } from "drizzle-orm";
import {
  CircleAlert,
  CircleCheck,
  Clock3,
  ExternalLink,
  GitBranch,
  GitCommitHorizontal,
} from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db";
import {
  releaseRepositoryRanges,
  releases,
  repositories,
} from "@/db/schema";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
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
import { updateTrackedBranchAction } from "../actions";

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

const repositoryErrors: Record<string, string> = {
  invalid_branch: "Choose a valid branch.",
  github_unavailable:
    "This repository no longer has a valid GitHub installation.",
  branch_update_failed:
    "Bump could not access that branch. Refresh the GitHub installation and try again.",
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
        createdAt: releases.createdAt,
      })
      .from(releases)
      .innerJoin(
        releaseRepositoryRanges,
        eq(releaseRepositoryRanges.releaseId, releases.id),
      )
      .where(eq(releaseRepositoryRanges.repositoryId, repository.id))
      .orderBy(desc(releases.createdAt))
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
  const branchIsAvailable = branches.some(
    (branch) => branch.name === repository.defaultBranch,
  );
  const error = firstValue(resolvedSearchParams.error);
  const branchUpdated = firstValue(resolvedSearchParams.updated) === "branch";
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
        <div className="mb-6 flex items-start gap-3 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-300">
          <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p>
            Tracked branch updated to{" "}
            <span className="font-medium">{repository.defaultBranch}</span>.
          </p>
        </div>
      ) : null}

      {error && repositoryErrors[error] ? (
        <div
          role="alert"
          className="mb-6 flex items-start gap-3 rounded-lg border border-destructive/20 bg-destructive/5 px-4 py-3 text-sm text-destructive"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p>{repositoryErrors[error]}</p>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-border p-6">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold">Connection</h2>
            <Badge variant={githubAvailable ? "secondary" : "destructive"}>
              {githubAvailable ? "GitHub connected" : "GitHub unavailable"}
            </Badge>
          </div>
          <dl className="mt-6 grid grid-cols-[8rem_minmax(0,1fr)] gap-x-4 gap-y-4 text-sm">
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

        <section className="rounded-xl border border-border p-6">
          <h2 className="text-base font-semibold">Tracked branch</h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            New changelogs compare changes from the saved cursor on this branch.
          </p>
          <form action={updateBranchAction} className="mt-5 space-y-4">
            <div className="space-y-2">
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
          </div>
        </section>
      </div>

      <section className="mt-6 rounded-xl border border-border p-6">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold">Release backlog</h2>
              {backlogSummary?.status === "identical" ? (
                <Badge variant="secondary">Up to date</Badge>
              ) : null}
              {backlogSummary &&
              backlogSummary.status !== "ahead" &&
              backlogSummary.status !== "identical" ? (
                <Badge variant="destructive">History diverged</Badge>
              ) : null}
            </div>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Changes on {repository.defaultBranch} since the last published
              release cursor.
            </p>
            {backlogSummary ? (
              <div className="mt-4 flex flex-wrap gap-3">
                <span className="inline-flex items-center gap-2 rounded-lg bg-muted px-3 py-2 text-sm font-medium">
                  <GitCommitHorizontal className="size-4" aria-hidden="true" />
                  {backlogSummary.commitCount} commit
                  {backlogSummary.commitCount === 1 ? "" : "s"}
                </span>
                <span className="inline-flex items-center gap-2 rounded-lg bg-muted px-3 py-2 text-sm font-medium">
                  {backlogSummary.pullRequestCount === null
                    ? "PR count unavailable"
                    : `${backlogSummary.pullRequestCount} pull request${backlogSummary.pullRequestCount === 1 ? "" : "s"}`}
                </span>
              </div>
            ) : (
              <p className="mt-4 text-sm text-muted-foreground">
                Backlog counts are temporarily unavailable from GitHub.
              </p>
            )}
          </div>
          <Link
            href={`/admin/new?repository=${repository.id}`}
            className={buttonVariants({
              variant:
                backlogSummary?.status === "ahead" ? "default" : "outline",
            })}
          >
            Create release
          </Link>
        </div>
      </section>

      <section className="mt-6 rounded-xl border border-border">
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <h2 className="text-base font-semibold">Recent releases</h2>
          <Badge variant="secondary">{releaseCount}</Badge>
        </div>
        {recentReleases.length > 0 ? (
          <ul className="divide-y divide-border">
            {recentReleases.map((release) => (
              <li key={release.id}>
                <Link
                  href={`/admin/releases/${release.id}`}
                  className="flex items-center gap-4 px-6 py-4 transition-colors hover:bg-muted/50"
                >
                  <Clock3
                    className="size-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">
                    {release.version ?? "Untitled draft"}
                  </span>
                  <span className="hidden text-sm text-muted-foreground sm:inline">
                    {release.releaseDate ??
                      detailDateFormatter.format(release.createdAt)}
                  </span>
                  <Badge
                    variant={
                      release.status === "published" ? "secondary" : "outline"
                    }
                  >
                    {release.status}
                  </Badge>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-6 py-8 text-sm text-muted-foreground">
            No releases have been created for this repository yet.
          </p>
        )}
      </section>

      <section className="mt-8 rounded-xl border border-destructive/30 p-6">
        <h2 className="text-base font-semibold text-destructive">
          Danger zone
        </h2>
        <div className="mt-3 flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
            Disconnecting stops this repository from appearing in future
            drafts. Existing product releases and the repository on GitHub are
            not changed.
          </p>
          <DeleteRepositoryButton
            repositoryId={repository.id}
            repositoryName={fullName}
          />
        </div>
      </section>
    </AdminShell>
  );
}
