"use client";

import Image from "next/image";
import { commands } from "@/bindings";
import { db } from "@/lib/db/proxy";
import { albums } from "@/lib/db/schema";
import { useEffect, useState } from "react";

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
        {albumss.map((album, index) => (
          <div
            key={index}
            onClick={async () => {
              await commands
                .append([
                  "/Volumes/Aaryan\'s\ USB/FLACs/Life\ in\ a\ Metro/01\ In\ Dino.flac",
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
              <div className="wora-ts bg-background/0 border-foreground/5 absolute right-0 bottom-2 left-0 mx-2 w-1/2 flex-col items-center justify-start overflow-hidden rounded-2xl border border-b-2 px-3 py-2 backdrop-blur-lg">
                <div className="w-full mask-r-from-70%">
                  <p className="text-foreground text-xs text-nowrap">
                    {album.name}
                  </p>
                  <p className="text-foreground/50 text-xs text-nowrap">
                    {album.year === 0 ? "Unknown" : album.year}
                  </p>
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
