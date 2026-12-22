"use client";

import { useCallback, useMemo, useRef } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { ROW_HEIGHT, TrackRow } from "@/components/layout/track-row";
import { getAllSongs, type LibrarySong } from "@/lib/db/queries";
import { useLoad } from "@/lib/load";
import { playFrom } from "@/lib/playback";
import { convertTime } from "@/lib/utils";
import { useWindowedRange } from "@/lib/windowing";

// @hiaaryan: Rows kept mounted beyond each edge, so one is never built or dropped in view.
const OVERSCAN = 8;

// @hiaaryan: Hoisted, so an unloaded list is the same array every render.
const NONE: LibrarySong[] = [];

export default function Songs() {
  const songs = useLoad("songs", getAllSongs) ?? NONE;
  const list = useRef<HTMLDivElement>(null);

  const { start, span } = useWindowedRange(list, {
    pitch: ROW_HEIGHT,
    rows: songs.length,
    overscan: OVERSCAN,
  });

  // @hiaaryan: Scrolling re-renders every frame, so the library is not summed each time.
  const total = useMemo(
    () => songs.reduce((sum, song) => sum + (song.duration ?? 0), 0),
    [songs],
  );

  // @hiaaryan: Stable, so a row's props do not change when the window moves.
  const play = useCallback(
    (index: number) => void playFrom(songs, index),
    [songs],
  );

  const below = Math.max(0, songs.length - start - span);

  return (
    <div className="flex w-full flex-col gap-10">
      <PageHeader
        title="Songs"
        subtitle={`${songs.length} songs · ${convertTime(total)}`}
      />

      <div ref={list} className="flex w-full flex-col">
        {/* @hiaaryan: Stands in for unmounted rows so the scrollbar matches the full list. */}
        <div
          aria-hidden
          className="shrink-0"
          style={{ height: start * ROW_HEIGHT }}
        />

        {songs.slice(start, start + span).map((song, offset) => (
          <TrackRow
            key={song.id}
            name={song.name}
            artist={song.artist}
            duration={song.duration}
            cover={song.cover}
            index={start + offset}
            onScroll
            onSelect={play}
          />
        ))}

        <div
          aria-hidden
          className="shrink-0"
          style={{ height: below * ROW_HEIGHT }}
        />
      </div>
    </div>
  );
}
