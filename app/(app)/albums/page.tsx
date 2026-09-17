"use client";

import { convertFileSrc } from "@tauri-apps/api/core";
import { motion } from "motion/react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { type Album, getAlbums } from "@/lib/db/queries";
import { useLoad } from "@/lib/load";
import { REVEAL, REVEAL_DURATION, REVEAL_EASE } from "@/lib/motion";
import { useWindowedRange } from "@/lib/windowing";

// @hiaaryan: Hoisted, so an unloaded grid is the same array every render.
const NONE: Album[] = [];

// @hiaaryan: Matches `grid-cols-5` below; drives the left-to-right stagger within a row.
const COLUMNS = 5;

// @hiaaryan: Rows held beyond each edge, so a tile is never built or dropped in view.
const OVERSCAN_ROWS = 2;

// @hiaaryan: Memoised: crossing a row re-renders the grid, but a tile's own props never change.
const AlbumTile = memo(function AlbumTile({
  album,
  index,
  onOpen,
}: {
  album: Album;
  // @hiaaryan: Absolute, not the slice offset, so it survives the window moving.
  index: number;
  onOpen: (id: number) => void;
}) {
  return (
    <button
      type="button"
      aria-label={album.name ?? "Unknown Album"}
      className="border-none bg-transparent p-0"
      onClick={() => onOpen(album.id)}
    >
      {/* @hiaaryan: Reveals on scroll, staggered by column so a row arrives left to right. */}
      <motion.div
        className="flex w-56 cursor-pointer flex-col"
        {...REVEAL}
        transition={{
          duration: REVEAL_DURATION,
          delay: (index % COLUMNS) * 0.09,
          ease: REVEAL_EASE,
        }}
      >
        {/* @hiaaryan: `shadow`, not `drop-shadow`: a filter here nests inside the reveal's blur
            and re-rasterises the whole cover every frame. Same geometry, no second surface. */}
        <div className="relative aspect-square size-56 rounded-3xl shadow-[0_4px_3px_rgb(0_0_0/0.07),0_2px_2px_rgb(0_0_0/0.06)]">
          <Image
            src={album.cover ? convertFileSrc(album.cover) : "/album.png"}
            alt={album.name ?? "Unknown Album"}
            fill
            sizes="224px"
            // @hiaaryan: The window is the laziness; loading here decodes ahead of the reveal.
            loading="eager"
            decoding="async"
            className="rounded-3xl"
            unoptimized
          />
        </div>

        <div className="-mt-6 flex w-full flex-col items-start justify-start overflow-hidden rounded-b-3xl border border-b-2 border-foreground/5 bg-foreground/10 px-5 pt-8 pb-3 text-left shadow-xl shadow-background/30">
          <div className="w-full mask-r-from-70%">
            <p className="text-xs text-nowrap">{album.name}</p>
          </div>
        </div>
      </motion.div>
    </button>
  );
});

export default function Home() {
  const router = useRouter();
  const albums = useLoad("albums", getAlbums) ?? NONE;
  // @hiaaryan: Measured rather than derived: a tile is a cover plus an overlapping plate.
  const [pitch, setPitch] = useState(0);

  const grid = useRef<HTMLDivElement>(null);

  // @hiaaryan: Stable, so a tile's props do not change when the window moves.
  const open = useCallback(
    (id: number) => router.push(`/albums/view?id=${id}`),
    [router],
  );

  useEffect(() => {
    const element = grid.current;
    const first = element?.firstElementChild;
    if (!element || !(first instanceof HTMLElement) || pitch) return;

    // @hiaaryan: One row is a tile plus the gap beneath it.
    const gap = Number.parseFloat(getComputedStyle(element).rowGap) || 0;
    setPitch(first.offsetHeight + gap);
  }, [albums.length, pitch]);

  const rows = Math.ceil(albums.length / COLUMNS);
  const range = useWindowedRange(grid, {
    pitch,
    rows,
    overscan: OVERSCAN_ROWS,
  });

  const artists = useMemo(
    () => new Set(albums.map((album) => album.artist)).size,
    [albums],
  );

  // @hiaaryan: Nothing is windowed until a tile has been measured.
  const windowed = pitch > 0 && range.span > 0;
  const from = windowed ? range.start * COLUMNS : 0;
  const shown = windowed
    ? albums.slice(from, from + range.span * COLUMNS)
    : albums;
  const below = windowed ? Math.max(0, rows - range.start - range.span) : 0;

  return (
    <div className="flex w-full flex-col gap-10">
      <PageHeader
        title="Albums"
        subtitle={`${albums.length} albums · ${artists} artists`}
      />

      {/* @hiaaryan: Padding, not spacer cells: padding adds no grid gaps of its own. */}
      <div
        ref={grid}
        className="grid w-full grid-cols-5 gap-10"
        style={{
          paddingTop: (windowed ? range.start : 0) * pitch,
          paddingBottom: below * pitch,
        }}
      >
        {shown.map((album, offset) => (
          <AlbumTile
            key={album.id}
            album={album}
            index={from + offset}
            onOpen={open}
          />
        ))}
      </div>
    </div>
  );
}
