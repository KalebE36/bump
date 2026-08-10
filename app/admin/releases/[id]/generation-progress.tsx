"use client";

import { CircleAlert, CircleCheck, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { buttonVariants } from "@/components/ui/button";
import type { ReleaseGenerationTechnicalLog } from "@/lib/release-generation-progress";
import styles from "./generation-progress.module.css";

const POLL_INTERVAL_MS = 1_500;

type GenerationStatus =
  | "generating"
  | "generation_failed"
  | "draft"
  | "published";

export type GenerationProgressResponse = {
  status: GenerationStatus;
  currentStage: string | null;
  completedStages: string[];
  technicalLogs: ReleaseGenerationTechnicalLog[];
  error: string | null;
};

export type GenerationProgressProps = {
  releaseId: string;
  currentStage: string | null;
  completedStages: string[];
  technicalLogs: ReleaseGenerationTechnicalLog[];
  initialStatus?: GenerationStatus;
  initialError?: string | null;
};

function isGenerationStatus(value: unknown): value is GenerationStatus {
  return (
    value === "generating" ||
    value === "generation_failed" ||
    value === "draft" ||
    value === "published"
  );
}

function readTechnicalLog(
  value: unknown,
): ReleaseGenerationTechnicalLog | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const log = value as Record<string, unknown>;
  const message = typeof log.message === "string" ? log.message.trim() : "";

  if (
    typeof log.at !== "string" ||
    !Number.isFinite(Date.parse(log.at)) ||
    (log.level !== "info" &&
      log.level !== "success" &&
      log.level !== "error") ||
    !message
  ) {
    return null;
  }

  return {
    at: log.at,
    level: log.level,
    message: message.slice(0, 500),
  };
}

function parseGenerationProgressResponse(
  value: unknown,
): GenerationProgressResponse | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const response = value as Record<string, unknown>;

  if (
    !isGenerationStatus(response.status) ||
    (response.currentStage !== null &&
      typeof response.currentStage !== "string") ||
    !Array.isArray(response.completedStages) ||
    !response.completedStages.every((stage) => typeof stage === "string") ||
    (response.error !== null && typeof response.error !== "string")
  ) {
    return null;
  }

  const technicalLogs = Array.isArray(response.technicalLogs)
    ? response.technicalLogs
        .flatMap((log) => {
          const parsed = readTechnicalLog(log);
          return parsed ? [parsed] : [];
        })
        .slice(-200)
    : [];

  return {
    status: response.status,
    currentStage: response.currentStage,
    completedStages: response.completedStages,
    technicalLogs,
    error: response.error,
  };
}

function isSameProgress(
  current: GenerationProgressResponse,
  next: GenerationProgressResponse,
) {
  return (
    current.status === next.status &&
    current.currentStage === next.currentStage &&
    current.error === next.error &&
    current.completedStages.length === next.completedStages.length &&
    current.completedStages.every(
      (stage, index) => stage === next.completedStages[index],
    ) &&
    current.technicalLogs.length === next.technicalLogs.length &&
    current.technicalLogs.every((log, index) => {
      const nextLog = next.technicalLogs[index];
      return (
        log.at === nextLog.at &&
        log.level === nextLog.level &&
        log.message === nextLog.message
      );
    })
  );
}

function logField(message: string, field: string) {
  const match = message.match(
    new RegExp(`(?:^|\\s)${field}=(?:"((?:\\\\.|[^"])*)"|([^\\s]+))`),
  );

  if (!match) {
    return null;
  }

  if (match[1] !== undefined) {
    try {
      return JSON.parse(`"${match[1]}"`) as string;
    } catch {
      return match[1];
    }
  }

  return match[2] ?? null;
}

function logCount(message: string, field: string) {
  const value = logField(message, field);
  const count = value === null ? Number.NaN : Number(value);
  return Number.isSafeInteger(count) && count >= 0 ? count : null;
}

function countLabel(
  count: number | null,
  singular: string,
  plural = `${singular}s`,
) {
  return count === null
    ? plural
    : `${count} ${count === 1 ? singular : plural}`;
}

