import { HugeiconsIcon } from "@hugeicons/react";
import { Slider } from "@/components/ui/slider";
import {
  Backward02Icon,
  Forward02Icon,
  PauseIcon,
  PlayIcon,
} from "@hugeicons-pro/core-solid-standard";
import { convertTime } from "@/lib/utils";
import Image from "next/image";
import { ShuffleIcon, HeartAddIcon } from "@hugeicons-pro/core-stroke-rounded";
import { useEffect, useState } from "react";
import { commands, FileTags, MusicTags, TrackMetadata } from "@/bindings";
import { fetchLyrics } from "@/lib/lyrics";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";

function Player() {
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

  useEffect(() => {
    listen<{ path: string }>("track-change", async (response) => {
      await commands
        .metadata(response.payload.path, true)
        .then(async (metadata) => {
          if (metadata.status === "ok") {
            console.log(metadata.data);
            setFile(metadata.data.file[0]);
            setCover(metadata.data.cover);
            setMusic(metadata.data.tags[0]);
            setPlaying(true);
            const lyrics = await fetchLyrics(
              metadata.data.tags[0],
              metadata.data.file[0].duration,
            );
            console.log(lyrics);
          }
        });
    });

    if (!playing) return;
    if (position === file?.duration) return setPosition(0);

    const interval = setInterval(async () => {
      const res = await commands.position();
      if (res.status === "ok") setPosition(res.data);
    }, 1000);

    return () => clearInterval(interval);
  }, [playing]);

  return (
    <div className="max-w-[50%] h-[65px] z-999 absolute bottom-10 left-0 right-0 mx-auto">
      <div className="relative flex rounded-3xl wora-ts items-center justify-between backdrop-blur-xl border-b-2 border-foreground/5 gap-10 p-3 bg-foreground/10 w-full h-full">
        <div className="max-w-[35%] w-full flex items-center gap-3">
          <div className="cursor-pointer relative aspect-square size-11 wora-ts hover:scale-200 hover:origin-bottom-right">
            <Image
              src={cover ? `data:image/jpeg;base64,${cover}` : "/album.png?df"}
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
                  await commands.play().then((response) => {
                    if (response.status === "ok") {
                      setPlaying(true);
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
            max={file?.duration ?? 200}
            step={1}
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
  );
}

export { Player };
