"use client";

import { BorderBeam } from "border-beam";
import { motion } from "motion/react";
import { useState } from "react";

import { REVEAL_DURATION, REVEAL_EASE, REVEAL_ON_MOUNT } from "@/lib/motion";

export default function Home() {
  const [query, setQuery] = useState("");

  // @hiaaryan: `h-full` is the scroll viewport's content box, so the pill centres in what is visible.
  return (
    <div className="flex h-full w-full items-center justify-center">
      <motion.div
        {...REVEAL_ON_MOUNT}
        transition={{ duration: REVEAL_DURATION, ease: REVEAL_EASE }}
        className="relative w-full max-w-lg"
      >
        <BorderBeam size="line">
          <input
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search your library"
            aria-label="Search your library"
            className="h-20 w-full rounded-full border-none bg-linear-to-b from-background to-foreground/7.5 px-10 text-2xl shadow-2xl shadow-background/50 backdrop-blur-3xl select-text placeholder:text-foreground/20 focus:outline-none"
          />
        </BorderBeam>
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-10 top-0 h-px bg-foreground/20 mask-x-from-60%"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-10 bottom-0 h-px bg-foreground/40 mask-x-from-60%"
        />
      </motion.div>
    </div>
  );
}
