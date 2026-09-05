"use client";

import { convertFileSrc } from "@tauri-apps/api/core";
import { motion } from "motion/react";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { commands } from "@/bindings";
import {
  type Album,
  getAlbum,
  getAlbumSongs,
  type Song,
} from "@/lib/db/queries";
import { REVEAL, REVEAL_DURATION, REVEAL_EASE } from "@/lib/motion";
import { cn, convertTime } from "@/lib/utils";

function Track({ song, index }: { song: Song; index: number }) {
  return (
    <motion.button
      type="button"
      {...REVEAL}
      transition={{ duration: REVEAL_DURATION, ease: REVEAL_EASE }}
      onClick={async () => {
        if (!song.path) return;
        await commands.append([song.path]);
        await commands.play();
      }}
      className="wora-ts group flex w-full cursor-pointer items-center gap-4 rounded-2xl border-none bg-transparent px-4 py-3 text-left hover:bg-foreground/5"
    >
      <p className="w-6 shrink-0 font-mono text-xs text-foreground/30">
        {index + 1}
      </p>
      <div className="w-full overflow-hidden mask-r-from-70%">
        <p className="text-xs text-nowrap">{song.name}</p>
        <p className="text-xs text-nowrap opacity-50">{song.artist}</p>
      </div>
      {song.lossless && (
        <p className="shrink-0 rounded-full bg-foreground/10 px-2 py-1 font-mono text-[0.625rem] text-foreground/50">
          Lossless
        </p>
      )}
      <p className="shrink-0 font-mono text-xs text-foreground/50">
        {convertTime(song.duration)}
      </p>
    </motion.button>
  );
}

function AlbumDetail() {
  // `get` yields null when the param is absent, and `Number(null)` is 0 — which
  // would quietly query album zero instead of rendering nothing.
  const raw = useSearchParams().get("id");
  const id = raw === null ? Number.NaN : Number(raw);

  const [album, setAlbum] = useState<Album>();
  const [songs, setSongs] = useState<Song[]>([]);

  useEffect(() => {
    if (!Number.isInteger(id)) return;

    // `cancelled` guards against a slow response for a previous album landing
    // after a newer one; both queries are independent, so they go together
    // rather than one waiting on the other.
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

  return (
    <div className="flex w-full flex-col gap-10">
      <motion.div
        {...REVEAL}
        transition={{ duration: REVEAL_DURATION, ease: REVEAL_EASE }}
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
            {album?.year ? `${album.year} · ` : ""}
            {songs.length} {songs.length === 1 ? "song" : "songs"} ·{" "}
            {convertTime(total)}
          </p>
        </div>
      </motion.div>

      <div className={cn("flex w-full flex-col")}>
        {songs.map((song, index) => (
          <Track key={song.id} song={song} index={index} />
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
