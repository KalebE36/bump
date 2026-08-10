import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { getBranding } from "@/lib/branding";
import { cn } from "@/lib/utils";
import { BrandMark } from "./brand-mark";
import { ThemeToggle } from "./theme-toggle";

export async function PublicHeader() {
  const branding = await getBranding();

  return (
    <header className="sticky top-0 z-10 border-b border-border bg-background/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link
          href="/"
          className="flex min-w-0 items-center gap-1.5 text-sm"
          title={`${branding.companyName} / Changelog`}
        >
          <BrandMark
            className={branding.companyLogoUrl ? "mr-1" : undefined}
          />
          <span className="truncate font-semibold">{branding.companyName}</span>
          <span aria-hidden="true" className="shrink-0">
            /
          </span>
          <span className="truncate">Changelog</span>
        </Link>
        <div className="ml-2 flex shrink-0 items-center gap-1">
          {branding.docsUrl ? (
            <a
              href={branding.docsUrl}
              className={cn(
                buttonVariants({ variant: "ghost", size: "sm" }),
                "hidden sm:inline-flex",
              )}
              target="_blank"
              rel="noreferrer"
            >
              Docs
            </a>
          ) : null}
          <Link
            href="/feed.xml"
            className={cn(
              buttonVariants({ variant: "ghost", size: "sm" }),
              "hidden sm:inline-flex",
            )}
          >
            RSS
          </Link>
          <Link
            href="/admin"
            className={buttonVariants({ variant: "ghost", size: "sm" })}
          >
            Admin
          </Link>
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
