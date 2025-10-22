"use client";

import Image from "next/image";

export default function Home() {
  return (
    <div className="grid grid-cols-5 justify-items-start py-14 gap-10">
      {Array(10)
        .fill(null)
        .map((_, index) => (
          <div key={index} className="overflow-hidden rounded-3xl">
            <div className="cursor-pointer relative aspect-square size-56">
              <Image
                src="/albums/otonoke.jpeg"
                alt="scroll-indicator"
                fill
                className="rounded-lg"
                unoptimized
              />
              <div className="absolute bottom-2 wora-ts right-0 mx-2 left-0 flex-col items-center justify-start px-3 py-2 w-fit bg-background/0 backdrop-blur-lg border border-foreground/5 border-b-2 rounded-2xl">
                <p className="text-foreground text-xs font-mono">♪ Starboy</p>
                <p className="text-muted-foreground text-xs font-mono">
                  The Weeknd
                </p>
              </div>
            </div>
          </div>
        ))}
    </div>
  );
}
