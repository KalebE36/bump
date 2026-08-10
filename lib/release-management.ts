import "server-only";

import {
  and,
  asc,
  countDistinct,
  desc,
  eq,
  ilike,
  inArray,
  ne,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import { getDb } from "@/db";
import {
  releaseItemCategories,
  releaseItems,
  releaseItemSources,
  releaseRepositoryRanges,
  releases,
  releaseSources,
  repositories,
  releaseStatuses,
  type ReleaseItemCategory,
  type ReleaseStatus,
} from "@/db/schema";
import { getGitHubApp } from "@/lib/github";
import { getDefaultProduct } from "@/lib/products";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const RELEASE_DATE_PATTERN =
  /^[1-9]\d{3}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/;
const MAX_TITLE_LENGTH = 160;
const MAX_SUMMARY_LENGTH = 4_000;
const MAX_ITEM_TITLE_LENGTH = 200;
const MAX_ITEM_DESCRIPTION_LENGTH = 4_000;
const MAX_ITEMS = 60;
const MAX_QUERY_LENGTH = 160;
const MAX_LIST_LIMIT = 100;

export type ReleaseManagementErrorCode =
  | "invalid_input"
  | "not_found"
  | "conflict"
  | "duplicate_version"
  | "invalid_status"
  | "stale_draft"
  | "github_unavailable";

export class ReleaseManagementError extends Error {
  readonly code: ReleaseManagementErrorCode;

  constructor(code: ReleaseManagementErrorCode, message: string) {
    super(message);
    this.name = "ReleaseManagementError";
    this.code = code;
  }
}

export type ReleaseItemInput = {
  id?: string;
  category: ReleaseItemCategory;
  title?: string | null;
  description: string;
  isBreaking?: boolean;
};

export type ManagedReleaseSummary = {
  id: string;
  productId: string;
  version: string | null;
  status: ReleaseStatus;
  title: string | null;
  summary: string | null;
  releaseDate: string | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  itemCount: number;
  repositoryCount: number;
};

export type ManagedReleaseListResult = {
  releases: ManagedReleaseSummary[];
};

export type ManagedReleaseItem = {
  id: string;
  category: ReleaseItemCategory;
  title: string | null;
  description: string;
  isBreaking: boolean;
  sortOrder: number;
  sourceIds: string[];
  createdAt: string;
  updatedAt: string;
};

export type ManagedReleaseRepositoryRange = {
  id: string;
  repositoryId: string;
  provider: string;
  owner: string;
  name: string;
  defaultBranch: string;
  disconnectedAt: string | null;
  branch: string;
  cursorSha: string;
  nextCursorSha: string;
  baseSha: string;
  headSha: string;
  createdAt: string;
};

export type ManagedReleaseSourceEvidence = {
  id: string;
  repositoryRangeId: string;
  repositoryId: string;
  repositoryOwner: string;
  repositoryName: string;
  kind: "pull_request" | "commit";
  externalId: string;
  number: number | null;
  title: string;
  description: string | null;
  url: string | null;
  author: string | null;
  disposition: "included" | "omitted";
  omissionReason: string | null;
  context: Record<string, unknown>;
  createdAt: string;
};

export type ManagedReleaseDetail = ManagedReleaseSummary & {
  generationModel: string | null;
  promptVersion: string | null;
  generationContext: Record<string, unknown>;
  items: ManagedReleaseItem[];
  repositoryRanges: ManagedReleaseRepositoryRange[];
  sourceEvidence: ManagedReleaseSourceEvidence[];
};

export type ManagedReleaseMutationResult = {
  release: ManagedReleaseDetail;
  repositoryIds: string[];
};

export type DeletedManagedRelease = {
  id: string;
  version: string | null;
  status: ReleaseStatus;
  title: string | null;
  summary: string | null;
  releaseDate: string | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type DeleteManagedReleaseResult = {
  release: DeletedManagedRelease;
  repositoryIds: string[];
};

type NormalizedReleaseItem = {
  id?: string;
  category: ReleaseItemCategory;
  title: string | null;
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
  rangeId: string;
  branch: string;
  cursorSha: string;
  nextCursorSha: string;
  baseSha: string;
  headSha: string;
};

function invalidInput(message: string): never {
  throw new ReleaseManagementError("invalid_input", message);
}

function validateUuid(value: unknown, label: string): string {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    invalidInput(`${label} must be a UUID.`);
  }

  return value;
}

function normalizeText(
  value: unknown,
  label: string,
  maximumLength: number,
): string {
  if (typeof value !== "string" || value.length > maximumLength) {
    invalidInput(`${label} must be at most ${maximumLength} characters.`);
  }

  return value.trim();
}

function normalizeVersion(value: unknown): string | null {
  if (value === null) {
    return null;
  }

  const version = normalizeText(value, "Version", 80);

  if (version && !VERSION_PATTERN.test(version)) {
    invalidInput(
      "Versions may contain letters, numbers, dots, underscores, and hyphens.",
    );
  }

  return version || null;
}

function normalizeReleaseDate(value: unknown): string | null {
  if (value === null) {
    return null;
  }

  if (typeof value !== "string") {
    invalidInput("Release date must be a string or null.");
  }

  const releaseDate = value.trim();

  if (!releaseDate) {
    return null;
  }

  const parsedDate = new Date(`${releaseDate}T00:00:00.000Z`);

  if (
    !RELEASE_DATE_PATTERN.test(releaseDate) ||
    Number.isNaN(parsedDate.getTime()) ||
    parsedDate.toISOString().slice(0, 10) !== releaseDate
  ) {
    invalidInput("Enter a valid release date in YYYY-MM-DD format.");
  }

  return releaseDate;
}

function normalizeExpectedUpdatedAt(value: unknown): string {
  const expectedUpdatedAt = normalizeText(value, "expectedUpdatedAt", 64);
  const parsedTimestamp = new Date(expectedUpdatedAt);

  if (
    !expectedUpdatedAt ||
    Number.isNaN(parsedTimestamp.getTime()) ||
    parsedTimestamp.toISOString() !== expectedUpdatedAt
  ) {
    invalidInput("expectedUpdatedAt must be an ISO timestamp returned by Bump.");
  }

  return expectedUpdatedAt;
}

function normalizeItems(value: unknown): NormalizedReleaseItem[] {
  if (!Array.isArray(value)) {
    invalidInput("Items must be an array.");
  }

  if (value.length > MAX_ITEMS) {
    invalidInput(`A release may contain at most ${MAX_ITEMS} items.`);
  }

  const seenIds = new Set<string>();

  return value.map((candidate, index) => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
      invalidInput(`Release item ${index + 1} is invalid.`);
    }

    const item = candidate as Record<string, unknown>;
    let id: string | undefined;

    if (item.id !== undefined) {
      id = validateUuid(item.id, `Release item ${index + 1} id`);

      if (seenIds.has(id)) {
        invalidInput("Release item IDs must be unique.");
      }

      seenIds.add(id);
    }

    if (
      typeof item.category !== "string" ||
      !releaseItemCategories.includes(
        item.category as ReleaseItemCategory,
      )
    ) {
      invalidInput(`Release item ${index + 1} has an invalid category.`);
    }

    let title: string | null = null;

    if (item.title !== undefined && item.title !== null) {
      title =
        normalizeText(
          item.title,
          `Release item ${index + 1} title`,
          MAX_ITEM_TITLE_LENGTH,
        ) || null;
    }

    const description = normalizeText(
      item.description,
      `Release item ${index + 1} description`,
      MAX_ITEM_DESCRIPTION_LENGTH,
    );

    if (!description) {
      invalidInput("Every release item needs a valid description.");
    }

    if (
      item.isBreaking !== undefined &&
      typeof item.isBreaking !== "boolean"
    ) {
      invalidInput(`Release item ${index + 1} isBreaking must be a boolean.`);
    }

    return {
      id,
      category: item.category as ReleaseItemCategory,
      title,
      description,
      isBreaking: item.isBreaking === true,
    };
  });
}