function readableGenerationLog(message: string) {
  if (message.startsWith("generation.queued")) {
    const repositories = logCount(message, "repositories");
    return `Queued ${countLabel(repositories, "repository", "repositories")} for generation.`;
  }

  if (message.startsWith("range.selected")) {
    const repository = logField(message, "repo");
    const branch = logField(message, "branch");
    const range = logField(message, "range")?.replace("..", " → ");
    return `Selected ${repository ?? "repository"}${branch ? ` on ${branch}` : ""}${range ? ` · ${range}` : ""}.`;
  }

  if (message.startsWith("worker.started")) {
    return "Started the generation worker.";
  }

  if (message.startsWith("range.verify")) {
    const repositories = logCount(message, "repositories");
    return `Checking commit ranges for ${countLabel(repositories, "repository", "repositories")}.`;
  }

  if (message.startsWith("range.verified")) {
    const repository = logField(message, "repo");
    return `Verified the selected range for ${repository ?? "the repository"}.`;
  }

  if (message.startsWith("github.collect ")) {
    const repositories = logCount(message, "repositories");
    return `Reading commits and pull requests from ${countLabel(repositories, "repository", "repositories")}.`;
  }

  if (message.startsWith("github.collected")) {
    const repository = logField(message, "repo");
    const commits = logCount(message, "commits");
    const pullRequests = logCount(message, "pull_requests");
    const files = logCount(message, "files");
    return `Found ${countLabel(commits, "commit")}, ${countLabel(pullRequests, "pull request")}, and ${countLabel(files, "changed file")} in ${repository ?? "the repository"}.`;
  }

  if (message.startsWith("model.request")) {
    const repositories = logCount(message, "repositories");
    const sources = logCount(message, "sources");
    const files = logCount(message, "files");
    return `Analyzing ${countLabel(sources, "source")} and ${countLabel(files, "changed file")} across ${countLabel(repositories, "repository", "repositories")}.`;
  }

  if (message.startsWith("model.completed")) {
    const items = logCount(message, "items");
    const attempts = logCount(message, "attempts");
    return `The model drafted ${countLabel(items, "release item")}${attempts && attempts > 1 ? ` after ${attempts} attempts` : ""}.`;
  }

  if (message.startsWith("sources.classified")) {
    const included = logCount(message, "included");
    const duplicate = logCount(message, "duplicate");
    const internal = logCount(message, "internal");
    return `Reviewed the sources · ${included ?? 0} included, ${duplicate ?? 0} duplicate, ${internal ?? 0} internal.`;
  }

  if (message.startsWith("draft.persist")) {
    const items = logCount(message, "items");
    const sources = logCount(message, "sources");
    return `Saving ${countLabel(items, "release item")} with ${countLabel(sources, "supporting source")}.`;
  }

  if (message.startsWith("draft.ready")) {
    const items = logCount(message, "items");
    return `Draft ready with ${countLabel(items, "release item")}.`;
  }

  if (message.startsWith("generation.failed")) {
    const repository = logField(message, "repo");
    const detail = logField(message, "detail");

    if (detail) {
      return `Generation stopped: ${detail}`;
    }

    return repository
      ? `Generation stopped while processing ${repository}.`
      : "Generation stopped before the draft was ready.";
  }

  return message;
}

function getResponseError(value: unknown) {
  if (!value || typeof value !== "object") {
    return null;
  }

  const error = (value as Record<string, unknown>).error;
  return typeof error === "string" && error.trim() ? error : null;
}

function DocumentAssembly({ active }: { active: boolean }) {
  return (
    <div
      className={styles.artwork}
      data-active={active ? "true" : "false"}
      aria-hidden="true"
    >
      <div className={styles.backSheet} />
      <div className={styles.sheet}>
        <span className={`${styles.block} ${styles.titleBlock}`} />
        <span className={`${styles.block} ${styles.summaryBlock}`} />
        <span className={`${styles.block} ${styles.lineBlock}`} />
        <span className={`${styles.block} ${styles.shortLineBlock}`} />
        <span className={`${styles.block} ${styles.itemBlock}`} />
        <span className={`${styles.block} ${styles.footerBlock}`} />
      </div>
    </div>
  );
}

