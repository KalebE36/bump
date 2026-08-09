"use client";

import {
  ArrowDown,
  ArrowUp,
  Eye,
  GitCommitHorizontal,
  GitPullRequest,
  Pencil,
  Plus,
  Save,
  Send,
  Trash2,
} from "lucide-react";
import { useActionState, useMemo, useState } from "react";
import { useFormStatus } from "react-dom";
import { ChangelogRelease } from "@/app/_components/changelog-release";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  releaseItemCategories,
  type ReleaseItemCategory,
} from "@/db/schema";
import {
  updateReleaseAction,
  type ReleaseEditorActionState,
} from "../actions";

type EditorSource = {
  id: string;
  kind: "pull_request" | "commit";
  number: number | null;
  title: string;
  url: string | null;
  author: string | null;
  repositoryId: string;
  repositoryName: string;
  disposition: "included" | "omitted";
  omissionReason: string | null;
  decision: {
    sourceId: string;
    disposition: "included" | "duplicate" | "internal";
    reason: string;
    representativeSourceId: string | null;
  } | null;
};

type EditorItem = {
  id: string;
  category: ReleaseItemCategory;
  title: string;
  description: string;
  isBreaking: boolean;
  sourceIds: string[];
};

type ReleaseEditorProps = {
  release: {
    id: string;
    version: string;
    title: string;
    summary: string;
    createdAt: string;
    repositoryRanges: Array<{
      repositoryId: string;
      fullName: string;
      baseSha: string;
      headSha: string;
    }>;
  };
  initialItems: EditorItem[];
  sources: EditorSource[];
};

const categoryLabels: Record<ReleaseItemCategory, string> = {
  added: "Added",
  changed: "Changed",
  deprecated: "Deprecated",
  removed: "Removed",
  fixed: "Fixed",
  security: "Security",
};

const initialActionState: ReleaseEditorActionState = {
  status: "idle",
  message: null,
};

function EditorActions() {
  const { pending } = useFormStatus();

  return (
    <div className="flex flex-wrap justify-end gap-2">
      <Button
        type="submit"
        name="intent"
        value="save"
        variant="outline"
        disabled={pending}
      >
        <Save data-icon="inline-start" />
        {pending ? "Working…" : "Save draft"}
      </Button>
      <Button
        type="submit"
        name="intent"
        value="publish"
        disabled={pending}
      >
        <Send data-icon="inline-start" />
        {pending ? "Working…" : "Publish release"}
      </Button>
    </div>
  );
}

