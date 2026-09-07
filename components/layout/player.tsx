import {
  AiMicIcon,
  AudioWave01Icon,
  Backward02Icon,
  Forward02Icon,
  HeartAddIcon,
  InformationCircleIcon,
  Menu03Icon,
  PauseIcon,
  PlayIcon,
  ShuffleIcon,
  VolumeHighIcon,
  WaveTriangleIcon,
} from "@hugeicons-pro/core-bulk-rounded";
import { HugeiconsIcon } from "@hugeicons/react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { AnimatePresence, motion } from "motion/react";
import Image from "next/image";
import { useEffect, useState } from "react";

import {
  commands,
  type FileTags,
  type MusicTags,
  type TrackMetadata,
} from "@/bindings";
import { Slider } from "@/components/ui/slider";
import { fetchLyrics, type Lyrics } from "@/lib/lyrics";
import { BLUR_SWAP, PILL_SPRING } from "@/lib/motion";
import { cn, convertTime } from "@/lib/utils";

import { PlainView, View } from "./lyrics/lyrics";
import { Queue } from "./queue";

const PILL_BASE =
  "flex items-center justify-between gap-2 rounded-3xl border-b-2 border-foreground/10 bg-foreground/10 p-3 backdrop-blur-3xl";

const PILL = `wora-ts ${PILL_BASE}`;

/** Base UI hands back a tuple for range sliders and a bare number otherwise. */
function sliderValue(value: number | readonly number[]) {
  return Array.isArray(value) ? (value[0] ?? 0) : (value as number);
}

function Pill({
  className,
  ...props
}: React.ComponentProps<typeof motion.div>) {
  return (
    <motion.div
      transition={PILL_SPRING}
      className={cn(PILL_BASE, className)}
      {...props}
    />
  );
}

/** The side card. Lyrics and queue share its size, blur and edge fade. */
function Panel({
  open,
  children,
}: {
  open: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "absolute right-10 bottom-10 z-999 w-full max-w-[24.3%]",
        open ? "block" : "hidden",
      )}
    >
      <div className={PILL}>
        <div className="h-[calc(100vh-110px)] w-full mask-y-from-80%">
          {children}
        </div>
      </div>
    </div>
  );
}

function FormatBadge({
  icon,
  label,
}: {
  icon: React.ComponentProps<typeof HugeiconsIcon>["icon"];
  label: string;
}) {
  return (
    <Pill layout className="h-full w-max overflow-hidden">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div
          layout
          key={label}
          {...BLUR_SWAP}
          transition={{ ...BLUR_SWAP.transition, layout: PILL_SPRING }}
          className="flex w-max items-center gap-2"
        >
          <HugeiconsIcon icon={icon} size={18} />
          <p className="text-xs text-nowrap">{label}</p>
        </motion.div>
      </AnimatePresence>
    </Pill>
  );
}

