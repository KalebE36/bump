import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getBranding } from "@/lib/branding";

export async function generateMetadata(): Promise<Metadata> {
  const branding = await getBranding();

  return {
    title: {
      default: "Admin",
      template: `%s | ${branding.appName} Admin`,
    },
    robots: {
      index: false,
      follow: false,
    },
  };
}

export default function AdminLayout({ children }: { children: ReactNode }) {
  return children;
}
