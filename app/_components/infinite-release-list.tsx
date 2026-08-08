"use client";

import { LoaderCircle } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type {
  ChangelogRelease as ChangelogReleaseData,
  ChangelogReleasePage,
} from "@/lib/changelog";
import { ChangelogRelease } from "./changelog-release";

type InfiniteReleaseListProps = {
  initialPage: ChangelogReleasePage;
};

export function InfiniteReleaseList({
  initialPage,
}: InfiniteReleaseListProps) {
  const [releases, setReleases] = useState(initialPage.releases);
  const [nextCursor, setNextCursor] = useState(initialPage.nextCursor);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadingRef = useRef(false);
  const sentinelRef = useRef<HTMLDivElement>(null);

  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingRef.current) {
      return;
    }

    loadingRef.current = true;
    setIsLoading(true);
    setError(null);

    try {
      const searchParams = new URLSearchParams({ cursor: nextCursor });
      const response = await fetch(`/api/releases?${searchParams}`, {
        cache: "no-store",
      });

      if (!response.ok) {
        throw new Error("Unable to load more releases");
      }

      const page = (await response.json()) as ChangelogReleasePage;

      setReleases((currentReleases) => {
        const existingIds = new Set(
          currentReleases.map((release) => release.id),
        );
        const newReleases = page.releases.filter(
          (release: ChangelogReleaseData) => !existingIds.has(release.id),
        );

        return [...currentReleases, ...newReleases];
      });
      setNextCursor(page.nextCursor);
    } catch {
      setError("Something went sideways while loading more releases.");
    } finally {
      loadingRef.current = false;
      setIsLoading(false);
    }
  }, [nextCursor]);

  useEffect(() => {
    const sentinel = sentinelRef.current;

    if (!sentinel || !nextCursor || error) {
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          void loadMore();
        }
      },
      { rootMargin: "600px 0px" },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [error, loadMore, nextCursor]);

  if (releases.length === 0) {
    return (
      <p className="py-16 text-center text-base text-muted-foreground">
        Oops, there&apos;s nothing to be seen.
      </p>
    );
  }

  return (
    <>
      {releases.map((release, index) => (
        <ChangelogRelease
          key={release.id}
          release={release}
          isLatest={index === 0}
        />
      ))}

      {nextCursor ? (
        <div
          ref={sentinelRef}
          className="flex min-h-24 items-center justify-center pb-12"
          aria-live="polite"
        >
          {error ? (
            <div className="text-center">
              <p className="text-sm text-muted-foreground">{error}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-3"
                onClick={() => void loadMore()}
              >
                Try again
              </Button>
            </div>
          ) : isLoading ? (
            <p className="inline-flex items-center gap-2 text-sm text-muted-foreground">
              <LoaderCircle
                className="size-4 animate-spin"
                aria-hidden="true"
              />
              Loading more releases…
            </p>
          ) : (
            <span className="sr-only">More releases load as you scroll.</span>
          )}
        </div>
      ) : (
        <p className="pb-12 text-center text-sm text-muted-foreground">
          You&apos;ve reached the end!
        </p>
      )}
    </>
  );
}
