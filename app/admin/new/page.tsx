import { and, asc, count, desc, eq, isNull } from "drizzle-orm";
import { GitFork } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { ToastFeedback } from "@/app/admin/_components/toast-feedback";
import { DocumentNavigationLink } from "@/components/document-navigation-link";
import { buttonVariants } from "@/components/ui/button";
import { getDb } from "@/db";
import {
  releaseRepositoryRanges,
  releases,
  repositories,
  type Repository,
} from "@/db/schema";
import { requireAdminSession } from "@/lib/auth";
import {
  getRepositoryCommitSummary,
  type RepositoryRangeCommit,
  type RepositoryCommitSummary,
} from "@/lib/github-changes";
import { getDefaultProduct } from "@/lib/products";
import { cn } from "@/lib/utils";
import { AdminShell } from "../_components/admin-shell";
import {
  ReleaseRangeForm,
  type ReleaseRangeFormRepository,
} from "./release-range-form";
import { ReleaseRangeSkeleton } from "./release-range-skeleton";

export const maxDuration = 300;

type NewReleasePageProps = {
  searchParams: Promise<{
    error?: string | string[];
    repository?: string | string[];
  }>;
};

type RepositoryBacklog = {
  repository: Repository;
  summary: RepositoryCommitSummary | null;
  commits: RepositoryRangeCommit[];
  error: "github_unavailable" | "history_diverged" | null;
};

const generationErrors: Record<string, string> = {
  invalid_selection: "Select at least one repository and a valid commit range.",
  invalid_repository: "Choose a connected repository.",
  invalid_range:
    "That commit range is not a valid segment of the tracked branch history.",
  skip_not_acknowledged:
    "Confirm that publishing this custom start will skip earlier pending commits.",
  github_unavailable:
    "Bump could not read that repository. Check the GitHub App installation and try again.",
  github_compare_failed:
    "GitHub could not collect one or more selected repository ranges.",
  no_changes: "Those commit boundaries do not select any changes.",
  history_diverged:
    "The tracked branch no longer continues from the saved cursor. Review that repository before generating.",
  range_too_large:
    "A selected range is too large. Generate the offered checkpoint, then publish before continuing.",
  cursor_changed:
    "A release cursor changed while the draft was being generated. Review the latest repository state and try again.",
  save_failed: "The generated draft could not be saved.",
  generation_failed: "OpenAI could not generate this release draft.",
  openai_invalid_input:
    "The collected GitHub evidence was not valid for generation.",
  openai_evidence_too_large:
    "The combined evidence is too large for one generation. Select fewer repositories or publish a smaller checkpoint first.",
  openai_quota_exhausted:
    "The OpenAI key is valid, but its project has no API credits remaining. Add billing credits, then try again.",
  openai_api_error:
    "OpenAI could not accept the generation request. Verify the API key and model, then try again.",
  openai_model_refusal:
    "OpenAI declined to generate a draft from this evidence.",
  openai_incomplete_response:
    "OpenAI ran out of room before it could finish the draft. Try again.",
  openai_invalid_response:
    "OpenAI returned a draft that did not pass Bump's evidence checks.",
};

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

async function getBacklog(repository: Repository): Promise<RepositoryBacklog> {
  const installationId = Number(repository.installationId);

  if (!Number.isSafeInteger(installationId) || installationId <= 0) {
    return {
      repository,
      summary: null,
      commits: [],
      error: "github_unavailable",
    };
  }

  try {
    const commitSummary = await getRepositoryCommitSummary({
      installationId,
      owner: repository.owner,
      repo: repository.name,
      branch: repository.defaultBranch,
      baseSha: repository.changelogCursorSha,
      includeRangeCommits: true,
    });
    const commits = commitSummary.rangeCommits;

    return {
      repository,
      summary: commitSummary,
      commits,
      error:
        commitSummary.status === "ahead" ||
        commitSummary.status === "identical"
          ? null
          : "history_diverged",
    };
  } catch {
    return {
      repository,
      summary: null,
      commits: [],
      error: "github_unavailable",
    };
  }
}

async function mapBacklogs(
  repositoriesToMap: Repository[],
) {
  const results = new Array<RepositoryBacklog>(repositoriesToMap.length);
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < repositoriesToMap.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await getBacklog(repositoriesToMap[index]);
    }
  }

  await Promise.all(
    Array.from(
      { length: Math.min(3, repositoriesToMap.length) },
      worker,
    ),
  );

  return results;
}

