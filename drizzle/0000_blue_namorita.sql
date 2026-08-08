CREATE TABLE "release_item_sources" (
	"release_item_id" uuid NOT NULL,
	"release_source_id" uuid NOT NULL,
	CONSTRAINT "release_item_sources_pk" PRIMARY KEY("release_item_id","release_source_id")
);
--> statement-breakpoint
CREATE TABLE "release_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"release_id" uuid NOT NULL,
	"category" text NOT NULL,
	"title" text,
	"description" text NOT NULL,
	"is_breaking" boolean DEFAULT false NOT NULL,
	"sort_order" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "release_items_category_check" CHECK ("release_items"."category" in ('added', 'changed', 'deprecated', 'removed', 'fixed', 'security')),
	CONSTRAINT "release_items_sort_order_check" CHECK ("release_items"."sort_order" >= 0)
);
--> statement-breakpoint
CREATE TABLE "release_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"release_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"external_id" text NOT NULL,
	"number" integer,
	"title" text NOT NULL,
	"description" text,
	"url" text,
	"author" text,
	"disposition" text NOT NULL,
	"omission_reason" text,
	"context" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "release_sources_kind_check" CHECK ("release_sources"."kind" in ('pull_request', 'commit')),
	CONSTRAINT "release_sources_disposition_check" CHECK ("release_sources"."disposition" in ('included', 'omitted'))
);
--> statement-breakpoint
CREATE TABLE "releases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"repository_id" uuid NOT NULL,
	"version" text,
	"status" text NOT NULL,
	"base_sha" text NOT NULL,
	"head_sha" text NOT NULL,
	"summary" text,
	"release_date" date,
	"published_at" timestamp with time zone,
	"generation_model" text,
	"prompt_version" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "releases_status_check" CHECK ("releases"."status" in ('draft', 'published'))
);
--> statement-breakpoint
CREATE TABLE "repositories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" text NOT NULL,
	"owner" text NOT NULL,
	"name" text NOT NULL,
	"default_branch" text NOT NULL,
	"provider_repository_id" text,
	"installation_id" text,
	"changelog_cursor_sha" text NOT NULL,
	"changelog_cursor_label" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "release_item_sources" ADD CONSTRAINT "release_item_sources_release_item_id_release_items_id_fk" FOREIGN KEY ("release_item_id") REFERENCES "public"."release_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "release_item_sources" ADD CONSTRAINT "release_item_sources_release_source_id_release_sources_id_fk" FOREIGN KEY ("release_source_id") REFERENCES "public"."release_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "release_items" ADD CONSTRAINT "release_items_release_id_releases_id_fk" FOREIGN KEY ("release_id") REFERENCES "public"."releases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "release_sources" ADD CONSTRAINT "release_sources_release_id_releases_id_fk" FOREIGN KEY ("release_id") REFERENCES "public"."releases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "releases" ADD CONSTRAINT "releases_repository_id_repositories_id_fk" FOREIGN KEY ("repository_id") REFERENCES "public"."repositories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "release_item_sources_source_id_idx" ON "release_item_sources" USING btree ("release_source_id");--> statement-breakpoint
CREATE INDEX "release_items_release_sort_order_idx" ON "release_items" USING btree ("release_id","sort_order");--> statement-breakpoint
CREATE INDEX "release_sources_release_id_idx" ON "release_sources" USING btree ("release_id");--> statement-breakpoint
CREATE INDEX "release_sources_release_disposition_idx" ON "release_sources" USING btree ("release_id","disposition");--> statement-breakpoint
CREATE UNIQUE INDEX "release_sources_release_kind_external_id_unique" ON "release_sources" USING btree ("release_id","kind","external_id");--> statement-breakpoint
CREATE INDEX "releases_repository_id_idx" ON "releases" USING btree ("repository_id");--> statement-breakpoint
CREATE INDEX "releases_repository_status_idx" ON "releases" USING btree ("repository_id","status");--> statement-breakpoint
CREATE INDEX "releases_repository_created_at_idx" ON "releases" USING btree ("repository_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "releases_repository_version_unique" ON "releases" USING btree ("repository_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "repositories_provider_owner_name_unique" ON "repositories" USING btree ("provider","owner","name");--> statement-breakpoint
CREATE UNIQUE INDEX "repositories_provider_repository_id_unique" ON "repositories" USING btree ("provider","provider_repository_id");