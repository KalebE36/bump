import { and, asc, eq, isNull } from "drizzle-orm";
import {
  ChevronRight,
  CircleAlert,
  CircleCheck,
  GitBranch,
  GitFork,
} from "lucide-react";
import Link from "next/link";
import { getDb } from "@/db";
import { repositories } from "@/db/schema";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { DocumentNavigationLink } from "@/components/document-navigation-link";
import { requireAdminSession } from "@/lib/auth";
import { getDefaultProduct } from "@/lib/products";
import { cn } from "@/lib/utils";
import { AdminShell } from "./_components/admin-shell";

type AdminPageProps = {
  searchParams: Promise<{
    connected?: string | string[];
    deleted?: string | string[];
    github_error?: string | string[];
  }>;
};

const githubErrors: Record<string, string> = {
  configuration:
    "GitHub is not configured correctly. Check the App ID and private key.",
  invalid_state:
    "The GitHub connection expired or could not be verified. Please try again.",
  invalid_installation: "GitHub did not return a valid installation.",
  installation_unavailable:
    "That GitHub App installation is not available to Bump.",
  invalid_repository: "That repository selection was invalid.",
};

const connectedDateFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function AdminPage({ searchParams }: AdminPageProps) {
  await requireAdminSession();
  const product = await getDefaultProduct();
  const [connectedRepositories, resolvedSearchParams] = await Promise.all([
    getDb()
      .select({
        id: repositories.id,
        provider: repositories.provider,
        owner: repositories.owner,
        name: repositories.name,
        defaultBranch: repositories.defaultBranch,
        createdAt: repositories.createdAt,
      })
      .from(repositories)
      .where(
        and(
          eq(repositories.productId, product.id),
          isNull(repositories.disconnectedAt),
        ),
      )
      .orderBy(asc(repositories.createdAt)),
    searchParams,
  ]);
  const connected = firstValue(resolvedSearchParams.connected);
  const deleted = firstValue(resolvedSearchParams.deleted);
  const githubError = firstValue(resolvedSearchParams.github_error);

  return (
    <AdminShell
      title="Admin"
      description="Manage connected repositories and create release notes from shipped work."
      actions={
        connectedRepositories.length > 0 ? (
          <DocumentNavigationLink
            href="/admin/github/install"
            className={buttonVariants({ variant: "default" })}
          >
            <GitFork data-icon="inline-start" />
            Add repository
          </DocumentNavigationLink>
        ) : undefined
      }
    >
      {connected ? (
        <div className="mb-6 flex items-start gap-3 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-300">
          <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p>
            <span className="font-medium">{connected}</span> is now connected.
          </p>
        </div>
      ) : null}

      {deleted ? (
        <div className="mb-6 flex items-start gap-3 rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm">
          <CircleCheck
            className="mt-0.5 size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <p>
            <span className="font-medium">{deleted}</span> was disconnected.
          </p>
        </div>
      ) : null}

      {githubError && githubErrors[githubError] ? (
        <div
          role="alert"
          className="mb-6 flex items-start gap-3 rounded-lg border border-destructive/20 bg-destructive/5 px-4 py-3 text-sm text-destructive"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p>{githubErrors[githubError]}</p>
        </div>
      ) : null}

      {connectedRepositories.length === 0 ? (
        <section className="rounded-xl border border-dashed border-border bg-muted/20 px-6 py-16 text-center">
          <span className="mx-auto flex size-11 items-center justify-center rounded-xl border border-border bg-background text-muted-foreground shadow-sm">
            <GitFork className="size-5" aria-hidden="true" />
          </span>
          <h2 className="mt-5 text-lg font-semibold tracking-tight">
            No repository connected
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">
            Install the Bump GitHub App and choose a code repository that
            contributes to this product.
          </p>
          <DocumentNavigationLink
            href="/admin/github/install"
            className={cn(
              buttonVariants({ variant: "default" }),
              "mt-6",
            )}
          >
            <GitFork data-icon="inline-start" />
            Connect GitHub repository
          </DocumentNavigationLink>
        </section>
      ) : (
        <section aria-labelledby="connected-repositories-heading">
          <div className="mb-4 flex items-center justify-between">
            <h2
              id="connected-repositories-heading"
              className="text-base font-semibold"
            >
              Connected repositories
            </h2>
            <Badge variant="secondary">
              {connectedRepositories.length}
            </Badge>
          </div>
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
            {connectedRepositories.map((repository) => (
              <li key={repository.id}>
                <Link
                  href={`/admin/repositories/${repository.id}`}
                  className="flex items-center gap-4 p-5 transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                    <GitFork className="size-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">
                      {repository.owner}/{repository.name}
                    </p>
                    <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <GitBranch className="size-3.5" aria-hidden="true" />
                        {repository.defaultBranch}
                      </span>
                      <span>
                        Connected{" "}
                        {connectedDateFormatter.format(repository.createdAt)}
                      </span>
                    </p>
                  </div>
                  <Badge variant="secondary" className="hidden sm:inline-flex">
                    Connected
                  </Badge>
                  <ChevronRight
                    className="size-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </AdminShell>
  );
}
