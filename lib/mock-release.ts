import type { ChangelogRelease } from "@/lib/changelog";

const latestMockRelease = {
  id: "release_01k23f9f6r2w8a4m7y1t5p3q9n",
  version: "v1.6.0",
  title: "A clearer path from pull request to release",
  description:
    "This release makes it faster to turn shipped work into release notes, with a calmer review flow and more context at every step.",
  publishedAt: "2026-08-08T16:00:00.000Z",
  items: [
    {
      id: "item_01",
      category: "added",
      title: "Automatic pull request summaries",
      description:
        "Bump can now turn merged pull requests into concise, customer-ready notes while preserving links back to the original work.",
      isBreaking: false,
    },
    {
      id: "item_02",
      category: "added",
      title: "Release previews",
      description:
        "Preview the public release page before publishing, including its final spacing, grouping, and metadata.",
      isBreaking: false,
    },
    {
      id: "item_03",
      category: "changed",
      title: "A more focused review flow",
      description:
        "Generated notes are now grouped by change type so editors can scan, reorder, and refine a release more quickly.",
      isBreaking: false,
    },
    {
      id: "item_04",
      category: "deprecated",
      title: "Legacy repository webhooks",
      description:
        "The original webhook format remains supported for now, but new repositories should use GitHub App events.",
      isBreaking: false,
    },
    {
      id: "item_05",
      category: "removed",
      title: "Unverified commit authors",
      description:
        "Author details without a matching provider identity are no longer shown on public release pages.",
      isBreaking: true,
    },
    {
      id: "item_06",
      category: "fixed",
      title: "Duplicate changes in generated drafts",
      description:
        "Related commits and pull requests are now collapsed into a single release item instead of appearing twice.",
      isBreaking: false,
    },
    {
      id: "item_07",
      category: "fixed",
      title: "Release dates near midnight",
      description:
        "Published dates now stay consistent across time zones on release pages and RSS feeds.",
      isBreaking: false,
    },
    {
      id: "item_08",
      category: "security",
      title: "Stronger installation token handling",
      description:
        "Short-lived GitHub credentials are now isolated to the release generation request that created them.",
      isBreaking: false,
    },
  ],
} satisfies ChangelogRelease;

export const mockReleases = [
  latestMockRelease,
  {
    id: "release_01jzp6w4c8n2h7k5m3q9t1v6bx",
    version: "v1.5.0",
    title: "Release notes that stay in sync",
    description:
      "Bump now keeps draft notes connected to the work behind them, making it easier to publish an accurate update without chasing changes across tools.",
    publishedAt: "2026-07-18T16:00:00.000Z",
    items: [
      {
        id: "item_09",
        category: "added",
        title: "Live draft updates",
        description:
          "Open release drafts now pick up newly merged pull requests automatically, with a clear activity marker for every incoming change.",
        isBreaking: false,
      },
      {
        id: "item_10",
        category: "added",
        title: "Source links for every note",
        description:
          "Editors can jump from a generated changelog item to its pull request, issue, or commit without leaving the draft.",
        isBreaking: false,
      },
      {
        id: "item_11",
        category: "changed",
        title: "Smarter change matching",
        description:
          "Bump now combines related commits and follow-up fixes before generating copy, producing cleaner notes with less repetition.",
        isBreaking: false,
      },
      {
        id: "item_12",
        category: "fixed",
        title: "Missing labels after repository sync",
        description:
          "Pull request labels remain available to release rules after reconnecting or resyncing a repository.",
        isBreaking: false,
      },
      {
        id: "item_13",
        category: "security",
        title: "Repository permission checks",
        description:
          "Every manual sync now verifies current installation access before reading repository metadata.",
        isBreaking: false,
      },
    ],
  },
  {
    id: "release_01jy2m8q4v7c1k6h9n3w5t0pax",
    version: "v1.4.0",
    title: "A better home for every release",
    description:
      "This update brings a refreshed public changelog, more flexible branding, and a dependable feed for readers who prefer to follow along elsewhere.",
    publishedAt: "2026-06-27T16:00:00.000Z",
    items: [
      {
        id: "item_14",
        category: "added",
        title: "Custom changelog branding",
        description:
          "Teams can now set their company name, public links, logo, and changelog introduction from one configuration.",
        isBreaking: false,
      },
      {
        id: "item_15",
        category: "added",
        title: "RSS release feed",
        description:
          "Readers can subscribe to published releases and receive new changelog entries in their feed reader.",
        isBreaking: false,
      },
      {
        id: "item_16",
        category: "changed",
        title: "More readable release pages",
        description:
          "Release content now uses a wider layout, clearer category groupings, and more consistent typography across screen sizes.",
        isBreaking: false,
      },
      {
        id: "item_17",
        category: "fixed",
        title: "Long version names on mobile",
        description:
          "Version labels and release titles now wrap cleanly without pushing page actions outside the viewport.",
        isBreaking: false,
      },
    ],
  },
] satisfies ChangelogRelease[];

export const mockRelease = latestMockRelease;
