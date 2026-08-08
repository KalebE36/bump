export const changelogCategories = [
  "added",
  "changed",
  "deprecated",
  "removed",
  "fixed",
  "security",
] as const;

export type ChangelogCategory = (typeof changelogCategories)[number];

export type ChangelogItem = {
  id: string;
  category: ChangelogCategory;
  title: string;
  description: string;
  isBreaking: boolean;
};

/**
 * Serializable public shape for a release returned by a future changelog API.
 */
export type ChangelogRelease = {
  id: string;
  version: string;
  title: string;
  description: string;
  publishedAt: string;
  items: ChangelogItem[];
};
