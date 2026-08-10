import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import type { ReactNode } from "react";
import { ThemeProvider } from "@/components/theme-provider";
import { Toaster } from "@/components/ui/sonner";
import { getBranding } from "@/lib/branding";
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

export async function generateMetadata(): Promise<Metadata> {
  const branding = await getBranding();

  return {
    metadataBase: new URL(publicConfig.appUrl),
    applicationName: branding.appName,
    title: {
      default: `${branding.changelogTitle} | ${branding.appName}`,
      template: `%s | ${branding.appName}`,
    },
    description: branding.changelogDescription,
    openGraph: {
      type: "website",
      url: publicConfig.appUrl,
      siteName: branding.appName,
      title: branding.changelogTitle,
      description: branding.changelogDescription,
      images: branding.companyLogoUrl
        ? [{ url: branding.companyLogoUrl }]
        : undefined,
    },
  };
}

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
          <Toaster richColors closeButton position="bottom-right" />
        </ThemeProvider>
      </body>
    </html>
  );
}