export function GenerationProgress({
  releaseId,
  currentStage,
  completedStages,
  technicalLogs,
  initialStatus = "generating",
  initialError = null,
}: GenerationProgressProps) {
  const router = useRouter();
  const logListRef = useRef<HTMLOListElement>(null);
  const [progress, setProgress] = useState<GenerationProgressResponse>(() => ({
    status: initialStatus,
    currentStage,
    completedStages: [...completedStages],
    technicalLogs: technicalLogs.map((log) => ({ ...log })),
    error: initialError,
  }));
  const [pollingError, setPollingError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    const editorUrl = `/admin/releases/${encodeURIComponent(releaseId)}?generated=1`;

    function openEditor() {
      active = false;
      router.replace(editorUrl);
      router.refresh();
    }

    if (initialStatus === "draft" || initialStatus === "published") {
      openEditor();
      return () => {
        controller.abort();
      };
    }

    if (initialStatus === "generation_failed") {
      return () => {
        controller.abort();
      };
    }

    async function poll() {
      let shouldPollAgain = true;

      try {
        const response = await fetch(
          `/api/admin/releases/${encodeURIComponent(releaseId)}/generation`,
          {
            cache: "no-store",
            headers: { Accept: "application/json" },
            signal: controller.signal,
          },
        );
        const body: unknown = await response.json();

        if (!response.ok) {
          throw new Error(
            getResponseError(body) ?? "Generation status is unavailable.",
          );
        }

        const nextProgress = parseGenerationProgressResponse(body);

        if (!nextProgress) {
          throw new Error("Generation status returned an unexpected response.");
        }

        if (!active) {
          return;
        }

        setPollingError(null);
        setProgress((current) =>
          isSameProgress(current, nextProgress) ? current : nextProgress,
        );

        if (
          nextProgress.status === "draft" ||
          nextProgress.status === "published"
        ) {
          shouldPollAgain = false;
          openEditor();
        } else if (nextProgress.status === "generation_failed") {
          shouldPollAgain = false;
        }
      } catch (error) {
        if (!active || controller.signal.aborted) {
          return;
        }

        setPollingError(
          error instanceof Error
            ? error.message
            : "Generation status is unavailable.",
        );
      }

      if (active && shouldPollAgain) {
        timeoutId = setTimeout(() => void poll(), POLL_INTERVAL_MS);
      }
    }

    void poll();

    return () => {
      active = false;
      controller.abort();

      if (timeoutId) {
        clearTimeout(timeoutId);
      }
    };
  }, [initialStatus, releaseId, router]);

  const generationFailed = progress.status === "generation_failed";
  const generationComplete =
    progress.status === "draft" || progress.status === "published";
  const errorMessage = generationFailed
    ? progress.error || "The draft could not be generated."
    : pollingError;
  const isWorking = !generationComplete && !generationFailed;
  const visibleStage =
    progress.currentStage ||
    (generationFailed
      ? "No current step was recorded."
      : generationComplete
        ? "Draft complete."
        : "Waiting for the first generation update…");
  const liveMessage = errorMessage
    ? ""
    : generationComplete
      ? "Draft ready. Opening the editor."
      : progress.currentStage
        ? `Generation update: ${progress.currentStage}`
        : "Waiting for the first generation update.";
  const displayedTechnicalLogs: Array<
    Omit<ReleaseGenerationTechnicalLog, "at"> & { at: string | null }
  > = progress.technicalLogs.length
    ? progress.technicalLogs.map((log) => ({
        ...log,
        message: readableGenerationLog(log.message),
      }))
    : [
        {
          at: null,
          level: generationFailed ? "error" : "info",
          message: visibleStage,
        },
      ];

  useEffect(() => {
    const logList = logListRef.current;
    const focusedLog = logList?.querySelector<HTMLElement>(
      '[data-log-focus="true"]',
    );

    if (!logList || !focusedLog) {
      return;
    }

    const frame = requestAnimationFrame(() => {
      const listBounds = logList.getBoundingClientRect();
      const focusedBounds = focusedLog.getBoundingClientRect();
      const top =
        logList.scrollTop +
        focusedBounds.top -
        listBounds.top -
        logList.clientHeight / 2 +
        focusedBounds.height / 2;
      logList.scrollTo({
        top,
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
      });
    });

    return () => cancelAnimationFrame(frame);
  }, [progress.status, progress.technicalLogs.length]);

  return (
    <section
      className="w-full"
      aria-labelledby="generation-progress-title"
      aria-describedby="generation-progress-description"
    >
      <p
        className="sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {liveMessage}
      </p>

      <div
        aria-busy={isWorking}
        className="grid w-full gap-8 md:grid-cols-[11.25rem_minmax(0,1fr)] md:items-center md:gap-12 lg:gap-16 xl:gap-20"
      >
        <div className="flex justify-center md:justify-start">
          <DocumentAssembly active={isWorking} />
        </div>

        <div className="min-w-0">
          <h2
            id="generation-progress-title"
            className="text-xl font-semibold tracking-tight sm:text-2xl"
          >
            {generationFailed
              ? "We couldn’t generate this draft."
              : generationComplete
                ? "Your draft is ready."
                : "Hold on—we’re generating your draft."}
          </h2>
          <p
            id="generation-progress-description"
            className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground"
          >
            {generationFailed
              ? "The steps completed before the interruption are listed below. Start again when you’re ready."
              : generationComplete
                ? "Opening the editor so you can review every generated item."
                : "The editor will open automatically when the draft is ready. It’s safe to leave this page while generation continues."}
          </p>

          {errorMessage ? (
            <div
              role={generationFailed ? "alert" : "status"}
              aria-live={generationFailed ? undefined : "polite"}
              className="mt-6 flex items-start gap-3 border-l-2 border-border pl-4 text-sm leading-6"
            >
              <CircleAlert
                className="mt-1 size-4 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <div>
                <p className="font-medium">
                  {generationFailed
                    ? "Generation failed"
                    : "We can’t check the latest status"}
                </p>
                <p className="mt-1 text-muted-foreground">{errorMessage}</p>
                <Link
                  href="/admin/new"
                  className={buttonVariants({
                    variant: "outline",
                    size: "sm",
                    className: "mt-4",
                  })}
                >
                  Back to new release
                </Link>
              </div>
            </div>
          ) : null}

          <div className={`${styles.logViewport} mt-7`}>
            <ol
              ref={logListRef}
              aria-label="Generation progress"
              tabIndex={0}
              className={styles.logList}
            >
              {displayedTechnicalLogs.map((log, index) => {
                const focusedLog =
                  index === displayedTechnicalLogs.length - 1;
                const activeLog = isWorking && focusedLog;
                const state = activeLog
                  ? "working"
                  : log.level === "error"
                    ? "stopped"
                    : "done";

                return (
                  <li
                    key={`${index}:${log.at ?? "pending"}:${log.message}`}
                    data-log-focus={focusedLog ? "true" : undefined}
                    aria-current={activeLog ? "step" : undefined}
                    className={`${styles.logRow} grid grid-cols-[1.25rem_minmax(0,1fr)] items-start gap-3 py-3 text-xs leading-5`}
                  >
                    <span className="flex size-5 items-center justify-center">
                      {activeLog ? (
                        <LoaderCircle
                          className="size-4 text-foreground motion-safe:animate-spin"
                          aria-hidden="true"
                        />
                      ) : state === "stopped" ? (
                        <CircleAlert
                          className="size-4 text-destructive"
                          aria-hidden="true"
                        />
                      ) : (
                        <CircleCheck
                          className="size-4 text-emerald-600 dark:text-emerald-400"
                          aria-hidden="true"
                        />
                      )}
                      <span className="sr-only">
                        {activeLog
                          ? "In progress:"
                          : state === "stopped"
                            ? "Stopped:"
                            : "Completed:"}
                      </span>
                    </span>
                    <span
                      className={
                        focusedLog || state === "stopped"
                          ? "break-words text-sm text-foreground"
                          : "break-words text-sm text-muted-foreground"
                      }
                    >
                      {log.message}
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      </div>
    </section>
  );
}
