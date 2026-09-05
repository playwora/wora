import {
  AiMicIcon,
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
import { cn, convertTime } from "@/lib/utils";

import { View } from "./lyrics/lyrics";

/**
 * One spring for every badge transition, so things that enter, leave and shift
 * out of each other's way all share the same physical feel.
 */
const BADGE_SPRING = {
  type: "spring",
  stiffness: 420,
  damping: 34,
  mass: 0.9,
} as const;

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
  const [volume, setVolume] = useState(1);
  const [lyrics, setLyrics] = useState<Lyrics | undefined>(undefined);
  const [showLyrics, setShowLyrics] = useState(false);

  useEffect(() => {
    // `listen` resolves asynchronously, so an unmount before it settles would
    // otherwise leave the subscription live with nothing able to remove it —
    // and StrictMode's mount/unmount/mount makes that the normal case in dev,
    // producing a duplicate handler for every track change.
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

  const style = {
    player:
      "rounded-3xl wora-ts bg-foreground/10 flex p-3 flex items-center justify-between backdrop-blur-3xl border-b-2 border-foreground/10 gap-2 p-3",
  };

  return (
    <>
      <div
        className={cn(
          "absolute right-10 bottom-10 z-999 mx-auto flex w-full max-w-[24.3%] flex-col gap-2",
          showLyrics ? "block" : "hidden",
        )}
      >
        <div className={style.player}>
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
          {/* No `gap` here on purpose — a gap keeps reserving its 8px while
              the badge sits at `width: 0`, so the last of the movement only
              happened on unmount. The badge carries the spacing as a margin it
              animates away itself. */}
          <div className="flex h-full items-center">
            {/* `scale` gives the visual, `width` gives the room. Transforms do
                not affect layout, so scaling alone left the badge occupying its
                full width the whole way out and the volume pill only jumped
                once it unmounted. Animating width in step frees the space
                progressively, so the volume pill travels *with* the shrink.
                Both stay in flow (no `popLayout`) precisely so that reflow
                drives the neighbour rather than a separate spring.

                `overflow-hidden` with the pill at `w-max` inside keeps the
                label at its natural size while the wrapper narrows, instead of
                re-wrapping the text mid-animation.

                Deliberately no `opacity`: the pill is `backdrop-blur-2xl`, and
                any ancestor below full opacity is composited as an isolated
                group, leaving the backdrop filter nothing to sample — the frost
                would stay invisible and snap in at the end. The wrapper also
                sits outside the styled pill because that carries `wora-ts`, a
                500ms `transition-all` that would fight the spring for
                `transform`. */}
            <AnimatePresence initial={false}>
              {file?.lossless && (
                <motion.div
                  key="lossless"
                  initial={{ width: 0, scale: 0.3, marginRight: 0 }}
                  animate={{ width: "auto", scale: 1, marginRight: 8 }}
                  exit={{ width: 0, scale: 0.3, marginRight: 0 }}
                  transition={BADGE_SPRING}
                  className="h-full origin-left overflow-hidden"
                >
                  <div className={cn("relative h-full w-max", style.player)}>
                    <HugeiconsIcon icon={WaveTriangleIcon} size={18} />
                    <p className="text-xs">Lossless</p>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
            {/* Deliberately not a `layout` element: the badge's width spring
                already reflows this pill every frame, and a second spring
                chasing that moving target lagged behind and settled late. */}
            <div className={cn("group relative h-full w-fit", style.player)}>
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
          <div className={cn("relative h-full w-fit gap-4!", style.player)}>
            <HugeiconsIcon icon={InformationCircleIcon} size={16} />
            <HugeiconsIcon
              icon={AiMicIcon}
              size={16}
              onClick={() => setShowLyrics(!showLyrics)}
            />
            <HugeiconsIcon icon={Menu03Icon} size={16} />
          </div>
        </div>
        <div className={cn("relative h-16.5 w-full gap-10!", style.player)}>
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
                  // The backend decides between restarting the current track
                  // and stepping back, so there is nothing to mirror here — the
                  // position poll and `track-change` keep the UI in step.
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
              max={file?.duration ?? 0}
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