function hasMcpCreationSource(context: Record<string, unknown>) {
  return context.creationSource === "mcp";
}

function assertPublishCompleteness(
  release: {
    version: string | null;
    title: string | null;
    summary: string | null;
    releaseDate: string | null;
  },
  items: Array<{
    category: ReleaseItemCategory;
    title: string | null;
    description: string;
  }>,
) {
  const version = release.version;
  const title = release.title?.trim() ?? "";
  const summary = release.summary?.trim() ?? "";

  if (
    !version ||
    version.length > 80 ||
    !VERSION_PATTERN.test(version) ||
    !title ||
    release.title!.length > MAX_TITLE_LENGTH ||
    !summary ||
    release.summary!.length > MAX_SUMMARY_LENGTH ||
    !release.releaseDate ||
    normalizeReleaseDate(release.releaseDate) !== release.releaseDate ||
    items.length === 0 ||
    items.length > MAX_ITEMS ||
    items.some(
      (item) =>
        !releaseItemCategories.includes(item.category) ||
        !item.title?.trim() ||
        item.title.length > MAX_ITEM_TITLE_LENGTH ||
        !item.description.trim() ||
        item.description.length > MAX_ITEM_DESCRIPTION_LENGTH,
    )
  ) {
    invalidInput(
      "Publishing requires a version, release date, title, summary, and at least one fully titled item.",
    );
  }
}

