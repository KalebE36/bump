ALTER TABLE "release_repository_ranges" ADD COLUMN "cursor_sha" text;--> statement-breakpoint
UPDATE "release_repository_ranges"
SET "cursor_sha" = "base_sha";--> statement-breakpoint
ALTER TABLE "release_repository_ranges" ALTER COLUMN "cursor_sha" SET NOT NULL;
