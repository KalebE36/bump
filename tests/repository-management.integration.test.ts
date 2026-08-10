import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { repositories } from "../db/schema";
import { getDefaultProduct } from "../lib/products";
import {
  disconnectManagedRepository,
  getManagedRepository,
  listManagedRepositories,
} from "../lib/repository-management";

let createdRepositoryId: string | null = null;

function requireTestDatabaseUrl() {
  const databaseUrl = process.env.TEST_DATABASE_URL?.trim();

  if (!databaseUrl) {
    throw new Error(
      "TEST_DATABASE_URL is required for the repository-management integration test. " +
        "Point it at an already migrated test database, then run `TEST_DATABASE_URL=postgresql://... pnpm test`.",
    );
  }

  return databaseUrl;
}

afterEach(async () => {
  if (!createdRepositoryId) {
    return;
  }

  await getDb()
    .delete(repositories)
    .where(eq(repositories.id, createdRepositoryId));
  createdRepositoryId = null;
});

describe("repository management integration", () => {
  it("lists, reads, and safely disconnects a default-product repository", async () => {
    process.env.DATABASE_URL = requireTestDatabaseUrl();
    const product = await getDefaultProduct();
    const suffix = randomUUID();
    const [repository] = await getDb()
      .insert(repositories)
      .values({
        productId: product.id,
        provider: "github",
        owner: `mcp-owner-${suffix}`,
        name: "repository-management-test",
        defaultBranch: "main",
        providerRepositoryId: `mcp-repository-${suffix}`,
        installationId: "123456",
        changelogCursorSha: "a".repeat(40),
        changelogCursorLabel: "Test cursor",
      })
      .returning();
    createdRepositoryId = repository.id;

    const listed = await listManagedRepositories({
      query: repository.owner,
      limit: 1,
    });

    expect(listed).toMatchObject({
      hasMore: false,
      repositories: [
        {
          id: repository.id,
          provider: "github",
          fullName: `${repository.owner}/${repository.name}`,
          installationId: 123456,
          disconnectedAt: null,
        },
      ],
    });

    const managedRepository = await getManagedRepository(repository.id);
    const staleUpdatedAt = new Date(
      Date.parse(managedRepository.updatedAt) - 1_000,
    ).toISOString();

    await expect(
      disconnectManagedRepository({
        id: repository.id,
        expectedUpdatedAt: staleUpdatedAt,
      }),
    ).rejects.toMatchObject({ code: "conflict" });

    const disconnected = await disconnectManagedRepository({
      id: repository.id,
      expectedUpdatedAt: managedRepository.updatedAt,
    });

    expect(disconnected.disconnectedAt).not.toBeNull();
    expect(disconnected.updatedAt).not.toBe(managedRepository.updatedAt);
    await expect(getManagedRepository(repository.id)).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(
      getManagedRepository(repository.id, { includeDisconnected: true }),
    ).resolves.toMatchObject({
      id: repository.id,
      disconnectedAt: disconnected.disconnectedAt,
    });
  });
});