function isDuplicateVersionDatabaseError(error: unknown) {
  let current: unknown = error;

  for (let depth = 0; depth < 5 && current; depth += 1) {
    if (typeof current !== "object") {
      return false;
    }

    const candidate = current as {
      code?: unknown;
      constraint?: unknown;
      cause?: unknown;
    };

    if (
      candidate.code === "23505" &&
      candidate.constraint === "releases_product_version_unique"
    ) {
      return true;
    }

    current = candidate.cause;
  }

  return false;
}

function rethrowDuplicateVersion(error: unknown, version: string | null): never {
  if (isDuplicateVersionDatabaseError(error)) {
    throw new ReleaseManagementError(
      "duplicate_version",
      `This product already has a ${version ?? "matching"} release.`,
    );
  }

  throw error;
}

async function verifyPublishRangeOnGitHub(range: PublishRange) {
  const installationId = Number(range.installationId);

  if (!Number.isSafeInteger(installationId) || installationId <= 0) {
    throw new ReleaseManagementError(
      "github_unavailable",
      "Bump could not authenticate with GitHub for every repository.",
    );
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
      throw new ReleaseManagementError(
        "stale_draft",
        "The draft no longer matches its tracked branch history.",
      );
    }

    if (range.nextCursorSha === range.cursorSha) {
      if (
        !["ahead", "identical"].includes(
          await compare(range.headSha, range.cursorSha),
        )
      ) {
        throw new ReleaseManagementError(
          "stale_draft",
          "The draft no longer matches its tracked branch history.",
        );
      }
    } else if (
      range.nextCursorSha !== range.headSha ||
      (await compare(range.cursorSha, range.headSha)) !== "ahead" ||
      (range.baseSha !== range.cursorSha &&
        (await compare(range.cursorSha, range.baseSha)) !== "ahead")
    ) {
      throw new ReleaseManagementError(
        "stale_draft",
        "The draft no longer matches its tracked branch history.",
      );
    }
  } catch (error) {
    if (
      error instanceof ReleaseManagementError &&
      error.code === "stale_draft"
    ) {
      throw error;
    }

    throw new ReleaseManagementError(
      "github_unavailable",
      "Bump could not verify every tracked branch on GitHub.",
    );
  }
}

function publishRangeMatches(left: PublishRange, right: PublishRange) {
  return (
    left.repositoryId === right.repositoryId &&
    left.repositoryProductId === right.repositoryProductId &&
    left.owner === right.owner &&
    left.name === right.name &&
    left.installationId === right.installationId &&
    left.currentBranch === right.currentBranch &&
    left.branch === right.branch &&
    left.cursorSha === right.cursorSha &&
    left.nextCursorSha === right.nextCursorSha &&
    left.baseSha === right.baseSha &&
    left.headSha === right.headSha
  );
}

function publishRangesAreCurrent(
  ranges: PublishRange[],
  productId: string,
) {
  return ranges.every(
    (range) =>
      range.repositoryProductId === productId &&
      range.disconnectedAt === null &&
      range.currentBranch === range.branch &&
      range.changelogCursorSha === range.cursorSha &&
      (range.nextCursorSha === range.cursorSha ||
        range.nextCursorSha === range.headSha),
  );
}

function releaseSummaryFromRow(row: {
  id: string;
  productId: string;
  version: string | null;
  status: ReleaseStatus;
  title: string | null;
  summary: string | null;
  releaseDate: string | null;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  itemCount: number;
  repositoryCount: number;
}): ManagedReleaseSummary {
  return {
    id: row.id,
    productId: row.productId,
    version: row.version,
    status: row.status,
    title: row.title,
    summary: row.summary,
    releaseDate: row.releaseDate,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    itemCount: Number(row.itemCount),
    repositoryCount: Number(row.repositoryCount),
  };
}

