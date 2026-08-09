import { asc, eq } from "drizzle-orm";
import {
  ChevronDown,
  CircleAlert,
  ExternalLink,
  GitCommitHorizontal,
  GitPullRequest,
} from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChangelogRelease } from "@/app/_components/changelog-release";
import { buttonVariants } from "@/components/ui/button";
import { getDb } from "@/db";
import {
  releaseItems,
  releaseItemSources,
  releaseRepositoryRanges,
  releases,
  releaseSources,
  repositories,
} from "@/db/schema";
import { requireAdminSession } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { AdminShell } from "../../_components/admin-shell";
import { ReleaseEditor } from "./release-editor";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type StoredSourceDecision = {
  sourceId: string;
  disposition: "included" | "duplicate" | "internal";
  reason: string;
  representativeSourceId: string | null;
};

function publicReleasePath(version: string) {
  return `/releases/${encodeURIComponent(version)}`;
}

function readSourceDecision(
  context: Record<string, unknown>,
): StoredSourceDecision | null {
  const decision = context.sourceDecision;

  if (!decision || typeof decision !== "object") {
    return null;
  }

  const value = decision as Record<string, unknown>;

  if (
    typeof value.sourceId !== "string" ||
    (value.disposition !== "included" &&
      value.disposition !== "duplicate" &&
      value.disposition !== "internal") ||
    typeof value.reason !== "string" ||
    (value.representativeSourceId !== null &&
      typeof value.representativeSourceId !== "string")
  ) {
    return null;
  }

  return {
    sourceId: value.sourceId,
    disposition: value.disposition as StoredSourceDecision["disposition"],
    reason: value.reason,
    representativeSourceId: value.representativeSourceId,
  };
}

