"use client";

import { convertFileSrc } from "@tauri-apps/api/core";
import { motion } from "motion/react";
import Image from "next/image";

import {
  REVEAL,
  REVEAL_DURATION,
  REVEAL_EASE,
  REVEAL_ON_MOUNT,
} from "@/lib/motion";
import { cn, convertTime } from "@/lib/utils";

// @hiaaryan: Past this the stagger stops growing, or a long list crawls in.
const MAX_STAGGER = 12;

// @hiaaryan: Pinned so a windowed list can turn a scroll offset into a row index and size its spacers.
export const ROW_HEIGHT = 72;

// @hiaaryan: A track row. Inside an album the track number leads; across albums pass a `cover` instead.
export function TrackRow({
  name,
  artist,
  duration,
  index,
  onSelect,
  cover,
  number,
  onScroll = false,
}: {
  name: string | null;
  artist: string | null;
  duration: number | null;
  index: number;
  onSelect: () => void;
  cover?: string | null;
  number?: number | null;
  // @hiaaryan: An album fits on screen and reveals on mount; a library reveals each row as it scrolls in.
  onScroll?: boolean;
}) {
  const withCover = cover !== undefined;

  return (
    <motion.button
      type="button"
      {...(onScroll ? REVEAL : REVEAL_ON_MOUNT)}
      transition={{
        duration: REVEAL_DURATION,
        delay: onScroll ? 0 : Math.min(index, MAX_STAGGER) * 0.04,
        ease: REVEAL_EASE,
      }}
      onClick={onSelect}
      className={cn(
        "group flex w-full cursor-pointer items-center gap-4 rounded-2xl border-none bg-transparent p-4 text-left hover:bg-foreground/5",
        // @hiaaryan: `shrink-0` so a flex parent cannot squash it out of step with the spacers.
        onScroll && "h-18 shrink-0",
      )}
    >
      {withCover ? (
        <div className="relative aspect-square size-10 shrink-0">
          <Image
            src={cover ? convertFileSrc(cover) : "/album.png"}
            alt=""
            fill
            sizes="40px"
            loading="lazy"
            decoding="async"
            className="rounded-lg object-cover"
            unoptimized
          />
        </div>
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
        {convertTime(duration)}
      </p>
    </motion.button>
  );
}
