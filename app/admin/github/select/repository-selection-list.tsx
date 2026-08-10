"use client";

import { GitFork, LockKeyhole, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { connectRepositoryAction } from "../actions";

type RepositorySelectionOption = {
  id: number;
  fullName: string;
  defaultBranch: string;
  isPrivate: boolean;
  htmlUrl: string;
  updatedAt: string | null;
};

const updatedDateFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

function formattedUpdatedDate(updatedAt: string | null) {
  if (!updatedAt) {
    return null;
  }

  const date = new Date(updatedAt);

  return Number.isNaN(date.getTime())
    ? null
    : updatedDateFormatter.format(date);
}

export function RepositorySelectionList({
  installationId,
  repositories,
  connectedRepositoryIds,
}: {
  installationId: number;
  repositories: RepositorySelectionOption[];
  connectedRepositoryIds: string[];
}) {
  const [query, setQuery] = useState("");
  const connectedRepositoryIdSet = useMemo(
    () => new Set(connectedRepositoryIds),
    [connectedRepositoryIds],
  );
  const matchingRepositories = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();

    if (!normalizedQuery) {
      return repositories;
    }

    return repositories.filter((repository) =>
      `${repository.fullName} ${repository.defaultBranch}`
        .toLowerCase()
        .includes(normalizedQuery),
    );
  }, [query, repositories]);

  return (
    <section aria-labelledby="available-repositories-heading">
      <div className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2
            id="available-repositories-heading"
            className="text-base font-semibold"
          >
            Repositories
          </h2>
          <p
            className="mt-1 text-sm text-muted-foreground"
            aria-live="polite"
          >
            {matchingRepositories.length === repositories.length
              ? `${repositories.length} total · Newest updated first`
              : `${matchingRepositories.length} of ${repositories.length} repositories`}
          </p>
        </div>

        <div role="search" className="w-full sm:max-w-sm">
          <label htmlFor="repository-search" className="sr-only">
            Search repositories
          </label>
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              id="repository-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
              placeholder="Search repositories"
              autoComplete="off"
              spellCheck={false}
              className="pl-8"
            />
          </div>
        </div>
      </div>

      {matchingRepositories.length > 0 ? (
        <ul className="divide-y divide-border">
          {matchingRepositories.map((repository) => {
            const isConnected = connectedRepositoryIdSet.has(
              String(repository.id),
            );
            const connectAction = connectRepositoryAction.bind(
              null,
              installationId,
              repository.id,
            );
            const updatedDate = formattedUpdatedDate(repository.updatedAt);

            return (
              <li
                key={repository.id}
                className="flex flex-col gap-4 py-5 sm:flex-row sm:items-center"
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <span className="mt-0.5 shrink-0 text-muted-foreground">
                    {repository.isPrivate ? (
                      <LockKeyhole className="size-4" aria-hidden="true" />
                    ) : (
                      <GitFork className="size-4" aria-hidden="true" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <a
                      href={repository.htmlUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="block truncate text-sm font-semibold hover:underline"
                    >
                      {repository.fullName}
                    </a>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Default branch: {repository.defaultBranch}
                      {updatedDate ? (
                        <>
                          {" · "}
                          <time dateTime={repository.updatedAt ?? undefined}>
                            Updated {updatedDate}
                          </time>
                        </>
                      ) : null}
                    </p>
                  </div>
                </div>

                {isConnected ? (
                  <span className="text-sm font-medium text-muted-foreground">
                    Connected
                  </span>
                ) : (
                  <form action={connectAction}>
                    <Button type="submit">Connect</Button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="border-b border-dashed border-border bg-muted/20 px-6 py-12 text-center">
          <Search
            className="mx-auto size-6 text-muted-foreground"
            aria-hidden="true"
          />
          <h3 className="mt-4 text-base font-semibold">
            No matching repositories
          </h3>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">
            Try searching by owner, repository, or default branch.
          </p>
        </div>
      )}
    </section>
  );
}
