import Link from "next/link";
import { PublicHeader } from "../_components/public-header";

export default async function ReleasePage({
  params,
}: {
  params: Promise<{ version: string }>;
}) {
  const { version } = await params;

  return (
    <div className="min-h-screen">
      <PublicHeader />
      <main className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
        <Link href="/" className="text-sm text-muted-foreground hover:text-foreground">
          ← Changelog
        </Link>

        <header className="mt-8 border-b border-border pb-10">
          <h1 className="text-4xl font-semibold tracking-tight">{version}</h1>
          <p className="mt-3 text-muted-foreground">Public release page.</p>
        </header>

        <section className="py-10">
          <p className="text-sm text-muted-foreground">
            Published release content will appear here.
          </p>
        </section>
      </main>
    </div>
  );
}
