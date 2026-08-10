"use server";

import { and, eq, or, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { repositories } from "@/db/schema";
import { requireAdminSession } from "@/lib/auth";
import { getInstallationRepositories } from "@/lib/github";
import { getDefaultProduct } from "@/lib/products";
import {
  connectManagedGitHubRepository,
  RepositoryManagementError,
} from "@/lib/repository-management";

function selectionUrl(installationId: number, error: string) {
  const searchParams = new URLSearchParams({
    installation_id: String(installationId),
    error,
  });

  return `/admin/github/select?${searchParams}`;
}

export async function connectRepositoryAction(
  installationId: number,
  repositoryId: number,
) {
  await requireAdminSession();

  if (
    !Number.isSafeInteger(installationId) ||
    installationId <= 0 ||
    !Number.isSafeInteger(repositoryId) ||
    repositoryId <= 0
  ) {
    redirect("/admin?github_error=invalid_repository");
  }

  let connectedRepository: string;

  try {
    // Resolve the current managed-row revision before delegating the mutation.
    // The service repeats the GitHub and identity checks and uses this value as
    // an optimistic concurrency token while it performs the connection.
    const { repositories: availableRepositories } =
      await getInstallationRepositories(installationId);
    const repository = availableRepositories.find(
      (candidate) => candidate.id === repositoryId,
    );

    if (!repository) {
      throw new RepositoryManagementError(
        "repository_unavailable",
        "That repository is no longer available to this installation.",
      );
    }

    const product = await getDefaultProduct();
    const matchingRepositories = await getDb()
      .select({ updatedAt: repositories.updatedAt })
      .from(repositories)
      .where(
        and(
          eq(repositories.productId, product.id),
          eq(repositories.provider, "github"),
          or(
            eq(repositories.providerRepositoryId, String(repository.id)),
            and(
              sql<boolean>`lower(${repositories.owner}) = lower(${repository.owner})`,
              sql<boolean>`lower(${repositories.name}) = lower(${repository.name})`,
            ),
          ),
        ),
      )
      .limit(2);

    if (matchingRepositories.length > 1) {
      throw new RepositoryManagementError(
        "repository_identity_conflict",
        "The GitHub repository identity matches multiple Bump repositories.",
      );
    }

    const connected = await connectManagedGitHubRepository({
      installationId,
      repositoryId,
      expectedUpdatedAt:
        matchingRepositories[0]?.updatedAt.toISOString() ?? null,
    });
    connectedRepository = connected.fullName;
  } catch (error) {
    redirect(
      selectionUrl(
        installationId,
        error instanceof RepositoryManagementError &&
          error.code === "repository_unavailable"
          ? "repository_unavailable"
          : "connect_failed",
      ),
    );
  }

  revalidatePath("/admin");
  revalidatePath("/admin/github/select");
  redirect(`/admin?connected=${encodeURIComponent(connectedRepository)}`);
}
