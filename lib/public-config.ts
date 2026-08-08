function valueOrDefault(value: string | undefined, fallback: string) {
  return value?.trim() || fallback;
}

function optionalValue(value: string | undefined) {
  return value?.trim() || undefined;
}

export const publicConfig = Object.freeze({
  appUrl: valueOrDefault(
    process.env.NEXT_PUBLIC_APP_URL,
    "http://localhost:3000",
  ),
  githubAppId: optionalValue(process.env.NEXT_PUBLIC_GITHUB_APP_ID),
  githubAppSlug: optionalValue(process.env.NEXT_PUBLIC_GITHUB_APP_SLUG),
  appName: valueOrDefault(process.env.NEXT_PUBLIC_APP_NAME, "Bump"),
  companyName: valueOrDefault(
    process.env.NEXT_PUBLIC_COMPANY_NAME,
    "Your Company",
  ),
  companyLogoUrl: optionalValue(
    process.env.NEXT_PUBLIC_COMPANY_LOGO_URL,
  ),
  changelogTitle: valueOrDefault(
    process.env.NEXT_PUBLIC_CHANGELOG_TITLE,
    "Changelog",
  ),
  changelogDescription: valueOrDefault(
    process.env.NEXT_PUBLIC_CHANGELOG_DESCRIPTION,
    "Latest product updates, improvements, and fixes.",
  ),
  companyWebsiteUrl: optionalValue(
    process.env.NEXT_PUBLIC_COMPANY_WEBSITE_URL,
  ),
  docsUrl: optionalValue(process.env.NEXT_PUBLIC_DOCS_URL),
  githubUrl: optionalValue(process.env.NEXT_PUBLIC_GITHUB_URL),
});
