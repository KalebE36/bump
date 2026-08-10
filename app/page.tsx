import { getBranding } from "@/lib/branding";
import { getPublishedReleasesPage } from "@/lib/releases";
import { InfiniteReleaseList } from "./_components/infinite-release-list";
import { PublicFooter } from "./_components/public-footer";
import { PublicHeader } from "./_components/public-header";

export const dynamic = "force-dynamic";

export default async function ChangelogPage() {
  const [initialPage, branding] = await Promise.all([
    getPublishedReleasesPage(),
    getBranding(),
  ]);

  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-12 sm:px-6 sm:py-16">
        <header className="border-b border-border pb-10">
          <h1 className="text-4xl font-semibold tracking-tight">
            {branding.changelogTitle}
          </h1>
          <p className="mt-3 text-muted-foreground">
            {branding.changelogDescription}
          </p>
        </header>

        <section aria-label="Published releases" className="pt-10 sm:pt-12">
          <InfiniteReleaseList initialPage={initialPage} />
        </section>
      </main>
      <PublicFooter />
    </div>
  );
}
