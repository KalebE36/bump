import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ThemeToggle } from "./theme-toggle";

export function PublicHeader() {
  return (
    <header className="sticky top-0 z-10 border-b border-border bg-background/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2 text-sm font-semibold">
          <span className="grid size-7 place-items-center rounded-md bg-foreground text-xs text-background">
            B
          </span>
          Bump
        </Link>
        <div className="flex items-center gap-1">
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
