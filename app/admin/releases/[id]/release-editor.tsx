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

      <div className="flex flex-col gap-4 border-b border-border pb-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant={mode === "edit" ? "secondary" : "ghost"}
            onClick={() => setMode("edit")}
          >
            <Pencil data-icon="inline-start" />
            Edit
          </Button>
          <Button
            type="button"
            variant={mode === "preview" ? "secondary" : "ghost"}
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
              ? "mt-6 rounded-lg border border-destructive/20 bg-destructive/5 px-4 py-3 text-sm text-destructive"
              : "mt-6 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-300"
          }
        >
          {actionState.message}
        </div>
      ) : null}

      {mode === "preview" ? (
        <div className="mt-10 rounded-xl border border-border bg-background px-5 pt-8 sm:px-8">
          <ChangelogRelease
            release={previewRelease}
            showReadMore={false}
            titleAs="h1"
          />
        </div>
      ) : (
        <div className="mt-8 grid gap-8 xl:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="space-y-8">
            <section className="rounded-xl border border-border p-6">
              <h2 className="text-base font-semibold">Release details</h2>
              <div className="mt-5 grid gap-5 sm:grid-cols-2">
                <div className="space-y-2">
                  <label htmlFor="release-version" className="text-sm font-medium">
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
                <div className="space-y-2 sm:col-span-2">
                  <label htmlFor="release-title" className="text-sm font-medium">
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
                <div className="space-y-2 sm:col-span-2">
                  <label htmlFor="release-summary" className="text-sm font-medium">
                    Summary
                  </label>
                  <Textarea
                    id="release-summary"
                    value={summary}
                    onChange={(event) => setSummary(event.target.value)}
                    className="min-h-28"
                    maxLength={4_000}
                  />
                </div>
              </div>
            </section>

            <section>
              <div className="mb-4 flex items-end justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold">Release items</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Edit, classify, reorder, or remove anything before publishing.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="secondary">{items.length}</Badge>
                  <Button type="button" variant="outline" onClick={addItem}>
                    <Plus data-icon="inline-start" />
                    Add item
                  </Button>
                </div>
              </div>
              {items.length > 0 ? (
                <div className="space-y-4">
                  {items.map((item, index) => {
                    const itemSources = item.sourceIds.flatMap((sourceId) => {
                      const source = sourcesById.get(sourceId);
                      return source ? [source] : [];
                    });

                    return (
                      <article
                        key={item.id}
                        className="rounded-xl border border-border p-5 sm:p-6"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <span className="font-mono text-xs text-muted-foreground">
                            Item {index + 1}
                          </span>
                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              size="icon-sm"
                              variant="ghost"
                              aria-label="Move item up"
                              disabled={index === 0}
                              onClick={() => moveItem(index, -1)}
                            >
                              <ArrowUp />
                            </Button>
                            <Button
                              type="button"
                              size="icon-sm"
                              variant="ghost"
                              aria-label="Move item down"
                              disabled={index === items.length - 1}
                              onClick={() => moveItem(index, 1)}
                            >
                              <ArrowDown />
                            </Button>
                            <Button
                              type="button"
                              size="icon-sm"
                              variant="ghost"
                              aria-label="Remove item"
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

                        <div className="mt-4 grid gap-4 sm:grid-cols-[10rem_minmax(0,1fr)]">
                          <div className="space-y-2">
                            <label
                              htmlFor={`category-${item.id}`}
                              className="text-sm font-medium"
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
                              className="flex h-8 w-full rounded-md border border-input bg-background px-2.5 py-1 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                            >
                              {releaseItemCategories.map((category) => (
                                <option key={category} value={category}>
                                  {categoryLabels[category]}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="space-y-2">
                            <label
                              htmlFor={`title-${item.id}`}
                              className="text-sm font-medium"
                            >
                              Item title
                            </label>
                            <Input
                              id={`title-${item.id}`}
                              value={item.title}
                              onChange={(event) =>
                                updateItem(item.id, {
                                  title: event.target.value,
                                })
                              }
                              maxLength={200}
                            />
                          </div>
                          <div className="space-y-2 sm:col-span-2">
                            <label
                              htmlFor={`description-${item.id}`}
                              className="text-sm font-medium"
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
                              className="min-h-24"
                              maxLength={4_000}
                            />
                          </div>
                        </div>

                        <label className="mt-4 inline-flex items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            checked={item.isBreaking}
                            onChange={(event) =>
                              updateItem(item.id, {
                                isBreaking: event.target.checked,
                              })
                            }
                            className="size-4 rounded border-input accent-foreground"
                          />
                          Breaking change
                        </label>

                        {itemSources.length > 0 ? (
                          <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-border pt-4">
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
                          <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-border pt-4 text-xs text-muted-foreground">
                            <Badge variant="outline">Manual item</Badge>
                            Not linked to GitHub evidence
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">
                  All generated items have been removed. Reload the page to restore
                  unsaved changes, or generate a fresh draft.
                </div>
              )}
            </section>
          </div>

          <aside className="h-fit rounded-xl border border-border p-5 xl:sticky xl:top-20">
            <h2 className="text-sm font-semibold">Source coverage</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              The model could only create copy linked to this GitHub evidence.
            </p>
            <ul className="mt-4 max-h-96 space-y-3 overflow-y-auto pr-1">
              {sources.map((source) => (
                <li key={source.id} className="text-sm">
                  <div className="flex items-start gap-2">
                    {source.kind === "pull_request" ? (
                      <GitPullRequest
                        className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                    ) : (
                      <GitCommitHorizontal
                        className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                    )}
                    <div className="min-w-0">
                      <p className="mb-0.5 truncate text-xs text-muted-foreground">
                        {source.repositoryName}
                      </p>
                      {source.url ? (
                        <a
                          href={source.url}
                          target="_blank"
                          rel="noreferrer"
                          className="line-clamp-2 font-medium hover:underline"
                        >
                          {source.kind === "pull_request" && source.number
                            ? `#${source.number} ${source.title}`
                            : source.title}
                        </a>
                      ) : (
                        <p className="line-clamp-2 font-medium">{source.title}</p>
                      )}
                      {source.author ? (
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {source.author}
                        </p>
                      ) : null}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </aside>
        </div>
      )}

      <div className="sticky bottom-0 z-10 -mx-4 mt-10 border-t border-border bg-background/95 px-4 py-4 backdrop-blur sm:-mx-6 sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">
            Publishing locks this draft and advances all included repository
            cursors.
          </p>
          <EditorActions />
        </div>
      </div>
    </form>
  );
}
