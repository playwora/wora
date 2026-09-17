"use client";

import { ArrowLeft01Icon, PlayIcon } from "@hugeicons-pro/core-bulk-rounded";
import { HugeiconsIcon } from "@hugeicons/react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { motion } from "motion/react";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { TrackRow } from "@/components/layout/track-row";
import { getAlbum, getAlbumSongs, type Song } from "@/lib/db/queries";
import { useLoad } from "@/lib/load";
import { REVEAL_DURATION, REVEAL_EASE, REVEAL_ON_MOUNT } from "@/lib/motion";
import { playFrom } from "@/lib/playback";
import { convertTime } from "@/lib/utils";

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

  const total = songs.reduce((sum, song) => sum + (song.duration ?? 0), 0);
  // @hiaaryan: Uniform per album — none of the library mixes formats within one.
  const format = songs[0]?.path?.split(".").pop()?.toUpperCase();

  return (
    <div className="flex w-full flex-col gap-10">
      {album?.cover ? (
        <div className="pointer-events-none fixed inset-x-0 top-0 -z-10 aspect-3/1 overflow-hidden mask-x-from-70% mask-b-from-10%">
          <Image
            src={convertFileSrc(album.cover)}
            alt=""
            aria-hidden
            fill
            sizes="100vw"
            unoptimized
            className="scale-110 object-cover object-bottom blur-2xl"
          />
        </div>
      ) : null}
      <motion.button
        type="button"
        {...REVEAL_ON_MOUNT}
        transition={{ duration: REVEAL_DURATION, ease: REVEAL_EASE }}
        onClick={() => router.back()}
        className="-mb-2 flex w-fit cursor-pointer items-center gap-2 self-start rounded-full border-none bg-foreground/10 px-4 py-2 text-xs transition-colors duration-300 hover:bg-foreground/15"
      >
        <HugeiconsIcon icon={ArrowLeft01Icon} size={14} />
        Back
      </motion.button>

      <motion.div
        {...REVEAL_ON_MOUNT}
        transition={{
          duration: REVEAL_DURATION,
          delay: 0.05,
          ease: REVEAL_EASE,
        }}
        className="flex items-end gap-8"
      >
        <div className="relative aspect-square size-56 shrink-0">
          <Image
            src={album?.cover ? convertFileSrc(album.cover) : "/album.png"}
            alt={album?.name ?? "Unknown Album"}
            fill
            sizes="224px"
            className="rounded-3xl"
            unoptimized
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
          <button
            type="button"
            disabled={songs.length === 0}
            onClick={() => void playFrom(songs, 0)}
            className="mt-2 flex w-fit cursor-pointer items-center gap-2 rounded-full border-none bg-foreground/10 px-4 py-2 text-xs transition-colors duration-300 hover:bg-foreground/15 disabled:pointer-events-none disabled:opacity-40"
          >
            <HugeiconsIcon icon={PlayIcon} size={14} />
            Play
          </button>
        </div>
      </motion.div>

      <div className="flex w-full flex-col">
        {songs.map((song, index) => (
          <TrackRow
            key={song.id}
            name={song.name}
            artist={song.artist}
            duration={song.duration}
            number={song.track}
            index={index}
            onSelect={() => void playFrom(songs, index)}
          />
        ))}
      </div>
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
