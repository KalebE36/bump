"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { releases, repositories } from "@/db/schema";
import { requireAdminSession } from "@/lib/auth";
import { getGitHubApp } from "@/lib/github";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_BRANCH_NAME_LENGTH = 255;

function repositoryUrl(repositoryId: string, params: Record<string, string>) {
  return `/admin/repositories/${repositoryId}?${new URLSearchParams(params)}`;
}

export async function updateTrackedBranchAction(
  repositoryId: string,
  formData: FormData,
) {
  await requireAdminSession();

  if (!UUID_PATTERN.test(repositoryId)) {
    redirect("/admin");
  }

  const branchName = formData.get("branch");

  if (
    typeof branchName !== "string" ||
    branchName.length === 0 ||
    branchName.length > MAX_BRANCH_NAME_LENGTH
  ) {
    redirect(repositoryUrl(repositoryId, { error: "invalid_branch" }));
  }

  const db = getDb();
  const [repository] = await db
    .select({
      id: repositories.id,
      owner: repositories.owner,
      name: repositories.name,
      installationId: repositories.installationId,
    })
    .from(repositories)
    .where(eq(repositories.id, repositoryId))
    .limit(1);

  if (!repository) {
    redirect("/admin");
  }

  const installationId = Number(repository.installationId);

  if (!Number.isSafeInteger(installationId) || installationId <= 0) {
    redirect(repositoryUrl(repositoryId, { error: "github_unavailable" }));
  }

  let branchSha: string;

  try {
    const octokit = await getGitHubApp().getInstallationOctokit(installationId);
    const { data: branch } = await octokit.rest.repos.getBranch({
      owner: repository.owner,
      repo: repository.name,
      branch: branchName,
    });
    branchSha = branch.commit.sha;
  } catch {
    redirect(repositoryUrl(repositoryId, { error: "branch_update_failed" }));
  }

  await db
    .update(repositories)
    .set({
      defaultBranch: branchName,
      changelogCursorSha: branchSha,
      changelogCursorLabel: `Switched to ${branchName} at ${branchSha.slice(0, 7)}`,
      updatedAt: new Date(),
    })
    .where(eq(repositories.id, repositoryId));

  revalidatePath("/admin");
  revalidatePath(`/admin/repositories/${repositoryId}`);
  redirect(repositoryUrl(repositoryId, { updated: "branch" }));
}

export async function deleteRepositoryAction(repositoryId: string) {
  await requireAdminSession();

  if (!UUID_PATTERN.test(repositoryId)) {
    redirect("/admin");
  }

  const db = getDb();
  const [repository] = await db
    .select({
      id: repositories.id,
      owner: repositories.owner,
      name: repositories.name,
    })
    .from(repositories)
    .where(eq(repositories.id, repositoryId))
    .limit(1);

  if (!repository) {
    redirect("/admin");
  }

  try {
    await db.transaction(async (transaction) => {
      await transaction
        .delete(releases)
        .where(eq(releases.repositoryId, repositoryId));
      await transaction
        .delete(repositories)
        .where(eq(repositories.id, repositoryId));
    });
  } catch {
    redirect(repositoryUrl(repositoryId, { error: "delete_failed" }));
  }

  revalidatePath("/admin");
  redirect(
    `/admin?deleted=${encodeURIComponent(`${repository.owner}/${repository.name}`)}`,
  );
}
