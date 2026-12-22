"use client";

import { motion } from "motion/react";

import { openSearch } from "@/components/layout/search";
import { FIELD, FieldLines } from "@/components/ui/field";
import { REVEAL_ON_MOUNT, revealTiming } from "@/lib/motion";
import { cn } from "@/lib/utils";

// @hiaaryan: `h-full` is the scroll viewport's content box, so the pill centres in what is visible.
export default function Home() {
  return (
    <div className="flex h-full w-full items-center justify-center">
      <motion.div
        {...REVEAL_ON_MOUNT}
        transition={revealTiming()}
        className="relative w-full max-w-lg"
      >
        {/* @hiaaryan: A trigger wearing the field's clothes: `readOnly` so the typing happens
            in the palette's own input, which is this same pill one layer up. */}
        <input
          type="text"
          readOnly
          placeholder="Search your library"
          aria-label="Search your library"
          onClick={openSearch}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") openSearch();
          }}
          className={cn(
            FIELD,
            "cursor-pointer to-foreground/10 backdrop-blur-3xl placeholder:text-foreground/20",
          )}
        />

        <FieldLines />
      </motion.div>
    </div>
  );
}
