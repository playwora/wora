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
    album: { name: "Unknown Album", artist: "Unknown Artist", year: 0 },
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
      <div className="absolute right-10 bottom-10 z-999 mx-auto flex w-full max-w-[24%] flex-col gap-2">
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
              <div className="flex h-full w-full flex-col items-center justify-center gap-2 py-[45vh]">
                <HugeiconsIcon icon={WaveTriangleIcon} size={18} />
                <p className="w-50 text-center font-sans text-xs font-medium text-pretty opacity-50">
                  We could not find any lyrics for this song for now.
                </p>
              </div>
            )}
          </ScrollArea>
        </div>
      </div>
      <div className="absolute right-0 bottom-10 left-0 z-999 mx-auto flex max-w-[45%] flex-col gap-2">
        <div className="flex h-[34px] w-full items-center justify-between gap-2">
          <div className="flex h-full items-center gap-2">
            <div className={cn("relative h-full w-fit", style.player)}>
              <HugeiconsIcon icon={WaveTriangleIcon} size={18} />
              <p className="text-xs">Lossless</p>
            </div>
            <div className={cn("group relative h-full w-fit", style.player)}>
              <HugeiconsIcon icon={VolumeHighIcon} size={18} />
              <Slider className="-ml-2 w-0 group-hover:ml-0 group-hover:w-28" />
            </div>
          </div>
          <div className={cn("relative h-full w-fit gap-4!", style.player)}>
            <HugeiconsIcon icon={InformationCircleIcon} size={16} />
            <HugeiconsIcon icon={AiMicIcon} size={16} />
            <HugeiconsIcon icon={Menu03Icon} size={16} />
          </div>
        </div>
        <div className={cn("relative h-[65px] w-full gap-10!", style.player)}>
          <div className="flex w-full max-w-[35%] items-center gap-3">
            <div className="wora-ts relative aspect-square size-11 cursor-pointer hover:origin-bottom-right hover:scale-200">
              <Image
                src={
                  cover ? `data:image/jpeg;base64,${cover}` : "/album.png?df"
                }
                alt="scroll-indicator"
                fill
                className="rounded-xl"
              />
            </div>
            <div className="flex w-full flex-col overflow-hidden mask-r-from-75% text-nowrap">
              <p className="text-foreground flex items-center gap-2 text-sm font-medium">
                {music?.title}
              </p>
              <p className="text-foreground/50 text-xs">{music?.artist}</p>
            </div>
          </div>
          <div className="wora-ts relative flex h-full w-full flex-col items-center justify-end gap-1.5 px-2 py-px">
            <div className="[&>svg]:text-foreground/50 [&>svg]:hover:text-foreground absolute top-0 flex origin-bottom items-center justify-center gap-6 [&>svg]:cursor-pointer">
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
            <div className="text-foreground/50 flex w-full items-center justify-between font-mono text-xs">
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
