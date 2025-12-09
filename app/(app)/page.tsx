"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { commands } from "@/bindings";
import { db } from "@/lib/db/proxy";
import { albums } from "@/lib/db/schema";

interface Album {
  id: number;
  name: string | null;
  artist: string | null;
  cover: string | null;
  year: number | null;
}

export default function Home() {
  const [albumss, setAlbumss] = useState<Album[]>([]);
  useEffect(() => {
    db.select()
      .from(albums)
      .then((res) => {
        console.log("Albums fetched");
        console.log(res);
        setAlbumss(res);
      });
  }, []);

  return (
    <div className="flex w-full flex-col gap-10 py-16">
      <div className="grid w-full grid-cols-5 gap-10">
        {albumss.map((album) => (
          <button
            key={album.id}
            type="button"
            className="border-none bg-transparent p-0"
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
              }
            }}
            onClick={async () => {
              await commands
                .append([
                  "/Volumes/Aaryan's USB/FLACs/The Family Man/01. Dega Jaan (Music from the Amazon Original Series The Family Man).flac",
                ])
                .then((response) => {
                  console.log(response.status);
                });
            }}
          >
            <div className="relative aspect-square size-56 cursor-pointer">
              <Image
                src="/albums/kghk.jpeg"
                alt="scroll-indicator"
                fill
                className="rounded-3xl"
                unoptimized
              />
              <div className="wora-ts absolute right-0 bottom-2 left-0 mx-2 w-1/2 flex-col items-start justify-start overflow-hidden rounded-2xl border border-foreground/5 border-b-2 bg-background/0 px-3 py-2 text-left backdrop-blur-lg">
                <div className="mask-r-from-70% w-full">
                  <p className="text-nowrap text-foreground text-xs">
                    {album.name}
                  </p>
                  <p className="text-nowrap text-foreground/50 text-xs">
                    {album.year === 0 ? "Unknown" : album.year}
                  </p>
                </div>
              </div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
