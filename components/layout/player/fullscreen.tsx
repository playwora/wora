"use client";

import { CollapseIcon } from "@hugeicons-pro/core-solid-rounded";
import { HugeiconsIcon } from "@hugeicons/react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { AnimatePresence, motion } from "motion/react";
import Image from "next/image";
import { useEffect, useRef } from "react";

import type { FileTags, MusicTags, TrackMetadata } from "@/bindings";
import { BLUR_SWAP, REVEAL_ON_MOUNT, revealTiming } from "@/lib/motion";

import { Buttons, Scrubber } from "./controls";

// @hiaaryan: How long the pointer has to sit still before it is put away.
const IDLE_MS = 2500;

// @hiaaryan: Whatever is inside fades across to its replacement when `id` changes, so a new
// track's cover and colour arrive over the old ones rather than in place of them.
function Swap({
  id,
  className,
  children,
}: {
  id: string;
  className: string;
  children: React.ReactNode;
}) {
  return (
    <AnimatePresence initial={false}>
      <motion.div
        key={id}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.8 }}
        className={className}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

// @hiaaryan: The player over the whole screen: the cover with the controls under it on one
// side, the lyrics on the other.
export function Fullscreen({
  open,
  onClose,
  music,
  file,
  cover,
  playing,
  position,
  setPosition,
  onScrub,
  children,
}: {
  open: boolean;
  onClose: () => void;
  music: MusicTags;
  file: FileTags | undefined;
  cover: TrackMetadata["cover"];
  playing: boolean;
  position: number;
  setPosition: (seconds: number) => void;
  onScrub: (active: boolean) => void;
  // @hiaaryan: The lyrics, in whichever state the lookup is in.
  children: React.ReactNode;
}) {
  // @hiaaryan: The window goes to the OS's own full screen with the view and comes back with
  // it. The fade to black around each move is the veil's doing.
  useEffect(() => {
    if (!open) return;

    const appWindow = getCurrentWindow();
    void appWindow.setFullscreen(true);

    return () => void appWindow.setFullscreen(false);
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  // @hiaaryan: The pointer goes away once it stops moving, as in a video player, and comes
  // back the moment it moves. An attribute and not state: nothing here needs to re-render.
  const view = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = view.current;
    if (!open || !node) return;

    let timer = 0;

    const stir = () => {
      delete node.dataset.idle;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => (node.dataset.idle = ""), IDLE_MS);
    };

    stir();
    window.addEventListener("pointermove", stir);
    window.addEventListener("pointerdown", stir);

    return () => {
      window.clearTimeout(timer);
      delete node.dataset.idle;
      window.removeEventListener("pointermove", stir);
      window.removeEventListener("pointerdown", stir);
    };
  }, [open]);

  const art = cover ? convertFileSrc(cover) : "/album.png";

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          key="fullscreen"
          ref={view}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.5 }}
          // @hiaaryan: On every descendant too, and forced: the buttons set a cursor of
          // their own, which would otherwise win wherever the pointer came to rest.
          className="fixed inset-0 z-1000 overflow-hidden bg-background data-idle:cursor-none data-idle:**:cursor-none!"
        >
          {/* @hiaaryan: The cover again, blurred out to the edges of the screen, so the view
              takes its colour from the record that is playing. */}
          <Swap id={art} className="pointer-events-none absolute inset-0">
            <Image
              src={art}
              alt=""
              fill
              unoptimized
              className="scale-125 object-cover opacity-35 blur-3xl saturate-150"
            />
          </Swap>

          <button
            type="button"
            aria-label="Exit full screen"
            onClick={onClose}
            className="wora-ts absolute top-8 right-8 z-10 flex size-10 cursor-pointer items-center justify-center rounded-full bg-foreground/10 text-foreground/50 hover:bg-foreground/15 hover:text-foreground"
          >
            <HugeiconsIcon icon={CollapseIcon} size={18} />
          </button>

          {/* @hiaaryan: The row is given its size outright. Left to size itself it measures
              the lyrics column by its content — every line plus a screen of padding — and
              grows to that, taking both columns off the screen with it. */}
          <div className="relative grid h-full w-full grid-cols-2 grid-rows-1 items-center gap-[4vw] px-[6vw]">
            <motion.div
              {...REVEAL_ON_MOUNT}
              transition={revealTiming(0.1)}
              className="mx-auto flex w-[min(52vh,34vw)] flex-col gap-7"
            >
              <div className="relative aspect-square w-full overflow-hidden rounded-4xl shadow-2xl shadow-background/50">
                <Swap id={art} className="absolute inset-0">
                  <Image
                    src={art}
                    alt=""
                    fill
                    unoptimized
                    className="object-cover"
                  />
                </Swap>
              </div>

              {/* @hiaaryan: Clipped sideways only, so the swap's blur is not cut off above and below. */}
              <div className="relative overflow-x-clip mask-r-from-85% text-nowrap">
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.div
                    key={file?.path ?? "none"}
                    {...BLUR_SWAP}
                    className="flex flex-col gap-1"
                  >
                    <p className="text-2xl font-semibold">{music.title}</p>
                    <p className="text-base text-foreground/50">
                      {music.artist}
                    </p>
                  </motion.div>
                </AnimatePresence>
              </div>

              <div className="flex w-full flex-col-reverse gap-2">
                <Scrubber
                  position={position}
                  duration={file?.duration}
                  setPosition={setPosition}
                  onScrub={onScrub}
                />
              </div>

              <Buttons
                playing={playing}
                big
                className="w-full justify-between"
              />
            </motion.div>

            {/* @hiaaryan: No reveal here. The view fades itself in, and motion leaves the
                reveal's `filter` on the element afterwards, over every lyric layer. */}
            <div className="h-full min-h-0 w-full mask-y-from-70%">
              {children}
            </div>
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
