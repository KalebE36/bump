ALTER TABLE "release_repository_ranges" ADD COLUMN "next_cursor_sha" text;--> statement-breakpoint
UPDATE "release_repository_ranges"
SET "next_cursor_sha" = "head_sha";--> statement-breakpoint
ALTER TABLE "release_repository_ranges" ALTER COLUMN "next_cursor_sha" SET NOT NULL;
