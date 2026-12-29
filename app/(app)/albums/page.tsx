"use client";

import { ContextMenu } from "@base-ui/react/context-menu";
import { motion } from "motion/react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { Glide, MENU, MENU_ITEM } from "@/components/layout/player/pill";
import { Notice, PAGE } from "@/components/ui/notice";
import { type Album, getAlbums, getAlbumSongs } from "@/lib/db/queries";
import { useLoad } from "@/lib/load";
import { arrive } from "@/lib/motion";
import { enqueue } from "@/lib/playback";
import { artSrc } from "@/lib/utils";
import { useWindowedRange } from "@/lib/windowing";

// @hiaaryan: Hoisted, so an unloaded grid is the same array every render.
const NONE: Album[] = [];

// @hiaaryan: Matches `grid-cols-5` below.
const COLUMNS = 5;

// @hiaaryan: Rows held beyond each edge, so a tile is never built or dropped in view.
const OVERSCAN_ROWS = 2;

// @hiaaryan: Memoised: crossing a row re-renders the grid, but a tile's own props never change.
const AlbumTile = memo(function AlbumTile({
  album,
  onOpen,
}: {
  album: Album;
  onOpen: (id: number) => void;
}) {
  return (
    <button
      type="button"
      aria-label={album.name ?? "Unknown Album"}
      // @hiaaryan: How the grid's menu tells which album it was opened on.
      data-album={album.id}
      onClick={() => onOpen(album.id)}
    >
      <div className="flex w-56 cursor-pointer flex-col">
        {/* @hiaaryan: `shadow`, not `drop-shadow`: the same look without a filter's surface. */}
        <div className="relative size-56 rounded-3xl shadow-[0_4px_3px_rgb(0_0_0/0.07),0_2px_2px_rgb(0_0_0/0.06)]">
          <Image
            src={artSrc(album.cover)}
            alt={album.name ?? "Unknown Album"}
            fill
            // @hiaaryan: The window is the laziness, so a cover in it is read at once.
            loading="eager"
            className="rounded-3xl"
          />
        </div>

        <div className="-mt-6 flex w-full flex-col overflow-hidden rounded-b-3xl border border-b-2 border-foreground/5 bg-foreground/10 px-5 pt-8 pb-3 text-left shadow-xl shadow-background/30">
          <div className="w-full mask-r-from-70%">
            <p className="text-xs text-nowrap">{album.name}</p>
          </div>
        </div>
      </div>
    </button>
  );
});

export default function Home() {
  const router = useRouter();
  const loaded = useLoad("albums", getAlbums);
  const albums = loaded ?? NONE;
  // @hiaaryan: Measured rather than derived: a tile is a cover plus an overlapping plate.
  const [pitch, setPitch] = useState(0);

  const grid = useRef<HTMLDivElement>(null);
  // @hiaaryan: The album the grid's one menu was opened on.
  const [picked, setPicked] = useState<Album>();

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
    <div className="relative flex min-h-full w-full flex-col gap-10">
      <PageHeader
        title="Albums"
        subtitle={`${albums.length} albums · ${artists} artists`}
      />

      <ContextMenu.Root>
        <ContextMenu.Trigger
          onContextMenu={(event) => {
            const tile = (event.target as Element).closest<HTMLElement>(
              "[data-album]",
            );
            // @hiaaryan: Off a tile there is nothing to act on, so the menu stays shut.
            if (!tile) return event.preventBaseUIHandler();
            setPicked(
              albums.find(({ id }) => id === Number(tile.dataset.album)),
            );
          }}
          render={
            // @hiaaryan: Padding, not spacer cells: padding adds no grid gaps of its own.
            <motion.div
              ref={grid}
              {...arrive(loaded !== undefined)}
              className="grid w-full grid-cols-5 gap-10"
              style={{
                paddingTop: (windowed ? range.start : 0) * pitch,
                paddingBottom: below * pitch,
              }}
            >
              {shown.map((album) => (
                <AlbumTile key={album.id} album={album} onOpen={open} />
              ))}
            </motion.div>
          }
        />

        <ContextMenu.Portal>
          <ContextMenu.Positioner className="z-9999">
            {picked ? (
              <ContextMenu.Popup className={MENU}>
                <Glide />
                <ContextMenu.Item
                  className={MENU_ITEM}
                  onClick={async () =>
                    void enqueue(
                      await getAlbumSongs(picked.id),
                      picked.name ?? "Unknown Album",
                    )
                  }
                >
                  Add to queue
                </ContextMenu.Item>
              </ContextMenu.Popup>
            ) : null}
          </ContextMenu.Positioner>
        </ContextMenu.Portal>
      </ContextMenu.Root>

      {/* @hiaaryan: Only once read: before that, none is not yet known to be none. */}
      {loaded?.length === 0 ? (
        <Notice className={PAGE}>
          No albums yet. Add music to your library folder.
        </Notice>
      ) : null}
    </div>
  );
}
