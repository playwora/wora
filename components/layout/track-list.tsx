"use client";

import { memo, useCallback, useRef } from "react";

import { TrackMenu } from "@/components/layout/track-menu";
import { ROW_HEIGHT, TrackRow } from "@/components/layout/track-row";
import type { LibrarySong } from "@/lib/db/queries";
import { playFrom } from "@/lib/playback";
import { useWindowedRange } from "@/lib/windowing";

// @hiaaryan: Rows kept mounted beyond each edge, so one is never built or dropped in view.
const OVERSCAN = 8;

// @hiaaryan: A list of any length: only the rows near the window are mounted, and each
// reveals as it scrolls in. Memoised, so a page re-rendering around it leaves it be.
export const TrackList = memo(function TrackList({
  songs,
}: {
  songs: (LibrarySong & { note?: string })[];
}) {
  const list = useRef<HTMLDivElement>(null);

  const { start, span } = useWindowedRange(list, {
    pitch: ROW_HEIGHT,
    rows: songs.length,
    overscan: OVERSCAN,
  });

  // @hiaaryan: Stable, so a row's props do not change when the window moves.
  const play = useCallback(
    (index: number) => void playFrom(songs, index),
    [songs],
  );

  const below = Math.max(0, songs.length - start - span);

  return (
    <TrackMenu tracks={songs} ref={list}>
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
          note={song.note}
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
    </TrackMenu>
  );
});
