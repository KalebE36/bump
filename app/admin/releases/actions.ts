"use server";

import {
  and,
  asc,
  eq,
  inArray,
  ne,
  notInArray,
} from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import {
  releaseItemCategories,
  releaseItems,
  releaseItemSources,
  releaseRepositoryRanges,
  releases,
  releaseSources,
  repositories,
  type ReleaseItemCategory,
} from "@/db/schema";
import { requireAdminSession } from "@/lib/auth";
import { getGitHubApp } from "@/lib/github";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const NEW_ITEM_PATTERN =
  /^new:[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const MAX_TITLE_LENGTH = 160;
const MAX_SUMMARY_LENGTH = 4_000;
const MAX_ITEM_TITLE_LENGTH = 200;
const MAX_ITEM_DESCRIPTION_LENGTH = 4_000;
const MAX_ITEMS = 60;

export type ReleaseEditorActionState = {
  status: "idle" | "success" | "error";
  message: string | null;
};

type EditableItem = {
  id: string;
  category: ReleaseItemCategory;
  title: string;
  description: string;
  isBreaking: boolean;
};

type PublishRange = {
  repositoryId: string;
  repositoryProductId: string;
  owner: string;
  name: string;
  installationId: string | null;
  currentBranch: string;
  changelogCursorSha: string;
  disconnectedAt: Date | null;
  branch: string;
  cursorSha: string;
  nextCursorSha: string;
  baseSha: string;
  headSha: string;
};

class InvalidEditorInputError extends Error {}
class StaleDraftError extends Error {}
class PublishGitHubUnavailableError extends Error {}

async function verifyPublishRangeOnGitHub(range: PublishRange) {
  const installationId = Number(range.installationId);

  if (!Number.isSafeInteger(installationId) || installationId <= 0) {
    throw new PublishGitHubUnavailableError();
  }

  try {
    const octokit = await getGitHubApp().getInstallationOctokit(installationId);
    const compare = async (baseSha: string, headSha: string) => {
      if (baseSha === headSha) {
        return "identical";
      }

      const { data } = await octokit.rest.repos.compareCommitsWithBasehead({
        owner: range.owner,
        repo: range.name,
        basehead: `${baseSha}...${headSha}`,
        per_page: 1,
        page: 1,
      });

      return data.status;
    };
    const { data: branch } = await octokit.rest.repos.getBranch({
      owner: range.owner,
      repo: range.name,
      branch: range.branch,
    });
    const trackedHeadSha = branch.commit.sha;

    if (
      !["ahead", "identical"].includes(
        await compare(range.headSha, trackedHeadSha),
      ) ||
      !["ahead", "identical"].includes(
        await compare(range.cursorSha, trackedHeadSha),
      ) ||
      (await compare(range.baseSha, range.headSha)) !== "ahead"
    ) {
      throw new StaleDraftError();
    }

    if (range.nextCursorSha === range.cursorSha) {
      if (
        !["ahead", "identical"].includes(
          await compare(range.headSha, range.cursorSha),
        )
      ) {
        throw new StaleDraftError();
      }
    } else if (
      range.nextCursorSha !== range.headSha ||
      (await compare(range.cursorSha, range.headSha)) !== "ahead" ||
      (range.baseSha !== range.cursorSha &&
        (await compare(range.cursorSha, range.baseSha)) !== "ahead")
    ) {
      throw new StaleDraftError();
    }
  } catch (error) {
    if (error instanceof StaleDraftError) {
      throw error;
    }

    throw new PublishGitHubUnavailableError();
  }
}

function readText(
  formData: FormData,
  name: string,
  maximumLength: number,
) {
  const value = formData.get(name);

  if (typeof value !== "string" || value.length > maximumLength) {
    throw new InvalidEditorInputError(`Invalid ${name}.`);
  }

  return value.trim();
}

function parseItems(formData: FormData): EditableItem[] {
  const rawItems = formData.get("items");

  if (typeof rawItems !== "string" || rawItems.length > 400_000) {
    throw new InvalidEditorInputError("The release items were invalid.");
  }

  let value: unknown;

  try {
    value = JSON.parse(rawItems);
  } catch {
    throw new InvalidEditorInputError("The release items were invalid.");
  }

  if (!Array.isArray(value) || value.length > MAX_ITEMS) {
    throw new InvalidEditorInputError("The release has too many items.");
  }

  const seenIds = new Set<string>();

  return value.map((candidate): EditableItem => {
    if (!candidate || typeof candidate !== "object") {
      throw new InvalidEditorInputError("A release item was invalid.");
    }

    const item = candidate as Record<string, unknown>;
    const id = typeof item.id === "string" ? item.id : "";
    const category =
      typeof item.category === "string" ? item.category : "";
    const title = typeof item.title === "string" ? item.title.trim() : "";
    const description =
      typeof item.description === "string" ? item.description.trim() : "";

    if (
      (!UUID_PATTERN.test(id) && !NEW_ITEM_PATTERN.test(id)) ||
      seenIds.has(id)
    ) {
      throw new InvalidEditorInputError("A release item ID was invalid.");
    }

    if (!releaseItemCategories.includes(category as ReleaseItemCategory)) {
      throw new InvalidEditorInputError("A release item category was invalid.");
    }

    if (
      title.length > MAX_ITEM_TITLE_LENGTH ||
      description.length === 0 ||
      description.length > MAX_ITEM_DESCRIPTION_LENGTH
    ) {
      throw new InvalidEditorInputError(
        "Every release item needs a valid description.",
      );
    }

    seenIds.add(id);

    return {
      id,
      category: category as ReleaseItemCategory,
      title,
      description,
      isBreaking: item.isBreaking === true,
    };
  });
}

function publicReleasePath(version: string) {
  return `/releases/${encodeURIComponent(version)}`;
}

export async function updateReleaseAction(
  releaseId: string,
  _previousState: ReleaseEditorActionState,
  formData: FormData,
): Promise<ReleaseEditorActionState> {
  await requireAdminSession();

  if (!UUID_PATTERN.test(releaseId)) {
    return { status: "error", message: "That release does not exist." };
  }

  let title: string;
  let summary: string;
  let version: string;
  let items: EditableItem[];

  try {
    title = readText(formData, "title", MAX_TITLE_LENGTH);
    summary = readText(formData, "summary", MAX_SUMMARY_LENGTH);
    version = readText(formData, "version", 80);
    items = parseItems(formData);
  } catch (error) {
    return {
      status: "error",
      message:
        error instanceof InvalidEditorInputError
          ? error.message
          : "The draft could not be read.",
    };
  }

  const intent = formData.get("intent") === "publish" ? "publish" : "save";

  if (version && !VERSION_PATTERN.test(version)) {
    return {
      status: "error",
      message:
        "Versions may contain letters, numbers, dots, underscores, and hyphens.",
    };
  }

  if (
    intent === "publish" &&
    (!version || !title || !summary || items.length === 0 ||
      items.some((item) => !item.title))
  ) {
    return {
      status: "error",
      message:
        "Add a version, title, summary, and at least one fully titled item before publishing.",
    };
  }

  const db = getDb();
  let releaseRepositoryIds: string[] = [];

  try {
    await db.transaction(async (transaction) => {
      const [release] = await transaction
        .select({
          id: releases.id,
          productId: releases.productId,
          status: releases.status,
        })
        .from(releases)
        .where(eq(releases.id, releaseId))
        .limit(1);

      if (!release || release.status !== "draft") {
        throw new InvalidEditorInputError(
          release ? "Published releases cannot be edited." : "Release not found.",
        );
      }

      if (version) {
        const [duplicateVersion] = await transaction
          .select({ id: releases.id })
          .from(releases)
          .where(
            and(
              eq(releases.productId, release.productId),
              eq(releases.version, version),
              ne(releases.id, releaseId),
            ),
          )
          .limit(1);

        if (duplicateVersion) {
          throw new InvalidEditorInputError(
            `This product already has a ${version} release.`,
          );
        }
      }

      const existingItems = await transaction
        .select({ id: releaseItems.id })
        .from(releaseItems)
        .where(eq(releaseItems.releaseId, releaseId));
      const existingIds = new Set(existingItems.map((item) => item.id));

      if (
        items.some(
          (item) =>
            !NEW_ITEM_PATTERN.test(item.id) && !existingIds.has(item.id),
        )
      ) {
        throw new InvalidEditorInputError(
          "One or more release items no longer exist. Refresh and try again.",
        );
      }

      await transaction
        .update(releases)
        .set({ title, summary, version: version || null, updatedAt: new Date() })
        .where(eq(releases.id, releaseId));

      const retainedItemIds = items
        .map((item) => item.id)
        .filter((itemId) => UUID_PATTERN.test(itemId));

      if (retainedItemIds.length > 0) {
        await transaction
          .delete(releaseItems)
          .where(
            and(
              eq(releaseItems.releaseId, releaseId),
              notInArray(releaseItems.id, retainedItemIds),
            ),
          );
      } else {
        await transaction
          .delete(releaseItems)
          .where(eq(releaseItems.releaseId, releaseId));
      }

      for (const [sortOrder, item] of items.entries()) {
        const values = {
          category: item.category,
          title: item.title || null,
          description: item.description,
          isBreaking: item.isBreaking,
          sortOrder,
          updatedAt: new Date(),
        };

        if (NEW_ITEM_PATTERN.test(item.id)) {
          await transaction.insert(releaseItems).values({
            releaseId,
            ...values,
          });
        } else {
          await transaction
            .update(releaseItems)
            .set(values)
            .where(
              and(
                eq(releaseItems.id, item.id),
                eq(releaseItems.releaseId, releaseId),
              ),
            );
        }
      }

      await transaction
        .update(releaseSources)
        .set({
          disposition: "omitted",
          omissionReason: "Not referenced by an included release item.",
        })
        .where(
          and(
            eq(releaseSources.releaseId, releaseId),
            eq(releaseSources.disposition, "included"),
          ),
        );

      if (retainedItemIds.length > 0) {
        const linkedSources = await transaction
          .selectDistinct({ sourceId: releaseItemSources.releaseSourceId })
          .from(releaseItemSources)
          .where(inArray(releaseItemSources.releaseItemId, retainedItemIds));

        if (linkedSources.length > 0) {
          await transaction
            .update(releaseSources)
            .set({ disposition: "included", omissionReason: null })
            .where(
              inArray(
                releaseSources.id,
                linkedSources.map((source) => source.sourceId),
              ),
            );
        }
      }
    });

    if (intent === "publish") {
      const [releaseForVerification] = await db
        .select({
          id: releases.id,
          productId: releases.productId,
          status: releases.status,
        })
        .from(releases)
        .where(eq(releases.id, releaseId))
        .limit(1);
      const rangesForVerification: PublishRange[] = await db
        .select({
          repositoryId: repositories.id,
          repositoryProductId: repositories.productId,
          owner: repositories.owner,
          name: repositories.name,
          installationId: repositories.installationId,
          currentBranch: repositories.defaultBranch,
          changelogCursorSha: repositories.changelogCursorSha,
          disconnectedAt: repositories.disconnectedAt,
          branch: releaseRepositoryRanges.branch,
          cursorSha: releaseRepositoryRanges.cursorSha,
          nextCursorSha: releaseRepositoryRanges.nextCursorSha,
          baseSha: releaseRepositoryRanges.baseSha,
          headSha: releaseRepositoryRanges.headSha,
        })
        .from(releaseRepositoryRanges)
        .innerJoin(
          repositories,
          eq(repositories.id, releaseRepositoryRanges.repositoryId),
        )
        .where(eq(releaseRepositoryRanges.releaseId, releaseId))
        .orderBy(asc(repositories.id));

      if (
        !releaseForVerification ||
        releaseForVerification.status !== "draft"
      ) {
        throw new InvalidEditorInputError("This release is no longer a draft.");
      }

      if (
        rangesForVerification.length === 0 ||
        rangesForVerification.some(
          (range) =>
            range.repositoryProductId !== releaseForVerification.productId ||
            range.disconnectedAt !== null ||
            range.currentBranch !== range.branch ||
            range.changelogCursorSha !== range.cursorSha ||
            (range.nextCursorSha !== range.cursorSha &&
              range.nextCursorSha !== range.headSha),
        )
      ) {
        throw new StaleDraftError();
      }

      await Promise.all(
        rangesForVerification.map(verifyPublishRangeOnGitHub),
      );

      await db.transaction(async (transaction) => {
        const [release] = await transaction
          .select({
            id: releases.id,
            productId: releases.productId,
            status: releases.status,
          })
          .from(releases)
          .where(eq(releases.id, releaseId))
          .for("update")
          .limit(1);

        if (!release || release.status !== "draft") {
          throw new InvalidEditorInputError("This release is no longer a draft.");
        }

        const ranges: PublishRange[] = await transaction
          .select({
            repositoryId: repositories.id,
            repositoryProductId: repositories.productId,
            owner: repositories.owner,
            name: repositories.name,
            installationId: repositories.installationId,
            currentBranch: repositories.defaultBranch,
            changelogCursorSha: repositories.changelogCursorSha,
            disconnectedAt: repositories.disconnectedAt,
            branch: releaseRepositoryRanges.branch,
            cursorSha: releaseRepositoryRanges.cursorSha,
            nextCursorSha: releaseRepositoryRanges.nextCursorSha,
            baseSha: releaseRepositoryRanges.baseSha,
            headSha: releaseRepositoryRanges.headSha,
          })
          .from(releaseRepositoryRanges)
          .innerJoin(
            repositories,
            eq(repositories.id, releaseRepositoryRanges.repositoryId),
          )
          .where(eq(releaseRepositoryRanges.releaseId, release.id))
          .orderBy(asc(repositories.id))
          .for("update");

        if (
          ranges.length === 0 ||
          ranges.length !== rangesForVerification.length ||
          ranges.some(
            (range) =>
              range.repositoryProductId !== release.productId ||
              range.disconnectedAt !== null ||
              range.currentBranch !== range.branch ||
              range.changelogCursorSha !== range.cursorSha ||
              (range.nextCursorSha !== range.cursorSha &&
                range.nextCursorSha !== range.headSha) ||
              !rangesForVerification.some(
                (verifiedRange) =>
                  verifiedRange.repositoryId === range.repositoryId &&
                  verifiedRange.owner === range.owner &&
                  verifiedRange.name === range.name &&
                  verifiedRange.installationId === range.installationId &&
                  verifiedRange.currentBranch === range.currentBranch &&
                  verifiedRange.branch === range.branch &&
                  verifiedRange.cursorSha === range.cursorSha &&
                  verifiedRange.nextCursorSha === range.nextCursorSha &&
                  verifiedRange.baseSha === range.baseSha &&
                  verifiedRange.headSha === range.headSha,
              ),
          )
        ) {
          throw new StaleDraftError();
        }

        const publishedAt = new Date();

        await transaction
          .update(releases)
          .set({
            status: "published",
            publishedAt,
            releaseDate: publishedAt.toISOString().slice(0, 10),
            updatedAt: publishedAt,
          })
          .where(eq(releases.id, releaseId));

        for (const range of ranges) {
          if (range.nextCursorSha === range.cursorSha) {
            continue;
          }

          const [advancedRepository] = await transaction
            .update(repositories)
            .set({
              changelogCursorSha: range.nextCursorSha,
              changelogCursorLabel: `Published ${version} at ${range.nextCursorSha.slice(0, 7)}`,
              updatedAt: publishedAt,
            })
            .where(
              and(
                eq(repositories.id, range.repositoryId),
                eq(repositories.changelogCursorSha, range.cursorSha),
              ),
            )
            .returning({ id: repositories.id });

          if (!advancedRepository) {
            throw new StaleDraftError();
          }
        }

        releaseRepositoryIds = ranges.map((range) => range.repositoryId);
      });
    }
  } catch (error) {
    return {
      status: "error",
      message:
        error instanceof StaleDraftError
          ? "This draft no longer matches one of its repository cursors or tracked branch histories. Your edits were saved, but the draft cannot be published. Generate a fresh draft from the current cursors."
          : error instanceof PublishGitHubUnavailableError
            ? "Your edits were saved, but Bump could not verify every tracked branch on GitHub. Try publishing again when GitHub is available."
          : error instanceof InvalidEditorInputError
            ? error.message
            : "The release could not be saved. Try again.",
    };
  }

  revalidatePath("/");
  revalidatePath("/feed.xml");
  revalidatePath("/admin");
  revalidatePath("/admin/new");
  revalidatePath(`/admin/releases/${releaseId}`);

  for (const repositoryId of releaseRepositoryIds) {
    revalidatePath(`/admin/repositories/${repositoryId}`);
  }

  if (intent === "publish") {
    redirect(`${publicReleasePath(version)}?published=1`);
  }

  redirect(`/admin/releases/${releaseId}?saved=1`);
}
