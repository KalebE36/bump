import { relations, sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  foreignKey,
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

export const releaseStatuses = [
  "generating",
  "generation_failed",
  "draft",
  "published",
] as const;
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

export const products = pgTable(
  "products",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [uniqueIndex("products_slug_unique").on(table.slug)],
);

export const productBranding = pgTable(
  "product_branding",
  {
    productId: uuid("product_id")
      .primaryKey()
      .references(() => products.id, { onDelete: "cascade" }),
    appName: text("app_name").notNull(),
    companyName: text("company_name").notNull(),
    companyLogoUrl: text("company_logo_url"),
    changelogTitle: text("changelog_title").notNull(),
    changelogDescription: text("changelog_description").notNull(),
    companyWebsiteUrl: text("company_website_url"),
    docsUrl: text("docs_url"),
    githubUrl: text("github_url"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check(
      "product_branding_app_name_check",
      sql`char_length(btrim(${table.appName})) >= 1 and char_length(${table.appName}) <= 100`,
    ),
    check(
      "product_branding_company_name_check",
      sql`char_length(btrim(${table.companyName})) >= 1 and char_length(${table.companyName}) <= 100`,
    ),
    check(
      "product_branding_company_logo_url_check",
      sql`${table.companyLogoUrl} is null or (char_length(btrim(${table.companyLogoUrl})) >= 1 and char_length(${table.companyLogoUrl}) <= 2048)`,
    ),
    check(
      "product_branding_changelog_title_check",
      sql`char_length(btrim(${table.changelogTitle})) >= 1 and char_length(${table.changelogTitle}) <= 200`,
    ),
    check(
      "product_branding_changelog_description_check",
      sql`char_length(btrim(${table.changelogDescription})) >= 1 and char_length(${table.changelogDescription}) <= 2000`,
    ),
    check(
      "product_branding_company_website_url_check",
      sql`${table.companyWebsiteUrl} is null or (char_length(btrim(${table.companyWebsiteUrl})) >= 1 and char_length(${table.companyWebsiteUrl}) <= 2048)`,
    ),
    check(
      "product_branding_docs_url_check",
      sql`${table.docsUrl} is null or (char_length(btrim(${table.docsUrl})) >= 1 and char_length(${table.docsUrl}) <= 2048)`,
    ),
    check(
      "product_branding_github_url_check",
      sql`${table.githubUrl} is null or (char_length(btrim(${table.githubUrl})) >= 1 and char_length(${table.githubUrl}) <= 2048)`,
    ),
  ],
);

export const repositories = pgTable(
  "repositories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    provider: text("provider").notNull(),
    owner: text("owner").notNull(),
    name: text("name").notNull(),
    defaultBranch: text("default_branch").notNull(),
    providerRepositoryId: text("provider_repository_id"),
    installationId: text("installation_id"),
    changelogCursorSha: text("changelog_cursor_sha").notNull(),
    changelogCursorLabel: text("changelog_cursor_label"),
    disconnectedAt: timestamp("disconnected_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("repositories_product_id_idx").on(table.productId),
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
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    version: text("version"),
    status: text("status").$type<ReleaseStatus>().notNull(),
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
      sql`${table.status} in ('generating', 'generation_failed', 'draft', 'published')`,
    ),
    index("releases_product_id_idx").on(table.productId),
    index("releases_product_status_idx").on(table.productId, table.status),
    index("releases_product_created_at_idx").on(
      table.productId,
      table.createdAt,
    ),
    index("releases_status_published_at_id_idx").on(
      table.status,
      table.publishedAt,
      table.id,
    ),
    uniqueIndex("releases_product_version_unique").on(
      table.productId,
      table.version,
    ),
  ],
);

export const releaseRepositoryRanges = pgTable(
  "release_repository_ranges",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    releaseId: uuid("release_id")
      .notNull()
      .references(() => releases.id, { onDelete: "cascade" }),
    repositoryId: uuid("repository_id")
      .notNull()
      .references(() => repositories.id, { onDelete: "restrict" }),
    branch: text("branch").notNull(),
    baseSha: text("base_sha").notNull(),
    cursorSha: text("cursor_sha").notNull(),
    headSha: text("head_sha").notNull(),
    nextCursorSha: text("next_cursor_sha").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    index("release_repository_ranges_release_id_idx").on(table.releaseId),
    index("release_repository_ranges_repository_id_idx").on(
      table.repositoryId,
    ),
    uniqueIndex("release_repository_ranges_release_repository_unique").on(
      table.releaseId,
      table.repositoryId,
    ),
  ],
);

