"use client";

import { ArrowLeft01Icon, PlayIcon } from "@hugeicons-pro/core-bulk-rounded";
import { HugeiconsIcon } from "@hugeicons/react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { motion } from "motion/react";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";

import { commands } from "@/bindings";
import {
  type Album,
  getAlbum,
  getAlbumSongs,
  type Song,
} from "@/lib/db/queries";
import { REVEAL_DURATION, REVEAL_EASE, REVEAL_ON_MOUNT } from "@/lib/motion";
import { convertTime } from "@/lib/utils";

function Track({
  song,
  index,
  onSelect,
}: {
  song: Song;
  index: number;
  onSelect: () => void;
}) {
  return (
    <motion.button
      type="button"
      {...REVEAL_ON_MOUNT}
      transition={{
        duration: REVEAL_DURATION,
        delay: Math.min(index, 12) * 0.04,
        ease: REVEAL_EASE,
      }}
      onClick={onSelect}
      className="group flex w-full cursor-pointer items-center gap-4 rounded-2xl border-none bg-transparent p-4 text-left hover:bg-foreground/5"
    >
      <p className="w-6 shrink-0 font-mono text-xs text-foreground/30">
        {song.track || index + 1}
      </p>
      <div className="w-full overflow-hidden mask-r-from-70%">
        <p className="text-xs text-nowrap">{song.name}</p>
        <p className="mt-1 text-xs text-nowrap opacity-50">{song.artist}</p>
      </div>
      <p className="shrink-0 font-mono text-xs text-foreground/50">
        {convertTime(song.duration)}
      </p>
    </motion.button>
  );
}

function AlbumDetail() {
  const router = useRouter();
  // `Number(null)` is 0, which would quietly query album zero.
  const raw = useSearchParams().get("id");
  const id = raw === null ? Number.NaN : Number(raw);

  const [album, setAlbum] = useState<Album>();
  const [songs, setSongs] = useState<Song[]>([]);

  const playFrom = useCallback(
    async (index: number) => {
      const paths = songs
        .slice(index)
        .map((song) => song.path)
        .filter((path): path is string => path !== null);

      if (paths.length > 0) await commands.replace(paths);
    },
    [songs],
  );

  useEffect(() => {
    if (!Number.isInteger(id)) return;

    // Guards a slow response for a previous album landing after a newer one.
    let cancelled = false;

    (async () => {
      const [detail, tracks] = await Promise.all([
        getAlbum(id),
        getAlbumSongs(id),
      ]);
      if (cancelled) return;
      setAlbum(detail);
      setSongs(tracks);
    })();

    return () => {
      cancelled = true;
    };
  }, [id]);

  const total = songs.reduce((sum, song) => sum + (song.duration ?? 0), 0);
  // Uniform per album — none of the library mixes formats within one.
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
            onClick={() => playFrom(0)}
            className="mt-2 flex w-fit cursor-pointer items-center gap-2 rounded-full border-none bg-foreground/10 px-4 py-2 text-xs transition-colors duration-300 hover:bg-foreground/15 disabled:pointer-events-none disabled:opacity-40"
          >
            <HugeiconsIcon icon={PlayIcon} size={14} />
            Play
          </button>
        </div>
      </motion.div>

      <div className="flex w-full flex-col">
        {songs.map((song, index) => (
          <Track
            key={song.id}
            song={song}
            index={index}
            onSelect={() => playFrom(index)}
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
