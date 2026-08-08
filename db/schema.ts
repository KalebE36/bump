import { relations, sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const releaseStatuses = ["draft", "published"] as const;
export type ReleaseStatus = (typeof releaseStatuses)[number];

export const releaseSourceKinds = ["pull_request", "commit"] as const;
export type ReleaseSourceKind = (typeof releaseSourceKinds)[number];

export const releaseSourceDispositions = ["included", "omitted"] as const;
export type ReleaseSourceDisposition =
  (typeof releaseSourceDispositions)[number];

export const releaseItemCategories = [
  "added",
  "changed",
  "deprecated",
  "removed",
  "fixed",
  "security",
] as const;
export type ReleaseItemCategory = (typeof releaseItemCategories)[number];

export type ReleaseSourceContext = Record<string, unknown>;
export type ReleaseGenerationContext = Record<string, unknown>;

const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).defaultNow().notNull();

const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull();

export const repositories = pgTable(
  "repositories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    provider: text("provider").notNull(),
    owner: text("owner").notNull(),
    name: text("name").notNull(),
    defaultBranch: text("default_branch").notNull(),
    providerRepositoryId: text("provider_repository_id"),
    installationId: text("installation_id"),
    changelogCursorSha: text("changelog_cursor_sha").notNull(),
    changelogCursorLabel: text("changelog_cursor_label"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("repositories_provider_owner_name_unique").on(
      table.provider,
      table.owner,
      table.name,
    ),
    uniqueIndex("repositories_provider_repository_id_unique").on(
      table.provider,
      table.providerRepositoryId,
    ),
  ],
);

export const releases = pgTable(
  "releases",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    repositoryId: uuid("repository_id")
      .notNull()
      .references(() => repositories.id, { onDelete: "restrict" }),
    version: text("version"),
    status: text("status").$type<ReleaseStatus>().notNull(),
    baseSha: text("base_sha").notNull(),
    headSha: text("head_sha").notNull(),
    title: text("title"),
    summary: text("summary"),
    releaseDate: date("release_date"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    generationModel: text("generation_model"),
    promptVersion: text("prompt_version"),
    generationContext: jsonb("generation_context")
      .$type<ReleaseGenerationContext>()
      .default(sql`'{}'::jsonb`)
      .notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check(
      "releases_status_check",
      sql`${table.status} in ('draft', 'published')`,
    ),
    index("releases_repository_id_idx").on(table.repositoryId),
    index("releases_repository_status_idx").on(
      table.repositoryId,
      table.status,
    ),
    index("releases_repository_created_at_idx").on(
      table.repositoryId,
      table.createdAt,
    ),
    index("releases_status_published_at_id_idx").on(
      table.status,
      table.publishedAt,
      table.id,
    ),
    uniqueIndex("releases_repository_version_unique").on(
      table.repositoryId,
      table.version,
    ),
  ],
);

export const releaseSources = pgTable(
  "release_sources",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    releaseId: uuid("release_id")
      .notNull()
      .references(() => releases.id, { onDelete: "cascade" }),
    kind: text("kind").$type<ReleaseSourceKind>().notNull(),
    externalId: text("external_id").notNull(),
    number: integer("number"),
    title: text("title").notNull(),
    description: text("description"),
    url: text("url"),
    author: text("author"),
    disposition: text("disposition")
      .$type<ReleaseSourceDisposition>()
      .notNull(),
    omissionReason: text("omission_reason"),
    context: jsonb("context").$type<ReleaseSourceContext>().notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    check(
      "release_sources_kind_check",
      sql`${table.kind} in ('pull_request', 'commit')`,
    ),
    check(
      "release_sources_disposition_check",
      sql`${table.disposition} in ('included', 'omitted')`,
    ),
    index("release_sources_release_id_idx").on(table.releaseId),
    index("release_sources_release_disposition_idx").on(
      table.releaseId,
      table.disposition,
    ),
    uniqueIndex("release_sources_release_kind_external_id_unique").on(
      table.releaseId,
      table.kind,
      table.externalId,
    ),
  ],
);

export const releaseItems = pgTable(
  "release_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    releaseId: uuid("release_id")
      .notNull()
      .references(() => releases.id, { onDelete: "cascade" }),
    category: text("category").$type<ReleaseItemCategory>().notNull(),
    title: text("title"),
    description: text("description").notNull(),
    isBreaking: boolean("is_breaking").default(false).notNull(),
    sortOrder: integer("sort_order").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check(
      "release_items_category_check",
      sql`${table.category} in ('added', 'changed', 'deprecated', 'removed', 'fixed', 'security')`,
    ),
    check("release_items_sort_order_check", sql`${table.sortOrder} >= 0`),
    index("release_items_release_sort_order_idx").on(
      table.releaseId,
      table.sortOrder,
    ),
  ],
);

export const releaseItemSources = pgTable(
  "release_item_sources",
  {
    releaseItemId: uuid("release_item_id")
      .notNull()
      .references(() => releaseItems.id, { onDelete: "cascade" }),
    releaseSourceId: uuid("release_source_id")
      .notNull()
      .references(() => releaseSources.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({
      name: "release_item_sources_pk",
      columns: [table.releaseItemId, table.releaseSourceId],
    }),
    index("release_item_sources_source_id_idx").on(table.releaseSourceId),
  ],
);

export const repositoriesRelations = relations(repositories, ({ many }) => ({
  releases: many(releases),
}));

export const releasesRelations = relations(releases, ({ one, many }) => ({
  repository: one(repositories, {
    fields: [releases.repositoryId],
    references: [repositories.id],
  }),
  sources: many(releaseSources),
  items: many(releaseItems),
}));

export const releaseSourcesRelations = relations(
  releaseSources,
  ({ one, many }) => ({
    release: one(releases, {
      fields: [releaseSources.releaseId],
      references: [releases.id],
    }),
    itemLinks: many(releaseItemSources),
  }),
);

export const releaseItemsRelations = relations(
  releaseItems,
  ({ one, many }) => ({
    release: one(releases, {
      fields: [releaseItems.releaseId],
      references: [releases.id],
    }),
    sourceLinks: many(releaseItemSources),
  }),
);

export const releaseItemSourcesRelations = relations(
  releaseItemSources,
  ({ one }) => ({
    item: one(releaseItems, {
      fields: [releaseItemSources.releaseItemId],
      references: [releaseItems.id],
    }),
    source: one(releaseSources, {
      fields: [releaseItemSources.releaseSourceId],
      references: [releaseSources.id],
    }),
  }),
);

export type Repository = typeof repositories.$inferSelect;
export type NewRepository = typeof repositories.$inferInsert;
export type Release = typeof releases.$inferSelect;
export type NewRelease = typeof releases.$inferInsert;
export type ReleaseSource = typeof releaseSources.$inferSelect;
export type NewReleaseSource = typeof releaseSources.$inferInsert;
export type ReleaseItem = typeof releaseItems.$inferSelect;
export type NewReleaseItem = typeof releaseItems.$inferInsert;
export type ReleaseItemSource = typeof releaseItemSources.$inferSelect;
export type NewReleaseItemSource = typeof releaseItemSources.$inferInsert;
