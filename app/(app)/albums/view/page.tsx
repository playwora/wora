"use client";

import {
  AddToListIcon,
  ArrowLeft01Icon,
  PlayIcon,
} from "@hugeicons-pro/core-solid-rounded";
import { HugeiconsIcon } from "@hugeicons/react";
import { motion } from "motion/react";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback } from "react";

import { CHIP } from "@/components/layout/page-header";
import { TrackMenu } from "@/components/layout/track-menu";
import { TrackRow } from "@/components/layout/track-row";
import { getAlbum, getAlbumSongs, type Song } from "@/lib/db/queries";
import { useLoad } from "@/lib/load";
import { REVEAL_ON_MOUNT, revealTiming } from "@/lib/motion";
import { enqueue, playFrom } from "@/lib/playback";
import { artSrc, cn, convertTime } from "@/lib/utils";

// @hiaaryan: Hoisted, so an unloaded album is the same array every render.
const NONE: Song[] = [];

function AlbumDetail() {
  const router = useRouter();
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

  const total = songs.reduce((sum, song) => sum + (song.duration ?? 0), 0);
  // @hiaaryan: Uniform per album: none of the library mixes formats within one.
  const format = songs[0]?.path?.split(".").pop()?.toUpperCase();

  return (
    <div className="flex w-full flex-col gap-10">
      {album?.cover ? (
        <div className="wora-dome pointer-events-none fixed inset-x-0 top-0 -z-10 aspect-3/1 overflow-hidden">
          <Image
            src={artSrc(album.cover)}
            alt=""
            aria-hidden
            fill
            className="scale-110 object-cover object-bottom blur-2xl"
          />
        </div>
      ) : null}
      <motion.button
        type="button"
        {...REVEAL_ON_MOUNT}
        transition={revealTiming()}
        onClick={() => router.back()}
        className={cn(CHIP, "-mb-2")}
      >
        <HugeiconsIcon icon={ArrowLeft01Icon} size={14} />
        Back
      </motion.button>

      <motion.div
        {...REVEAL_ON_MOUNT}
        transition={revealTiming(0.05)}
        className="flex items-end gap-8"
      >
        <div className="relative size-56 shrink-0">
          <Image
            src={artSrc(album?.cover)}
            alt={album?.name ?? "Unknown Album"}
            fill
            className="rounded-3xl"
          />
        </div>
        <div className="flex flex-col gap-2">
          {/* @hiaaryan: The name and artist below are the title and subtitle; this labels the page kind. */}
          <p className="font-mono text-xs opacity-30">Album</p>
          <p className="text-2xl">{album?.name ?? "Unknown Album"}</p>
          <p className="text-xs opacity-50">
            {album?.artist ?? "Unknown Artist"}
          </p>
          <p className="font-mono text-xs opacity-30">
            {format ? `${format} · ` : ""}
            {album?.year ? `${album.year} · ` : ""}
            {songs.length} {songs.length === 1 ? "song" : "songs"} ·{" "}
            {convertTime(total)}
          </p>
          <div className="mt-2 flex gap-2">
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
              onClick={() =>
                void enqueue(songs, album?.name ?? "Unknown Album")
              }
              className={CHIP}
            >
              <HugeiconsIcon icon={AddToListIcon} size={14} />
              Add to queue
            </button>
          </div>
        </div>
      </motion.div>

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
