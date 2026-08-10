import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ChangelogRelease } from "@/app/_components/changelog-release";
import { PublicFooter } from "@/app/_components/public-footer";
import { PublicHeader } from "@/app/_components/public-header";
import { getBranding } from "@/lib/branding";
import { getPublishedRelease } from "@/lib/releases";

export const dynamic = "force-dynamic";

type ReleasePageProps = {
  params: Promise<{ version: string }>;
};

const findRelease = cache((version: string) =>
  getPublishedRelease({ version }),
);

export async function generateMetadata({
  params,
}: ReleasePageProps): Promise<Metadata> {
  const { version } = await params;
  const release = await findRelease(version);

  return release
    ? {
        title: `${release.version}: ${release.title}`,
        description: release.description,
      }
    : { title: "Release not found" };
}

export default async function ReleasePage({ params }: ReleasePageProps) {
  const { version } = await params;
  const [release, branding] = await Promise.all([
    findRelease(version),
    getBranding(),
  ]);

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
          ← {branding.changelogTitle}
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
