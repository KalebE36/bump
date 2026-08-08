import { publicConfig } from "@/lib/public-config";

const links = [
  { href: publicConfig.companyWebsiteUrl, label: "Company" },
  { href: publicConfig.docsUrl, label: "Docs" },
  { href: publicConfig.githubUrl, label: "GitHub" },
].filter((link): link is { href: string; label: string } => Boolean(link.href));

export function PublicFooter() {
  return (
    <footer className="border-t border-border">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-8 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p>
          &copy; {new Date().getFullYear()} {publicConfig.companyName}. Powered by{" "}
          {publicConfig.appName}.
        </p>
        {links.length > 0 ? (
          <nav className="flex items-center gap-5" aria-label="Footer navigation">
            {links.map((link) => (
              <a
                key={link.label}
                href={link.href}
                className="transition-colors hover:text-foreground"
                target="_blank"
                rel="noreferrer"
              >
                {link.label}
              </a>
            ))}
          </nav>
        ) : null}
      </div>
    </footer>
  );
}
