import type { ReleaseGenerationContext } from "@/db/schema";

export const RELEASE_GENERATION_STALE_AFTER_MS = 10 * 60 * 1_000;
export const RELEASE_GENERATION_INTERRUPTED_MESSAGE =
  "Generation was interrupted before it could finish. Return to release setup and try again.";

export const releaseGenerationStageKeys = [
  "queued",
  "validating",
  "collecting",
  "analyzing",
  "saving",
  "completed",
] as const;

export type ReleaseGenerationStageKey =
  (typeof releaseGenerationStageKeys)[number];

export type ReleaseGenerationLog = {
  key: ReleaseGenerationStageKey;
  label: string;
  at: string;
};

export const releaseGenerationTechnicalLogLevels = [
  "info",
  "success",
  "error",
] as const;

export type ReleaseGenerationTechnicalLogLevel =
  (typeof releaseGenerationTechnicalLogLevels)[number];

export type ReleaseGenerationTechnicalLog = {
  at: string;
  level: ReleaseGenerationTechnicalLogLevel;
  message: string;
};

const MAX_TECHNICAL_LOGS = 200;
const MAX_TECHNICAL_LOG_MESSAGE_LENGTH = 500;

export type ReleaseGenerationProgress = {
  requestKey: string;
  status: "generating" | "completed" | "failed";
  currentStage: ReleaseGenerationStageKey;
  message: string;
  requestedRepositoryCount: number;
  startedAt: string;
  updatedAt: string;
  completedAt: string | null;
  logs: ReleaseGenerationLog[];
  technicalLogs: ReleaseGenerationTechnicalLog[];
  errorCode: string | null;
  errorRepositoryId: string | null;
  errorMessage: string | null;
};

type StartReleaseGenerationProgressInput = {
  requestKey: string;
  requestedRepositoryCount: number;
  technicalMessage?: string;
  now?: Date;
};

type AdvanceReleaseGenerationProgressOptions = {
  technicalMessage?: string;
  technicalLevel?: ReleaseGenerationTechnicalLogLevel;
  now?: Date;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStageKey(value: unknown): value is ReleaseGenerationStageKey {
  return (
    typeof value === "string" &&
    releaseGenerationStageKeys.includes(value as ReleaseGenerationStageKey)
  );
}

function isTechnicalLogLevel(
  value: unknown,
): value is ReleaseGenerationTechnicalLogLevel {
  return (
    typeof value === "string" &&
    releaseGenerationTechnicalLogLevels.includes(
      value as ReleaseGenerationTechnicalLogLevel,
    )
  );
}

function normalizeTechnicalLogMessage(message: string) {
  return message
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_TECHNICAL_LOG_MESSAGE_LENGTH);
}

function readTechnicalLog(
  value: unknown,
): ReleaseGenerationTechnicalLog | null {
  if (!isRecord(value)) {
    return null;
  }

  const message =
    typeof value.message === "string"
      ? normalizeTechnicalLogMessage(value.message)
      : "";

  if (
    typeof value.at !== "string" ||
    !Number.isFinite(Date.parse(value.at)) ||
    !message
  ) {
    return null;
  }

  return {
    at: value.at,
    level: isTechnicalLogLevel(value.level) ? value.level : "info",
    message,
  };
}

function readLog(value: unknown): ReleaseGenerationLog | null {
  if (!isRecord(value)) {
    return null;
  }

  if (
    !isStageKey(value.key) ||
    typeof value.label !== "string" ||
    typeof value.at !== "string"
  ) {
    return null;
  }

  return {
    key: value.key,
    label: value.label,
    at: value.at,
  };
}

export function startReleaseGenerationProgress({
  requestKey,
  requestedRepositoryCount,
  technicalMessage,
  now = new Date(),
}: StartReleaseGenerationProgressInput): ReleaseGenerationProgress {
  const at = now.toISOString();
  const message = "Preparing the selected repositories";
  const initialTechnicalMessage = normalizeTechnicalLogMessage(
    technicalMessage ??
      `generation.queued repositories=${requestedRepositoryCount}`,
  );

  return {
    requestKey,
    status: "generating",
    currentStage: "queued",
    message,
    requestedRepositoryCount,
    startedAt: at,
    updatedAt: at,
    completedAt: null,
    logs: [{ key: "queued", label: message, at }],
    technicalLogs: [
      { at, level: "info", message: initialTechnicalMessage },
    ],
    errorCode: null,
    errorRepositoryId: null,
    errorMessage: null,
  };
}

export function advanceReleaseGenerationProgress(
  progress: ReleaseGenerationProgress,
  stage: ReleaseGenerationStageKey,
  message: string,
  {
    technicalMessage = message,
    technicalLevel = stage === "completed" ? "success" : "info",
    now = new Date(),
  }: AdvanceReleaseGenerationProgressOptions = {},
): ReleaseGenerationProgress {
  const at = now.toISOString();
  const logs = progress.logs.some((log) => log.key === stage)
    ? progress.logs.map((log) =>
        log.key === stage ? { ...log, label: message, at } : log,
      )
    : [...progress.logs, { key: stage, label: message, at }];

  return appendReleaseGenerationTechnicalLog(
    {
      ...progress,
      status: stage === "completed" ? "completed" : "generating",
      currentStage: stage,
      message,
      updatedAt: at,
      completedAt: stage === "completed" ? at : null,
      logs,
      errorCode: null,
      errorRepositoryId: null,
      errorMessage: null,
    },
    {
      at: now,
      level: technicalLevel,
      message: technicalMessage,
    },
  );
}

