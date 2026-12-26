"use client";

import { cn } from "@/lib/utils";

import { PILL } from "./pill";

export function Panel({
  open,
  children,
}: {
  open: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        // @hiaaryan: Pinned to the dock's right edge (72.5%): a percentage width left a gap that
        // scaled.
        "absolute right-10 bottom-10 left-[calc(72.5%+--spacing(2))] z-999",
        open ? "block" : "hidden",
      )}
    >
      {/* @hiaaryan: No offset, so it falls on all sides. Lit: on `#000` a black shadow shows only
          over artwork. */}
      <div className={cn(PILL, "shadow-[0_0_50px] shadow-foreground/10")}>
        <div className="h-[calc(100vh-110px)] w-full mask-y-from-80%">
          {children}
        </div>
      </div>
    </div>
  );
}
