import { publicConfig } from "@/lib/public-config";
import { mockReleases } from "@/lib/mock-release";
import { ChangelogRelease } from "./_components/changelog-release";
import { PublicFooter } from "./_components/public-footer";
import { PublicHeader } from "./_components/public-header";

export default function ChangelogPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-12 sm:px-6 sm:py-16">
        <header className="border-b border-border pb-10">
          <h1 className="text-4xl font-semibold tracking-tight">
            {publicConfig.changelogTitle}
          </h1>
          <p className="mt-3 text-muted-foreground">
            {publicConfig.changelogDescription}
          </p>
        </header>

        <section aria-label="Published releases" className="pt-10 sm:pt-12">
          {mockReleases.map((release, index) => (
            <ChangelogRelease
              key={release.id}
              release={release}
              isLatest={index === 0}
            />
          ))}
        </section>
      </main>
      <PublicFooter />
    </div>
  );
}
