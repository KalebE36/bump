import type { LucideIcon } from "lucide-react";
import {
  ArrowUpRight,
  Bug,
  CircleMinus,
  CirclePlus,
  RefreshCw,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import {
  changelogCategories,
  type ChangelogCategory,
  type ChangelogRelease as ChangelogReleaseData,
} from "@/lib/changelog";

type CategoryDetails = {
  label: string;
  icon: LucideIcon;
  iconClassName: string;
};

const categoryDetails: Record<ChangelogCategory, CategoryDetails> = {
  added: {
    label: "Added",
    icon: CirclePlus,
    iconClassName:
      "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  },
  changed: {
    label: "Changed",
    icon: RefreshCw,
    iconClassName: "bg-blue-500/10 text-blue-700 dark:text-blue-400",
  },
  deprecated: {
    label: "Deprecated",
    icon: TriangleAlert,
    iconClassName: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
  },
  removed: {
    label: "Removed",
    icon: CircleMinus,
    iconClassName: "bg-rose-500/10 text-rose-700 dark:text-rose-400",
  },
  fixed: {
    label: "Fixed",
    icon: Bug,
    iconClassName:
      "bg-violet-500/10 text-violet-700 dark:text-violet-400",
  },
  security: {
    label: "Security",
    icon: ShieldCheck,
    iconClassName:
      "bg-orange-500/10 text-orange-700 dark:text-orange-400",
  },
};

const publishedDateFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

type ChangelogReleaseProps = {
  release: ChangelogReleaseData;
  isLatest?: boolean;
  showReadMore?: boolean;
  titleAs?: "h1" | "h2";
};

export function ChangelogRelease({
  release,
  isLatest = false,
  showReadMore = true,
  titleAs: Title = "h2",
}: ChangelogReleaseProps) {
  const sections = changelogCategories
    .map((category) => ({
      category,
      items: release.items.filter((item) => item.category === category),
    }))
    .filter((section) => section.items.length > 0);

  return (
    <article className="grid gap-8 pb-20 sm:pb-24 lg:grid-cols-[11rem_minmax(0,1fr)] lg:gap-12">
      <div className="sticky top-14 z-[5] -mx-4 flex self-start items-center gap-3 border-b border-border/70 bg-background/95 px-4 py-3 backdrop-blur-sm supports-[backdrop-filter]:bg-background/80 sm:-mx-6 sm:px-6 lg:top-20 lg:mx-0 lg:block lg:border-0 lg:bg-transparent lg:px-0 lg:py-1 lg:backdrop-blur-none">
        <time
          dateTime={release.releaseDate}
          className="block text-sm text-muted-foreground"
        >
          {publishedDateFormatter.format(
            new Date(`${release.releaseDate}T00:00:00.000Z`),
          )}
        </time>
        <div className="flex items-center gap-2 lg:mt-2">
          <p className="font-mono text-sm font-medium text-foreground">
            {release.version}
          </p>
          {isLatest ? <Badge variant="secondary">Latest</Badge> : null}
        </div>
      </div>

      <div>
        <header>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6">
            <Title className="max-w-2xl break-words text-2xl font-semibold tracking-tight sm:text-3xl">
              {release.title}
            </Title>
            {showReadMore ? (
              <Link
                href={release.href ?? `/${encodeURIComponent(release.version)}`}
                aria-label={`Read more about ${release.version}: ${release.title}`}
                className="group inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                Read more
                <ArrowUpRight
                  className="size-3.5 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </Link>
            ) : null}
          </div>
          <p className="mt-3 max-w-3xl text-base leading-7 text-muted-foreground">
            {release.description}
          </p>
        </header>

        <div className="mt-9 divide-y divide-border border-y border-border">
          {sections.map(({ category, items }) => {
            const details = categoryDetails[category];
            const Icon = details.icon;

            return (
              <section
                key={category}
                aria-labelledby={`${release.id}-${category}`}
                className="grid gap-5 py-7 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-8"
              >
                <div>
                  <h3
                    id={`${release.id}-${category}`}
                    className="flex items-center gap-2.5 text-sm font-semibold"
                  >
                    <span
                      className={`flex size-7 items-center justify-center rounded-md ${details.iconClassName}`}
                    >
                      <Icon className="size-3.5" aria-hidden="true" />
                    </span>
                    {details.label}
                  </h3>
                </div>

                <ul className="space-y-6">
                  {items.map((item) => (
                    <li key={item.id}>
                      <div className="flex flex-wrap items-center gap-2">
                        {item.title ? (
                          <h4 className="text-sm font-semibold leading-6">
                            {item.title}
                          </h4>
                        ) : null}
                        {item.isBreaking ? (
                          <Badge variant="destructive">Breaking</Badge>
                        ) : null}
                      </div>
                      <p
                        className={`${item.title ? "mt-1 " : ""}text-sm leading-6 text-muted-foreground`}
                      >
                        {item.description}
                      </p>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      </div>
    </article>
  );
}
