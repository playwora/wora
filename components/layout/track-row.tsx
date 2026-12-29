"use client";

import { motion } from "motion/react";
import { memo } from "react";

import { Cover } from "@/components/ui/cover";
import { REVEAL_ON_MOUNT, revealTiming } from "@/lib/motion";
import { cn, convertTime } from "@/lib/utils";

// @hiaaryan: Past this the stagger stops growing, or a long list crawls in.
const MAX_STAGGER = 12;

// @hiaaryan: Pinned so a windowed list can turn a scroll offset into a row index and size its spacers.
export const ROW_HEIGHT = 72;

// @hiaaryan: Memoised: a windowed list re-renders on every scroll step.
export const TrackRow = memo(function TrackRow({
  name,
  artist,
  duration,
  index,
  onSelect,
  cover,
  number,
  note,
  onScroll = false,
}: {
  name: string | null;
  artist: string | null;
  duration: number | null;
  // @hiaaryan: Absolute, not the slice offset, so it survives the window moving.
  index: number;
  onSelect: (index: number) => void;
  cover?: string | null;
  number?: number | null;
  // @hiaaryan: Said in place of the length, where a list is about something else.
  note?: string;
  // @hiaaryan: An album fits on screen and reveals on mount; a library's rows scroll by, and
  // are simply there.
  onScroll?: boolean;
}) {
  const withCover = cover !== undefined;

  const row = {
    type: "button",
    onClick: () => onSelect(index),
    // @hiaaryan: How the list's menu tells which row it was opened on.
    "data-index": index,
    className: cn(
      "flex w-full cursor-pointer items-center gap-4 rounded-2xl p-4 text-left hover:bg-foreground/5 data-menu:bg-foreground/5",
      // @hiaaryan: `shrink-0` so a flex parent cannot squash it out of step with the spacers.
      onScroll && "h-18 shrink-0",
    ),
  } as const;

  const inside = (
    <>
      {withCover ? (
        <Cover src={cover} className="size-10 rounded-lg" />
      ) : (
        <p className="w-6 shrink-0 font-mono text-xs text-foreground/30">
          {number || index + 1}
        </p>
      )}

      <div className="w-full overflow-hidden mask-r-from-70%">
        <p className="text-xs text-nowrap">{name}</p>
        <p className="mt-1 text-xs text-nowrap opacity-50">{artist}</p>
      </div>

      <p className="shrink-0 font-mono text-xs text-foreground/50">
        {note ?? convertTime(duration)}
      </p>
    </>
  );

  // @hiaaryan: A plain button where rows scroll by: motion sets up each one it mounts, and
  // a windowed list mounts them at every step.
  return onScroll ? (
    <button {...row}>{inside}</button>
  ) : (
    <motion.button
      {...row}
      {...REVEAL_ON_MOUNT}
      transition={revealTiming(Math.min(index, MAX_STAGGER) * 0.04)}
    >
      {inside}
    </motion.button>
  );
});
