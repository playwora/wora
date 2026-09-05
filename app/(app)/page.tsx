"use client";

import { convertFileSrc } from "@tauri-apps/api/core";
import { motion } from "motion/react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { type Album, getAlbums } from "@/lib/db/queries";
import { REVEAL, REVEAL_DURATION, REVEAL_EASE } from "@/lib/motion";

/** Matches `grid-cols-5` below; drives the left-to-right stagger within a row. */
const COLUMNS = 5;

/**
 * Reveals a cover as it is scrolled into view, staggered by its column so a row
 * arrives left to right rather than all at once.
 *
 * `once` means a tile animates a single time — re-running blur on every pass
 * would be both distracting and expensive. The tile animates as a whole so the
 * caption arrives with its artwork instead of popping in over an empty frame.
 */
function AlbumTile({
  album,
  index,
  children,
}: {
  album: Album;
  index: number;
  children: React.ReactNode;
}) {
  return (
    <motion.div
      className="flex w-56 cursor-pointer flex-col"
      {...REVEAL}
      transition={{
        duration: REVEAL_DURATION,
        delay: (index % COLUMNS) * 0.09,
        ease: REVEAL_EASE,
      }}
    >
      <div className="relative aspect-square size-56 drop-shadow-lg">
        <Image
          src={album.cover ? convertFileSrc(album.cover) : "/album.png"}
          alt={album.name ?? "Unknown Album"}
          fill
          sizes="224px"
          loading="lazy"
          decoding="async"
          className="rounded-3xl"
          unoptimized
        />
      </div>
      {children}
    </motion.div>
  );
}

export default function Home() {
  const router = useRouter();
  const [albumss, setAlbumss] = useState<Album[]>([]);
  useEffect(() => {
    const fetchAlbums = async () => {
      const albums = await getAlbums();
      setAlbumss(albums);
    };
    fetchAlbums();
  }, []);

  return (
    <div className="flex w-full flex-col gap-10">
      <div className="grid w-full grid-cols-5 gap-10">
        {albumss.map((album, index) => (
          <button
            key={album.id}
            type="button"
            aria-label={album.name ?? "Unknown Album"}
            className="border-none bg-transparent p-0"
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
              }
            }}
            onClick={() => router.push(`/albums?id=${album.id}`)}
          >
            <AlbumTile album={album} index={index}>
              <div className="-mt-6 flex w-full flex-col items-start justify-start overflow-hidden rounded-b-3xl border border-b-2 border-foreground/5 bg-foreground/10 px-5 pt-8 pb-3 text-left shadow-xl shadow-background/30">
                <div className="w-full mask-r-from-70%">
                  <p className="text-xs text-nowrap">{album.name}</p>
                </div>
              </div>
            </AlbumTile>
          </button>
        ))}
      </div>
    </div>
  );
}
