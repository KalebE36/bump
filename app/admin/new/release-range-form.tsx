"use client";

import {
  CircleAlert,
  CircleCheck,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  Layers3,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { generateReleaseAction } from "./actions";
import { GenerateReleaseButton } from "./generate-release-button";

type CommitOption = {
  sha: string;
  shortSha: string;
  subject: string;
  committedAt: string | null;
};

export type ReleaseRangeFormRepository = {
  id: string;
  fullName: string;
  branch: string;
  cursorSha: string;
  cursorLabel: string | null;
  focused: boolean;
  error: "github_unavailable" | "history_diverged" | null;
  summary: {
    status: "ahead" | "behind" | "diverged" | "identical";
    headSha: string;
    generationHeadSha: string;
    commitCount: number;
    behindBy: number;
  } | null;
  commits: CommitOption[];
};

type RangeSelection = {
  included: boolean;
  baseSha: string;
  headSha: string;
};

const commitDateFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

function commitOptionLabel(commit: CommitOption) {
  const committedAt = commit.committedAt
    ? commitDateFormatter.format(new Date(commit.committedAt))
    : null;

  return [commit.shortSha, commit.subject, committedAt]
    .filter(Boolean)
    .join(" · ");
}

function initialSelection(
  repository: ReleaseRangeFormRepository,
): RangeSelection {
  const canGenerate =
    repository.summary?.status === "ahead" &&
    repository.error === null &&
    repository.commits.length > 0;
  const defaultHeadIndex = repository.commits.findIndex(
    (commit) => commit.sha === repository.summary?.generationHeadSha,
  );

  return {
    included: canGenerate,
    baseSha: repository.cursorSha,
    headSha:
      repository.commits[defaultHeadIndex]?.sha ??
      repository.commits.at(-1)?.sha ??
      repository.cursorSha,
  };
}

function selectClassName() {
  return "h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-60";
}

export function ReleaseRangeForm({
  repositories,
}: {
  repositories: ReleaseRangeFormRepository[];
}) {
  const [selections, setSelections] = useState<Record<string, RangeSelection>>(
    () =>
      Object.fromEntries(
        repositories.map((repository) => [
          repository.id,
          initialSelection(repository),
        ]),
      ),
  );
  const totals = useMemo(
    () =>
      repositories.reduce(
        (result, repository) => {
          const selection = selections[repository.id];

          if (selection?.included) {
            result.repositories += 1;

            if (selection.baseSha === selection.headSha) {
              result.hasEqualBoundaries = true;
            }
          }

          return result;
        },
        { repositories: 0, hasEqualBoundaries: false },
      ),
    [repositories, selections],
  );

  function updateSelection(
    repositoryId: string,
    update: (selection: RangeSelection) => RangeSelection,
  ) {
    setSelections((current) => ({
      ...current,
      [repositoryId]: update(current[repositoryId]),
    }));
  }

  return (
    <form action={generateReleaseAction}>
      <section className="mb-5 flex flex-col gap-5 rounded-xl border border-border bg-muted/20 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Layers3 className="size-5 text-muted-foreground" aria-hidden="true" />
            <h2 className="font-semibold">
              {totals.repositories} repositor
              {totals.repositories === 1 ? "y" : "ies"} selected
            </h2>
          </div>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Repositories with changes are included by default. Choose the exact
            commit range for each one before generating.
          </p>
        </div>
        <GenerateReleaseButton
          disabled={
            totals.repositories === 0 || totals.hasEqualBoundaries
          }
        />
      </section>

      <div className="space-y-4">
        {repositories.map((repository) => {
          const selection = selections[repository.id];
          const summary = repository.summary;
          const isUpToDate = summary?.status === "identical";
          const canGenerate =
            summary?.status === "ahead" &&
            repository.error === null &&
            repository.commits.length > 0;
          const included = selection?.included ?? false;
          const selectedBaseSha = selection?.baseSha;
          const selectedHeadSha = selection?.headSha;
          const leavesLaterCommits = selectedHeadSha !== summary?.headSha;
          const hasLaterCommitOptions =
            (summary?.commitCount ?? 0) > repository.commits.length;
          const checkboxId = `repository-${repository.id}`;
          const rangeDescriptionId = `range-description-${repository.id}`;

          return (
            <section
              key={repository.id}
              className={cn(
                "rounded-xl border p-5 sm:p-6",
                repository.focused
                  ? "border-foreground/25 ring-1 ring-foreground/5"
                  : "border-border",
                !canGenerate && "bg-muted/15",
                canGenerate && !included && "bg-muted/20 opacity-75",
              )}
            >
              <div className="flex items-start gap-4">
                <input
                  id={checkboxId}
                  type="checkbox"
                  name="repositoryIds"
                  value={repository.id}
                  checked={included}
                  disabled={!canGenerate}
                  onChange={(event) =>
                    updateSelection(repository.id, (current) => ({
                      ...current,
                      included: event.target.checked,
                    }))
                  }
                  aria-label={`Include ${repository.fullName}`}
                  className="mt-1 size-4 shrink-0 rounded border-input accent-foreground disabled:cursor-not-allowed disabled:opacity-50"
                />

                <div className="min-w-0 flex-1">
                  <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <label
                          htmlFor={checkboxId}
                          className={cn(
                            "truncate font-semibold",
                            canGenerate && "cursor-pointer",
                          )}
                        >
                          {repository.fullName}
                        </label>
                        {isUpToDate ? (
                          <Badge variant="secondary">
                            <CircleCheck data-icon="inline-start" />
                            Up to date
                          </Badge>
                        ) : null}
                        {repository.error ? (
                          <Badge variant="destructive">Needs attention</Badge>
                        ) : null}
                        {canGenerate && !included ? (
                          <Badge variant="outline">Not included</Badge>
                        ) : null}
                      </div>
                      <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                        <span className="inline-flex items-center gap-1.5">
                          <GitBranch className="size-4" aria-hidden="true" />
                          {repository.branch}
                        </span>
                        <span className="font-mono text-xs">
                          cursor {repository.cursorSha.slice(0, 7)}
                        </span>
                      </p>
                      {summary ? (
                        <div className="mt-4 flex flex-wrap gap-3">
                          <span className="inline-flex items-center gap-2 rounded-lg bg-muted px-3 py-2 text-sm font-medium">
                            <GitPullRequest className="size-4" aria-hidden="true" />
                            PRs recalculated during generation
                          </span>
                          <span className="inline-flex items-center gap-2 rounded-lg bg-muted px-3 py-2 text-sm font-medium">
                            <GitCommitHorizontal className="size-4" aria-hidden="true" />
                            {summary.commitCount} pending commit
                            {summary.commitCount === 1 ? "" : "s"}
                          </span>
                        </div>
                      ) : (
                        <p className="mt-4 text-sm text-destructive">
                          GitHub counts are currently unavailable.
                        </p>
                      )}
                      {repository.error === "history_diverged" && summary ? (
                        <p className="mt-3 text-sm text-destructive">
                          The saved cursor and branch history have diverged ({summary.behindBy}{" "}
                          commits behind the cursor).
                        </p>
                      ) : null}
                    </div>
                    <Link
                      href={`/admin/repositories/${repository.id}`}
                      className={buttonVariants({ variant: "ghost" })}
                    >
                      Review repository
                    </Link>
                  </div>

                  {canGenerate && selectedBaseSha && selectedHeadSha ? (
                    <fieldset
                      disabled={!included}
                      aria-describedby={rangeDescriptionId}
                      className="mt-5 rounded-lg border border-border bg-background/70 p-4 disabled:opacity-60"
                    >
                      <legend className="px-1 text-sm font-semibold">
                        Commit range
                      </legend>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <label className="grid gap-1.5 text-sm font-medium">
                          Changes after
                          <select
                            name={`baseSha:${repository.id}`}
                            value={selectedBaseSha}
                            onChange={(event) =>
                              updateSelection(repository.id, (current) => ({
                                ...current,
                                baseSha: event.target.value,
                              }))
                            }
                            className={selectClassName()}
                          >
                            <option value={repository.cursorSha}>
                              {repository.cursorSha.slice(0, 7)} · Saved cursor
                              {repository.cursorLabel
                                ? ` · ${repository.cursorLabel}`
                                : ""}
                            </option>
                            {repository.commits.map((commit) => (
                              <option
                                key={commit.sha}
                                value={commit.sha}
                              >
                                {commitOptionLabel(commit)}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="grid gap-1.5 text-sm font-medium">
                          Through (included)
                          <select
                            name={`headSha:${repository.id}`}
                            value={selectedHeadSha}
                            onChange={(event) =>
                              updateSelection(repository.id, (current) => ({
                                ...current,
                                headSha: event.target.value,
                              }))
                            }
                            className={selectClassName()}
                          >
                            {repository.commits.map((commit) => (
                              <option
                                key={commit.sha}
                                value={commit.sha}
                              >
                                {commitOptionLabel(commit)}
                                {commit.sha === summary?.generationHeadSha
                                  ? summary.generationHeadSha === summary.headSha
                                    ? " · Branch HEAD"
                                    : " · Recommended checkpoint"
                                  : ""}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <p
                        id={rangeDescriptionId}
                        className="mt-3 text-xs leading-5 text-muted-foreground"
                      >
                        The start boundary is excluded; the end commit is
                        included. GitHub validates the exact ancestry and commit
                        set when you generate.
                        {leavesLaterCommits
                          ? " Later branch commits will remain for the next release."
                          : ""}
                      </p>
                      {selectedBaseSha === selectedHeadSha ? (
                        <p className="mt-2 text-xs leading-5 text-destructive">
                          Choose different start and end boundaries.
                        </p>
                      ) : null}
                      {hasLaterCommitOptions ? (
                        <p className="mt-2 text-xs leading-5 text-muted-foreground">
                          The picker shows the next {repository.commits.length}{" "}
                          commits, Bump&apos;s safe generation window. Publish a
                          checkpoint to make later commits selectable.
                        </p>
                      ) : null}
                      {selectedBaseSha !== repository.cursorSha ? (
                        <div className="mt-3 flex items-start gap-2 rounded-md border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs leading-5 text-amber-900 dark:text-amber-200">
                          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                          <label className="flex cursor-pointer items-start gap-2">
                            <input
                              type="checkbox"
                              name={`acknowledgeSkippedCommits:${repository.id}`}
                              value="yes"
                              required
                              className="mt-0.5 size-3.5 shrink-0 accent-current"
                            />
                            I understand that publishing advances this repository&apos;s
                            cursor past the earlier pending commits between its
                            saved cursor and this custom start, so those changes
                            will not appear in a later draft.
                          </label>
                        </div>
                      ) : null}
                    </fieldset>
                  ) : null}
                </div>
              </div>
            </section>
          );
        })}
      </div>

      <div className="mt-6 flex justify-end">
        <GenerateReleaseButton
          disabled={
            totals.repositories === 0 || totals.hasEqualBoundaries
          }
        />
      </div>
    </form>
  );
}
