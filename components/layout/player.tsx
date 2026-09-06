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
import { useEffect, useRef, useState } from "react";

import {
  commands,
  type FileTags,
  type MusicTags,
  type TrackMetadata,
} from "@/bindings";
import { Slider } from "@/components/ui/slider";
import { fetchLyrics, type Lyrics } from "@/lib/lyrics";
import { REVEAL_EASE } from "@/lib/motion";
import { cn, convertTime } from "@/lib/utils";

import { View } from "./lyrics/lyrics";

/** One spring for every badge transition, so they share a physical feel. */
const BADGE_SPRING = {
  type: "spring",
  stiffness: 420,
  damping: 34,
  mass: 0.9,
} as const;

/** Drives both the width and the label crossfade, so a relabel moves as one. */
const RELABEL = { duration: 0.5, ease: REVEAL_EASE } as const;

/** The pill shared by every control cluster along the bottom bar. */
const PILL =
  "rounded-3xl wora-ts bg-foreground/10 flex p-3 flex items-center justify-between backdrop-blur-3xl border-b-2 border-foreground/10 gap-2 p-3";

/** A pill that grows into the row when a track qualifies, pushing the rest along. */
function FormatBadge({
  show,
  icon,
  label,
}: {
  show: boolean;
  icon: React.ComponentProps<typeof HugeiconsIcon>["icon"];
  label: string;
}) {
  // Measured off a ghost: the pill must be driven by the width, not size itself, or shrinking snaps.
  const sizer = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    if (sizer.current) setWidth(sizer.current.offsetWidth);
  }, [label, show]);

  const content = (
    <>
      <HugeiconsIcon icon={icon} size={18} />
      <p className="text-xs text-nowrap">{label}</p>
    </>
  );

  return (
    <AnimatePresence initial={false}>
      {show && (
        <motion.div
          // Stable so a relabel swaps contents; no opacity, it would kill the backdrop filter.
          key="format"
          initial={{ width: 0, scale: 0.3, marginRight: 0 }}
          animate={{ width, scale: 1, marginRight: 8 }}
          exit={{ width: 0, scale: 0.3, marginRight: 0 }}
          transition={{ ...BADGE_SPRING, width: RELABEL }}
          // Rounded too, or the clip squares off the pill's right corners mid-animation.
          className="relative h-full origin-left overflow-hidden rounded-3xl"
        >
          {/* Never painted; both layers are absolute so neither feeds back into the width. */}
          <div
            ref={sizer}
            aria-hidden
            className={cn(
              "pointer-events-none invisible absolute h-full w-max",
              PILL,
            )}
          >
            {content}
          </div>

          <div className={cn("absolute inset-0", PILL)}>
            {/* `popLayout` lifts the outgoing pair out of flow so the two dissolve through each other. */}
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.div
                key={label}
                initial={{ opacity: 0, filter: "blur(8px)" }}
                animate={{ opacity: 1, filter: "blur(0px)" }}
                exit={{ opacity: 0, filter: "blur(8px)" }}
                transition={RELABEL}
                className="flex w-max items-center gap-2"
              >
                {content}
              </motion.div>
            </AnimatePresence>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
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
  const [showLyrics, setShowLyrics] = useState(false);

  useEffect(() => {
    // `listen` resolves async: unmounting first would leave the subscription unremovable.
    let unlisten: (() => void) | undefined;
    let cancelled = false;

    (async () => {
      const stop = await listen<{ path: string }>(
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
      <div
        className={cn(
          "absolute right-10 bottom-10 z-999 mx-auto flex w-full max-w-[24.3%] flex-col gap-2",
          showLyrics ? "block" : "hidden",
        )}
      >
        <div className={PILL}>
          <div className={cn("h-[calc(100vh-110px)] w-full mask-y-from-80%")}>
            {lyrics?.lyrics ? (
              <View
                lyrics={lyrics?.lyrics}
                time={position * 1000}
                onSeek={async (timeInSeconds) => {
                  const response = await commands.seek(timeInSeconds);
                  if (response.status === "ok") {
                    setPosition(timeInSeconds);
                  }
                }}
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-4 py-[45vh]">
                <HugeiconsIcon icon={WaveTriangleIcon} className="min-h-5" />
                <p className="w-50 text-center font-sans text-xs font-medium text-pretty opacity-50">
                  We could not find any lyrics for this song for now.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="absolute right-0 bottom-10 left-0 z-999 mx-auto flex max-w-[45%] flex-col gap-2">
        <div className="flex h-8.5 w-full items-center justify-between gap-2">
          {/* No `gap`: it would keep reserving 8px while the badge sits at `width: 0`. */}
          <div className="flex h-full items-center">
            {/* One pill: hi-res already implies lossless, so a second would say half the same thing. */}
            <FormatBadge
              show={file?.lossless === true}
              icon={file?.hi_res ? AudioWave01Icon : WaveTriangleIcon}
              label={file?.hi_res ? "Hi-Res Lossless" : "Lossless"}
            />
            <div className={cn("group relative h-full w-fit", PILL)}>
              <HugeiconsIcon icon={VolumeHighIcon} size={18} />
              <Slider
                className="wora-ts -ml-2 w-0 group-hover:ml-0 group-hover:w-28"
                value={[volume]}
                min={0}
                max={1}
                step={0.01}
                onValueChange={(v) => {
                  const next = Array.isArray(v) ? (v[0] ?? 0) : (v ?? 0);
                  setVolume(next);
                  void commands.volume(next);
                }}
              />
            </div>
          </div>
          <div className={cn("relative h-full w-fit gap-4!", PILL)}>
            <HugeiconsIcon icon={InformationCircleIcon} size={16} />
            <HugeiconsIcon
              icon={AiMicIcon}
              size={16}
              onClick={() => setShowLyrics(!showLyrics)}
            />
            <HugeiconsIcon icon={Menu03Icon} size={16} />
          </div>
        </div>
        <div className={cn("relative h-16.5 w-full gap-10!", PILL)}>
          <div className="flex w-full max-w-[35%] items-center gap-3">
            <div className="wora-ts relative aspect-square size-11 cursor-pointer hover:origin-bottom-right hover:scale-200">
              <Image
                src={cover ? convertFileSrc(cover) : "/album.png"}
                alt="scroll-indicator"
                fill
                className="rounded-xl"
              />
            </div>
            <div className="flex w-full flex-col overflow-hidden mask-r-from-75% text-nowrap">
              <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                {music?.title}
              </p>
              <p className="text-xs text-foreground/50">{music?.artist}</p>
            </div>
          </div>
          <div className="wora-ts relative flex h-full w-full flex-col items-center justify-end gap-1.5 px-2 py-px">
            <div className="absolute top-0 flex origin-bottom items-center justify-center gap-6 [&>svg]:cursor-pointer [&>svg]:text-foreground/50 [&>svg]:hover:text-foreground">
              <HugeiconsIcon icon={ShuffleIcon} className="mr-6" size={14} />
              <HugeiconsIcon
                icon={Backward02Icon}
                size={18}
                onClick={async () => {
                  // The backend picks restart vs. step back; the poll keeps the UI in step.
                  await commands.previous();
                }}
              />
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
              <HugeiconsIcon
                icon={Forward02Icon}
                size={18}
                onClick={async () => {
                  await commands.next();
                }}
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
              onValueChange={(v) => {
                const next = Array.isArray(v) ? (v[0] ?? 0) : (v ?? 0);
                setPosition(next);
              }}
              onValueCommitted={async (v: number | readonly number[]) => {
                const target = Array.isArray(v) ? (v[0] ?? 0) : (v ?? 0);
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
