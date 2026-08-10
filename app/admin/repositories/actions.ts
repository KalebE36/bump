"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { repositories } from "@/db/schema";
import { requireAdminSession } from "@/lib/auth";
import { getGitHubApp } from "@/lib/github";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_BRANCH_NAME_LENGTH = 255;
const MAX_CURSOR_REF_LENGTH = 255;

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
      disconnectedAt: repositories.disconnectedAt,
    })
    .from(repositories)
    .where(eq(repositories.id, repositoryId))
    .limit(1);

  if (!repository || repository.disconnectedAt) {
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

export async function moveChangelogCursorAction(
  repositoryId: string,
  formData: FormData,
) {
  await requireAdminSession();

  if (!UUID_PATTERN.test(repositoryId)) {
    redirect("/admin");
  }

  const cursorRefValue = formData.get("cursorRef");
  const cursorRef =
    typeof cursorRefValue === "string" ? cursorRefValue.trim() : "";

  if (!cursorRef || cursorRef.length > MAX_CURSOR_REF_LENGTH) {
    redirect(repositoryUrl(repositoryId, { error: "invalid_cursor" }));
  }

  const db = getDb();
  const [repository] = await db
    .select({
      id: repositories.id,
      owner: repositories.owner,
      name: repositories.name,
      defaultBranch: repositories.defaultBranch,
      installationId: repositories.installationId,
      disconnectedAt: repositories.disconnectedAt,
    })
    .from(repositories)
    .where(eq(repositories.id, repositoryId))
    .limit(1);

  if (!repository || repository.disconnectedAt) {
    redirect("/admin");
  }

  const installationId = Number(repository.installationId);

  if (!Number.isSafeInteger(installationId) || installationId <= 0) {
    redirect(repositoryUrl(repositoryId, { error: "github_unavailable" }));
  }

  let cursorSha: string;
  let cursorSubject: string;
  let cursorIsOnTrackedBranch: boolean;

  try {
    const octokit = await getGitHubApp().getInstallationOctokit(installationId);
    const [{ data: commit }, { data: branch }] = await Promise.all([
      octokit.rest.repos.getCommit({
        owner: repository.owner,
        repo: repository.name,
        ref: cursorRef,
      }),
      octokit.rest.repos.getBranch({
        owner: repository.owner,
        repo: repository.name,
        branch: repository.defaultBranch,
      }),
    ]);

    cursorSha = commit.sha;
    cursorSubject = commit.commit.message.split(/\r?\n/, 1)[0].trim();

    if (cursorSha === branch.commit.sha) {
      cursorIsOnTrackedBranch = true;
    } else {
      const { data: comparison } =
        await octokit.rest.repos.compareCommitsWithBasehead({
          owner: repository.owner,
          repo: repository.name,
          basehead: `${cursorSha}...${branch.commit.sha}`,
          per_page: 1,
        });
      cursorIsOnTrackedBranch = comparison.status === "ahead";
    }
  } catch {
    redirect(repositoryUrl(repositoryId, { error: "cursor_update_failed" }));
  }

  if (!cursorIsOnTrackedBranch) {
    redirect(repositoryUrl(repositoryId, { error: "cursor_not_on_branch" }));
  }

  const labelSuffix = cursorSubject ? ` · ${cursorSubject.slice(0, 120)}` : "";

  await db
    .update(repositories)
    .set({
      changelogCursorSha: cursorSha,
      changelogCursorLabel: `Moved manually to ${cursorSha.slice(0, 7)}${labelSuffix}`,
      updatedAt: new Date(),
    })
    .where(eq(repositories.id, repositoryId));

  revalidatePath("/admin");
  revalidatePath("/admin/new");
  revalidatePath(`/admin/repositories/${repositoryId}`);
  redirect(repositoryUrl(repositoryId, { updated: "cursor" }));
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
    await db
      .update(repositories)
      .set({ disconnectedAt: new Date(), updatedAt: new Date() })
      .where(eq(repositories.id, repositoryId));
  } catch {
    redirect(repositoryUrl(repositoryId, { error: "delete_failed" }));
  }

  revalidatePath("/admin");
  revalidatePath("/admin/new");
  redirect(
    `/admin?deleted=${encodeURIComponent(`${repository.owner}/${repository.name}`)}`,
  );
}
