import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { publicConfig } from "@/lib/public-config";
import { ThemeToggle } from "./theme-toggle";

export function PublicHeader() {
  return (
    <header className="sticky top-0 z-10 border-b border-border bg-background/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-1.5 text-sm">
          <span className="font-semibold">{publicConfig.companyName}</span>
          <span aria-hidden="true">/</span>
          <span>Changelog</span>
        </Link>
        <div className="flex items-center gap-1">
          {publicConfig.docsUrl ? (
            <a
              href={publicConfig.docsUrl}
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
            className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "hidden sm:inline-flex")}
          >
            RSS
          </Link>
          <Link href="/admin" className={buttonVariants({ variant: "ghost", size: "sm" })}>
            Admin
          </Link>
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
