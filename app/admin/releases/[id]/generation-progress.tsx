"use client";

import { CircleAlert } from "lucide-react";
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

function formatLogTime(at: string | null) {
  if (!at) {
    return "--:--:--";
  }

  const date = new Date(at);
  return Number.isFinite(date.getTime())
    ? `${date.toISOString().slice(11, 19)}Z`
    : "--:--:--";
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

  useEffect(() => {
    const logList = logListRef.current;

    if (logList) {
      logList.scrollTop = logList.scrollHeight;
    }
  }, [progress.technicalLogs.length]);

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

  return (
    <section aria-busy={isWorking} className="mx-auto max-w-4xl">
      <p
        className="sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {liveMessage}
      </p>

      <div className="grid overflow-hidden border-y border-dashed border-border bg-muted/20 md:grid-cols-[minmax(17rem,0.8fr)_minmax(0,1.2fr)]">
        <div className="flex items-center justify-center border-b border-border px-6 py-8 md:border-r md:border-b-0 md:py-10">
          <DocumentAssembly active={isWorking} />
        </div>

        <div className="flex flex-col justify-center px-6 py-8 sm:px-8 md:py-10 lg:px-10">
          <p className="text-xs font-semibold tracking-widest text-muted-foreground uppercase">
            {generationFailed
              ? "Generation stopped"
              : generationComplete
                ? "Draft ready"
                : "Draft in progress"}
          </p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
            {generationFailed
              ? "We couldn’t generate this draft."
              : generationComplete
                ? "Your draft is ready."
                : "Hold on—we’re generating your draft."}
          </h2>
          <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">
            {generationFailed
              ? "Your completed work is listed below. Start again when you’re ready."
              : generationComplete
                ? "Opening the editor so you can review every generated item."
                : "The editor will open automatically when the draft is ready. It’s safe to leave this page while generation continues."}
          </p>

          <div className="mt-6 border-y border-border py-4">
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Current step
            </p>
            <p className="mt-2 flex items-start gap-2 text-sm font-medium leading-6">
              {isWorking ? (
                <span
                  className="mt-2.5 size-1.5 shrink-0 rounded-full bg-foreground motion-safe:animate-pulse"
                  aria-hidden="true"
                />
              ) : null}
              {visibleStage}
            </p>
          </div>

          {errorMessage ? (
            <div
              role="alert"
              className="mt-4 flex items-start gap-3 bg-muted/40 px-4 py-3 text-sm leading-6"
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

          <div className="mt-6">
            <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Completed
            </h3>
            {progress.completedStages.length > 0 ? (
              <ol className="mt-3 space-y-2">
                {progress.completedStages.map((stage, index) => (
                  <li
                    key={`${index}:${stage}`}
                    className="flex items-start gap-2 text-sm leading-6 text-muted-foreground"
                  >
                    <Check
                      className="mt-1.5 size-3.5 shrink-0 text-foreground"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                    <span>{stage}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-3 text-sm text-muted-foreground">
                No steps completed yet.
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
