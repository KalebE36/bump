ALTER TABLE "releases" ADD COLUMN "title" text;--> statement-breakpoint
ALTER TABLE "releases" ADD COLUMN "generation_context" jsonb DEFAULT '{}'::jsonb NOT NULL;