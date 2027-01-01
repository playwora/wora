"use client";

import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";

import { Mark } from "@/components/ui/mark";
import { useTauriEvent } from "@/lib/events";
import { revealTiming } from "@/lib/motion";
import { useSignal } from "@/lib/signal";

// @hiaaryan: The room opens first and the words blur in after; going, the words blur out
// first and the room closes after. So the words are never seen overhanging a closing room.
const ROOM = {
  shut: { width: 0, transition: revealTiming(0.2) },
  open: { width: "auto", transition: revealTiming() },
};
const WORDS = {
  shut: { opacity: 0, filter: "blur(8px)", transition: { duration: 0.25 } },
  open: { opacity: 1, filter: "blur(0px)", transition: revealTiming(0.3) },
};

// @hiaaryan: The strip the main window is dragged by. What it shows takes no clicks: Tauri
// moves the window only when the strip itself is what was pressed.
export default function TitleBar({ name = "Wora" }: { name?: string }) {
  // @hiaaryan: A window opened mid-song has heard no event, so its address says it is playing.
  const [playing, setPlaying] = useState(
    () => globalThis.location?.search === "?playing",
  );

  useTauriEvent<{ playing: boolean }>("playback-change", (playback) =>
    setPlaying(playback.playing),
  );

  const perfect = useSignal()?.perfect;

  return (
    <div
      data-tauri-drag-region
      className="absolute top-0 z-999 flex w-full items-center justify-center gap-2 py-4 *:pointer-events-none"
    >
      <Mark loading={playing} className="w-5" />
      <span className="flex items-center text-xs whitespace-nowrap">
        {name}
        {/* @hiaaryan: Lit only while nothing touches the samples. Padded as the lyric lines
            are: a filter draws only the box, and a glow that overhangs it is cut square. */}
        <AnimatePresence>
          {perfect ? (
            <motion.span
              variants={ROOM}
              initial="shut"
              animate="open"
              exit="shut"
            >
              <motion.span
                variants={WORDS}
                data-text="Bit-perfect"
                className="wora-shimmer -mx-1 -my-3 inline-block p-3 text-[10px] tracking-widest uppercase"
              >
                Bit-perfect
              </motion.span>
            </motion.span>
          ) : null}
        </AnimatePresence>
      </span>
    </div>
  );
}
