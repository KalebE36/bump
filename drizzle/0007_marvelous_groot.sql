CREATE TABLE "product_branding" (
	"product_id" uuid PRIMARY KEY NOT NULL,
	"app_name" text NOT NULL,
	"company_name" text NOT NULL,
	"company_logo_url" text,
	"changelog_title" text NOT NULL,
	"changelog_description" text NOT NULL,
	"company_website_url" text,
	"docs_url" text,
	"github_url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_branding_app_name_check" CHECK (char_length(btrim("product_branding"."app_name")) >= 1 and char_length("product_branding"."app_name") <= 100),
	CONSTRAINT "product_branding_company_name_check" CHECK (char_length(btrim("product_branding"."company_name")) >= 1 and char_length("product_branding"."company_name") <= 100),
	CONSTRAINT "product_branding_company_logo_url_check" CHECK ("product_branding"."company_logo_url" is null or (char_length(btrim("product_branding"."company_logo_url")) >= 1 and char_length("product_branding"."company_logo_url") <= 2048)),
	CONSTRAINT "product_branding_changelog_title_check" CHECK (char_length(btrim("product_branding"."changelog_title")) >= 1 and char_length("product_branding"."changelog_title") <= 200),
	CONSTRAINT "product_branding_changelog_description_check" CHECK (char_length(btrim("product_branding"."changelog_description")) >= 1 and char_length("product_branding"."changelog_description") <= 2000),
	CONSTRAINT "product_branding_company_website_url_check" CHECK ("product_branding"."company_website_url" is null or (char_length(btrim("product_branding"."company_website_url")) >= 1 and char_length("product_branding"."company_website_url") <= 2048)),
	CONSTRAINT "product_branding_docs_url_check" CHECK ("product_branding"."docs_url" is null or (char_length(btrim("product_branding"."docs_url")) >= 1 and char_length("product_branding"."docs_url") <= 2048)),
	CONSTRAINT "product_branding_github_url_check" CHECK ("product_branding"."github_url" is null or (char_length(btrim("product_branding"."github_url")) >= 1 and char_length("product_branding"."github_url") <= 2048))
);
--> statement-breakpoint
ALTER TABLE "product_branding" ADD CONSTRAINT "product_branding_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;