export function ReleaseEditor({
  release,
  initialItems,
  sources,
}: ReleaseEditorProps) {
  const [mode, setMode] = useState<"edit" | "preview">("edit");
  const [version, setVersion] = useState(release.version);
  const [title, setTitle] = useState(release.title);
  const [summary, setSummary] = useState(release.summary);
  const [items, setItems] = useState(initialItems);
  const updateAction = updateReleaseAction.bind(null, release.id);
  const [actionState, formAction] = useActionState(
    updateAction,
    initialActionState,
  );
  const sourcesById = useMemo(
    () => new Map(sources.map((source) => [source.id, source])),
    [sources],
  );
  const representedSourceIds = useMemo(
    () => new Set(items.flatMap((item) => item.sourceIds)),
    [items],
  );
  const sourceCoverage = useMemo(
    () => ({
      represented: sources.filter((source) =>
        representedSourceIds.has(source.id),
      ).length,
      duplicate: sources.filter(
        (source) => source.decision?.disposition === "duplicate",
      ).length,
      internal: sources.filter(
        (source) => source.decision?.disposition === "internal",
      ).length,
      notEvaluated: sources.filter((source) => source.decision === null).length,
    }),
    [representedSourceIds, sources],
  );
  const pullRequestCount = sources.filter(
    (source) => source.kind === "pull_request",
  ).length;
  const commitCount = sources.filter(
    (source) => source.kind === "commit",
  ).length;
  const previewRelease = {
    id: release.id,
    version: version || "Draft",
    title: title || "Untitled release",
    description: summary || "Add a short overview of this release.",
    publishedAt: release.createdAt,
    items: items.map((item) => ({
      id: item.id,
      category: item.category,
      title: item.title || "Untitled change",
      description: item.description,
      isBreaking: item.isBreaking,
    })),
  };

  function updateItem(itemId: string, update: Partial<EditorItem>) {
    setItems((currentItems) =>
      currentItems.map((item) =>
        item.id === itemId ? { ...item, ...update } : item,
      ),
    );
  }

  function moveItem(index: number, direction: -1 | 1) {
    setItems((currentItems) => {
      const destination = index + direction;

      if (destination < 0 || destination >= currentItems.length) {
        return currentItems;
      }

      const nextItems = [...currentItems];
      [nextItems[index], nextItems[destination]] = [
        nextItems[destination],
        nextItems[index],
      ];
      return nextItems;
    });
  }

  function addItem() {
    setItems((currentItems) => [
      ...currentItems,
      {
        id: `new:${crypto.randomUUID()}`,
        category: "changed",
        title: "",
        description: "",
        isBreaking: false,
        sourceIds: [],
      },
    ]);
  }

  return (
    <form action={formAction}>
      <input type="hidden" name="version" value={version} />
      <input type="hidden" name="title" value={title} />
      <input type="hidden" name="summary" value={summary} />
      <input
        type="hidden"
        name="items"
        value={JSON.stringify(
          items.map((item) => ({
            id: item.id,
            category: item.category,
            title: item.title,
            description: item.description,
            isBreaking: item.isBreaking,
          })),
        )}
      />

      <div className="flex flex-col gap-3 border-b border-border pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div
          className="flex w-fit items-center gap-1 rounded-md bg-muted/60 p-1"
          role="group"
          aria-label="Editor view"
        >
          <Button
            type="button"
            size="sm"
            variant={mode === "edit" ? "secondary" : "ghost"}
            aria-pressed={mode === "edit"}
            onClick={() => setMode("edit")}
          >
            <Pencil data-icon="inline-start" />
            Edit
          </Button>
          <Button
            type="button"
            size="sm"
            variant={mode === "preview" ? "secondary" : "ghost"}
            aria-pressed={mode === "preview"}
            onClick={() => setMode("preview")}
          >
            <Eye data-icon="inline-start" />
            Public preview
          </Button>
        </div>
        <p className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <GitPullRequest className="size-4" aria-hidden="true" />
            {pullRequestCount} PR{pullRequestCount === 1 ? "" : "s"}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <GitCommitHorizontal className="size-4" aria-hidden="true" />
            {commitCount} commit{commitCount === 1 ? "" : "s"}
          </span>
          <span className="font-mono text-xs">
            {release.repositoryRanges.length} repo
            {release.repositoryRanges.length === 1 ? "" : "s"}
          </span>
        </p>
      </div>

      {actionState.message ? (
        <div
          role={actionState.status === "error" ? "alert" : "status"}
          className={
            actionState.status === "error"
              ? "mt-6 border-y border-destructive/20 bg-destructive/5 px-4 py-3 text-sm text-destructive"
              : "mt-6 border-y border-emerald-500/20 bg-emerald-500/5 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-300"
          }
        >
          {actionState.message}
        </div>
      ) : null}

      {mode === "preview" ? (
        <div className="mt-10">
          <ChangelogRelease
            release={previewRelease}
            showReadMore={false}
            titleAs="h2"
          />
        </div>
      ) : (
        <div className="mt-8 space-y-10">
          <section
            aria-labelledby="release-details-heading"
            className="border-y border-border"
          >
            <div className="grid gap-5 py-6 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-8">
              <div>
                <h2
                  id="release-details-heading"
                  className="text-sm font-semibold"
                >
                  Release details
                </h2>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  Public heading and overview
                </p>
              </div>
              <div className="grid gap-4">
                <div className="grid gap-4 sm:grid-cols-[8rem_minmax(0,1fr)]">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="release-version"
                      className="text-xs font-medium"
                    >
                      Version
                    </label>
                    <Input
                      id="release-version"
                      value={version}
                      onChange={(event) => setVersion(event.target.value)}
                      placeholder="v1.0.0"
                      maxLength={80}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="release-title"
                      className="text-xs font-medium"
                    >
                      Title
                    </label>
                    <Input
                      id="release-title"
                      value={title}
                      onChange={(event) => setTitle(event.target.value)}
                      placeholder="What changed in this release?"
                      maxLength={160}
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor="release-summary"
                    className="text-xs font-medium"
                  >
                    Summary
                  </label>
                  <Textarea
                    id="release-summary"
                    value={summary}
                    onChange={(event) => setSummary(event.target.value)}
                    className="min-h-20"
                    maxLength={4_000}
                  />
                </div>
              </div>
            </div>
          </section>

          <section aria-labelledby="release-items-heading">
            <div className="mb-4 flex items-end justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <h2
                    id="release-items-heading"
                    className="text-base font-semibold"
                  >
                    Release items
                  </h2>
                  <Badge variant="secondary">{items.length}</Badge>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  Edit, classify, reorder, or remove changes before publishing.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={addItem}
              >
                <Plus data-icon="inline-start" />
                Add item
              </Button>
            </div>

            {items.length > 0 ? (
              <div className="divide-y divide-border border-y border-border">
                {items.map((item, index) => {
                  const itemSources = item.sourceIds.flatMap((sourceId) => {
                    const source = sourcesById.get(sourceId);
                    return source ? [source] : [];
                  });

                  return (
                    <article
                      key={item.id}
                      className="grid gap-5 py-5 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-8"
                    >
                      <div>
                        <span className="font-mono text-xs text-muted-foreground">
                          Item {index + 1}
                        </span>
                        <div className="mt-3 space-y-3">
                          <div className="space-y-1.5">
                            <label
                              htmlFor={`category-${item.id}`}
                              className="text-xs font-medium"
                            >
                              Category
                            </label>
                            <select
                              id={`category-${item.id}`}
                              value={item.category}
                              onChange={(event) =>
                                updateItem(item.id, {
                                  category: event.target
                                    .value as ReleaseItemCategory,
                                })
                              }
                              className="flex h-7 w-full rounded-md border border-input bg-background px-2 py-1 text-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                            >
                              {releaseItemCategories.map((category) => (
                                <option key={category} value={category}>
                                  {categoryLabels[category]}
                                </option>
                              ))}
                            </select>
                          </div>
                          <label className="inline-flex items-center gap-2 text-xs">
                            <input
                              type="checkbox"
                              checked={item.isBreaking}
                              onChange={(event) =>
                                updateItem(item.id, {
                                  isBreaking: event.target.checked,
                                })
                              }
                              className="size-3.5 rounded border-input accent-foreground"
                            />
                            Breaking change
                          </label>
                        </div>
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center justify-between gap-3">
                          <label
                            htmlFor={`title-${item.id}`}
                            className="text-xs font-medium"
                          >
                            Item title
                          </label>
                          <div
                            className="flex items-center gap-0.5"
                            role="group"
                            aria-label={`Actions for item ${index + 1}`}
                          >
                            <Button
                              type="button"
                              size="icon-xs"
                              variant="ghost"
                              aria-label={`Move item ${index + 1} up`}
                              disabled={index === 0}
                              onClick={() => moveItem(index, -1)}
                            >
                              <ArrowUp />
                            </Button>
                            <Button
                              type="button"
                              size="icon-xs"
                              variant="ghost"
                              aria-label={`Move item ${index + 1} down`}
                              disabled={index === items.length - 1}
                              onClick={() => moveItem(index, 1)}
                            >
                              <ArrowDown />
                            </Button>
                            <Button
                              type="button"
                              size="icon-xs"
                              variant="ghost"
                              aria-label={`Remove item ${index + 1}`}
                              onClick={() =>
                                setItems((currentItems) =>
                                  currentItems.filter(
                                    (candidate) => candidate.id !== item.id,
                                  ),
                                )
                              }
                            >
                              <Trash2 />
                            </Button>
                          </div>
                        </div>
                        <Input
                          id={`title-${item.id}`}
                          value={item.title}
                          onChange={(event) =>
                            updateItem(item.id, {
                              title: event.target.value,
                            })
                          }
                          className="mt-1.5"
                          maxLength={200}
                        />

                        <div className="mt-3 space-y-1.5">
                          <label
                            htmlFor={`description-${item.id}`}
                            className="text-xs font-medium"
                          >
                            Description
                          </label>
                          <Textarea
                            id={`description-${item.id}`}
                            value={item.description}
                            onChange={(event) =>
                              updateItem(item.id, {
                                description: event.target.value,
                              })
                            }
                            className="min-h-16"
                            maxLength={4_000}
                          />
                        </div>

                        {itemSources.length > 0 ? (
                          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border/70 pt-3">
                            <span className="text-xs text-muted-foreground">
                              Evidence
                            </span>
                            {itemSources.map((source) => {
                              const label =
                                source.kind === "pull_request"
                                  ? `${source.repositoryName} · PR #${source.number}`
                                  : source.title;

                              return source.url ? (
                                <a
                                  key={source.id}
                                  href={source.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-xs font-medium hover:underline"
                                  title={source.title}
                                >
                                  {label}
                                </a>
                              ) : (
                                <span key={source.id} className="text-xs">
                                  {label}
                                </span>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border/70 pt-3 text-xs text-muted-foreground">
                            <Badge variant="outline">Manual item</Badge>
                            Not linked to GitHub evidence
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div
                role="status"
                className="border-y border-dashed border-border bg-muted/20 px-6 py-8 text-center text-sm text-muted-foreground"
              >
                All generated items have been removed. Reload the page to restore
                unsaved changes, or generate a fresh draft.
              </div>
            )}
          </section>

          <details className="border-y border-border">
            <summary className="cursor-pointer py-4 text-sm font-semibold marker:text-muted-foreground">
              Source coverage
              <span className="ml-2 font-normal text-muted-foreground">
                {sourceCoverage.represented} of {sources.length} represented
              </span>
            </summary>
            <div className="border-t border-border py-5">
              <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
                Every evaluated source is either represented, deduplicated, or
                marked internal with a concrete reason.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Badge variant="secondary">
                  {sourceCoverage.represented} represented
                </Badge>
                {sourceCoverage.duplicate > 0 ? (
                  <Badge variant="outline">
                    {sourceCoverage.duplicate} duplicate
                  </Badge>
                ) : null}
                {sourceCoverage.internal > 0 ? (
                  <Badge variant="outline">
                    {sourceCoverage.internal} internal
                  </Badge>
                ) : null}
                {sourceCoverage.notEvaluated > 0 ? (
                  <Badge variant="outline">
                    {sourceCoverage.notEvaluated} not evaluated
                  </Badge>
                ) : null}
              </div>

              {sources.length > 0 ? (
                <ul className="mt-5 max-h-[32rem] divide-y divide-border overflow-y-auto border-y border-border pr-1">
                  {sources.map((source) => {
                    const isRepresented = representedSourceIds.has(source.id);
                    const coverageLabel = isRepresented
                      ? "Included"
                      : source.decision?.disposition === "duplicate"
                        ? "Duplicate"
                        : source.decision?.disposition === "internal"
                          ? "Internal"
                          : source.decision?.disposition === "included"
                            ? "Removed"
                            : "Not evaluated";
                    const coverageReason = isRepresented
                      ? null
                      : source.decision?.disposition === "included"
                        ? source.omissionReason ??
                          "No longer linked to a release item in this edit."
                        : source.decision?.reason ??
                          source.omissionReason ??
                          "Not linked to a release item.";

                    return (
                      <li
                        key={source.id}
                        className="grid gap-2 py-3 text-sm sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-8"
                      >
                        <div className="flex min-w-0 items-center gap-2 text-muted-foreground">
                          {source.kind === "pull_request" ? (
                            <GitPullRequest
                              className="size-3.5 shrink-0"
                              aria-hidden="true"
                            />
                          ) : (
                            <GitCommitHorizontal
                              className="size-3.5 shrink-0"
                              aria-hidden="true"
                            />
                          )}
                          <span
                            className="truncate text-xs"
                            title={source.repositoryName}
                          >
                            {source.repositoryName}
                          </span>
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            {source.url ? (
                              <a
                                href={source.url}
                                target="_blank"
                                rel="noreferrer"
                                className="min-w-0 font-medium hover:underline"
                              >
                                {source.kind === "pull_request" && source.number
                                  ? `#${source.number} ${source.title}`
                                  : source.title}
                              </a>
                            ) : (
                              <p className="min-w-0 font-medium">
                                {source.title}
                              </p>
                            )}
                            <Badge
                              variant={isRepresented ? "secondary" : "outline"}
                              className="h-4 px-1.5 text-[10px]"
                            >
                              {coverageLabel}
                            </Badge>
                          </div>
                          {source.author ? (
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {source.author}
                            </p>
                          ) : null}
                          {coverageReason ? (
                            <p className="mt-1 text-xs leading-5 text-muted-foreground">
                              {coverageReason}
                            </p>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p
                  role="status"
                  className="mt-5 border-y border-dashed border-border bg-muted/20 px-4 py-6 text-center text-sm text-muted-foreground"
                >
                  No source evidence is attached to this release.
                </p>
              )}
            </div>
          </details>
        </div>
      )}

      <div className="sticky bottom-0 z-10 -mx-4 mt-10 border-t border-border bg-background/95 px-4 py-4 backdrop-blur sm:-mx-6 sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">
            Publishing locks this draft. Forward ranges advance to their
            selected end; historical ranges keep their saved cursor.
          </p>
          <EditorActions />
        </div>
      </div>
    </form>
  );
}
