import Link from "next/link";
import { publicConfig } from "@/lib/public-config";
import { BrandMark } from "../../_components/brand-mark";
import { ThemeToggle } from "../../_components/theme-toggle";

export default function LoginPage() {
  return (
    <main className="grid min-h-screen place-items-center px-4 py-12">
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>
      <section className="w-full max-w-md">
        <Link href="/" className="flex items-center gap-2 text-sm font-semibold">
          <BrandMark />
          {publicConfig.appName}
        </Link>
        <div className="mt-8 border-t border-border pt-8">
          <h1 className="text-3xl font-semibold tracking-tight">Admin login</h1>
          <p className="mt-3 text-muted-foreground">
            The single-password login will appear here.
          </p>
        </div>
      </section>
    </main>
  );
}
