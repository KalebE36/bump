import { GitFork, Plus } from "lucide-react";
import Link from "next/link";
import { AdminShell } from "@/app/admin/_components/admin-shell";
import { DocumentNavigationLink } from "@/components/document-navigation-link";
import { buttonVariants } from "@/components/ui/button";
import { requireAdminSession } from "@/lib/auth";
import { getKnownGitHubInstallations } from "@/lib/github-installations";

export default async function GitHubInstallationsPage() {
  await requireAdminSession();
  const installations = await getKnownGitHubInstallations();

  return (
    <AdminShell
      eyebrow="GitHub"
      title="Choose an account"
      description="Choose which existing GitHub App installation contains the repository."
      actions={
        <DocumentNavigationLink
          href="/admin/github/install?new=1"
          className={buttonVariants({ variant: "outline" })}
        >
          <Plus data-icon="inline-start" />
          Install on another account
        </DocumentNavigationLink>
      }
    >
      {installations.length > 0 ? (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
          {installations.map((installation) => (
            <li
              key={installation.id}
              className="flex items-center gap-4 p-5"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                <GitFork className="size-4" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">
                  {installation.accountName}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  GitHub App installation
                </p>
              </div>
              <Link
                href={`/admin/github/select?installation_id=${installation.id}`}
                className={buttonVariants({ variant: "default" })}
              >
                Choose repository
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <div className="rounded-xl border border-dashed border-border px-6 py-12 text-center">
          <p className="text-sm text-muted-foreground">
            No available GitHub App installations were found.
          </p>
          <DocumentNavigationLink
            href="/admin/github/install?new=1"
            className={`${buttonVariants({ variant: "default" })} mt-5`}
          >
            Install GitHub App
          </DocumentNavigationLink>
        </div>
      )}
    </AdminShell>
  );
}
