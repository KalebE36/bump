CREATE TABLE "products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "release_repository_ranges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"release_id" uuid NOT NULL,
	"repository_id" uuid NOT NULL,
	"branch" text NOT NULL,
	"base_sha" text NOT NULL,
	"head_sha" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "release_repository_version_aliases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL,
	"release_id" uuid NOT NULL,
	"owner" text NOT NULL,
	"repository" text NOT NULL,
	"version" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "release_sources" ADD COLUMN "release_repository_range_id" uuid;--> statement-breakpoint
ALTER TABLE "releases" ADD COLUMN "product_id" uuid;--> statement-breakpoint
ALTER TABLE "repositories" ADD COLUMN "product_id" uuid;--> statement-breakpoint
ALTER TABLE "repositories" ADD COLUMN "disconnected_at" timestamp with time zone;--> statement-breakpoint
INSERT INTO "products" ("name", "slug") VALUES ('Default Product', 'default');--> statement-breakpoint
UPDATE "repositories"
SET "product_id" = (SELECT "id" FROM "products" WHERE "slug" = 'default');--> statement-breakpoint
UPDATE "releases"
SET "product_id" = (SELECT "id" FROM "products" WHERE "slug" = 'default');--> statement-breakpoint
INSERT INTO "release_repository_ranges" (
	"release_id",
	"repository_id",
	"branch",
	"base_sha",
	"head_sha",
	"created_at"
)
SELECT
	"releases"."id",
	"releases"."repository_id",
	"repositories"."default_branch",
	"releases"."base_sha",
	"releases"."head_sha",
	"releases"."created_at"
FROM "releases"
INNER JOIN "repositories"
	ON "repositories"."id" = "releases"."repository_id";--> statement-breakpoint
UPDATE "release_sources"
SET "release_repository_range_id" = "release_repository_ranges"."id"
FROM "release_repository_ranges"
WHERE "release_repository_ranges"."release_id" = "release_sources"."release_id";--> statement-breakpoint
INSERT INTO "release_repository_version_aliases" (
	"product_id",
	"release_id",
	"owner",
	"repository",
	"version",
	"created_at"
)
SELECT
	"releases"."product_id",
	"releases"."id",
	"repositories"."owner",
	"repositories"."name",
	"releases"."version",
	"releases"."created_at"
FROM "releases"
INNER JOIN "repositories"
	ON "repositories"."id" = "releases"."repository_id"
WHERE "releases"."version" IS NOT NULL;--> statement-breakpoint
DO $$
DECLARE
	duplicate_release record;
	repository_suffix text;
	candidate_suffix text;
	candidate_version text;
	suffix_number integer;
BEGIN
	FOR duplicate_release IN
		SELECT
			"ranked_releases"."id",
			"ranked_releases"."product_id",
			"ranked_releases"."version",
			"ranked_releases"."repository_name"
		FROM (
			SELECT
				"releases"."id",
				"releases"."product_id",
				"releases"."version",
				"repositories"."name" AS "repository_name",
				row_number() OVER (
					PARTITION BY "releases"."product_id", "releases"."version"
					ORDER BY "releases"."created_at", "releases"."id"
				) AS "occurrence"
			FROM "releases"
			INNER JOIN "repositories"
				ON "repositories"."id" = "releases"."repository_id"
			WHERE "releases"."version" IS NOT NULL
		) AS "ranked_releases"
		WHERE "ranked_releases"."occurrence" > 1
		ORDER BY
			"ranked_releases"."product_id",
			"ranked_releases"."version",
			"ranked_releases"."occurrence"
	LOOP
		repository_suffix := left(trim(
			both '-' from regexp_replace(
				lower(duplicate_release.repository_name),
				'[^a-z0-9]+',
				'-',
				'g'
			)
		), 40);

		IF repository_suffix = '' THEN
			repository_suffix := 'repository';
		END IF;

		candidate_suffix := '-' || repository_suffix;
		candidate_version := left(
			duplicate_release.version,
			80 - char_length(candidate_suffix)
		) || candidate_suffix;
		suffix_number := 2;

		WHILE EXISTS (
			SELECT 1
			FROM "releases"
			WHERE "releases"."product_id" = duplicate_release.product_id
				AND "releases"."version" = candidate_version
				AND "releases"."id" <> duplicate_release.id
		) LOOP
			candidate_suffix := '-'
				|| repository_suffix
				|| '-'
				|| suffix_number::text;
			candidate_version := left(
				duplicate_release.version,
				80 - char_length(candidate_suffix)
			) || candidate_suffix;
			suffix_number := suffix_number + 1;
		END LOOP;

		UPDATE "releases"
		SET "version" = candidate_version
		WHERE "releases"."id" = duplicate_release.id;
	END LOOP;
