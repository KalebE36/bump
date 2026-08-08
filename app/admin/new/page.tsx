import { asc, desc, eq } from "drizzle-orm";
import {
  CircleAlert,
  CircleCheck,
  GitBranch,
  GitCommitHorizontal,
  GitFork,
  GitPullRequest,
} from "lucide-react";
import Link from "next/link";
import { DocumentNavigationLink } from "@/components/document-navigation-link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { getDb } from "@/db";
import { releases, repositories, type Repository } from "@/db/schema";
import { requireAdminSession } from "@/lib/auth";
import {
  getRepositoryChangeSummary,
  type RepositoryChangeSummary,
} from "@/lib/github-changes";
import { cn } from "@/lib/utils";
import { AdminShell } from "../_components/admin-shell";
import { generateReleaseAction } from "./actions";
import { GenerateReleaseButton } from "./generate-release-button";

type NewReleasePageProps = {
  searchParams: Promise<{
    error?: string | string[];
    repository?: string | string[];
  }>;
};

type RepositoryBacklog = {
  repository: Repository;
  summary: RepositoryChangeSummary | null;
  error: "github_unavailable" | "history_diverged" | null;
};

const generationErrors: Record<string, string> = {
  invalid_repository: "Choose a connected repository.",
  github_unavailable:
    "Bump could not read that repository. Check the GitHub App installation and try again.",
  github_compare_failed:
    "GitHub could not compare the saved cursor with the tracked branch.",
  no_changes: "That repository is already up to date.",
  history_diverged:
    "The tracked branch no longer continues from the saved cursor. Choose or reset the tracked branch before generating.",
  cursor_changed:
    "The release cursor changed while the draft was being generated. Review the latest repository state and try again.",
  save_failed: "The generated draft could not be saved.",
  generation_failed: "OpenAI could not generate this release draft.",
  openai_invalid_input: "The collected GitHub evidence was not valid for generation.",
  openai_evidence_too_large:
    "This release is too large for one generation. Publish a smaller range first.",
  openai_model_refusal: "OpenAI declined to generate a draft from this evidence.",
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
    return { repository, summary: null, error: "github_unavailable" };
  }

  try {
    const summary = await getRepositoryChangeSummary({
      installationId,
      owner: repository.owner,
      repo: repository.name,
      branch: repository.defaultBranch,
      baseSha: repository.changelogCursorSha,
    });

    return {
      repository,
      summary,
      error:
        summary.status === "ahead" || summary.status === "identical"
          ? null
          : "history_diverged",
    };
  } catch {
    return { repository, summary: null, error: "github_unavailable" };
  }
}

async function mapBacklogs(repositoriesToMap: Repository[]) {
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
      async () => worker(),
    ),
  );

  return results;
}

