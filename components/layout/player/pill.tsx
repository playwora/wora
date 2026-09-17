"use client";

import { HugeiconsIcon } from "@hugeicons/react";
import { AnimatePresence, motion } from "motion/react";

import { BLUR_SWAP, PILL_SPRING } from "@/lib/motion";
import { cn } from "@/lib/utils";

// @hiaaryan: The player's one surface; every floating control is cut from it.
export const PILL_BASE =
  "flex items-center justify-between gap-2 rounded-3xl border-b-2 border-foreground/10 bg-foreground/10 p-3 backdrop-blur-3xl";

// @hiaaryan: The same surface for static markup, which cannot carry motion's transition.
export const PILL = `wora-ts ${PILL_BASE}`;

export function Pill({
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

// @hiaaryan: Swaps its label under a blur, and the pill resizes around the new width.
export function FormatBadge({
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
