"use client";

import { commands } from "@/bindings";
import Image from "next/image";

export default function Home() {
  return (
    <div className="font-mono flex flex-col gap-10 py-16 w-full">
      <div className="grid grid-cols-5 w-full gap-10">
        {Array(50)
          .fill(null)
          .map((_, index) => (
            <div
              key={index}
              onClick={async () => {
                await commands
                  .append([
                    "/Volumes/Aaryan's USB/FLACs/Bhaag Milkha Bhaag/02 Zinda.flac",
                    "/Volumes/Aaryan's USB/FLACs/Bhaag Milkha Bhaag/03 Mera Yaar.flac",
                    "/Volumes/Aaryan's USB/FLACs/Bhaag Milkha Bhaag/04 Maston Ka Jhund.flac",
                    "/Volumes/Aaryan's USB/FLACs/Bhaag Milkha Bhaag/05 Bhaag Milkha Bhaag.flac",
                    "/Volumes/Aaryan's USB/FLACs/Bhaag Milkha Bhaag/06 Slow Motion Angreza.flac",
                    "/Volumes/Aaryan's USB/FLACs/Bhaag Milkha Bhaag/07 O Rangrez.flac",
                    "/Volumes/Aaryan's USB/FLACs/Bhaag Milkha Bhaag/08 Bhaag Milkha Bhaag (Rock Version).flac",
                  ])
                  .then((response) => {
                    console.log(response.status);
                  });
              }}
            >
              <div className="cursor-pointer relative aspect-square size-56">
                <Image
                  src="/albums/kghk.jpeg"
                  alt="scroll-indicator"
                  fill
                  className="rounded-3xl"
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
    </div>
  );
}
