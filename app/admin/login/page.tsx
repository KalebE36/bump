import Link from "next/link";
import { BrandMark } from "@/app/_components/brand-mark";
import { ThemeToggle } from "@/app/_components/theme-toggle";
import { buttonVariants } from "@/components/ui/button";
import { getBranding } from "@/lib/branding";
import { cn } from "@/lib/utils";
import { LoginForm } from "./login-form";

export default async function LoginPage() {
  const branding = await getBranding();

  return (
    <div className="flex min-h-svh flex-col bg-background">
      <header className="border-b border-border/80 bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link
            href="/"
            className="flex min-w-0 items-center gap-1.5 text-sm"
            title={`${branding.appName} / Admin`}
          >
            <BrandMark className="mr-1" />
            <span className="truncate font-semibold">{branding.appName}</span>
            <span aria-hidden="true" className="shrink-0 text-muted-foreground">
              /
            </span>
            <span className="shrink-0 text-muted-foreground">Admin</span>
          </Link>
          <ThemeToggle />
        </div>
      </header>

      <main className="grid flex-1 place-items-center px-4 py-12 sm:px-6">
        <div className="w-full max-w-sm">
          <LoginForm />
          <Link
            href="/"
            className={cn(
              buttonVariants({ variant: "link", size: "sm" }),
              "mx-auto mt-3 flex w-fit text-muted-foreground",
            )}
          >
            Back to changelog
          </Link>
        </div>
      </main>
    </div>
  );
}