export function appendReleaseGenerationTechnicalLog(
  progress: ReleaseGenerationProgress,
  {
    message,
    level = "info",
    at = new Date(),
  }: {
    message: string;
    level?: ReleaseGenerationTechnicalLogLevel;
    at?: Date;
  },
): ReleaseGenerationProgress {
  const normalizedMessage = normalizeTechnicalLogMessage(message);

  if (!normalizedMessage) {
    return progress;
  }

  const timestamp = at.toISOString();

  return {
    ...progress,
    updatedAt: timestamp,
    technicalLogs: [
      ...progress.technicalLogs,
      { at: timestamp, level, message: normalizedMessage },
    ].slice(-MAX_TECHNICAL_LOGS),
  };
}

export function failReleaseGenerationProgress(
  progress: ReleaseGenerationProgress,
  {
    code,
    repositoryId,
    message,
    technicalMessage,
  }: {
    code: string;
    repositoryId?: string;
    message: string;
    technicalMessage?: string;
  },
  now = new Date(),
): ReleaseGenerationProgress {
  const at = now.toISOString();

  return appendReleaseGenerationTechnicalLog(
    {
      ...progress,
      status: "failed",
      message,
      updatedAt: at,
      completedAt: at,
      errorCode: code,
      errorRepositoryId: repositoryId ?? null,
      errorMessage: message,
    },
    {
      at: now,
      level: "error",
      message:
        technicalMessage ??
        `generation.failed code=${code}${repositoryId ? ` repository=${repositoryId}` : ""}`,
    },
  );
}

export function isReleaseGenerationTimestampStale(
  updatedAt: string | Date,
  now = Date.now(),
) {
  const lastUpdate =
    updatedAt instanceof Date ? updatedAt.getTime() : Date.parse(updatedAt);

  return (
    !Number.isFinite(lastUpdate) ||
    now - lastUpdate >= RELEASE_GENERATION_STALE_AFTER_MS
  );
}

export function readReleaseGenerationProgress(
  context: ReleaseGenerationContext,
): ReleaseGenerationProgress | null {
  const value = context.generationProgress;

  if (!isRecord(value)) {
    return null;
  }

  const logs = Array.isArray(value.logs)
    ? value.logs.flatMap((log) => {
        const parsed = readLog(log);
        return parsed ? [parsed] : [];
      })
    : [];
  const technicalLogs = Array.isArray(value.technicalLogs)
    ? value.technicalLogs
        .flatMap((log) => {
          const parsed = readTechnicalLog(log);
          return parsed ? [parsed] : [];
        })
        .slice(-MAX_TECHNICAL_LOGS)
    : logs
        .flatMap((log) => {
          const parsed = readTechnicalLog({
            at: log.at,
            level: log.key === "completed" ? "success" : "info",
            message: log.label,
          });
          return parsed ? [parsed] : [];
        })
        .slice(-MAX_TECHNICAL_LOGS);

  if (
    typeof value.requestKey !== "string" ||
    (value.status !== "generating" &&
      value.status !== "completed" &&
      value.status !== "failed") ||
    !isStageKey(value.currentStage) ||
    typeof value.message !== "string" ||
    typeof value.requestedRepositoryCount !== "number" ||
    typeof value.startedAt !== "string" ||
    typeof value.updatedAt !== "string" ||
    (value.completedAt !== null && typeof value.completedAt !== "string") ||
    (value.errorCode !== null && typeof value.errorCode !== "string") ||
    (value.errorRepositoryId !== null &&
      typeof value.errorRepositoryId !== "string") ||
    (value.errorMessage !== null && typeof value.errorMessage !== "string")
  ) {
    return null;
  }

  return {
    requestKey: value.requestKey,
    status: value.status,
    currentStage: value.currentStage,
    message: value.message,
    requestedRepositoryCount: value.requestedRepositoryCount,
    startedAt: value.startedAt,
    updatedAt: value.updatedAt,
    completedAt: value.completedAt,
    logs,
    technicalLogs,
    errorCode: value.errorCode,
    errorRepositoryId: value.errorRepositoryId,
    errorMessage: value.errorMessage,
  };
}

export function generationProgressView(progress: ReleaseGenerationProgress | null) {
  if (!progress) {
    return {
      currentStage: null,
      completedStages: [] as string[],
      technicalLogs: [] as ReleaseGenerationTechnicalLog[],
      error: null,
    };
  }

  const currentLogIndex = progress.logs.findIndex(
    (log) => log.key === progress.currentStage,
  );
  const currentLog =
    currentLogIndex >= 0 ? progress.logs[currentLogIndex] : undefined;

  return {
    currentStage:
      progress.status === "failed"
        ? (currentLog?.label ?? null)
        : progress.message,
    completedStages: progress.logs
      .slice(0, currentLogIndex < 0 ? progress.logs.length : currentLogIndex)
      .map((log) => log.label),
    technicalLogs: progress.technicalLogs,
    error: progress.errorMessage,
  };
}
