import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { releases } from "../db/schema";
import {
  createManagedRelease,
  deleteManagedRelease,
  getManagedRelease,
  publishManagedRelease,
  updateManagedRelease,
} from "../lib/release-management";

let createdReleaseId: string | null = null;

function requireTestDatabaseUrl() {
  const databaseUrl = process.env.TEST_DATABASE_URL?.trim();

  if (!databaseUrl) {
    throw new Error(
      "TEST_DATABASE_URL is required for the release-management integration test. " +
        "Point it at an already migrated test database, then run `TEST_DATABASE_URL=postgresql://... pnpm test`.",
    );
  }

  return databaseUrl;
}

afterEach(async () => {
  if (!createdReleaseId) {
    return;
  }

  await getDb().delete(releases).where(eq(releases.id, createdReleaseId));
  createdReleaseId = null;
});

describe("release management integration", () => {
  it("creates, safely updates, publishes, and deletes an MCP draft", async () => {
    process.env.DATABASE_URL = requireTestDatabaseUrl();
    const version = `mcp-test-${randomUUID()}`;
    const created = await createManagedRelease({
      version,
      releaseDate: "2026-08-09",
      title: "MCP release",
      summary: "A release managed through the MCP domain service.",
      items: [
        {
          category: "added",
          title: "Agent changelog tools",
          description: "Agents can draft and maintain product changelogs.",
        },
      ],
    });
    createdReleaseId = created.release.id;

    expect(created.release).toMatchObject({
      status: "draft",
      version,
      repositoryCount: 0,
      generationContext: { creationSource: "mcp" },
    });

    const firstTimestamp = created.release.updatedAt;
    const updated = await updateManagedRelease({
      id: created.release.id,
      expectedUpdatedAt: firstTimestamp,
      summary: "Updated safely with optimistic concurrency.",
      items: [
        {
          id: created.release.items[0].id,
          category: "added",
          title: "Agent changelog tools",
          description: "Agents can draft and maintain product changelogs.",
          isBreaking: false,
        },
        {
          category: "fixed",
          title: "Concurrent edit protection",
          description: "Stale agent writes are rejected.",
        },
      ],
    });

    expect(updated.release.items).toHaveLength(2);
    await expect(
      updateManagedRelease({
        id: created.release.id,
        expectedUpdatedAt: firstTimestamp,
        title: "Stale write",
      }),
    ).rejects.toMatchObject({
      code: "conflict",
    });

    const published = await publishManagedRelease({
      id: updated.release.id,
      expectedUpdatedAt: updated.release.updatedAt,
    });

    expect(published.release).toMatchObject({
      status: "published",
      version,
      repositoryCount: 0,
    });
    await expect(
      updateManagedRelease({
        id: published.release.id,
        expectedUpdatedAt: published.release.updatedAt,
        version: `${version}-changed`,
      }),
    ).rejects.toMatchObject({
      code: "invalid_status",
    });

    const deleted = await deleteManagedRelease({
      id: published.release.id,
      expectedUpdatedAt: published.release.updatedAt,
    });

    expect(deleted.release).toMatchObject({
      id: published.release.id,
      status: "published",
      version,
    });
    createdReleaseId = null;
    await expect(
      getManagedRelease(published.release.id),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});
