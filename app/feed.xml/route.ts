import { getBranding } from "@/lib/branding";
import { publicConfig } from "@/lib/public-config";
import { getPublishedReleasesPage } from "@/lib/releases";

export const dynamic = "force-dynamic";

function escapeXml(value: string) {
  return value.replace(/[<>&'\"]/g, (character) => {
    const entities: Record<string, string> = {
      "<": "&lt;",
      ">": "&gt;",
      "&": "&amp;",
      "'": "&apos;",
      '"': "&quot;",
    };

    return entities[character];
  });
}

export async function GET() {
  const [{ releases }, branding] = await Promise.all([
    getPublishedReleasesPage(),
    getBranding(),
  ]);
  const items = releases
    .map((release) => {
      const link = new URL(release.href ?? "/", publicConfig.appUrl).toString();

      return `
    <item>
      <guid isPermaLink="false">${escapeXml(release.id)}</guid>
      <title>${escapeXml(`${release.version}: ${release.title}`)}</title>
      <description>${escapeXml(release.description)}</description>
      <link>${escapeXml(link)}</link>
      <pubDate>${new Date(release.publishedAt).toUTCString()}</pubDate>
    </item>`;
    })
    .join("");
  const rss = `<?xml version="1.0" encoding="UTF-8" ?>
<rss version="2.0">
  <channel>
    <title>${escapeXml(branding.changelogTitle)}</title>
    <description>${escapeXml(branding.changelogDescription)}</description>
    <link>${escapeXml(publicConfig.appUrl)}</link>
    <language>en-us</language>
    ${items}
  </channel>
</rss>`;

  return new Response(rss, {
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
    },
  });
}
