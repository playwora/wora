"use client";

import { HugeiconsIcon } from "@hugeicons/react";

import { cn } from "@/lib/utils";

// @hiaaryan: One shape for every card message.
export function Notice({
  icon,
  children,
}: {
  icon: {
    name: React.ComponentProps<typeof HugeiconsIcon>["icon"];
    className?: string;
  };
  children: React.ReactNode;
}) {
  return (
    <div className="flex h-full w-full grow flex-col items-center justify-center gap-4">
      <HugeiconsIcon
        icon={icon.name}
        className={cn("min-h-4", icon.className)}
      />
      <p className="w-50 text-center text-xs font-medium text-pretty opacity-50">
        {children}
      </p>
    </div>
  );
}