async function loadManagedReleaseDetail(id: string, productId: string) {
  return getDb().transaction(async (transaction) => {
    const [release] = await transaction
      .select()
      .from(releases)
      .where(and(eq(releases.id, id), eq(releases.productId, productId)))
      .limit(1);

    if (!release) {
      throw new ReleaseManagementError("not_found", "Release not found.");
    }

    const items = await transaction
      .select()
      .from(releaseItems)
      .where(eq(releaseItems.releaseId, release.id))
      .orderBy(asc(releaseItems.sortOrder), asc(releaseItems.id));
    const ranges = await transaction
      .select({
        id: releaseRepositoryRanges.id,
        repositoryId: repositories.id,
        provider: repositories.provider,
        owner: repositories.owner,
        name: repositories.name,
        defaultBranch: repositories.defaultBranch,
        disconnectedAt: repositories.disconnectedAt,
        branch: releaseRepositoryRanges.branch,
        cursorSha: releaseRepositoryRanges.cursorSha,
        nextCursorSha: releaseRepositoryRanges.nextCursorSha,
        baseSha: releaseRepositoryRanges.baseSha,
        headSha: releaseRepositoryRanges.headSha,
        createdAt: releaseRepositoryRanges.createdAt,
      })
      .from(releaseRepositoryRanges)
      .innerJoin(
        repositories,
        eq(repositories.id, releaseRepositoryRanges.repositoryId),
      )
      .where(eq(releaseRepositoryRanges.releaseId, release.id))
      .orderBy(
        asc(repositories.owner),
        asc(repositories.name),
        asc(releaseRepositoryRanges.id),
      );
    const sourceEvidence = await transaction
      .select({
        id: releaseSources.id,
        repositoryRangeId: releaseSources.releaseRepositoryRangeId,
        repositoryId: repositories.id,
        repositoryOwner: repositories.owner,
        repositoryName: repositories.name,
        kind: releaseSources.kind,
        externalId: releaseSources.externalId,
        number: releaseSources.number,
        title: releaseSources.title,
        description: releaseSources.description,
        url: releaseSources.url,
        author: releaseSources.author,
        disposition: releaseSources.disposition,
        omissionReason: releaseSources.omissionReason,
        context: releaseSources.context,
        createdAt: releaseSources.createdAt,
      })
      .from(releaseSources)
      .innerJoin(
        releaseRepositoryRanges,
        eq(
          releaseRepositoryRanges.id,
          releaseSources.releaseRepositoryRangeId,
        ),
      )
      .innerJoin(
        repositories,
        eq(repositories.id, releaseRepositoryRanges.repositoryId),
      )
      .where(eq(releaseSources.releaseId, release.id))
      .orderBy(
        asc(repositories.owner),
        asc(repositories.name),
        asc(releaseSources.createdAt),
        asc(releaseSources.id),
      );
    const sourceLinks = await transaction
      .select({
        itemId: releaseItemSources.releaseItemId,
        sourceId: releaseItemSources.releaseSourceId,
      })
      .from(releaseItemSources)
      .innerJoin(
        releaseItems,
        eq(releaseItems.id, releaseItemSources.releaseItemId),
      )
      .where(eq(releaseItems.releaseId, release.id))
      .orderBy(
        asc(releaseItemSources.releaseItemId),
        asc(releaseItemSources.releaseSourceId),
      );
    const sourceIdsByItemId = new Map<string, string[]>();

    for (const sourceLink of sourceLinks) {
      const sourceIds = sourceIdsByItemId.get(sourceLink.itemId);

      if (sourceIds) {
        sourceIds.push(sourceLink.sourceId);
      } else {
        sourceIdsByItemId.set(sourceLink.itemId, [sourceLink.sourceId]);
      }
    }

    return {
      ...releaseSummaryFromRow({
        ...release,
        itemCount: items.length,
        repositoryCount: ranges.length,
      }),
      generationModel: release.generationModel,
      promptVersion: release.promptVersion,
      generationContext: release.generationContext,
      items: items.map(
        (item): ManagedReleaseItem => ({
          id: item.id,
          category: item.category,
          title: item.title,
          description: item.description,
          isBreaking: item.isBreaking,
          sortOrder: item.sortOrder,
          sourceIds: sourceIdsByItemId.get(item.id) ?? [],
          createdAt: item.createdAt.toISOString(),
          updatedAt: item.updatedAt.toISOString(),
        }),
      ),
      repositoryRanges: ranges.map(
        (range): ManagedReleaseRepositoryRange => ({
          ...range,
          disconnectedAt: range.disconnectedAt?.toISOString() ?? null,
          createdAt: range.createdAt.toISOString(),
        }),
      ),
      sourceEvidence: sourceEvidence.map(
        (source): ManagedReleaseSourceEvidence => ({
          ...source,
          createdAt: source.createdAt.toISOString(),
        }),
      ),
    } satisfies ManagedReleaseDetail;
  });
}

