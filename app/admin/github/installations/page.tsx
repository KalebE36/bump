import { Plus } from "lucide-react";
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
        <ul className="divide-y divide-border border-y border-border">
          {installations.map((installation) => (
            <li
              key={installation.id}
              className="flex flex-col gap-4 py-5 sm:flex-row sm:items-center"
            >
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
        <section className="border-y border-dashed border-border bg-muted/20 px-6 py-12 text-center">
          <p className="text-sm text-muted-foreground">
            No available GitHub App installations were found.
          </p>
          <DocumentNavigationLink
            href="/admin/github/install?new=1"
            className={`${buttonVariants({ variant: "default" })} mt-5`}
          >
            Install GitHub App
          </DocumentNavigationLink>
        </section>
      )}
    </AdminShell>
  );
}