export const releaseRepositoryVersionAliases = pgTable(
  "release_repository_version_aliases",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    productId: uuid("product_id").notNull(),
    releaseId: uuid("release_id").notNull(),
    owner: text("owner").notNull(),
    repository: text("repository").notNull(),
    version: text("version").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    foreignKey({
      name: "release_version_aliases_product_id_products_id_fk",
      columns: [table.productId],
      foreignColumns: [products.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "release_version_aliases_release_id_releases_id_fk",
      columns: [table.releaseId],
      foreignColumns: [releases.id],
    }).onDelete("cascade"),
    index("release_version_aliases_product_id_idx").on(table.productId),
    index("release_version_aliases_release_id_idx").on(table.releaseId),
    uniqueIndex("release_version_aliases_lookup_unique").on(
      table.productId,
      table.owner,
      table.repository,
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
    releaseRepositoryRangeId: uuid("release_repository_range_id").notNull(),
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
    foreignKey({
      name: "release_sources_range_id_ranges_id_fk",
      columns: [table.releaseRepositoryRangeId],
      foreignColumns: [releaseRepositoryRanges.id],
    }).onDelete("cascade"),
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
    uniqueIndex("release_sources_range_kind_external_id_unique").on(
      table.releaseRepositoryRangeId,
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

export const productsRelations = relations(products, ({ one, many }) => ({
  branding: one(productBranding),
  repositories: many(repositories),
  releases: many(releases),
  releaseVersionAliases: many(releaseRepositoryVersionAliases),
}));

export const productBrandingRelations = relations(
  productBranding,
  ({ one }) => ({
    product: one(products, {
      fields: [productBranding.productId],
      references: [products.id],
    }),
  }),
);

export const repositoriesRelations = relations(
  repositories,
  ({ one, many }) => ({
    product: one(products, {
      fields: [repositories.productId],
      references: [products.id],
    }),
    releaseRanges: many(releaseRepositoryRanges),
  }),
);

export const releasesRelations = relations(releases, ({ one, many }) => ({
  product: one(products, {
    fields: [releases.productId],
    references: [products.id],
  }),
  repositoryVersionAliases: many(releaseRepositoryVersionAliases),
  repositoryRanges: many(releaseRepositoryRanges),
  sources: many(releaseSources),
  items: many(releaseItems),
}));

export const releaseRepositoryRangesRelations = relations(
  releaseRepositoryRanges,
  ({ one, many }) => ({
    release: one(releases, {
      fields: [releaseRepositoryRanges.releaseId],
      references: [releases.id],
    }),
    repository: one(repositories, {
      fields: [releaseRepositoryRanges.repositoryId],
      references: [repositories.id],
    }),
    sources: many(releaseSources),
  }),
);

export const releaseRepositoryVersionAliasesRelations = relations(
  releaseRepositoryVersionAliases,
  ({ one }) => ({
    product: one(products, {
      fields: [releaseRepositoryVersionAliases.productId],
      references: [products.id],
    }),
    release: one(releases, {
      fields: [releaseRepositoryVersionAliases.releaseId],
      references: [releases.id],
    }),
  }),
);

export const releaseSourcesRelations = relations(
  releaseSources,
  ({ one, many }) => ({
    release: one(releases, {
      fields: [releaseSources.releaseId],
      references: [releases.id],
    }),
    repositoryRange: one(releaseRepositoryRanges, {
      fields: [releaseSources.releaseRepositoryRangeId],
      references: [releaseRepositoryRanges.id],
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

export type Product = typeof products.$inferSelect;
export type NewProduct = typeof products.$inferInsert;
export type ProductBranding = typeof productBranding.$inferSelect;
export type NewProductBranding = typeof productBranding.$inferInsert;
export type Repository = typeof repositories.$inferSelect;
export type NewRepository = typeof repositories.$inferInsert;
export type Release = typeof releases.$inferSelect;
export type NewRelease = typeof releases.$inferInsert;
export type ReleaseRepositoryRange =
  typeof releaseRepositoryRanges.$inferSelect;
export type NewReleaseRepositoryRange =
  typeof releaseRepositoryRanges.$inferInsert;
export type ReleaseRepositoryVersionAlias =
  typeof releaseRepositoryVersionAliases.$inferSelect;
export type NewReleaseRepositoryVersionAlias =
  typeof releaseRepositoryVersionAliases.$inferInsert;
export type ReleaseSource = typeof releaseSources.$inferSelect;
export type NewReleaseSource = typeof releaseSources.$inferInsert;
export type ReleaseItem = typeof releaseItems.$inferSelect;
export type NewReleaseItem = typeof releaseItems.$inferInsert;
export type ReleaseItemSource = typeof releaseItemSources.$inferSelect;
export type NewReleaseItemSource = typeof releaseItemSources.$inferInsert;
