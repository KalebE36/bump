/* eslint-disable @next/next/no-img-element -- Administrators can configure arbitrary logo hosts. */

import { cn } from "@/lib/utils";
import { getBranding } from "@/lib/branding";

type BrandMarkProps = {
  className?: string;
};

export async function BrandMark({ className }: BrandMarkProps) {
  const branding = await getBranding();

  if (branding.companyLogoUrl) {
    return (
      <span
        className={cn(
          "grid size-7 shrink-0 place-items-center overflow-hidden rounded-md bg-white",
          className,
        )}
      >
        <img
          src={branding.companyLogoUrl}
          alt=""
          aria-hidden="true"
          className="size-full object-contain"
        />
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid size-7 shrink-0 place-items-center rounded-md bg-foreground text-xs text-background",
        className,
      )}
    >
      {branding.appName.charAt(0).toUpperCase()}
    </span>
  );
}
