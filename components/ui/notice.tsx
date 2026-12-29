"use client";

import { HugeiconsIcon } from "@hugeicons/react";

import { cn } from "@/lib/utils";

import { Mark } from "./mark";

// @hiaaryan: Without an icon it shows the mark, which sways while `loading` and comes to rest
// after. `PAGE` lays one over a whole page, so it centres where home's mark does.
export const PAGE = "pointer-events-none absolute inset-0";

export function Notice({
  icon,
  loading,
  className,
  children,
}: {
  className?: string;
  icon?: {
    name: React.ComponentProps<typeof HugeiconsIcon>["icon"];
    className?: string;
  };
  loading?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex h-full w-full grow flex-col items-center justify-center gap-4",
        className,
      )}
    >
      {icon ? (
        <HugeiconsIcon
          icon={icon.name}
          className={cn("min-h-4", icon.className)}
        />
      ) : (
        <Mark loading={loading} className="w-8" />
      )}
      <p className="w-50 text-center text-xs font-medium text-pretty opacity-50">
        {children}
      </p>
    </div>
  );
}
