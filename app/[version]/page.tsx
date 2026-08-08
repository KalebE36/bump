import type { Metadata } from "next";
import Link from "next/link";
import { publicConfig } from "@/lib/public-config";
import { PublicFooter } from "../_components/public-footer";
import { PublicHeader } from "../_components/public-header";

type ReleasePageProps = {
  params: Promise<{ version: string }>;
};

export async function generateMetadata({
  params,
}: ReleasePageProps): Promise<Metadata> {
  const { version } = await params;

  return {
    title: version,
    description: `${version} release notes from ${publicConfig.companyName}.`,
  };
}

export default async function ReleasePage({
  params,
}: ReleasePageProps) {
  const { version } = await params;

  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-12 sm:px-6 sm:py-16">
        <Link href="/" className="text-sm text-muted-foreground hover:text-foreground">
          ← {publicConfig.changelogTitle}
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
      <PublicFooter />
    </div>
  );
}
