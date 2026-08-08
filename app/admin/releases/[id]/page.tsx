import { asc, eq } from "drizzle-orm";
import { ExternalLink, GitCommitHorizontal, GitPullRequest } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChangelogRelease } from "@/app/_components/changelog-release";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { getDb } from "@/db";
import {
  releaseItems,
  releaseItemSources,
  releases,
  releaseSources,
  repositories,
} from "@/db/schema";
import { requireAdminSession } from "@/lib/auth";
import { AdminShell } from "../../_components/admin-shell";
import { ReleaseEditor } from "./release-editor";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function publicReleasePath(owner: string, repository: string, version: string) {
  return `/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/${encodeURIComponent(version)}`;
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
    .select({
      id: releases.id,
      repositoryId: releases.repositoryId,
      version: releases.version,
      status: releases.status,
      baseSha: releases.baseSha,
      headSha: releases.headSha,
      title: releases.title,
      summary: releases.summary,
      publishedAt: releases.publishedAt,
      createdAt: releases.createdAt,
      generationModel: releases.generationModel,
      promptVersion: releases.promptVersion,
      generationContext: releases.generationContext,
      owner: repositories.owner,
      repository: repositories.name,
    })
    .from(releases)
    .innerJoin(repositories, eq(repositories.id, releases.repositoryId))
    .where(eq(releases.id, id))
    .limit(1);

  if (!release) {
    notFound();
  }

  const [items, sources, sourceLinks] = await Promise.all([
    db
      .select()
      .from(releaseItems)
      .where(eq(releaseItems.releaseId, release.id))
      .orderBy(asc(releaseItems.sortOrder)),
    db
      .select()
      .from(releaseSources)
      .where(eq(releaseSources.releaseId, release.id))
      .orderBy(asc(releaseSources.createdAt)),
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

  const fullName = `${release.owner}/${release.repository}`;
  const publicPath = release.version
    ? publicReleasePath(release.owner, release.repository, release.version)
    : null;
  const releaseLabel = release.version ?? release.title ?? "Draft release";

  return (
    <AdminShell
      eyebrow={release.status === "published" ? "Published release" : "Draft"}
      title={releaseLabel}
      description={`${fullName} · ${release.baseSha.slice(0, 7)}…${release.headSha.slice(0, 7)}`}
      actions={
        publicPath && release.status === "published" ? (
          <Link href={publicPath} className={buttonVariants({ variant: "outline" })}>
            View public release
            <ExternalLink data-icon="inline-end" />
          </Link>
        ) : undefined
      }
    >
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <Link
          href={`/admin/repositories/${release.repositoryId}`}
          className="text-sm text-muted-foreground hover:text-foreground"
        >
          ← {fullName}
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          {release.generationModel ? (
            <Badge variant="outline">{release.generationModel}</Badge>
          ) : null}
          {release.promptVersion ? (
            <Badge variant="outline">{release.promptVersion}</Badge>
          ) : null}
          <Badge
            variant={release.status === "published" ? "secondary" : "outline"}
          >
            {release.status}
          </Badge>
        </div>
      </div>

      {resolvedSearchParams.generated || resolvedSearchParams.saved ? (
        <div
          role="status"
          className="mb-6 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-300"
        >
          {resolvedSearchParams.generated
            ? "Draft generated from the latest GitHub evidence. Review every item before publishing."
            : "Draft saved."}
        </div>
      ) : null}

      {resolvedSearchParams.existing ? (
        <div
          role="status"
          className="mb-6 rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm"
        >
          A draft already exists for this exact GitHub range, so Bump opened it
          instead of spending another generation request.
        </div>
      ) : null}

      {release.status === "draft" ? (
        <ReleaseEditor
          release={{
            id: release.id,
            version: release.version ?? "",
            title: release.title ?? "",
            summary: release.summary ?? "",
            baseSha: release.baseSha,
            headSha: release.headSha,
            createdAt: release.createdAt.toISOString(),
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
          }))}
        />
      ) : (
        <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="rounded-xl border border-border px-5 pt-8 sm:px-8">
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
              titleAs="h1"
            />
          </div>
          <aside className="h-fit rounded-xl border border-border p-5">
            <h2 className="text-sm font-semibold">GitHub evidence</h2>
            <ul className="mt-4 space-y-3">
              {sources.map((source) => (
                <li key={source.id} className="flex items-start gap-2 text-sm">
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
          </aside>
        </div>
      )}
    </AdminShell>
  );
}
