export function ReleaseRangeSkeleton({ rowCount = 3 }: { rowCount?: number }) {
  const visibleRowCount = Math.max(1, Math.min(rowCount, 6));

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="motion-safe:animate-pulse"
    >
      <span className="sr-only">
        Reading repository branches and commit ranges from GitHub…
      </span>

      <section className="flex flex-col gap-3 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-base font-semibold">Repository changes</h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            Reading branches and commit ranges from GitHub…
          </p>
        </div>
        <div className="h-4 w-20 rounded-sm bg-muted" aria-hidden="true" />
      </section>

      <div className="divide-y divide-border">
        {Array.from({ length: visibleRowCount }, (_, index) => (
          <div
            key={index}
            className="flex items-start gap-3 py-5 sm:gap-4 sm:py-6"
            aria-hidden="true"
          >
            <div className="mt-0.5 size-4 shrink-0 rounded-sm bg-muted" />
            <div className="min-w-0 flex-1">
              <div className="h-4 w-40 max-w-1/2 rounded-sm bg-muted" />
              <div className="mt-2.5 flex gap-3">
                <div className="h-3 w-24 rounded-sm bg-muted/80" />
                <div className="h-3 w-32 rounded-sm bg-muted/80" />
              </div>
              <div className="mt-3 h-3 w-28 rounded-sm bg-muted/70" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
