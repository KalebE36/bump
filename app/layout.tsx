import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import type { ReactNode } from "react";
import { ThemeProvider } from "@/components/theme-provider";
import { publicConfig } from "@/lib/public-config";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL(publicConfig.appUrl),
  applicationName: publicConfig.appName,
  title: {
    default: `${publicConfig.changelogTitle} | ${publicConfig.appName}`,
    template: `%s | ${publicConfig.appName}`,
  },
  description: publicConfig.changelogDescription,
  openGraph: {
    type: "website",
    url: publicConfig.appUrl,
    siteName: publicConfig.appName,
    title: publicConfig.changelogTitle,
    description: publicConfig.changelogDescription,
    images: publicConfig.companyLogoUrl
      ? [{ url: publicConfig.companyLogoUrl }]
      : undefined,
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-background text-foreground">
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
