import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { releases, repositories } from "../db/schema";
import { getDefaultProduct } from "../lib/products";
import {
  getManagedReleaseGenerationStatus,
  runManagedReleaseGeneration,
  startManagedReleaseGeneration,
} from "../lib/release-generation-management";
import { startReleaseGenerationProgress } from "../lib/release-generation-progress";

const BASE_SHA = "a".repeat(40);
const HEAD_SHA = "b".repeat(40);
let createdReleaseId: string | null = null;
let createdRepositoryId: string | null = null;

function requireTestDatabaseUrl() {
  const databaseUrl = process.env.TEST_DATABASE_URL?.trim();

  if (!databaseUrl) {
    throw new Error(
      "TEST_DATABASE_URL is required for the release-generation-management integration test. " +
        "Point it at an already migrated test database, then run `TEST_DATABASE_URL=postgresql://... pnpm test`.",
    );
  }

  return databaseUrl;
}

afterEach(async () => {
  if (createdReleaseId) {
    await getDb().delete(releases).where(eq(releases.id, createdReleaseId));
    createdReleaseId = null;
  }

  if (createdRepositoryId) {
    await getDb()
      .delete(repositories)
      .where(eq(repositories.id, createdRepositoryId));
    createdRepositoryId = null;
  }
});

describe("release generation management integration", () => {
  it("queues a durable request, runs it by ID, and reports a normalized failure", async () => {
    process.env.DATABASE_URL = requireTestDatabaseUrl();
    const product = await getDefaultProduct();
    const repositoryName = `generation-test-${randomUUID()}`;
    const [repository] = await getDb()
      .insert(repositories)
      .values({
        productId: product.id,
        provider: "github",
        owner: "bump-integration-tests",
        name: repositoryName,
        defaultBranch: "main",
        providerRepositoryId: randomUUID(),
        installationId: null,
        changelogCursorSha: BASE_SHA,
      })
      .returning({ id: repositories.id });
    createdRepositoryId = repository.id;

    const queued = await startManagedReleaseGeneration({
      ranges: [
        {
          repositoryId: repository.id,
          baseSha: BASE_SHA,
          headSha: HEAD_SHA,
        },
      ],
    });
    createdReleaseId = queued.releaseId;

    expect(queued).toMatchObject({
      existing: false,
      status: "generating",
      progress: {
        status: "generating",
        currentStage: "queued",
        requestedRepositoryCount: 1,
      },
    });

    const beforeRun = await getManagedReleaseGenerationStatus(
      queued.releaseId,
    );
    expect(beforeRun.status).toBe("generating");

    const completed = await runManagedReleaseGeneration(queued.releaseId);

    expect(completed).toMatchObject({
      releaseId: queued.releaseId,
      status: "generation_failed",
      progress: {
        status: "failed",
        errorCode: "github_unavailable",
        errorRepositoryId: repository.id,
      },
    });
  });

  it("atomically marks stale interrupted generation as failed when polled", async () => {
    process.env.DATABASE_URL = requireTestDatabaseUrl();
    const product = await getDefaultProduct();
    const staleAt = new Date(Date.now() - 11 * 60 * 1_000);
    const progress = startReleaseGenerationProgress({
      requestKey: `stale-${randomUUID()}`,
      requestedRepositoryCount: 1,
      now: staleAt,
    });
    const [release] = await getDb()
      .insert(releases)
      .values({
        productId: product.id,
        status: "generating",
        generationContext: { generationProgress: progress },
        updatedAt: staleAt,
      })
      .returning({ id: releases.id });
    createdReleaseId = release.id;

    const recovered = await getManagedReleaseGenerationStatus(release.id);

    expect(recovered).toMatchObject({
      releaseId: release.id,
      status: "generation_failed",
      progress: {
        status: "failed",
        errorCode: "generation_interrupted",
      },
    });
  });
});
