import {
  and,
  countDistinct,
  desc,
  eq,
  ilike,
  or,
  sql,
} from "drizzle-orm";
import { FileText, Plus, Search } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getDb } from "@/db";
import {
  releaseItems,
  releaseRepositoryRanges,
  releases,
  type ReleaseStatus,
} from "@/db/schema";
import { requireAdminSession } from "@/lib/auth";
import { getDefaultProduct } from "@/lib/products";
import { cn } from "@/lib/utils";
import { AdminShell } from "../_components/admin-shell";
import { ToastFeedback } from "../_components/toast-feedback";
import { DeleteReleaseButton } from "./delete-release-button";

type ReleaseStatusFilter = "all" | ReleaseStatus;

type ReleasesPageProps = {
  searchParams: Promise<{
    deleted?: string | string[];
    error?: string | string[];
    q?: string | string[];
    status?: string | string[];
  }>;
};

const statusFilters: Array<{
  label: string;
  value: ReleaseStatusFilter;
}> = [
  { label: "All", value: "all" },
  { label: "Drafts", value: "draft" },
  { label: "Generating", value: "generating" },
  { label: "Failed", value: "generation_failed" },
  { label: "Published", value: "published" },
];

const deleteErrors: Record<string, string> = {
  delete_failed: "That release could not be deleted. Try again.",
  invalid_release: "That release no longer exists.",
};

const dateFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

const releaseSortDate = sql<string>`case
  when ${releases.status} = 'published' then coalesce(
    ${releases.releaseDate},
    (${releases.publishedAt} at time zone 'UTC')::date,
    (${releases.updatedAt} at time zone 'UTC')::date
  )
  else (${releases.updatedAt} at time zone 'UTC')::date
end`;
const releaseSortTimestamp = sql<Date>`case
  when ${releases.status} = 'published'
    then coalesce(${releases.publishedAt}, ${releases.updatedAt})
  else ${releases.updatedAt}
end`;

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function filterHref(status: ReleaseStatusFilter, query: string) {
  const searchParams = new URLSearchParams();

  if (query) {
    searchParams.set("q", query);
  }

  if (status !== "all") {
    searchParams.set("status", status);
  }

  const serializedSearchParams = searchParams.toString();
  return serializedSearchParams
    ? `/admin/releases?${serializedSearchParams}`
    : "/admin/releases";
}

function releaseDisplayName(release: {
  status: ReleaseStatus;
  title: string | null;
  version: string | null;
}) {
  if (release.status === "generating") {
    return "Generating release";
  }

  if (release.status === "generation_failed") {
    return "Generation failed";
  }

  return release.title ||
    (release.version ? `Release ${release.version}` : "Untitled draft");
}

function releaseStatusLabel(status: ReleaseStatus) {
  switch (status) {
    case "generating":
      return "Generating";
    case "generation_failed":
      return "Failed";
    case "published":
      return "Published";
    case "draft":
      return "Draft";
  }
}

