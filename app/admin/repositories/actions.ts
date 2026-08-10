"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdminSession } from "@/lib/auth";
import {
  disconnectManagedRepository,
  moveManagedRepositoryCursor,
  RepositoryManagementError,
  setManagedRepositoryBranch,
} from "@/lib/repository-management";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_BRANCH_NAME_LENGTH = 255;
const MAX_CURSOR_REF_LENGTH = 255;

function repositoryUrl(repositoryId: string, params: Record<string, string>) {
  return `/admin/repositories/${repositoryId}?${new URLSearchParams(params)}`;
}

function expectedUpdatedAt(formData: FormData) {
  const value = formData.get("expectedUpdatedAt");

  return typeof value === "string" ? value : "";
}

function repositoryIsUnavailable(error: unknown) {
  return (
    error instanceof RepositoryManagementError &&
    (error.code === "not_found" || error.code === "disconnected")
  );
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

  try {
    await setManagedRepositoryBranch({
      id: repositoryId,
      branch: branchName,
      expectedUpdatedAt: expectedUpdatedAt(formData),
    });
  } catch (error) {
    if (repositoryIsUnavailable(error)) {
      redirect("/admin");
    }

    redirect(
      repositoryUrl(repositoryId, {
        error:
          error instanceof RepositoryManagementError &&
          error.code === "github_unavailable"
            ? "github_unavailable"
            : error instanceof RepositoryManagementError &&
                error.code === "invalid_input"
              ? "invalid_branch"
              : "branch_update_failed",
      }),
    );
  }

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

  try {
    await moveManagedRepositoryCursor({
      id: repositoryId,
      ref: cursorRef,
      expectedUpdatedAt: expectedUpdatedAt(formData),
    });
  } catch (error) {
    if (repositoryIsUnavailable(error)) {
      redirect("/admin");
    }

    redirect(
      repositoryUrl(repositoryId, {
        error:
          error instanceof RepositoryManagementError &&
          error.code === "github_unavailable"
            ? "github_unavailable"
            : error instanceof RepositoryManagementError &&
                error.code === "invalid_input"
              ? "invalid_cursor"
              : error instanceof RepositoryManagementError &&
                  error.code === "ref_not_on_branch"
                ? "cursor_not_on_branch"
                : "cursor_update_failed",
      }),
    );
  }

  revalidatePath("/admin");
  revalidatePath("/admin/new");
  revalidatePath(`/admin/repositories/${repositoryId}`);
  redirect(repositoryUrl(repositoryId, { updated: "cursor" }));
}

export async function deleteRepositoryAction(
  repositoryId: string,
  formData: FormData,
) {
  await requireAdminSession();

  if (!UUID_PATTERN.test(repositoryId)) {
    redirect("/admin");
  }

  let repositoryName: string;

  try {
    const repository = await disconnectManagedRepository({
      id: repositoryId,
      expectedUpdatedAt: expectedUpdatedAt(formData),
    });
    repositoryName = repository.fullName;
  } catch (error) {
    if (repositoryIsUnavailable(error)) {
      redirect("/admin");
    }

    redirect(repositoryUrl(repositoryId, { error: "delete_failed" }));
  }

  revalidatePath("/admin");
  revalidatePath("/admin/new");
  redirect(`/admin?deleted=${encodeURIComponent(repositoryName)}`);
}
