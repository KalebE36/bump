import "server-only";

import { and, eq, isNotNull } from "drizzle-orm";
import { getDb } from "@/db";
import { repositories } from "@/db/schema";
import {
  getGitHubInstallation,
  type GitHubInstallationOption,
} from "@/lib/github";

export async function getKnownGitHubInstallationIds(): Promise<number[]> {
  const rows = await getDb()
    .selectDistinct({ installationId: repositories.installationId })
    .from(repositories)
    .where(
      and(
        eq(repositories.provider, "github"),
        isNotNull(repositories.installationId),
      ),
    );
  return rows.flatMap(({ installationId }) => {
    const value = Number(installationId);

    return Number.isSafeInteger(value) && value > 0 ? [value] : [];
  });
}

export async function getKnownGitHubInstallations(): Promise<
  GitHubInstallationOption[]
> {
  const installationIds = await getKnownGitHubInstallationIds();
  const results = await Promise.allSettled(
    installationIds.map(getGitHubInstallation),
  );

  return results.flatMap((result) =>
    result.status === "fulfilled" ? [result.value] : [],
  );
}