END $$;--> statement-breakpoint
ALTER TABLE "release_sources" ALTER COLUMN "release_repository_range_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "releases" ALTER COLUMN "product_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "repositories" ALTER COLUMN "product_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "releases" DROP CONSTRAINT "releases_repository_id_repositories_id_fk";
--> statement-breakpoint
DROP INDEX "release_sources_release_kind_external_id_unique";--> statement-breakpoint
DROP INDEX "releases_repository_id_idx";--> statement-breakpoint
DROP INDEX "releases_repository_status_idx";--> statement-breakpoint
DROP INDEX "releases_repository_created_at_idx";--> statement-breakpoint
DROP INDEX "releases_repository_version_unique";--> statement-breakpoint
ALTER TABLE "release_repository_ranges" ADD CONSTRAINT "release_repository_ranges_release_id_releases_id_fk" FOREIGN KEY ("release_id") REFERENCES "public"."releases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "release_repository_ranges" ADD CONSTRAINT "release_repository_ranges_repository_id_repositories_id_fk" FOREIGN KEY ("repository_id") REFERENCES "public"."repositories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "release_repository_version_aliases" ADD CONSTRAINT "release_version_aliases_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "release_repository_version_aliases" ADD CONSTRAINT "release_version_aliases_release_id_releases_id_fk" FOREIGN KEY ("release_id") REFERENCES "public"."releases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "release_sources" ADD CONSTRAINT "release_sources_range_id_ranges_id_fk" FOREIGN KEY ("release_repository_range_id") REFERENCES "public"."release_repository_ranges"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "releases" ADD CONSTRAINT "releases_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "repositories" ADD CONSTRAINT "repositories_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "products_slug_unique" ON "products" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "release_repository_ranges_release_id_idx" ON "release_repository_ranges" USING btree ("release_id");--> statement-breakpoint
CREATE INDEX "release_repository_ranges_repository_id_idx" ON "release_repository_ranges" USING btree ("repository_id");--> statement-breakpoint
CREATE UNIQUE INDEX "release_repository_ranges_release_repository_unique" ON "release_repository_ranges" USING btree ("release_id","repository_id");--> statement-breakpoint
CREATE INDEX "release_version_aliases_product_id_idx" ON "release_repository_version_aliases" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "release_version_aliases_release_id_idx" ON "release_repository_version_aliases" USING btree ("release_id");--> statement-breakpoint
CREATE UNIQUE INDEX "release_version_aliases_lookup_unique" ON "release_repository_version_aliases" USING btree ("product_id","owner","repository","version");--> statement-breakpoint
CREATE UNIQUE INDEX "release_sources_range_kind_external_id_unique" ON "release_sources" USING btree ("release_repository_range_id","kind","external_id");--> statement-breakpoint
CREATE INDEX "releases_product_id_idx" ON "releases" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "releases_product_status_idx" ON "releases" USING btree ("product_id","status");--> statement-breakpoint
CREATE INDEX "releases_product_created_at_idx" ON "releases" USING btree ("product_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "releases_product_version_unique" ON "releases" USING btree ("product_id","version");--> statement-breakpoint
CREATE INDEX "repositories_product_id_idx" ON "repositories" USING btree ("product_id");--> statement-breakpoint
ALTER TABLE "releases" DROP COLUMN "repository_id";--> statement-breakpoint
ALTER TABLE "releases" DROP COLUMN "base_sha";--> statement-breakpoint
ALTER TABLE "releases" DROP COLUMN "head_sha";
