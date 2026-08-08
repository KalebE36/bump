/* eslint-disable @next/next/no-img-element -- Logo hosts are configured at deployment time. */

import { cn } from "@/lib/utils";
import { publicConfig } from "@/lib/public-config";

type BrandMarkProps = {
  className?: string;
};

export function BrandMark({ className }: BrandMarkProps) {
  if (publicConfig.companyLogoUrl) {
    return (
      <span
        className={cn(
          "grid size-7 shrink-0 place-items-center overflow-hidden rounded-md bg-white",
          className,
        )}
      >
        <img
          src={publicConfig.companyLogoUrl}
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
      {publicConfig.appName.charAt(0).toUpperCase()}
    </span>
  );
}
