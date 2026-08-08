import { PublicHeader } from "./_components/public-header";

export default function ChangelogPage() {
  return (
    <div className="min-h-screen">
      <PublicHeader />
      <main className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
        <header className="border-b border-border pb-10">
          <h1 className="text-4xl font-semibold tracking-tight">Changelog</h1>
          <p className="mt-3 text-muted-foreground">
            The public feed of published releases.
          </p>
        </header>

        <section className="py-10">
          <p className="text-sm text-muted-foreground">
            Published releases will appear here.
          </p>
        </section>
      </main>
    </div>
  );
}
