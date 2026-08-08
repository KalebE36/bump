import type { Metadata } from "next";
import type { ReactNode } from "react";
import { publicConfig } from "@/lib/public-config";

export const metadata: Metadata = {
  title: {
    default: "Admin",
    template: `%s | ${publicConfig.appName} Admin`,
  },
  robots: {
    index: false,
    follow: false,
  },
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  return children;
}
