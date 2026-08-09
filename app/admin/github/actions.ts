"use server";

import { and, eq, or } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { repositories } from "@/db/schema";
import { requireAdminSession } from "@/lib/auth";
import { getInstallationRepositories } from "@/lib/github";
import { getDefaultProduct } from "@/lib/products";

function selectionUrl(installationId: number, error: string) {
  const searchParams = new URLSearchParams({
    installation_id: String(installationId),
    error,
  });

  return `/admin/github/select?${searchParams}`;
}

class RepositoryUnavailableError extends Error {}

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
    const { repositories: availableRepositories, octokit } =
      await getInstallationRepositories(installationId);
    const repository = availableRepositories.find(
      (candidate) => candidate.id === repositoryId,
    );

    if (!repository) {
      throw new RepositoryUnavailableError();
    }

    const { data: branch } = await octokit.rest.repos.getBranch({
      owner: repository.owner,
      repo: repository.name,
      branch: repository.defaultBranch,
    });
    const providerRepositoryId = String(repository.id);
    const installationIdValue = String(installationId);
    const db = getDb();
    const product = await getDefaultProduct();
    const [existingRepository] = await db
      .select({
        id: repositories.id,
        disconnectedAt: repositories.disconnectedAt,
      })
      .from(repositories)
      .where(
        and(
          eq(repositories.productId, product.id),
          or(
            eq(repositories.providerRepositoryId, providerRepositoryId),
            and(
              eq(repositories.provider, "github"),
              eq(repositories.owner, repository.owner),
              eq(repositories.name, repository.name),
            ),
          ),
        ),
      )
      .limit(1);

    if (existingRepository) {
      await db
        .update(repositories)
        .set({
          owner: repository.owner,
          name: repository.name,
          providerRepositoryId,
          installationId: installationIdValue,
          disconnectedAt: null,
          ...(existingRepository.disconnectedAt
            ? {
                defaultBranch: repository.defaultBranch,
                changelogCursorSha: branch.commit.sha,
                changelogCursorLabel: `Reconnected at ${branch.commit.sha.slice(0, 7)}`,
              }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(repositories.id, existingRepository.id));
    } else {
      await db.insert(repositories).values({
        productId: product.id,
        provider: "github",
        owner: repository.owner,
        name: repository.name,
        defaultBranch: repository.defaultBranch,
        providerRepositoryId,
        installationId: installationIdValue,
        changelogCursorSha: branch.commit.sha,
        changelogCursorLabel: `Connected at ${branch.commit.sha.slice(0, 7)}`,
      });
    }

    connectedRepository = repository.fullName;
  } catch (error) {
    redirect(
      selectionUrl(
        installationId,
        error instanceof RepositoryUnavailableError
          ? "repository_unavailable"
          : "connect_failed",
      ),
    );
  }

  revalidatePath("/admin");
  revalidatePath("/admin/github/select");
  redirect(`/admin?connected=${encodeURIComponent(connectedRepository)}`);
}
