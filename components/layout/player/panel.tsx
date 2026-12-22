"use client";

import { Beam } from "@/components/ui/beam";
import { cn } from "@/lib/utils";

import { PILL } from "./pill";

// @hiaaryan: The side card. Lyrics and queue share its size, blur and edge fade.
export function Panel({
  open,
  children,
  beam,
}: {
  open: boolean;
  children: React.ReactNode;
  // @hiaaryan: Omitted means no beam at all; a boolean wraps the card and drives the animation.
  beam?: boolean;
}) {
  const card = (
    // @hiaaryan: No offset, so it falls on all four sides rather than pooling under the card.
    // Lit rather than dark: the page behind is already `#000`, so a black shadow has nothing to
    // darken and shows only where the card happens to overlap artwork. On the pill itself this
    // would land on every control in the player, not just this one.
    <div className={cn(PILL, "shadow-[0_0_50px] shadow-foreground/10")}>
      <div className="h-[calc(100vh-110px)] w-full mask-y-from-80%">
        {children}
      </div>
    </div>
  );

  return (
    <div
      className={cn(
        // @hiaaryan: Pinned to the dock's right edge, not given a width of its own. The dock
        // is 45% wide and centred, so it ends at 72.5%; a width in percent left a gap that
        // was a share of the window too. The gap is the dock's own, between its two rows.
        "absolute right-10 bottom-10 left-[calc(72.5%+--spacing(2))] z-999",
        open ? "block" : "hidden",
      )}
    >
      <Beam active={beam}>{card}</Beam>
    </div>
  );
}