export async function listManagedReleases({
  status = "all",
  query = "",
  limit = 50,
}: {
  status?: ReleaseStatus | "all";
  query?: string;
  limit?: number;
} = {}): Promise<ManagedReleaseListResult> {
  if (
    status !== "all" &&
    !releaseStatuses.includes(status as ReleaseStatus)
  ) {
    invalidInput("Status is not a valid release status.");
  }

  const normalizedQuery = normalizeText(query, "Query", MAX_QUERY_LENGTH);

  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIST_LIMIT) {
    invalidInput(`Limit must be an integer from 1 to ${MAX_LIST_LIMIT}.`);
  }

  const product = await getDefaultProduct();
  const releaseSortDate = sql<string>`case
    when ${releases.status} = 'published' then coalesce(
      ${releases.releaseDate},
      (${releases.publishedAt} at time zone 'UTC')::date,
      (${releases.updatedAt} at time zone 'UTC')::date
    )
    else (${releases.updatedAt} at time zone 'UTC')::date
  end`;
  const releaseSortTimestamp = sql<Date>`case
    when ${releases.status} = 'published'
      then coalesce(${releases.publishedAt}, ${releases.updatedAt})
    else ${releases.updatedAt}
  end`;
  const searchPattern = normalizedQuery ? `%${normalizedQuery}%` : null;
  const rows = await getDb()
    .select({
      id: releases.id,
      productId: releases.productId,
      version: releases.version,
      status: releases.status,
      title: releases.title,
      summary: releases.summary,
      releaseDate: releases.releaseDate,
      publishedAt: releases.publishedAt,
      createdAt: releases.createdAt,
      updatedAt: releases.updatedAt,
      itemCount: countDistinct(releaseItems.id),
      repositoryCount: countDistinct(releaseRepositoryRanges.repositoryId),
    })
    .from(releases)
    .leftJoin(releaseItems, eq(releaseItems.releaseId, releases.id))
    .leftJoin(
      releaseRepositoryRanges,
      eq(releaseRepositoryRanges.releaseId, releases.id),
    )
    .where(
      and(
        eq(releases.productId, product.id),
        status === "all" ? undefined : eq(releases.status, status),
        searchPattern
          ? or(
              ilike(releases.title, searchPattern),
              ilike(releases.version, searchPattern),
              ilike(releases.summary, searchPattern),
            )
          : undefined,
      ),
    )
    .groupBy(releases.id)
    .orderBy(
      desc(releaseSortDate),
      desc(releaseSortTimestamp),
      desc(releases.id),
    )
    .limit(limit);

  return { releases: rows.map(releaseSummaryFromRow) };
}

export async function getManagedRelease(
  id: string,
): Promise<ManagedReleaseDetail> {
  const releaseId = validateUuid(id, "Release id");
  const product = await getDefaultProduct();

  return loadManagedReleaseDetail(releaseId, product.id);
}

export async function createManagedRelease(input: {
  version?: string | null;
  title?: string;
  summary?: string;
  releaseDate?: string | null;
  items?: ReleaseItemInput[];
}): Promise<ManagedReleaseMutationResult> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    invalidInput("Release input is invalid.");
  }

  const version =
    input.version === undefined ? null : normalizeVersion(input.version);
  const title =
    input.title === undefined
      ? null
      : normalizeText(input.title, "Title", MAX_TITLE_LENGTH);
  const summary =
    input.summary === undefined
      ? null
      : normalizeText(input.summary, "Summary", MAX_SUMMARY_LENGTH);
  const releaseDate =
    input.releaseDate === undefined
      ? null
      : normalizeReleaseDate(input.releaseDate);
  const items = normalizeItems(input.items ?? []);

  if (items.some((item) => item.id !== undefined)) {
    invalidInput("New releases cannot reference existing release item IDs.");
  }

  const product = await getDefaultProduct();
  let releaseId: string;

  try {
    releaseId = await getDb().transaction(async (transaction) => {
      if (version) {
        const [duplicateVersion] = await transaction
          .select({ id: releases.id })
          .from(releases)
          .where(
            and(
              eq(releases.productId, product.id),
              eq(releases.version, version),
            ),
          )
          .limit(1);

        if (duplicateVersion) {
          throw new ReleaseManagementError(
            "duplicate_version",
            `This product already has a ${version} release.`,
          );
        }
      }

      const [createdRelease] = await transaction
        .insert(releases)
        .values({
          productId: product.id,
          version,
          status: "draft",
          title,
          summary,
          releaseDate,
          generationContext: { creationSource: "mcp" },
        })
        .returning({ id: releases.id });

      for (const [sortOrder, item] of items.entries()) {
        await transaction.insert(releaseItems).values({
          releaseId: createdRelease.id,
          category: item.category,
          title: item.title,
          description: item.description,
          isBreaking: item.isBreaking,
          sortOrder,
        });
      }

      return createdRelease.id;
    });
  } catch (error) {
    if (error instanceof ReleaseManagementError) {
      throw error;
    }

    rethrowDuplicateVersion(error, version);
  }

  return {
    release: await loadManagedReleaseDetail(releaseId, product.id),
    repositoryIds: [],
  };
}

