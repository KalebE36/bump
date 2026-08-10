import Link from "next/link";
import type { ReactNode } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { getBranding } from "@/lib/branding";
import { logoutAction } from "../actions";
import { ThemeToggle } from "../../_components/theme-toggle";

type AdminShellProps = {
  title: string;
  description: string;
  eyebrow?: string;
  actions?: ReactNode;
  children: ReactNode;
};

export async function AdminShell({
  title,
  description,
  eyebrow,
  actions,
  children,
}: AdminShellProps) {
  const branding = await getBranding();
  const adminLinks = [
    { href: "/admin/releases", label: "Changelogs" },
    { href: "/admin/new", label: "New release" },
    { href: "/admin/settings", label: "Settings" },
  ];

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-10 border-b border-border bg-background/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center px-4 sm:px-6">
          <Link
            href="/admin"
            className="flex min-w-0 items-center gap-1.5 text-sm"
            title={`${branding.appName} / Admin`}
          >
            <span className="truncate font-semibold">{branding.appName}</span>
            <span aria-hidden="true" className="shrink-0">
              /
            </span>
            <span className="shrink-0">Admin</span>
          </Link>
          <nav
            className="ml-6 hidden items-center gap-1 lg:flex"
            aria-label="Admin navigation"
          >
            {adminLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className={buttonVariants({ variant: "ghost", size: "sm" })}
                title={link.label}
              >
                <span className="max-w-40 truncate">{link.label}</span>
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-1">
            <Link
              href="/"
              className={buttonVariants({ variant: "ghost", size: "sm" })}
            >
              View site
            </Link>
            <form action={logoutAction}>
              <Button type="submit" variant="ghost" size="sm">
                Log out
              </Button>
            </form>
            <ThemeToggle />
          </div>
        </div>
        <nav
          className="overflow-x-auto border-t border-border lg:hidden"
          aria-label="Mobile admin navigation"
        >
          <div className="mx-auto flex h-11 w-max items-center gap-1 px-4">
            {adminLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className={buttonVariants({ variant: "ghost", size: "sm" })}
                title={link.label}
              >
                <span className="max-w-52 truncate">{link.label}</span>
              </Link>
            ))}
          </div>
        </nav>
      </header>

      <main className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
        <header className="flex flex-col gap-6 border-b border-border pb-8 sm:flex-row sm:items-end sm:justify-between sm:pb-10">
          <div className="min-w-0">
            {eyebrow ? (
              <p className="mb-2 text-xs font-semibold tracking-widest text-muted-foreground uppercase">
                {eyebrow}
              </p>
            ) : null}
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
              {title}
            </h1>
            <p className="mt-3 max-w-3xl leading-7 text-muted-foreground">
              {description}
            </p>
          </div>
          {actions ? (
            <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>
          ) : null}
        </header>
        <div className="pt-8 sm:pt-10">{children}</div>
      </main>
    </div>
  );
}
