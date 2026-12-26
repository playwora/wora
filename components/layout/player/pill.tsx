"use client";

import { HugeiconsIcon } from "@hugeicons/react";
import { AnimatePresence, motion } from "motion/react";

import { BLUR_SWAP, PILL_SPRING } from "@/lib/motion";
import { cn } from "@/lib/utils";

const PILL_BASE =
  "flex items-center justify-between gap-2 rounded-3xl border-b-2 border-foreground/10 bg-foreground/10 p-3 backdrop-blur-3xl";

// @hiaaryan: The same surface for static markup, which cannot carry motion's transition.
export const PILL = `wora-ts ${PILL_BASE}`;

// @hiaaryan: A button, not a bare icon: an svg can carry neither a pseudo-element nor keyboard
// focus.
export const TOGGLE =
  "wora-ts relative flex cursor-pointer text-foreground/50 outline-none data-active:text-foreground";

// @hiaaryan: The same, with a line that grows in above the pill while on.
export const MARKED = `${TOGGLE} after:absolute after:inset-x-0.5 after:-top-3.5 after:h-0.5 after:scale-x-0 after:rounded-full after:bg-foreground after:opacity-0 after:transition-[opacity,scale] after:duration-300 after:ease-apple data-active:after:scale-x-100 data-active:after:opacity-100`;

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