export default async function AdminReleasePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    saved?: string | string[];
    generated?: string | string[];
    existing?: string | string[];
  }>;
}) {
  await requireAdminSession();
  const [{ id }, resolvedSearchParams] = await Promise.all([
    params,
    searchParams,
  ]);

  if (!UUID_PATTERN.test(id)) {
    notFound();
  }

  const db = getDb();
  const [release] = await db
    .select()
    .from(releases)
    .where(eq(releases.id, id))
    .limit(1);

  if (!release) {
    notFound();
  }

  const [ranges, items, sources, sourceLinks] = await Promise.all([
    db
      .select({
        id: releaseRepositoryRanges.id,
        repositoryId: repositories.id,
        owner: repositories.owner,
        repository: repositories.name,
        disconnectedAt: repositories.disconnectedAt,
        branch: releaseRepositoryRanges.branch,
        cursorSha: releaseRepositoryRanges.cursorSha,
        nextCursorSha: releaseRepositoryRanges.nextCursorSha,
        baseSha: releaseRepositoryRanges.baseSha,
        headSha: releaseRepositoryRanges.headSha,
      })
      .from(releaseRepositoryRanges)
      .innerJoin(
        repositories,
        eq(repositories.id, releaseRepositoryRanges.repositoryId),
      )
      .where(eq(releaseRepositoryRanges.releaseId, release.id))
      .orderBy(asc(repositories.owner), asc(repositories.name)),
    db
      .select()
      .from(releaseItems)
      .where(eq(releaseItems.releaseId, release.id))
      .orderBy(asc(releaseItems.sortOrder)),
    db
      .select({
        id: releaseSources.id,
        kind: releaseSources.kind,
        number: releaseSources.number,
        title: releaseSources.title,
        url: releaseSources.url,
        author: releaseSources.author,
        disposition: releaseSources.disposition,
        omissionReason: releaseSources.omissionReason,
        context: releaseSources.context,
        createdAt: releaseSources.createdAt,
        repositoryId: repositories.id,
        repositoryOwner: repositories.owner,
        repositoryName: repositories.name,
      })
      .from(releaseSources)
      .innerJoin(
        releaseRepositoryRanges,
        eq(
          releaseRepositoryRanges.id,
          releaseSources.releaseRepositoryRangeId,
        ),
      )
      .innerJoin(
        repositories,
        eq(repositories.id, releaseRepositoryRanges.repositoryId),
      )
      .where(eq(releaseSources.releaseId, release.id))
      .orderBy(
        asc(repositories.owner),
        asc(repositories.name),
        asc(releaseSources.createdAt),
      ),
    db
      .select({
        itemId: releaseItemSources.releaseItemId,
        sourceId: releaseItemSources.releaseSourceId,
      })
      .from(releaseItemSources)
      .innerJoin(
        releaseItems,
        eq(releaseItems.id, releaseItemSources.releaseItemId),
      )
      .where(eq(releaseItems.releaseId, release.id)),
  ]);
  const sourceIdsByItem = new Map<string, string[]>();

  for (const link of sourceLinks) {
    const sourceIds = sourceIdsByItem.get(link.itemId);

    if (sourceIds) {
      sourceIds.push(link.sourceId);
    } else {
      sourceIdsByItem.set(link.itemId, [link.sourceId]);
    }
  }

  const publicPath = release.version
    ? publicReleasePath(release.version)
    : null;
  const releaseLabel = release.version ?? release.title ?? "Draft release";
  const repositoryLabel = `${ranges.length} repositor${ranges.length === 1 ? "y" : "ies"}`;
  const historicalRanges = ranges.filter(
    (range) => range.nextCursorSha === range.cursorSha,
  );
  const skippedRanges = ranges.filter(
    (range) =>
      range.nextCursorSha !== range.cursorSha &&
      range.cursorSha !== range.baseSha,
  );

  return (
    <AdminShell
      eyebrow={release.status === "published" ? "Published release" : "Draft"}
      title={releaseLabel}
      description={`${repositoryLabel} contributed to this product release.`}
      actions={
        publicPath && release.status === "published" ? (
          <Link
            href={publicPath}
            className={buttonVariants({ variant: "outline" })}
          >
            View public release
            <ExternalLink data-icon="inline-end" />
          </Link>
        ) : undefined
      }
    >
      <div className="mb-6">
        <Link
          href="/admin/new"
          className="text-sm text-muted-foreground hover:text-foreground"
        >
          ← Product releases
        </Link>
      </div>

      <details className="group mb-6 border-y border-border">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-3 text-sm [&::-webkit-details-marker]:hidden">
          <span>
            <span className="font-medium">Release sources</span>
            <span className="ml-2 text-muted-foreground">
              {repositoryLabel}
            </span>
          </span>
          <ChevronDown
            className="size-4 text-muted-foreground transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>
        <div className="divide-y divide-border border-t border-border">
          {ranges.map((range) => {
            const label = (
              <>
                <span className="font-medium">
                  {range.owner}/{range.repository}
                </span>
                <span className="font-mono text-xs text-muted-foreground">
                  {range.nextCursorSha === range.cursorSha
                    ? `Historical ${range.baseSha.slice(0, 7)}…${range.headSha.slice(0, 7)} · cursor stays ${range.cursorSha.slice(0, 7)}`
                    : range.cursorSha !== range.baseSha
                      ? `${range.cursorSha.slice(0, 7)} → (${range.baseSha.slice(0, 7)}…${range.headSha.slice(0, 7)}]`
                      : `${range.baseSha.slice(0, 7)}…${range.headSha.slice(0, 7)}`}
                </span>
              </>
            );
            const className =
              "grid gap-1 py-3 text-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center";

            return range.disconnectedAt ? (
              <span key={range.id} className={cn(className, "opacity-60")}>
                {label}
              </span>
            ) : (
              <Link
                key={range.id}
                href={`/admin/repositories/${range.repositoryId}`}
                className={cn(
                  className,
                  "transition-colors hover:text-muted-foreground",
                )}
              >
                {label}
              </Link>
            );
          })}
          {release.generationModel || release.promptVersion ? (
            <p className="py-3 text-xs text-muted-foreground">
              Generated
              {release.generationModel
                ? ` with ${release.generationModel}`
                : ""}
              {release.promptVersion
                ? ` · prompt ${release.promptVersion}`
                : ""}
            </p>
          ) : null}
        </div>
      </details>

      {release.status === "draft" && historicalRanges.length > 0 ? (
        <div className="mb-6 flex items-start gap-3 rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm leading-6">
          <GitCommitHorizontal
            className="mt-1 size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <p>
            This draft includes historical commits from {historicalRanges.length}{" "}
            repositor{historicalRanges.length === 1 ? "y" : "ies"}. Publishing
            keeps their saved cursors unchanged.
          </p>
        </div>
      ) : null}

      {release.status === "draft" && skippedRanges.length > 0 ? (
        <div
          role="alert"
          className="mb-6 flex items-start gap-3 rounded-lg border border-amber-500/25 bg-amber-500/10 px-4 py-3 text-sm leading-6 text-amber-900 dark:text-amber-200"
        >
          <CircleAlert className="mt-1 size-4 shrink-0" aria-hidden="true" />
          <p>
            This draft uses a custom forward start for {skippedRanges.length}{" "}
            repositor{skippedRanges.length === 1 ? "y" : "ies"}. Publishing
            advances each cursor to its selected end, permanently skipping the
            commits between the saved cursor and custom start.
          </p>
        </div>
      ) : null}

      {resolvedSearchParams.generated || resolvedSearchParams.saved ? (
        <div
          role="status"
          className="mb-6 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-300"
        >
          {resolvedSearchParams.generated
            ? "Draft generated from the selected GitHub repositories. Review every item before publishing."
            : "Draft saved."}
        </div>
      ) : null}

      {resolvedSearchParams.existing ? (
        <div
          role="status"
          className="mb-6 rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm"
        >
          A draft already exists for this exact set of repository ranges, so
          Bump opened it instead of spending another generation request.
        </div>
      ) : null}

      {release.status === "draft" ? (
        <ReleaseEditor
          release={{
            id: release.id,
            version: release.version ?? "",
            title: release.title ?? "",
            summary: release.summary ?? "",
            createdAt: release.createdAt.toISOString(),
            repositoryRanges: ranges.map((range) => ({
              repositoryId: range.repositoryId,
              fullName: `${range.owner}/${range.repository}`,
              baseSha: range.baseSha,
              headSha: range.headSha,
            })),
          }}
          initialItems={items.map((item) => ({
            id: item.id,
            category: item.category,
            title: item.title ?? "",
            description: item.description,
            isBreaking: item.isBreaking,
            sourceIds: sourceIdsByItem.get(item.id) ?? [],
          }))}
          sources={sources.map((source) => ({
            id: source.id,
            kind: source.kind,
            number: source.number,
            title: source.title,
            url: source.url,
            author: source.author,
            repositoryId: source.repositoryId,
            repositoryName: `${source.repositoryOwner}/${source.repositoryName}`,
            disposition: source.disposition,
            omissionReason: source.omissionReason,
            decision: readSourceDecision(source.context),
          }))}
        />
      ) : (
        <div className="space-y-10">
          <div className="min-w-0">
            <ChangelogRelease
              release={{
                id: release.id,
                version: release.version ?? "Release",
                title: release.title ?? "Release notes",
                description: release.summary ?? "",
                publishedAt:
                  release.publishedAt?.toISOString() ??
                  release.createdAt.toISOString(),
                href: publicPath ?? undefined,
                items: items.map((item) => ({
                  id: item.id,
                  category: item.category,
                  title: item.title,
                  description: item.description,
                  isBreaking: item.isBreaking,
                })),
              }}
              showReadMore={false}
              titleAs="h2"
            />
          </div>
          <details className="group border-y border-border">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-4 text-sm [&::-webkit-details-marker]:hidden">
              <span className="font-semibold">GitHub evidence</span>
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                {sources.length}
                <ChevronDown
                  className="size-4 transition-transform group-open:rotate-180"
                  aria-hidden="true"
                />
              </span>
            </summary>
            <ul className="max-h-[32rem] divide-y divide-border overflow-y-auto border-t border-border">
              {sources.map((source) => (
                <li key={source.id} className="flex items-start gap-2 py-3 text-sm">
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
                      {source.repositoryOwner}/{source.repositoryName}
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
                </li>
              ))}
            </ul>
          </details>
        </div>
      )}
    </AdminShell>
  );
}