export default async function ReleasesPage({
  searchParams,
}: ReleasesPageProps) {
  await requireAdminSession();

  const [product, resolvedSearchParams] = await Promise.all([
    getDefaultProduct(),
    searchParams,
  ]);
  const rawStatus = firstValue(resolvedSearchParams.status);
  const status: ReleaseStatusFilter =
    rawStatus === "draft" ||
    rawStatus === "generating" ||
    rawStatus === "generation_failed" ||
    rawStatus === "published"
      ? rawStatus
      : "all";
  const query = (firstValue(resolvedSearchParams.q) ?? "").trim().slice(0, 160);
  const deleted = (firstValue(resolvedSearchParams.deleted) ?? "").slice(
    0,
    200,
  );
  const error = firstValue(resolvedSearchParams.error);
  const searchPattern = query ? `%${query}%` : null;
  const matchingReleases = await getDb()
    .select({
      id: releases.id,
      version: releases.version,
      status: releases.status,
      title: releases.title,
      releaseDate: releases.releaseDate,
      publishedAt: releases.publishedAt,
      updatedAt: releases.updatedAt,
      itemCount: countDistinct(releaseItems.id),
      repositoryCount: countDistinct(releaseRepositoryRanges.repositoryId),
    })
    .from(releases)
    .leftJoin(releaseItems, eq(releaseItems.releaseId, releases.id))
    .leftJoin(
      releaseRepositoryRanges,
      eq(releaseRepositoryRanges.releaseId, releases.id),
    )
    .where(
      and(
        eq(releases.productId, product.id),
        status === "all" ? undefined : eq(releases.status, status),
        searchPattern
          ? or(
              ilike(releases.title, searchPattern),
              ilike(releases.version, searchPattern),
              ilike(releases.summary, searchPattern),
            )
          : undefined,
      ),
    )
    .groupBy(releases.id)
    .orderBy(
      desc(releaseSortDate),
      desc(releaseSortTimestamp),
      desc(releases.id),
    );
  const hasFilters = status !== "all" || Boolean(query);

  return (
    <AdminShell
      title="Changelogs"
      description="Manage every draft and published entry in your product changelog."
      actions={
        <Link href="/admin/new" className={buttonVariants()}>
          <Plus data-icon="inline-start" aria-hidden="true" />
          New release
        </Link>
      }
    >
      {deleted ? (
        <ToastFeedback
          id={`release-deleted-${deleted}`}
          variant="success"
          title="Release deleted"
          description={`${deleted} was permanently deleted.`}
          clearQueryParams={["deleted"]}
        />
      ) : null}

      {error ? (
        <ToastFeedback
          id={`release-delete-error-${error}`}
          variant="error"
          title="Couldn’t delete release"
          description={
            deleteErrors[error] ??
            "The changelog could not be updated. Try again."
          }
          clearQueryParams={["error"]}
          duration={7000}
        />
      ) : null}

      <section aria-labelledby="release-library-heading">
        <div className="border-b border-border pb-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 id="release-library-heading" className="text-base font-semibold">
                Releases
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {matchingReleases.length} result
                {matchingReleases.length === 1 ? "" : "s"}
              </p>
            </div>

            <form
              action="/admin/releases"
              method="get"
              role="search"
              className="flex w-full gap-2 sm:max-w-sm"
            >
              {status !== "all" ? (
                <input type="hidden" name="status" value={status} />
              ) : null}
              <label htmlFor="release-search" className="sr-only">
                Search changelog releases
              </label>
              <div className="relative min-w-0 flex-1">
                <Search
                  className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  id="release-search"
                  name="q"
                  type="search"
                  defaultValue={query}
                  maxLength={160}
                  placeholder="Search title or version"
                  className="pl-8"
                />
              </div>
              <Button type="submit" variant="secondary">
                Search
              </Button>
            </form>
          </div>

          <nav
            aria-label="Filter releases by status"
            className="mt-4 flex flex-wrap items-center gap-1"
          >
            {statusFilters.map((filter) => (
              <Link
                key={filter.value}
                href={filterHref(filter.value, query)}
                aria-current={status === filter.value ? "page" : undefined}
                className={buttonVariants({
                  variant: status === filter.value ? "secondary" : "ghost",
                  size: "sm",
                })}
              >
                {filter.label}
              </Link>
            ))}
            {query ? (
              <Link
                href={filterHref(status, "")}
                className={buttonVariants({ variant: "ghost", size: "sm" })}
              >
                Clear search
              </Link>
            ) : null}
          </nav>
        </div>

        {matchingReleases.length === 0 ? (
          <div className="py-14 text-center">
            <FileText
              className="mx-auto size-5 text-muted-foreground"
              aria-hidden="true"
            />
            <h3 className="mt-4 text-base font-semibold">
              {hasFilters ? "No matching releases" : "No releases yet"}
            </h3>
            <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">
              {hasFilters
                ? "Try another search or status to find the changelog entry you need."
                : "Create a release draft to start building your product changelog."}
            </p>
            <Link
              href={hasFilters ? "/admin/releases" : "/admin/new"}
              className={cn(buttonVariants(), "mt-5")}
            >
              {hasFilters ? "Clear filters" : "Create first release"}
            </Link>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {matchingReleases.map((release) => {
              const name = releaseDisplayName(release);
              const date =
                release.status === "published"
                  ? release.releaseDate
                    ? new Date(`${release.releaseDate}T00:00:00.000Z`)
                    : (release.publishedAt ?? release.updatedAt)
                  : release.updatedAt;
              const publicPath =
                release.status === "published" && release.version
                  ? `/releases/${encodeURIComponent(release.version)}`
                  : null;

              return (
                <li
                  key={release.id}
                  className="flex flex-col gap-4 py-5 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/admin/releases/${release.id}`}
                        className="truncate text-sm font-semibold hover:underline"
                      >
                        {name}
                      </Link>
                      <Badge
                        variant={
                          release.status === "generation_failed"
                            ? "destructive"
                            : release.status === "published" ||
                                release.status === "generating"
                              ? "secondary"
                              : "outline"
                        }
                      >
                        {releaseStatusLabel(release.status)}
                      </Badge>
                    </div>
                    <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground">
                      {release.version ? <span>{release.version}</span> : null}
                      <span>
                        {release.status === "published"
                          ? "Published"
                          : release.status === "generating"
                            ? "Progress updated"
                            : release.status === "generation_failed"
                              ? "Stopped"
                              : "Updated"}{" "}
                        {dateFormatter.format(date)}
                      </span>
                      {release.status === "draft" ||
                      release.status === "published" ? (
                        <>
                          <span>
                            {release.itemCount} item
                            {release.itemCount === 1 ? "" : "s"}
                          </span>
                          <span>
                            {release.repositoryCount} repositor
                            {release.repositoryCount === 1 ? "y" : "ies"}
                          </span>
                        </>
                      ) : null}
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-1">
                    <Link
                      href={`/admin/releases/${release.id}`}
                      aria-label={`${release.status === "draft" || release.status === "published" ? "Edit" : "View"} ${name}`}
                      className={buttonVariants({ variant: "ghost", size: "sm" })}
                    >
                      {release.status === "draft" ||
                      release.status === "published"
                        ? "Edit"
                        : "View"}
                    </Link>
                    {publicPath ? (
                      <Link
                        href={publicPath}
                        aria-label={`View ${name} on the public changelog`}
                        className={buttonVariants({
                          variant: "ghost",
                          size: "sm",
                        })}
                      >
                        View
                      </Link>
                    ) : null}
                    {release.status !== "generating" ? (
                      <DeleteReleaseButton
                        releaseId={release.id}
                        releaseName={name}
                        published={release.status === "published"}
                      />
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </AdminShell>
  );
}
