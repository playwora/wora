"use client";

import { Sidebar } from "@/components/layout/sidebar";
import { ScrollArea } from "@/components/ui/scroll-area";
import Image from "next/image";
import { Slider } from "@/components/ui/slider";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Backward02Icon,
  Forward02Icon,
  PauseIcon,
  PlayIcon,
} from "@hugeicons-pro/core-solid-standard";
import { commands, FileTags, MusicTags, TrackMetadata } from "@/bindings";
import { useEffect, useState } from "react";
import { convertTime } from "@/lib/utils";
import { HeartAddIcon, ShuffleIcon } from "@hugeicons-pro/core-stroke-rounded";
import { fetchLyrics } from "@/lib/lyrics";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [music, setMusic] = useState<MusicTags>({
    title: "--------",
    artist: "----",
    album: "----",
    year: 0,
  });
  const [file, setFile] = useState<FileTags>();
  const [cover, setCover] = useState<TrackMetadata["cover"]>(null);
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (!playing) return;

    const interval = setInterval(async () => {
      const res = await commands.position();
      if (res.status === "ok") setPosition(res.data);
    }, 1000);

    return () => clearInterval(interval);
  }, [playing]);

  return (
    <main className="flex font-sans relative w-full h-dvh">
      <Sidebar />
      <ScrollArea className="relative w-full h-full">
        {children}
        <div className="max-w-[50%] h-[65px] z-999 absolute bottom-10 left-0 right-0 mx-auto">
          <div className="relative flex rounded-3xl wora-ts items-center justify-between backdrop-blur-xl border-b-2 border-foreground/5 p-3 bg-foreground/10 gap-14 w-full h-full">
            <div className="max-w-[35%] w-full flex items-center gap-3">
              <div className="cursor-pointer relative aspect-square size-11 wora-ts hover:scale-200 hover:origin-bottom-right">
                <Image
                  src={`data:image/jpeg;base64,${cover}`}
                  alt="scroll-indicator"
                  fill
                  className="rounded-xl"
                />
              </div>
              <div className="overflow-hidden w-full mask-r-from-75% flex text-nowrap flex-col font-mono">
                <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                  {music?.title}
                </p>
                <p className="text-xs text-foreground/50">{music?.artist}</p>
              </div>
            </div>
            <div className="relative w-full px-2 flex flex-col items-center h-full gap-1.5 wora-ts justify-end py-px">
              <div className="absolute top-0 [&>svg]:cursor-pointer [&>svg]:text-foreground/50 [&>svg]:hover:text-foreground gap-6 origin-bottom flex items-center justify-center">
                <HugeiconsIcon icon={ShuffleIcon} className="mr-6" size={14} />
                <HugeiconsIcon icon={Backward02Icon} size={18} />
                <HugeiconsIcon
                  icon={playing ? PauseIcon : PlayIcon}
                  onClick={async () => {
                    if (playing) {
                      await commands.pause().then((response) => {
                        if (response.status === "ok") {
                          setPlaying(false);
                        }
                      });
                    } else {
                      await commands.play().then(async (response) => {
                        if (response.status === "ok") {
                          setPlaying(true);
                          setMusic(response.data.tags[0]);
                          setFile(response.data.file[0]);
                          setCover(response.data.cover);
                          console.log(response.data);
                          const lyrics = await fetchLyrics(
                            response.data.tags[0],
                            response.data.file[0].duration
                          );
                          console.log(lyrics?.lyrics);
                        }
                      });
                    }
                  }}
                  size={20}
                />
                <HugeiconsIcon icon={Forward02Icon} size={18} />
                <HugeiconsIcon icon={HeartAddIcon} className="ml-4" size={14} />
              </div>
              <div className="text-xs font-mono text-foreground/50 flex items-center justify-between w-full">
                <p>{convertTime(position)}</p>
                <p>{convertTime(file?.duration)}</p>
              </div>
              <Slider
                value={[position]}
                min={0}
                max={file?.duration ?? 0}
                step={0.1}
                className="w-full"
                onValueChange={(v) => setPosition(v[0] ?? 0)}
                onValueCommit={async (v) => {
                  const target = v[0] ?? 0;
                  setPosition(target);
                  await commands.seek(target);
                }}
              />
            </div>
          </div>
        </div>
      </ScrollArea>
    </main>
  );
}
