"use client";

import { AddToListIcon, PlayIcon } from "@hugeicons-pro/core-solid-rounded";
import { HugeiconsIcon } from "@hugeicons/react";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback } from "react";

import { Hero } from "@/components/layout/hero";
import { CHIP } from "@/components/layout/page-header";
import { TrackMenu } from "@/components/layout/track-menu";
import { TrackRow } from "@/components/layout/track-row";
import { getAlbum, getAlbumSongs, type Song } from "@/lib/db/queries";
import { useLoad } from "@/lib/load";
import { enqueue, playFrom } from "@/lib/playback";

// @hiaaryan: Hoisted, so an unloaded album is the same array every render.
const NONE: Song[] = [];

function AlbumDetail() {
  // @hiaaryan: `Number(null)` is 0, which would quietly query album zero.
  const raw = useSearchParams().get("id");
  const id = raw === null ? Number.NaN : Number(raw);

  // @hiaaryan: Both halves in one pass, so the page never renders a title without its tracks.
  const loaded = useLoad(id, async () =>
    Number.isInteger(id)
      ? await Promise.all([getAlbum(id), getAlbumSongs(id)])
      : undefined,
  );

  const album = loaded?.[0];
  const songs = loaded?.[1] ?? NONE;

  // @hiaaryan: Stable, so a row's props do not change when the page re-renders.
  const play = useCallback(
    (index: number) => void playFrom(songs, index),
    [songs],
  );

  // @hiaaryan: Uniform per album: none of the library mixes formats within one.
  const format = songs[0]?.path?.split(".").pop()?.toUpperCase();

  return (
    <div className="flex w-full flex-col gap-10">
      <Hero
        kind="Album"
        title={album?.name ?? "Unknown Album"}
        subtitle={album?.artist ?? "Unknown Artist"}
        facts={[format, album?.year]}
        songs={songs}
        covers={album?.cover ? [album.cover] : []}
      >
        <button
          type="button"
          disabled={songs.length === 0}
          onClick={() => void playFrom(songs, 0)}
          className={CHIP}
        >
          <HugeiconsIcon icon={PlayIcon} size={14} />
          Play
        </button>
        {/* @hiaaryan: Goes in as an album, which the queue card then shows it as. */}
        <button
          type="button"
          disabled={songs.length === 0}
          onClick={() => void enqueue(songs, album?.name ?? "Unknown Album")}
          className={CHIP}
        >
          <HugeiconsIcon icon={AddToListIcon} size={14} />
          Add to queue
        </button>
      </Hero>

      <TrackMenu tracks={songs}>
        {songs.map((song, index) => (
          <TrackRow
            key={song.id}
            name={song.name}
            artist={song.artist}
            duration={song.duration}
            number={song.track}
            index={index}
            onSelect={play}
          />
        ))}
      </TrackMenu>
    </div>
  );
}

export default function AlbumPage() {
  return (
    <Suspense fallback={null}>
      <AlbumDetail />
    </Suspense>
  );
}