export default async function NewReleasePage({
  searchParams,
}: NewReleasePageProps) {
  await requireAdminSession();
  const db = getDb();
  const [connectedRepositories, draftReleases, resolvedSearchParams] =
    await Promise.all([
      db.select().from(repositories).orderBy(asc(repositories.createdAt)),
      db
        .select({
          id: releases.id,
          repositoryId: releases.repositoryId,
          baseSha: releases.baseSha,
          headSha: releases.headSha,
          title: releases.title,
          createdAt: releases.createdAt,
        })
        .from(releases)
        .where(eq(releases.status, "draft"))
        .orderBy(desc(releases.createdAt)),
      searchParams,
    ]);
  const backlogs = await mapBacklogs(connectedRepositories);
  const latestDraftByRepository = new Map<
    string,
    (typeof draftReleases)[number]
  >();

  for (const draft of draftReleases) {
    if (!latestDraftByRepository.has(draft.repositoryId)) {
      latestDraftByRepository.set(draft.repositoryId, draft);
    }
  }

  const error = firstValue(resolvedSearchParams.error);
  const errorRepositoryId = firstValue(resolvedSearchParams.repository);
  const errorRepository = connectedRepositories.find(
    (repository) => repository.id === errorRepositoryId,
  );

  return (
    <AdminShell
      title="New changelog"
      description="Choose a repository, review everything since its last published release, and create an evidence-linked draft."
    >
      {error && generationErrors[error] ? (
        <div
          role="alert"
          className="mb-6 flex items-start gap-3 rounded-lg border border-destructive/20 bg-destructive/5 px-4 py-3 text-sm text-destructive"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p>
            {errorRepository ? (
              <span className="font-medium">
                {errorRepository.owner}/{errorRepository.name}: {" "}
              </span>
            ) : null}
            {generationErrors[error]}
          </p>
        </div>
      ) : null}

      {connectedRepositories.length === 0 ? (
        <section className="rounded-xl border border-dashed border-border px-6 py-14 text-center">
          <GitFork className="mx-auto size-6 text-muted-foreground" aria-hidden="true" />
          <h2 className="mt-4 text-base font-semibold">Connect a repository first</h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">
            Each repository keeps its own branch, release cursor, drafts, and
            published history.
          </p>
          <DocumentNavigationLink
            href="/admin/github/install"
            className={cn(buttonVariants(), "mt-5")}
          >
            Connect GitHub repository
          </DocumentNavigationLink>
        </section>
      ) : (
        <div className="space-y-5">
          {backlogs.map(({ repository, summary, error: backlogError }) => {
            const latestDraft = latestDraftByRepository.get(repository.id);
            const isUpToDate = summary?.status === "identical";
            const canGenerate = summary?.status === "ahead";
            const matchingDraft =
              latestDraft &&
              summary &&
              latestDraft.baseSha === summary.baseSha &&
              latestDraft.headSha === summary.headSha
                ? latestDraft
                : null;
            const generateAction = generateReleaseAction.bind(
              null,
              repository.id,
            );

            return (
              <section
                key={repository.id}
                className="rounded-xl border border-border p-5 sm:p-6"
              >
                <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/admin/repositories/${repository.id}`}
                        className="truncate font-semibold hover:underline"
                      >
                        {repository.owner}/{repository.name}
                      </Link>
                      {isUpToDate ? (
                        <Badge variant="secondary">
                          <CircleCheck data-icon="inline-start" />
                          Up to date
                        </Badge>
                      ) : null}
                      {backlogError ? (
                        <Badge variant="destructive">Needs attention</Badge>
                      ) : null}
                    </div>
                    <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5">
                        <GitBranch className="size-4" aria-hidden="true" />
                        {repository.defaultBranch}
                      </span>
                      <span className="font-mono text-xs">
                        from {repository.changelogCursorSha.slice(0, 7)}
                      </span>
                    </p>
                    {summary ? (
                      <div className="mt-4 flex flex-wrap gap-3">
                        <span className="inline-flex items-center gap-2 rounded-lg bg-muted px-3 py-2 text-sm font-medium">
                          <GitPullRequest className="size-4" aria-hidden="true" />
                          {summary.pullRequestCount} pull request
                          {summary.pullRequestCount === 1 ? "" : "s"}
                        </span>
                        <span className="inline-flex items-center gap-2 rounded-lg bg-muted px-3 py-2 text-sm font-medium">
                          <GitCommitHorizontal className="size-4" aria-hidden="true" />
                          {summary.commitCount} commit
                          {summary.commitCount === 1 ? "" : "s"}
                        </span>
                      </div>
                    ) : (
                      <p className="mt-4 text-sm text-destructive">
                        GitHub counts are currently unavailable.
                      </p>
                    )}
                    {backlogError === "history_diverged" && summary ? (
                      <p className="mt-3 text-sm text-destructive">
                        The saved cursor and branch history have diverged
                        ({summary.behindBy} commits behind the cursor).
                      </p>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {matchingDraft ? (
                      <Link
                        href={`/admin/releases/${matchingDraft.id}`}
                        className={buttonVariants({ variant: "outline" })}
                      >
                        Continue current draft
                      </Link>
                    ) : null}
                    {canGenerate && !matchingDraft ? (
                      <GenerateReleaseButton action={generateAction} />
                    ) : null}
                    {!canGenerate && !matchingDraft ? (
                      <Link
                        href={`/admin/repositories/${repository.id}`}
                        className={buttonVariants({ variant: "outline" })}
                      >
                        {isUpToDate ? "View repository" : "Review connection"}
                      </Link>
                    ) : null}
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      )}
    </AdminShell>
  );
}
