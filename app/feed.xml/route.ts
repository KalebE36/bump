const rss = `<?xml version="1.0" encoding="UTF-8" ?>
<rss version="2.0">
  <channel>
    <title>Product changelog</title>
    <description>Published product releases and notable changes.</description>
    <link>http://localhost:3000</link>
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
