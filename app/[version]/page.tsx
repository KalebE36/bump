import type { Metadata } from "next";
import Link from "next/link";
import { mockReleases } from "@/lib/mock-release";
import { publicConfig } from "@/lib/public-config";
import { ChangelogRelease } from "../_components/changelog-release";
import { PublicFooter } from "../_components/public-footer";
import { PublicHeader } from "../_components/public-header";

type ReleasePageProps = {
  params: Promise<{ version: string }>;
};

export async function generateMetadata({
  params,
}: ReleasePageProps): Promise<Metadata> {
  const { version } = await params;
  const release = mockReleases.find((candidate) => candidate.version === version);

  return {
    title: release ? `${release.version}: ${release.title}` : version,
    description:
      release?.description ??
      `${version} release notes from ${publicConfig.companyName}.`,
  };
}

export default async function ReleasePage({
  params,
}: ReleasePageProps) {
  const { version } = await params;
  const release = mockReleases.find((candidate) => candidate.version === version);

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

        {release ? (
          <section
            aria-label={`${release.version} release notes`}
            className="mt-10 sm:mt-12"
          >
            <ChangelogRelease
              release={release}
              isLatest={release.id === mockReleases[0].id}
              showReadMore={false}
              titleAs="h1"
            />
          </section>
        ) : (
          <>
            <header className="mt-8 border-b border-border pb-10">
              <h1 className="text-4xl font-semibold tracking-tight">
                {version}
              </h1>
              <p className="mt-3 text-muted-foreground">
                Public release page.
              </p>
            </header>

            <section className="py-10">
              <p className="text-sm text-muted-foreground">
                Published release content will appear here.
              </p>
            </section>
          </>
        )}
      </main>
      <PublicFooter />
    </div>
  );
}