export async function updateManagedRelease(input: {
  id: string;
  expectedUpdatedAt: string;
  version?: string | null;
  title?: string;
  summary?: string;
  releaseDate?: string | null;
  items?: ReleaseItemInput[];
}): Promise<ManagedReleaseMutationResult> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    invalidInput("Release input is invalid.");
  }

  const releaseId = validateUuid(input.id, "Release id");
  const expectedUpdatedAt = normalizeExpectedUpdatedAt(input.expectedUpdatedAt);
  const version =
    input.version === undefined ? undefined : normalizeVersion(input.version);
  const title =
    input.title === undefined
      ? undefined
      : normalizeText(input.title, "Title", MAX_TITLE_LENGTH);
  const summary =
    input.summary === undefined
      ? undefined
      : normalizeText(input.summary, "Summary", MAX_SUMMARY_LENGTH);
  const releaseDate =
    input.releaseDate === undefined
      ? undefined
      : normalizeReleaseDate(input.releaseDate);
  const items =
    input.items === undefined ? undefined : normalizeItems(input.items);
  const product = await getDefaultProduct();
  let repositoryIds: string[];
  let resultingVersion: string | null = null;

  try {
    repositoryIds = await getDb().transaction(async (transaction) => {
      const [release] = await transaction
        .select({
          id: releases.id,
          productId: releases.productId,
          status: releases.status,
          version: releases.version,
          title: releases.title,
          summary: releases.summary,
          releaseDate: releases.releaseDate,
          updatedAt: releases.updatedAt,
        })
        .from(releases)
        .where(
          and(
            eq(releases.id, releaseId),
            eq(releases.productId, product.id),
          ),
        )
        .for("update")
        .limit(1);

      if (!release) {
        throw new ReleaseManagementError("not_found", "Release not found.");
      }

      if (release.status !== "draft" && release.status !== "published") {
        throw new ReleaseManagementError(
          "invalid_status",
          "Only draft and published releases can be edited.",
        );
      }

      if (release.updatedAt.toISOString() !== expectedUpdatedAt) {
        throw new ReleaseManagementError(
          "conflict",
          "The release changed after it was read. Fetch it again and retry.",
        );
      }

      const nextVersion = version === undefined ? release.version : version;
      const nextTitle = title === undefined ? release.title : title;
      const nextSummary = summary === undefined ? release.summary : summary;
      const nextReleaseDate =
        releaseDate === undefined ? release.releaseDate : releaseDate;
      resultingVersion = nextVersion;

      if (
        release.status === "published" &&
        (!release.version || nextVersion !== release.version)
      ) {
        throw new ReleaseManagementError(
          "invalid_status",
          "A published release version cannot be changed.",
        );
      }

      if (nextVersion) {
        const [duplicateVersion] = await transaction
          .select({ id: releases.id })
          .from(releases)
          .where(
            and(
              eq(releases.productId, release.productId),
              eq(releases.version, nextVersion),
              ne(releases.id, release.id),
            ),
          )
          .limit(1);

        if (duplicateVersion) {
          throw new ReleaseManagementError(
            "duplicate_version",
            `This product already has a ${nextVersion} release.`,
          );
        }
      }

      const existingItems = await transaction
        .select({
          id: releaseItems.id,
          category: releaseItems.category,
          title: releaseItems.title,
          description: releaseItems.description,
        })
        .from(releaseItems)
        .where(eq(releaseItems.releaseId, release.id))
        .orderBy(asc(releaseItems.sortOrder), asc(releaseItems.id));
      const existingIds = new Set(existingItems.map((item) => item.id));

      if (
        items?.some((item) => item.id !== undefined && !existingIds.has(item.id))
      ) {
        invalidInput(
          "One or more release item IDs do not belong to this release.",
        );
      }

      if (release.status === "published") {
        assertPublishCompleteness(
          {
            version: nextVersion,
            title: nextTitle,
            summary: nextSummary,
            releaseDate: nextReleaseDate,
          },
          items ?? existingItems,
        );
      }

      const updatedAt = new Date();

      await transaction
        .update(releases)
        .set({
          version: nextVersion,
          title: nextTitle,
          summary: nextSummary,
          releaseDate: nextReleaseDate,
          updatedAt,
        })
        .where(eq(releases.id, release.id));

      if (items !== undefined) {
        const retainedItemIds = items.flatMap((item) =>
          item.id ? [item.id] : [],
        );

        if (retainedItemIds.length > 0) {
          await transaction
            .delete(releaseItems)
            .where(
              and(
                eq(releaseItems.releaseId, release.id),
                notInArray(releaseItems.id, retainedItemIds),
              ),
            );
        } else {
          await transaction
            .delete(releaseItems)
            .where(eq(releaseItems.releaseId, release.id));
        }

        for (const [sortOrder, item] of items.entries()) {
          const values = {
            category: item.category,
            title: item.title,
            description: item.description,
            isBreaking: item.isBreaking,
            sortOrder,
            updatedAt,
          };

          if (item.id) {
            await transaction
              .update(releaseItems)
              .set(values)
              .where(
                and(
                  eq(releaseItems.id, item.id),
                  eq(releaseItems.releaseId, release.id),
                ),
              );
          } else {
            await transaction.insert(releaseItems).values({
              releaseId: release.id,
              ...values,
            });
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
              eq(releaseSources.releaseId, release.id),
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
                and(
                  eq(releaseSources.releaseId, release.id),
                  inArray(
                    releaseSources.id,
                    linkedSources.map((source) => source.sourceId),
                  ),
                ),
              );
          }
        }
      }

      return (
        await transaction
          .select({ repositoryId: releaseRepositoryRanges.repositoryId })
          .from(releaseRepositoryRanges)
          .where(eq(releaseRepositoryRanges.releaseId, release.id))
          .orderBy(asc(releaseRepositoryRanges.repositoryId))
      ).map((range) => range.repositoryId);
    });
  } catch (error) {
    if (error instanceof ReleaseManagementError) {
      throw error;
    }

    rethrowDuplicateVersion(error, resultingVersion);
  }

  return {
    release: await loadManagedReleaseDetail(releaseId, product.id),
    repositoryIds,
  };
}