async function ReleaseRangeSection({
  connectedRepositories,
  focusedRepositoryId,
}: {
  connectedRepositories: Repository[];
  focusedRepositoryId: string | undefined;
}) {
  const backlogs = await mapBacklogs(connectedRepositories);

  return (
    <ReleaseRangeForm
      key={backlogs
        .map(
          ({ repository, summary }) =>
            `${repository.id}:${repository.changelogCursorSha}:${summary?.headSha ?? "unavailable"}`,
        )
        .join("|")}
      repositories={backlogs.map(
        ({ repository, summary, commits, error: backlogError }) =>
          ({
            id: repository.id,
            fullName: `${repository.owner}/${repository.name}`,
            branch: repository.defaultBranch,
            cursorSha: repository.changelogCursorSha,
            cursorLabel: repository.changelogCursorLabel,
            focused: focusedRepositoryId === repository.id,
            error: backlogError,
            summary: summary
              ? {
                  status: summary.status,
                  headSha: summary.headSha,
                  generationHeadSha: summary.generationHeadSha,
                  commitCount: summary.commitCount,
                  behindBy: summary.behindBy,
                }
              : null,
            commits,
          }) satisfies ReleaseRangeFormRepository,
      )}
    />
  );
}

export default async function NewReleasePage({
  searchParams,
}: NewReleasePageProps) {
  await requireAdminSession();
  const db = getDb();
  const [product, resolvedSearchParams] = await Promise.all([
    getDefaultProduct(),
    searchParams,
  ]);
  const [connectedRepositories, draftReleases] = await Promise.all([
    db
      .select()
      .from(repositories)
      .where(
        and(
          eq(repositories.productId, product.id),
          isNull(repositories.disconnectedAt),
        ),
      )
      .orderBy(asc(repositories.createdAt)),
    db
      .select({
        id: releases.id,
        title: releases.title,
        createdAt: releases.createdAt,
        repositoryCount: count(releaseRepositoryRanges.id),
      })
      .from(releases)
      .leftJoin(
        releaseRepositoryRanges,
        eq(releaseRepositoryRanges.releaseId, releases.id),
      )
      .where(
        and(
          eq(releases.productId, product.id),
          eq(releases.status, "draft"),
        ),
      )
      .groupBy(releases.id)
      .orderBy(desc(releases.createdAt)),
  ]);
  const requestedRepositoryId = firstValue(resolvedSearchParams.repository);
  const focusedRepositoryId = connectedRepositories.some(
    (repository) => repository.id === requestedRepositoryId,
  )
    ? requestedRepositoryId
    : undefined;
  const error = firstValue(resolvedSearchParams.error);
  const errorRepository = connectedRepositories.find(
    (repository) => repository.id === requestedRepositoryId,
  );

  return (
    <AdminShell
      title="New release"
      description="Choose the repositories that shipped together and generate one product-level changelog draft."
    >
      {error && generationErrors[error] ? (
        <ToastFeedback
          id={`new-release-error:${error}:${requestedRepositoryId ?? "all"}`}
          title="Couldn’t generate release"
          description={`${errorRepository ? `${errorRepository.owner}/${errorRepository.name}: ` : ""}${generationErrors[error]}`}
          variant="error"
          duration={7000}
          clearQueryParams={["error"]}
        />
      ) : null}

      {draftReleases.length > 0 ? (
        <section className="mb-8">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
            <div>
              <h2 className="text-sm font-semibold">Existing drafts</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Continue a draft or start with the repository changes below.
              </p>
            </div>
            <Link
              href="/admin/releases?status=draft"
              className="text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              {draftReleases.length} open · View all →
            </Link>
          </div>
          <ul className="divide-y divide-border">
            {draftReleases.slice(0, 3).map((draft) => (
              <li key={draft.id}>
                <Link
                  href={`/admin/releases/${draft.id}`}
                  className="flex items-center justify-between gap-4 py-3 text-sm transition-colors hover:text-muted-foreground"
                >
                  <span className="truncate font-medium">
                    {draft.title ?? "Untitled draft"}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {draft.repositoryCount} repo
                    {draft.repositoryCount === 1 ? "" : "s"} · Continue →
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {connectedRepositories.length === 0 ? (
        <section className="rounded-xl border border-dashed border-border px-6 py-14 text-center">
          <GitFork className="mx-auto size-6 text-muted-foreground" aria-hidden="true" />
          <h2 className="mt-4 text-base font-semibold">
            Connect a repository first
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">
            Connected repositories become selectable sources for this
            product&apos;s releases.
          </p>
          <DocumentNavigationLink
            href="/admin/github/install"
            className={cn(buttonVariants(), "mt-5")}
          >
            Connect GitHub repository
          </DocumentNavigationLink>
        </section>
      ) : (
        <Suspense
          fallback={
            <ReleaseRangeSkeleton rowCount={connectedRepositories.length} />
          }
        >
          <ReleaseRangeSection
            connectedRepositories={connectedRepositories}
            focusedRepositoryId={focusedRepositoryId}
          />
        </Suspense>
      )}
    </AdminShell>
  );
}
