"use client";

import {
  ChevronDown,
  CircleAlert,
  CircleCheck,
  GitBranch,
  GitCommitHorizontal,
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
  const isHistorical = repository.summary?.status === "identical";
  const canGenerate =
    (repository.summary?.status === "ahead"
      ? repository.commits.length > 0
      : isHistorical && repository.commits.length >= 2) &&
    repository.error === null &&
    repository.summary !== null;
  const defaultHeadIndex = repository.commits.findIndex(
    (commit) => commit.sha === repository.summary?.generationHeadSha,
  );

  return {
    included: canGenerate && !isHistorical,
    baseSha: isHistorical
      ? (repository.commits.at(-2)?.sha ?? repository.cursorSha)
      : repository.cursorSha,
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
  const [expandedRanges, setExpandedRanges] = useState<Set<string>>(
    () =>
      new Set(
        repositories
          .filter((repository) => repository.focused)
          .map((repository) => repository.id),
      ),
  );
  const totals = useMemo(
    () =>
      repositories.reduce(
        (result, repository) => {
          const selection = selections[repository.id];

          if (selection?.included) {
            result.repositories += 1;
            const baseIndex =
              selection.baseSha === repository.cursorSha &&
              repository.summary?.status !== "identical"
                ? -1
                : repository.commits.findIndex(
                    (commit) => commit.sha === selection.baseSha,
                  );
            const headIndex = repository.commits.findIndex(
              (commit) => commit.sha === selection.headSha,
            );

            if (baseIndex < 0 ? headIndex < 0 : baseIndex >= headIndex) {
              result.hasInvalidBoundaries = true;
            }
          }

          return result;
        },
        { repositories: 0, hasInvalidBoundaries: false },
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

  function toggleRange(repositoryId: string) {
    setExpandedRanges((current) => {
      const next = new Set(current);

      if (next.has(repositoryId)) {
        next.delete(repositoryId);
      } else {
        next.add(repositoryId);
      }

      return next;
    });
  }

  return (
    <form action={generateReleaseAction}>
      <section
        aria-labelledby="repository-changes-heading"
        className="flex flex-col gap-3 border-y border-border py-5 sm:flex-row sm:items-end sm:justify-between"
      >
        <div>
          <h2 id="repository-changes-heading" className="text-base font-semibold">
            Repository changes
          </h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            New work is selected automatically. Customize a range only when
            this release needs a checkpoint or older history.
          </p>
        </div>
        <p className="shrink-0 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">
            {totals.repositories}
          </span>{" "}
          selected
        </p>
      </section>

      <div className="divide-y divide-border border-b border-border">
        {repositories.map((repository) => {
          const selection = selections[repository.id];
          const summary = repository.summary;
          const isUpToDate = summary?.status === "identical";
          const isHistorical = isUpToDate;
          const canGenerate =
            repository.error === null &&
            (summary?.status === "ahead"
              ? repository.commits.length > 0
              : isHistorical && repository.commits.length >= 2);
          const included = selection?.included ?? false;
          const selectedBaseSha = selection?.baseSha;
          const selectedHeadSha = selection?.headSha;
          const leavesLaterCommits = selectedHeadSha !== summary?.headSha;
          const hasLaterCommitOptions =
            (summary?.commitCount ?? 0) > repository.commits.length;
          const isHistoricalWindowLimited =
            isHistorical && repository.commits.length === 251;
          const selectedBaseIndex =
            selectedBaseSha === repository.cursorSha && !isHistorical
              ? -1
              : repository.commits.findIndex(
                  (commit) => commit.sha === selectedBaseSha,
                );
          const selectedHeadIndex = repository.commits.findIndex(
            (commit) => commit.sha === selectedHeadSha,
          );
          const hasInvalidDisplayOrder =
            selectedBaseIndex < 0
              ? selectedHeadIndex < 0
              : selectedBaseIndex >= selectedHeadIndex;
          const hasCustomStart =
            !isHistorical && selectedBaseSha !== repository.cursorSha;
          const rangeIsExpanded =
            expandedRanges.has(repository.id) ||
            hasCustomStart ||
            hasInvalidDisplayOrder;
          const selectedHead = repository.commits.find(
            (commit) => commit.sha === selectedHeadSha,
          );
          const selectedBase = repository.commits.find(
            (commit) => commit.sha === selectedBaseSha,
          );
          const checkboxId = `repository-${repository.id}`;
          const rangeDescriptionId = `range-description-${repository.id}`;
          const rangeControlsId = `range-controls-${repository.id}`;

          return (
            <section
              key={repository.id}
              className={cn(
                "py-5 sm:py-6",
                repository.focused && "-mx-3 bg-muted/25 px-3 sm:-mx-4 sm:px-4",
                !canGenerate && "opacity-70",
              )}
            >
              <div className="flex items-start gap-3 sm:gap-4">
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
                  className="mt-0.5 size-4 shrink-0 rounded border-input accent-foreground disabled:cursor-not-allowed disabled:opacity-50"
                />

                <div className="min-w-0 flex-1">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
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
                          <Badge variant="outline">
                            {isHistorical ? "History available" : "Not included"}
                          </Badge>
                        ) : null}
                        {isHistorical && included ? (
                          <Badge variant="outline">Historical</Badge>
                        ) : null}
                      </div>
                      <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                        <span className="inline-flex items-center gap-1.5">
                          <GitBranch className="size-3.5" aria-hidden="true" />
                          {repository.branch}
                        </span>
                        {summary ? (
                          <span className="inline-flex items-center gap-1.5">
                            <GitCommitHorizontal
                              className="size-3.5"
                              aria-hidden="true"
                            />
                            {isHistorical
                              ? "No new commits"
                              : `${summary.commitCount} pending commit${summary.commitCount === 1 ? "" : "s"}`}
                          </span>
                        ) : null}
                        <span className="font-mono text-xs">
                          cursor {repository.cursorSha.slice(0, 7)}
                        </span>
                      </p>
                      {summary ? null : (
                        <p className="mt-2 text-sm text-destructive">
                          GitHub counts are currently unavailable.
                        </p>
                      )}
                      {canGenerate && included && selectedHeadSha ? (
                        <p className="mt-2 text-sm text-muted-foreground">
                          {isHistorical
                            ? `History ${selectedBase?.shortSha ?? selectedBaseSha?.slice(0, 7)} → ${selectedHead?.shortSha ?? selectedHeadSha.slice(0, 7)}; publishing keeps the cursor in place.`
                            : leavesLaterCommits
                              ? `Checkpoint through ${selectedHead?.shortSha ?? selectedHeadSha.slice(0, 7)}; later commits stay pending.`
                              : `Through ${selectedHead?.shortSha ?? selectedHeadSha.slice(0, 7)} on ${repository.branch}.`}
                        </p>
                      ) : (
                        null
                      )}
                      {repository.error === "history_diverged" && summary ? (
                        <p className="mt-3 text-sm text-destructive">
                          The saved cursor and branch history have diverged ({summary.behindBy}{" "}
                          commits behind the cursor).
                        </p>
                      ) : null}
                      {isHistorical &&
                      repository.error === null &&
                      repository.commits.length < 2 ? (
                        <p className="mt-3 text-sm text-muted-foreground">
                          This repository needs at least two commits before a
                          historical range can be selected.
                        </p>
                      ) : null}
                    </div>
                    <Link
                      href={`/admin/repositories/${repository.id}`}
                      className={cn(
                        buttonVariants({ variant: "link", size: "sm" }),
                        "h-auto self-start px-0 text-muted-foreground",
                      )}
                    >
                      Review
                    </Link>
                  </div>

                  {canGenerate && included && selectedBaseSha && selectedHeadSha ? (
                    <div className="mt-3">
                      {!rangeIsExpanded ? (
                        <button
                          type="button"
                          onClick={() => toggleRange(repository.id)}
                          aria-expanded="false"
                          aria-controls={rangeControlsId}
                          className="group inline-flex items-center gap-1 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
                        >
                          Customize range
                          <ChevronDown
                            className="size-3.5 transition-transform group-hover:translate-y-0.5"
                            aria-hidden="true"
                          />
                        </button>
                      ) : null}

                      <fieldset
                        id={rangeControlsId}
                        disabled={!included}
                        aria-describedby={rangeDescriptionId}
                        className={cn(
                          "border-l-2 border-border pl-4 disabled:opacity-60 sm:pl-5",
                          !rangeIsExpanded && "hidden",
                        )}
                      >
                        <legend className="sr-only">Commit range</legend>
                        <div className="flex items-center justify-between gap-4">
                          <p className="text-sm font-semibold">Commit range</p>
                          {!hasCustomStart && !hasInvalidDisplayOrder ? (
                            <button
                              type="button"
                              onClick={() => toggleRange(repository.id)}
                              className="text-xs font-medium text-muted-foreground hover:text-foreground"
                            >
                              Done
                            </button>
                          ) : null}
                        </div>
                        <div className="mt-3 grid gap-3 sm:grid-cols-2">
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
                            {!isHistorical ? (
                              <option value={repository.cursorSha}>
                                {repository.cursorSha.slice(0, 7)} · Saved cursor
                                {repository.cursorLabel
                                  ? ` · ${repository.cursorLabel}`
                                  : ""}
                              </option>
                            ) : null}
                            {repository.commits
                              .slice(0, isHistorical ? -1 : undefined)
                              .map((commit) => (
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
                          className="mt-2 text-xs leading-5 text-muted-foreground"
                        >
                          Start is excluded; end is included. GitHub validates
                          ancestry during generation.
                          {isHistorical
                            ? " Publishing this historical range leaves the saved cursor unchanged."
                            : leavesLaterCommits
                              ? " Later branch commits remain for the next release."
                              : ""}
                        </p>
                        {hasInvalidDisplayOrder ? (
                          <p className="mt-2 text-xs leading-5 text-destructive">
                            Choose an end commit that appears after the start in
                            this branch history.
                          </p>
                        ) : null}
                        {hasLaterCommitOptions ? (
                          <p className="mt-2 text-xs leading-5 text-muted-foreground">
                            Showing the next {repository.commits.length} commits.
                            Publish this checkpoint to select later work.
                          </p>
                        ) : null}
                        {isHistoricalWindowLimited ? (
                          <p className="mt-2 text-xs leading-5 text-muted-foreground">
                            Showing the latest 251 boundaries, for a range of up
                            to 250 commits.
                          </p>
                        ) : null}
                        {hasCustomStart ? (
                          <div className="mt-3 flex items-start gap-2 border-l-2 border-amber-500/50 bg-amber-500/8 px-3 py-2 text-xs leading-5 text-amber-900 dark:text-amber-200">
                            <CircleAlert
                              className="mt-0.5 size-4 shrink-0"
                              aria-hidden="true"
                            />
                            <label className="flex cursor-pointer items-start gap-2">
                              <input
                                type="checkbox"
                                name={`acknowledgeSkippedCommits:${repository.id}`}
                                value="yes"
                                required
                                className="mt-0.5 size-3.5 shrink-0 accent-current"
                              />
                              Publishing skips the earlier pending commits
                              between the saved cursor and this custom start. I
                              understand they will not appear in a later draft.
                            </label>
                          </div>
                        ) : null}
                      </fieldset>
                    </div>
                  ) : null}
                </div>
              </div>
            </section>
          );
        })}
      </div>

      <div className="sticky bottom-0 z-10 -mx-4 mt-8 border-t border-border bg-background/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          <p className="text-sm text-muted-foreground">
            {totals.repositories === 0
              ? "Select at least one repository to continue."
              : totals.hasInvalidBoundaries
                ? "Review the highlighted commit range."
                : `${totals.repositories} repositor${totals.repositories === 1 ? "y" : "ies"} ready to generate.`}
          </p>
          <GenerateReleaseButton
            label="Generate draft"
            disabled={
              totals.repositories === 0 || totals.hasInvalidBoundaries
            }
          />
        </div>
      </div>
    </form>
  );
}
