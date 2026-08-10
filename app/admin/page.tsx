import { and, asc, eq, isNull } from "drizzle-orm";
import {
  ChevronRight,
  GitBranch,
  GitFork,
} from "lucide-react";
import Link from "next/link";
import { ToastFeedback } from "@/app/admin/_components/toast-feedback";
import { getDb } from "@/db";
import { repositories } from "@/db/schema";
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
        <ToastFeedback
          id={`admin-repository-connected:${connected}`}
          title="Repository connected"
          description={`${connected} is now connected.`}
          variant="success"
          clearQueryParams={["connected"]}
        />
      ) : null}

      {deleted ? (
        <ToastFeedback
          id={`admin-repository-disconnected:${deleted}`}
          title="Repository disconnected"
          description={`${deleted} was disconnected.`}
          variant="success"
          clearQueryParams={["deleted"]}
        />
      ) : null}

      {githubError && githubErrors[githubError] ? (
        <ToastFeedback
          id={`admin-github-error:${githubError}`}
          title="GitHub connection failed"
          description={githubErrors[githubError]}
          variant="error"
          duration={7000}
          clearQueryParams={["github_error"]}
        />
      ) : null}

      {connectedRepositories.length === 0 ? (
        <section className="border-y border-dashed border-border bg-muted/20 px-6 py-14 text-center">
          <GitFork
            className="mx-auto size-5 text-muted-foreground"
            aria-hidden="true"
          />
          <h2 className="mt-4 text-lg font-semibold tracking-tight">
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
          <div className="flex items-center justify-between gap-4 border-b border-border pb-4">
            <h2
              id="connected-repositories-heading"
              className="text-base font-semibold"
            >
              Connected repositories
            </h2>
            <p className="text-sm tabular-nums text-muted-foreground">
              {connectedRepositories.length} total
            </p>
          </div>
          <ul className="divide-y divide-border">
            {connectedRepositories.map((repository) => (
              <li key={repository.id}>
                <Link
                  href={`/admin/repositories/${repository.id}`}
                  className="flex items-center gap-4 px-1 py-5 transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none"
                >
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
