import { and, eq, isNull } from "drizzle-orm";
import { ExternalLink, GitFork, LockKeyhole, Plus } from "lucide-react";
import { ToastFeedback } from "@/app/admin/_components/toast-feedback";
import { getDb } from "@/db";
import { repositories as repositoryTable } from "@/db/schema";
import { AdminShell } from "@/app/admin/_components/admin-shell";
import { DocumentNavigationLink } from "@/components/document-navigation-link";
import { Button, buttonVariants } from "@/components/ui/button";
import { requireAdminSession } from "@/lib/auth";
import { getInstallationRepositories } from "@/lib/github";
import { getDefaultProduct } from "@/lib/products";
import { cn } from "@/lib/utils";
import { connectRepositoryAction } from "../actions";

type RepositorySelectionPageProps = {
  searchParams: Promise<{
    installation_id?: string | string[];
    error?: string | string[];
  }>;
};

const selectionErrors: Record<string, string> = {
  repository_unavailable:
    "That repository is no longer available to this installation.",
  connect_failed:
    "Bump could not connect that repository. Make sure it has a default branch with at least one commit.",
};

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function RepositorySelectionPage({
  searchParams,
}: RepositorySelectionPageProps) {
  await requireAdminSession();
  const resolvedSearchParams = await searchParams;
  const installationId = Number(
    firstValue(resolvedSearchParams.installation_id),
  );

  if (!Number.isSafeInteger(installationId) || installationId <= 0) {
    return (
      <AdminShell
        eyebrow="GitHub"
        title="Choose a repository"
        description="The GitHub installation could not be identified."
      >
        <div className="bg-muted/20 px-4 py-8 text-sm text-muted-foreground">
          Return to the dashboard and start the connection again.
        </div>
      </AdminShell>
    );
  }

  let installationData: Awaited<
    ReturnType<typeof getInstallationRepositories>
  >;

  try {
    installationData = await getInstallationRepositories(installationId);
  } catch {
    return (
      <AdminShell
        eyebrow="GitHub"
        title="Installation unavailable"
        description="Bump can no longer access this GitHub App installation."
      >
        <DocumentNavigationLink
          href="/admin/github/install?new=1"
          className={buttonVariants({ variant: "default" })}
        >
          Try again
        </DocumentNavigationLink>
      </AdminShell>
    );
  }

  const { installation, repositories } = installationData;
  const product = await getDefaultProduct();
  const connectedRepositories = await getDb()
    .select({ providerRepositoryId: repositoryTable.providerRepositoryId })
    .from(repositoryTable)
    .where(
      and(
        eq(repositoryTable.provider, "github"),
        eq(repositoryTable.productId, product.id),
        isNull(repositoryTable.disconnectedAt),
      ),
    );
  const connectedRepositoryIds = new Set(
    connectedRepositories.flatMap((repository) =>
      repository.providerRepositoryId
        ? [repository.providerRepositoryId]
        : [],
    ),
  );
  const error = firstValue(resolvedSearchParams.error);

  return (
    <AdminShell
      eyebrow="GitHub"
      title="Choose a repository"
      description={`Select a repository from the ${installation.accountName} installation.`}
      actions={
        <>
          <DocumentNavigationLink
            href="/admin/github/install?new=1"
            className={buttonVariants({ variant: "outline" })}
          >
            <Plus data-icon="inline-start" />
            Use another account
          </DocumentNavigationLink>
          <a
            href={installation.manageUrl}
            target="_blank"
            rel="noreferrer"
            className={buttonVariants({ variant: "outline" })}
          >
            Manage access
            <ExternalLink data-icon="inline-end" />
          </a>
        </>
      }
    >
      {error && selectionErrors[error] ? (
        <ToastFeedback
          id={`repository-selection-error:${error}`}
          title="Couldn’t connect repository"
          description={selectionErrors[error]}
          variant="error"
          duration={7000}
          clearQueryParams={["error"]}
        />
      ) : null}

      {repositories.length > 0 ? (
        <ul className="divide-y divide-border">
          {repositories.map((repository) => {
            const isConnected = connectedRepositoryIds.has(
              String(repository.id),
            );
            const connectAction = connectRepositoryAction.bind(
              null,
              installation.id,
              repository.id,
            );

            return (
              <li
                key={repository.id}
                className="flex flex-col gap-4 py-5 sm:flex-row sm:items-center"
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <span className="mt-0.5 shrink-0 text-muted-foreground">
                    {repository.isPrivate ? (
                      <LockKeyhole className="size-4" aria-hidden="true" />
                    ) : (
                      <GitFork className="size-4" aria-hidden="true" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <a
                      href={repository.htmlUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="block truncate text-sm font-semibold hover:underline"
                    >
                      {repository.fullName}
                    </a>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Default branch: {repository.defaultBranch}
                    </p>
                  </div>
                </div>

                {isConnected ? (
                  <span className="text-sm font-medium text-muted-foreground">
                    Connected
                  </span>
                ) : (
                  <form action={connectAction}>
                    <Button type="submit">Connect</Button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <section className="border-y border-dashed border-border bg-muted/20 px-6 py-12 text-center">
          <GitFork
            className="mx-auto size-6 text-muted-foreground"
            aria-hidden="true"
          />
          <h2 className="mt-4 text-base font-semibold">
            No repositories available
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">
            Give this installation access to at least one repository, then
            return here.
          </p>
          <a
            href={installation.manageUrl}
            target="_blank"
            rel="noreferrer"
            className={cn(
              buttonVariants({ variant: "outline" }),
              "mt-5",
            )}
          >
            Manage GitHub access
            <ExternalLink data-icon="inline-end" />
          </a>
        </section>
      )}
    </AdminShell>
  );
}
