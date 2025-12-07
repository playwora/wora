import { HugeiconsIcon } from "@hugeicons/react";
import { Slider } from "@/components/ui/slider";
import {
  Backward02Icon,
  Forward02Icon,
  PauseIcon,
  PlayIcon,
} from "@hugeicons-pro/core-solid-standard";
import { cn, convertTime } from "@/lib/utils";
import Image from "next/image";
import { ShuffleIcon, HeartAddIcon } from "@hugeicons-pro/core-stroke-rounded";
import { useEffect, useState } from "react";
import { commands, FileTags, MusicTags, TrackMetadata } from "@/bindings";
import { fetchLyrics } from "@/lib/lyrics";
import { listen } from "@tauri-apps/api/event";
import {
  AiMicIcon,
  InformationCircleIcon,
  Menu03Icon,
  Queue02Icon,
  VolumeHighIcon,
  WaveTriangleIcon,
} from "@hugeicons-pro/core-twotone-rounded";
import { ScrollArea } from "../ui/scroll-area";
import { LyricsView } from "./lyrics";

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
  const [lyrics, setLyrics] = useState<
    | {
        type: string;
        lyrics: string | undefined;
      }
    | undefined
  >(undefined);

  useEffect(() => {
    let unlisten: (() => void) | undefined;

    (async () => {
      unlisten = await listen<{ path: string }>(
        "track-change",
        async (response) => {
          const metadata = await commands.metadata(response.payload.path, true);
          if (metadata.status === "ok") {
            setLyrics(undefined);
            setFile(metadata.data.file[0]);
            setCover(metadata.data.cover);
            setMusic(metadata.data.tags[0]);
            setPlaying(true);
            const lyrics = await fetchLyrics(
              metadata.data.tags[0],
              metadata.data.file[0].duration,
            );
            setLyrics(lyrics);
          }
        },
      );
    })();

    return () => {
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    if (!playing) return;

    const interval = setInterval(async () => {
      const res = await commands.position();
      if (res.status === "ok") setPosition(res.data);
    }, 1000);

    return () => clearInterval(interval);
  }, [playing]);

  const style = {
    player:
      "rounded-3xl wora-ts bg-foreground/10 flex p-3 flex items-center justify-between backdrop-blur-xl border border-b-2 border-foreground/5 gap-2 p-3",
  };

  return (
    <>
      <div className="max-w-[24%] w-full z-999 absolute bottom-10 right-10 flex flex-col gap-2 mx-auto">
        <div className={style.player}>
          <ScrollArea
            hidethumb
            className={cn("h-[calc(100vh-110px)] w-full mask-y-from-80%")}
          >
            {lyrics?.lyrics ? (
              <LyricsView
                lyrics={lyrics?.lyrics}
                currentTime={position * 1000}
              />
            ) : (
              <div className="w-full py-[45vh] h-full flex flex-col gap-2 items-center justify-center">
                <HugeiconsIcon icon={WaveTriangleIcon} size={18} />
                <p className="w-50 text-center text-xs text-pretty font-medium opacity-50 font-sans">
                  We could not find any lyrics for this song for now.
                </p>
              </div>
            )}
          </ScrollArea>
        </div>
      </div>
      <div className="max-w-[45%] z-999 absolute bottom-10 left-0 right-0 flex flex-col gap-2 mx-auto">
        <div className="w-full h-[34px] flex items-center justify-between gap-2">
          <div className="flex h-full items-center gap-2">
            <div className={cn("h-full relative w-fit", style.player)}>
              <HugeiconsIcon icon={WaveTriangleIcon} size={18} />
              <p className="text-xs">Lossless</p>
            </div>
            <div className={cn("group h-full relative w-fit", style.player)}>
              <HugeiconsIcon icon={VolumeHighIcon} size={18} />
              <Slider className="w-0 -ml-2 group-hover:ml-0 group-hover:w-28" />
            </div>
          </div>
          <div className={cn("h-full relative gap-4! w-fit", style.player)}>
            <HugeiconsIcon icon={InformationCircleIcon} size={16} />
            <HugeiconsIcon icon={AiMicIcon} size={16} />
            <HugeiconsIcon icon={Menu03Icon} size={16} />
          </div>
        </div>
        <div className={cn("h-[65px] gap-10! relative w-full", style.player)}>
          <div className="max-w-[35%] w-full flex items-center gap-3">
            <div className="cursor-pointer relative aspect-square size-11 wora-ts hover:scale-200 hover:origin-bottom-right">
              <Image
                src={
                  cover ? `data:image/jpeg;base64,${cover}` : "/album.png?df"
                }
                alt="scroll-indicator"
                fill
                className="rounded-xl"
              />
            </div>
            <div className="overflow-hidden w-full mask-r-from-75% flex text-nowrap flex-col">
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
    </>
  );
}

export { Player };
