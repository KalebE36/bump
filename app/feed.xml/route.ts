import { publicConfig } from "@/lib/public-config";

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

const rss = `<?xml version="1.0" encoding="UTF-8" ?>
<rss version="2.0">
  <channel>
    <title>${escapeXml(publicConfig.changelogTitle)}</title>
    <description>${escapeXml(publicConfig.changelogDescription)}</description>
    <link>${escapeXml(publicConfig.appUrl)}</link>
    <language>en-us</language>
  </channel>
</rss>`;

export function GET() {
  return new Response(rss, {
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
    },
  });
}
