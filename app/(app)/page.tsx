"use client";

import { commands } from "@/bindings";
import Image from "next/image";

export default function Home() {
  return (
    <div className="font-mono flex flex-col gap-10 py-14 w-full">
      <div className="grid grid-cols-5 w-full gap-10">
        {Array(50)
          .fill(null)
          .map((_, index) => (
            <div
              key={index}
              onClick={async () => {
                await commands
                  .append([
                    "/Volumes/Aaryan's USB/FLACs/The Wall/01 In The Flesh.flac",
                    "/Volumes/Aaryan's USB/FLACs/The Wall/02 The Thin Ice.flac",
                    "/Volumes/Aaryan's USB/FLACs/The Wall/03 Another Brick in the Wall (Part 1).flac",
                    "/Volumes/Aaryan's USB/FLACs/The Wall/04 The Happiest Days of Our Lives.flac",
                    "/Volumes/Aaryan's USB/FLACs/The Wall/05 Another Brick in the Wall (Part 2).flac",
                    "/Volumes/Aaryan's USB/FLACs/The Wall/06 Mother.flac",
                    "/Volumes/Aaryan's USB/FLACs/The Wall/07 Goodbye Blue Sky.flac",
                    "/Volumes/Aaryan's USB/FLACs/The Wall/08 Empty Spaces.flac",
                    "/Volumes/Aaryan's USB/FLACs/The Wall/09 Young Lust.flac",
                    "/Volumes/Aaryan's USB/FLACs/The Wall/10 One of My Turns.flac",
                    "/Volumes/Aaryan's USB/FLACs/The Wall/11 Don't Leave Me Now.flac",
                    "/Volumes/Aaryan's USB/FLACs/The Wall/12 Another Brick in the Wall (Part 3).flac",
                    "/Volumes/Aaryan's USB/FLACs/The Wall/13 Goodbye Cruel World.flac",
                    "/Volumes/Aaryan's USB/FLACs/The Wall/14 Hey You.flac",
                    "/Volumes/Aaryan's USB/FLACs/The Wall/15 Is There Anybody Out There.flac",
                  ])
                  .then((response) => {
                    console.log(response.status);
                  });
              }}
            >
              <div className="cursor-pointer relative aspect-square size-56">
                <Image
                  src="/albums/otonoke.jpeg"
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
