import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  getManagedReleaseGenerationStatus,
  startManagedReleaseGeneration,
} from "../lib/release-generation-management";

const SHA = "a".repeat(40);

describe("release generation management input validation", () => {
  it("requires between one and fifty repositories", async () => {
    await expect(
      startManagedReleaseGeneration({ ranges: [] }),
    ).rejects.toMatchObject({ code: "invalid_selection" });

    await expect(
      startManagedReleaseGeneration({
        ranges: Array.from({ length: 51 }, () => ({
          repositoryId: randomUUID(),
          baseSha: SHA,
          headSha: SHA,
        })),
      }),
    ).rejects.toMatchObject({ code: "invalid_selection" });
  });

  it("rejects duplicate repositories and malformed ranges before database access", async () => {
    const repositoryId = randomUUID();

    await expect(
      startManagedReleaseGeneration({
        ranges: [
          { repositoryId, baseSha: SHA, headSha: SHA },
          { repositoryId, baseSha: SHA, headSha: SHA },
        ],
      }),
    ).rejects.toMatchObject({ code: "invalid_selection" });

    await expect(
      startManagedReleaseGeneration({
        ranges: [
          { repositoryId, baseSha: "not-a-sha", headSha: SHA },
        ],
      }),
    ).rejects.toMatchObject({
      code: "invalid_range",
      repositoryId,
    });
  });

  it("rejects malformed release IDs before database access", async () => {
    await expect(
      getManagedReleaseGenerationStatus("not-a-release-id"),
    ).rejects.toMatchObject({ code: "release_not_found" });
  });
});
