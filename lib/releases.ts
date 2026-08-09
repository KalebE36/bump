import "server-only";

import { and, asc, desc, eq, isNotNull, lt, or } from "drizzle-orm";
import { getDb } from "@/db";
import {
  releaseItems,
  releaseRepositoryVersionAliases,
  releases,
  type ReleaseItemCategory,
} from "@/db/schema";
import type {
  ChangelogRelease,
  ChangelogReleasePage,
} from "@/lib/changelog";
import { getDefaultProduct } from "@/lib/products";

export const PUBLISHED_RELEASE_PAGE_SIZE = 10;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type ReleaseCursor = {
  publishedAt: string;
  id: string;
};

type PublishedReleaseRow = {
  id: string;
  version: string | null;
  title: string | null;
  summary: string | null;
  publishedAt: Date | null;
  items: Array<{
    id: string;
    category: ReleaseItemCategory;
    title: string | null;
    description: string;
    isBreaking: boolean;
  }>;
};

export class InvalidReleaseCursorError extends Error {
  constructor() {
    super("Invalid release cursor");
    this.name = "InvalidReleaseCursorError";
  }
}

function encodeCursor(cursor: ReleaseCursor) {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

function decodeCursor(value: string): ReleaseCursor {
  if (value.length > 512) {
    throw new InvalidReleaseCursorError();
  }

  try {
    const cursor = JSON.parse(
      Buffer.from(value, "base64url").toString("utf8"),
    ) as Partial<ReleaseCursor>;
    const publishedAt = new Date(cursor.publishedAt ?? "");

    if (
      !UUID_PATTERN.test(cursor.id ?? "") ||
      Number.isNaN(publishedAt.getTime())
    ) {
      throw new InvalidReleaseCursorError();
    }

    return {
      publishedAt: publishedAt.toISOString(),
      id: cursor.id!,
    };
  } catch (error) {
    if (error instanceof InvalidReleaseCursorError) {
      throw error;
    }

    throw new InvalidReleaseCursorError();
  }
}

function toPublicRelease(release: PublishedReleaseRow): ChangelogRelease {
  const version = release.version!;

  return {
    id: release.id,
    version,
    title: release.title ?? `Release ${version}`,
    description: release.summary ?? `See what's new in ${version}.`,
    publishedAt: release.publishedAt!.toISOString(),
    href: `/releases/${encodeURIComponent(version)}`,
    items: release.items.map((item) => ({
      id: item.id,
      category: item.category,
      title: item.title,
      description: item.description,
      isBreaking: item.isBreaking,
    })),
  };
}

export async function getPublishedReleasesPage(
  cursorValue?: string,
): Promise<ChangelogReleasePage> {
  const product = await getDefaultProduct();
  const cursor = cursorValue ? decodeCursor(cursorValue) : null;
  const cursorDate = cursor ? new Date(cursor.publishedAt) : null;
  const cursorFilter =
    cursor && cursorDate
      ? or(
          lt(releases.publishedAt, cursorDate),
          and(
            eq(releases.publishedAt, cursorDate),
            lt(releases.id, cursor.id),
          ),
        )
      : undefined;
  const rows = await getDb().query.releases.findMany({
    where: and(
      eq(releases.productId, product.id),
      eq(releases.status, "published"),
      isNotNull(releases.version),
      isNotNull(releases.publishedAt),
      cursorFilter,
    ),
    orderBy: [desc(releases.publishedAt), desc(releases.id)],
    limit: PUBLISHED_RELEASE_PAGE_SIZE + 1,
    columns: {
      id: true,
      version: true,
      summary: true,
      title: true,
      publishedAt: true,
    },
    with: {
      items: {
        orderBy: [asc(releaseItems.sortOrder), asc(releaseItems.id)],
        columns: {
          id: true,
          category: true,
          title: true,
          description: true,
          isBreaking: true,
        },
      },
    },
  });
  const pageRows = rows.slice(0, PUBLISHED_RELEASE_PAGE_SIZE);
  const lastRelease = pageRows.at(-1);

  return {
    releases: pageRows.map(toPublicRelease),
    nextCursor:
      rows.length > PUBLISHED_RELEASE_PAGE_SIZE && lastRelease
        ? encodeCursor({
            publishedAt: lastRelease.publishedAt!.toISOString(),
            id: lastRelease.id,
          })
        : null,
  };
}

export async function getPublishedRelease({
  version,
}: {
  version: string;
}) {
  const product = await getDefaultProduct();

  const release = await getDb().query.releases.findFirst({
    where: and(
      eq(releases.productId, product.id),
      eq(releases.status, "published"),
      eq(releases.version, version),
      isNotNull(releases.publishedAt),
    ),
    columns: {
      id: true,
      version: true,
      title: true,
      summary: true,
      publishedAt: true,
    },
    with: {
      items: {
        orderBy: [asc(releaseItems.sortOrder), asc(releaseItems.id)],
        columns: {
          id: true,
          category: true,
          title: true,
          description: true,
          isBreaking: true,
        },
      },
    },
  });

  return release ? toPublicRelease(release) : null;
}

export async function getLegacyPublishedReleaseVersion({
  owner,
  repository,
  version,
}: {
  owner: string;
  repository: string;
  version: string;
}) {
  const product = await getDefaultProduct();
  const [match] = await getDb()
    .select({ version: releases.version })
    .from(releaseRepositoryVersionAliases)
    .innerJoin(
      releases,
      eq(releases.id, releaseRepositoryVersionAliases.releaseId),
    )
    .where(
      and(
        eq(releases.productId, product.id),
        eq(releases.status, "published"),
        isNotNull(releases.publishedAt),
        isNotNull(releases.version),
        eq(releaseRepositoryVersionAliases.productId, product.id),
        eq(releaseRepositoryVersionAliases.owner, owner),
        eq(releaseRepositoryVersionAliases.repository, repository),
        eq(releaseRepositoryVersionAliases.version, version),
      ),
    )
    .limit(1);

  return match?.version ?? null;
}