export async function publishManagedRelease(input: {
  id: string;
  expectedUpdatedAt: string;
}): Promise<ManagedReleaseMutationResult> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    invalidInput("Release input is invalid.");
  }

  const releaseId = validateUuid(input.id, "Release id");
  const expectedUpdatedAt = normalizeExpectedUpdatedAt(input.expectedUpdatedAt);
  const product = await getDefaultProduct();
  const snapshot = await getDb().transaction(async (transaction) => {
    const [release] = await transaction
      .select({
        id: releases.id,
        productId: releases.productId,
        status: releases.status,
        version: releases.version,
        title: releases.title,
        summary: releases.summary,
        releaseDate: releases.releaseDate,
        generationContext: releases.generationContext,
        updatedAt: releases.updatedAt,
      })
      .from(releases)
      .where(
        and(
          eq(releases.id, releaseId),
          eq(releases.productId, product.id),
        ),
      )
      .for("update")
      .limit(1);

    if (!release) {
      throw new ReleaseManagementError("not_found", "Release not found.");
    }

    if (release.status !== "draft") {
      throw new ReleaseManagementError(
        "invalid_status",
        "Only a draft release can be published.",
      );
    }

    if (release.updatedAt.toISOString() !== expectedUpdatedAt) {
      throw new ReleaseManagementError(
        "conflict",
        "The release changed after it was read. Fetch it again and retry.",
      );
    }

    const items = await transaction
      .select({
        category: releaseItems.category,
        title: releaseItems.title,
        description: releaseItems.description,
      })
      .from(releaseItems)
      .where(eq(releaseItems.releaseId, release.id))
      .orderBy(asc(releaseItems.sortOrder), asc(releaseItems.id));

    assertPublishCompleteness(release, items);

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
        rangeId: releaseRepositoryRanges.id,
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
      .orderBy(asc(repositories.id));
    const permitsNoRanges = hasMcpCreationSource(release.generationContext);

    if (
      (ranges.length === 0 && !permitsNoRanges) ||
      !publishRangesAreCurrent(ranges, release.productId)
    ) {
      throw new ReleaseManagementError(
        "stale_draft",
        "The draft no longer matches its repository cursors.",
      );
    }

    return { release, ranges, permitsNoRanges };
  });

  if (snapshot.ranges.length > 0) {
    await Promise.all(snapshot.ranges.map(verifyPublishRangeOnGitHub));
  }

  const repositoryIds = await getDb().transaction(async (transaction) => {
    const [release] = await transaction
      .select({
        id: releases.id,
        productId: releases.productId,
        status: releases.status,
        generationContext: releases.generationContext,
        updatedAt: releases.updatedAt,
      })
      .from(releases)
      .where(
        and(
          eq(releases.id, releaseId),
          eq(releases.productId, product.id),
        ),
      )
      .for("update")
      .limit(1);

    if (
      !release ||
      release.status !== "draft" ||
      release.updatedAt.getTime() !== snapshot.release.updatedAt.getTime()
    ) {
      throw new ReleaseManagementError(
        "conflict",
        "The release changed while GitHub was being verified.",
      );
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
        rangeId: releaseRepositoryRanges.id,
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
    const stillPermitsNoRanges = hasMcpCreationSource(
      release.generationContext,
    );

    if (
      ranges.length !== snapshot.ranges.length ||
      (ranges.length === 0 &&
        (!snapshot.permitsNoRanges || !stillPermitsNoRanges)) ||
      !publishRangesAreCurrent(ranges, release.productId) ||
      ranges.some(
        (range, index) =>
          !publishRangeMatches(range, snapshot.ranges[index]),
      )
    ) {
      throw new ReleaseManagementError(
        "stale_draft",
        "The draft no longer matches its repository cursors.",
      );
    }

    const publishedAt = new Date();
    const [publishedRelease] = await transaction
      .update(releases)
      .set({
        status: "published",
        publishedAt,
        updatedAt: publishedAt,
      })
      .where(
        and(
          eq(releases.id, release.id),
          eq(releases.productId, product.id),
          eq(releases.status, "draft"),
          eq(releases.updatedAt, snapshot.release.updatedAt),
        ),
      )
      .returning({ id: releases.id });

    if (!publishedRelease) {
      throw new ReleaseManagementError(
        "conflict",
        "The release changed while it was being published.",
      );
    }

    for (const range of ranges) {
      if (range.nextCursorSha === range.cursorSha) {
        continue;
      }

      const [advancedRepository] = await transaction
        .update(repositories)
        .set({
          changelogCursorSha: range.nextCursorSha,
          changelogCursorLabel: `Published ${snapshot.release.version} at ${range.nextCursorSha.slice(0, 7)}`,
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
        throw new ReleaseManagementError(
          "stale_draft",
          "A repository cursor changed while the release was being published.",
        );
      }
    }

    return ranges.map((range) => range.repositoryId);
  });

  return {
    release: await loadManagedReleaseDetail(releaseId, product.id),
    repositoryIds,
  };
}

export async function deleteManagedRelease(input: {
  id: string;
  expectedUpdatedAt: string;
}): Promise<DeleteManagedReleaseResult> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    invalidInput("Release input is invalid.");
  }

  const releaseId = validateUuid(input.id, "Release id");
  const expectedUpdatedAt = normalizeExpectedUpdatedAt(input.expectedUpdatedAt);
  const product = await getDefaultProduct();

  return getDb().transaction(async (transaction) => {
    const [release] = await transaction
      .select()
      .from(releases)
      .where(
        and(
          eq(releases.id, releaseId),
          eq(releases.productId, product.id),
        ),
      )
      .for("update")
      .limit(1);

    if (!release) {
      throw new ReleaseManagementError("not_found", "Release not found.");
    }

    if (release.status === "generating") {
      throw new ReleaseManagementError(
        "invalid_status",
        "A release cannot be deleted while it is generating.",
      );
    }

    if (release.updatedAt.toISOString() !== expectedUpdatedAt) {
      throw new ReleaseManagementError(
        "conflict",
        "The release changed after it was read. Fetch it again and retry.",
      );
    }

    const repositoryIds = (
      await transaction
        .select({ repositoryId: releaseRepositoryRanges.repositoryId })
        .from(releaseRepositoryRanges)
        .where(eq(releaseRepositoryRanges.releaseId, release.id))
        .orderBy(asc(releaseRepositoryRanges.repositoryId))
    ).map((range) => range.repositoryId);
    const [deletedRelease] = await transaction
      .delete(releases)
      .where(
        and(
          eq(releases.id, release.id),
          eq(releases.productId, product.id),
          eq(releases.updatedAt, release.updatedAt),
        ),
      )
      .returning({ id: releases.id });

    if (!deletedRelease) {
      throw new ReleaseManagementError(
        "conflict",
        "The release changed while it was being deleted.",
      );
    }

    return {
      release: {
        id: release.id,
        version: release.version,
        status: release.status,
        title: release.title,
        summary: release.summary,
        releaseDate: release.releaseDate,
        publishedAt: release.publishedAt?.toISOString() ?? null,
        createdAt: release.createdAt.toISOString(),
        updatedAt: release.updatedAt.toISOString(),
      },
      repositoryIds,
    };
  });
}
