import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChangelogRelease } from "@/app/_components/changelog-release";
import { PublicFooter } from "@/app/_components/public-footer";
import { PublicHeader } from "@/app/_components/public-header";
import { publicConfig } from "@/lib/public-config";
import { getPublishedRelease } from "@/lib/releases";

export const dynamic = "force-dynamic";

type RepositoryReleasePageProps = {
  params: Promise<{ owner: string; repository: string; version: string }>;
};

async function findRelease(params: RepositoryReleasePageProps["params"]) {
  const { owner, repository, version } = await params;

  return getPublishedRelease({ owner, repository, version });
}

export async function generateMetadata({
  params,
}: RepositoryReleasePageProps): Promise<Metadata> {
  const release = await findRelease(params);

  return release
    ? {
        title: `${release.version}: ${release.title}`,
        description: release.description,
      }
    : { title: "Release not found" };
}

export default async function RepositoryReleasePage({
  params,
}: RepositoryReleasePageProps) {
  const release = await findRelease(params);

  if (!release) {
    notFound();
  }

  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-12 sm:px-6 sm:py-16">
        <Link
          href="/"
          className="text-sm text-muted-foreground hover:text-foreground"
        >
          ← {publicConfig.changelogTitle}
        </Link>
        <section
          aria-label={`${release.version} release notes`}
          className="mt-10 sm:mt-12"
        >
          <ChangelogRelease
            release={release}
            showReadMore={false}
            titleAs="h1"
          />
        </section>
      </main>
      <PublicFooter />
    </div>
  );
}
