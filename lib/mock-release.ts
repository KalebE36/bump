import type { ChangelogRelease } from "@/lib/changelog";

export const mockRelease = {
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