function Player() {
  const [music, setMusic] = useState<MusicTags>({
    title: "--------",
    artist: "----",
    album: { name: "Unknown Album", artist: "Unknown Artist", year: 0 },
    track: 0,
    disc: 0,
  });
  const [file, setFile] = useState<FileTags>();
  const [cover, setCover] = useState<TrackMetadata["cover"]>(null);
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(1);
  const [lyrics, setLyrics] = useState<Lyrics | undefined>(undefined);
  const [panel, setPanel] = useState<"lyrics" | "queue" | null>(null);
  const [currentPath, setCurrentPath] = useState<string>();

  const format = !file
    ? "----"
    : file.hi_res
      ? "Hi-Res Lossless"
      : file.lossless
        ? "Lossless"
        : "Lossy";

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;

    (async () => {
      const stop = await listen<{ path: string }>(
        "track-change",
        async (response) => {
          const { path } = response.payload;
          setCurrentPath(path);

          const metadata = await commands.metadata(path, true);
          if (metadata.status === "ok") {
            setLyrics(undefined);
            setFile(metadata.data.file[0]);
            setCover(metadata.data.cover);
            setMusic(metadata.data.tags[0]);
            setPlaying(true);
            const lyrics = await fetchLyrics(
              metadata.data.tags[0],
              metadata.data.file[0].duration ?? 0,
            );
            setLyrics(lyrics);
          }
        },
      );

      if (cancelled) {
        stop();
        return;
      }
      unlisten = stop;
    })();

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    if (!playing) return;

    const interval = setInterval(async () => {
      const res = await commands.position();
      if (res.status === "ok") setPosition(res.data ?? 0);
    }, 1000);

    return () => clearInterval(interval);
  }, [playing]);

  return (
    <>
      <Panel open={panel === "lyrics"}>
        {!lyrics?.lyrics ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-4 py-[45vh]">
            <HugeiconsIcon icon={WaveTriangleIcon} className="min-h-5" />
            <p className="w-50 text-center font-sans text-xs font-medium text-pretty opacity-50">
              We could not find any lyrics for this song for now.
            </p>
          </div>
        ) : lyrics.type === "plain" ? (
          <PlainView lyrics={lyrics.lyrics} />
        ) : (
          <View
            lyrics={lyrics.lyrics}
            time={position * 1000}
            onSeek={async (timeInSeconds) => {
              const response = await commands.seek(timeInSeconds);
              if (response.status === "ok") {
                setPosition(timeInSeconds);
              }
            }}
          />
        )}
      </Panel>

      <Panel open={panel === "queue"}>
        <Queue open={panel === "queue"} currentPath={currentPath} />
      </Panel>

      <div className="absolute right-0 bottom-10 left-0 z-999 mx-auto flex max-w-[45%] flex-col gap-2">
        <div className="flex h-8.5 w-full items-center justify-between gap-2">
          <div className="flex h-full items-center gap-2">
            <FormatBadge
              icon={file?.hi_res ? AudioWave01Icon : WaveTriangleIcon}
              label={format}
            />
            <Pill
              layout="position"
              initial="closed"
              animate="closed"
              whileHover="open"
              className="relative h-full w-fit"
            >
              <HugeiconsIcon icon={VolumeHighIcon} size={18} />
              <motion.div
                variants={{
                  open: { width: 112, marginLeft: 0, transition: PILL_SPRING },
                  closed: {
                    width: 0,
                    marginLeft: -8,
                    transition: { ...PILL_SPRING, bounce: 0 },
                  },
                }}
                className="overflow-hidden"
              >
                <Slider
                  className="w-28"
                  value={[volume]}
                  min={0}
                  max={1}
                  step={0.01}
                  onValueChange={(v) => {
                    const next = sliderValue(v);
                    setVolume(next);
                    void commands.volume(next);
                  }}
                />
              </motion.div>
            </Pill>
          </div>
          <div className={cn("relative h-full w-fit gap-4!", PILL)}>
            <HugeiconsIcon icon={InformationCircleIcon} size={16} />
            <HugeiconsIcon
              icon={AiMicIcon}
              size={16}
              className={cn(
                "cursor-pointer",
                panel === "lyrics" ? "text-foreground" : "text-foreground/50",
              )}
              onClick={() =>
                setPanel((open) => (open === "lyrics" ? null : "lyrics"))
              }
            />
            <HugeiconsIcon
              icon={Menu03Icon}
              size={16}
              className={cn(
                "cursor-pointer",
                panel === "queue" ? "text-foreground" : "text-foreground/50",
              )}
              onClick={() =>
                setPanel((open) => (open === "queue" ? null : "queue"))
              }
            />
          </div>
        </div>
        <div className={cn("relative h-16.5 w-full gap-10!", PILL)}>
          <div className="flex w-full max-w-[35%] items-center gap-3">
            <div className="wora-ts relative aspect-square size-11 cursor-pointer hover:origin-bottom-right hover:scale-200">
              <Image
                src={cover ? convertFileSrc(cover) : "/album.png"}
                alt=""
                fill
                className="rounded-xl"
              />
            </div>
            <div className="flex w-full flex-col overflow-hidden mask-r-from-75% text-nowrap">
              <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                {music.title}
              </p>
              <p className="text-xs text-foreground/50">{music.artist}</p>
            </div>
          </div>
          <div className="wora-ts relative flex h-full w-full flex-col items-center justify-end gap-1.5 px-2 py-px">
            <div className="absolute top-0 flex origin-bottom items-center justify-center gap-6 [&>svg]:cursor-pointer [&>svg]:text-foreground/50 [&>svg]:hover:text-foreground">
              <HugeiconsIcon icon={ShuffleIcon} className="mr-6" size={14} />
              <HugeiconsIcon
                icon={Backward02Icon}
                size={18}
                // The backend picks restart vs. step back; the poll keeps the UI in step.
                onClick={() => void commands.previous()}
              />
              <HugeiconsIcon
                icon={playing ? PauseIcon : PlayIcon}
                onClick={async () => {
                  const next = !playing;
                  const response = next
                    ? await commands.play()
                    : await commands.pause();

                  if (response.status === "ok") setPlaying(next);
                }}
                size={20}
              />
              <HugeiconsIcon
                icon={Forward02Icon}
                size={18}
                onClick={() => void commands.next()}
              />
              <HugeiconsIcon icon={HeartAddIcon} className="ml-4" size={14} />
            </div>
            <div className="flex w-full items-center justify-between font-mono text-xs text-foreground/50">
              <p>{convertTime(position)}</p>
              <p>{convertTime(file?.duration)}</p>
            </div>
            <Slider
              value={[position]}
              min={0}
              // Base UI rejects max <= min, and duration is absent until a track loads.
              max={Math.max(file?.duration ?? 0, 1)}
              step={1}
              className="w-full"
              onValueChange={(v) => setPosition(sliderValue(v))}
              onValueCommitted={(v) => {
                const target = sliderValue(v);
                setPosition(target);
                void commands.seek(target);
              }}
            />
          </div>
        </div>
      </div>
    </>
  );
}

export { Player };
