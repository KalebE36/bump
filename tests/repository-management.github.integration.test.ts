import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getDb } from "../db";
import { repositories } from "../db/schema";
import { getDefaultProduct } from "../lib/products";

const githubMocks = vi.hoisted(() => ({
  getInstallationRepositories: vi.fn(),
}));

vi.mock("../lib/github", () => ({
  getGitHubApp: vi.fn(),
  getGitHubInstallation: vi.fn(),
  getInstallationRepositories: githubMocks.getInstallationRepositories,
  getRepositoryBranches: vi.fn(),
}));

import { connectManagedGitHubRepository } from "../lib/repository-management";

const OLD_SHA = "a".repeat(40);
const NEW_SHA = "b".repeat(40);
let createdRepositoryId: string | null = null;

function requireTestDatabaseUrl() {
  const databaseUrl = process.env.TEST_DATABASE_URL?.trim();

  if (!databaseUrl) {
    throw new Error(
      "TEST_DATABASE_URL is required for the repository GitHub integration test. " +
        "Point it at an already migrated test database, then run `TEST_DATABASE_URL=postgresql://... pnpm test`.",
    );
  }

  return databaseUrl;
}

afterEach(async () => {
  githubMocks.getInstallationRepositories.mockReset();

  if (createdRepositoryId) {
    await getDb()
      .delete(repositories)
      .where(eq(repositories.id, createdRepositoryId));
    createdRepositoryId = null;
  }
});

describe("repository GitHub management integration", () => {
  it("reconnects a reviewed repository at the live default-branch head", async () => {
    process.env.DATABASE_URL = requireTestDatabaseUrl();
    const product = await getDefaultProduct();
    const providerRepositoryId = Math.floor(Math.random() * 1_000_000_000) + 1;
    const owner = `reconnect-${randomUUID()}`;
    const name = "bump-repository";
    const [repository] = await getDb()
      .insert(repositories)
      .values({
        productId: product.id,
        provider: "github",
        owner,
        name,
        defaultBranch: "legacy",
        providerRepositoryId: String(providerRepositoryId),
        installationId: "123456",
        changelogCursorSha: OLD_SHA,
        changelogCursorLabel: "Old cursor",
        disconnectedAt: new Date("2026-08-08T00:00:00.000Z"),
      })
      .returning();
    createdRepositoryId = repository.id;

    githubMocks.getInstallationRepositories.mockResolvedValue({
      installation: {
        id: 123456,
        accountName: "Bump tests",
        manageUrl: "https://github.com/settings/installations/123456",
      },
      repositories: [
        {
          id: providerRepositoryId,
          owner,
          name,
          fullName: `${owner}/${name}`,
          defaultBranch: "main",
          isPrivate: true,
          htmlUrl: `https://github.com/${owner}/${name}`,
          updatedAt: "2026-08-09T00:00:00Z",
        },
      ],
      octokit: {
        rest: {
          repos: {
            getBranch: vi.fn().mockResolvedValue({
              data: { commit: { sha: NEW_SHA } },
            }),
          },
        },
      },
    });

    const connected = await connectManagedGitHubRepository({
      installationId: 123456,
      repositoryId: providerRepositoryId,
      expectedUpdatedAt: repository.updatedAt.toISOString(),
    });

    expect(connected).toMatchObject({
      id: repository.id,
      defaultBranch: "main",
      changelogCursorSha: NEW_SHA,
      changelogCursorLabel: `Reconnected at ${NEW_SHA.slice(0, 7)}`,
      disconnectedAt: null,
    });
  });
});
