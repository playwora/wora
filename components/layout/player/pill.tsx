"use client";

import { HugeiconsIcon } from "@hugeicons/react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef } from "react";

import { BLUR_SWAP, PILL_SPRING } from "@/lib/motion";
import { cn } from "@/lib/utils";

// @hiaaryan: The one surface, whether static markup or a pill that motion resizes.
export const PILL =
  "flex items-center justify-between gap-2 rounded-3xl border-b-2 border-foreground/10 bg-foreground/7.5 p-3 backdrop-blur-3xl";

// @hiaaryan: A button, not a bare icon: an svg can carry neither a pseudo-element nor keyboard
// focus.
export const TOGGLE =
  "wora-ts relative flex cursor-pointer text-foreground/50 outline-none data-active:text-foreground";

// @hiaaryan: The same, with a line that grows in above the pill while on.
export const MARKED = `${TOGGLE} after:absolute after:inset-x-0.5 after:-top-3.5 after:h-0.5 after:scale-x-0 after:rounded-full after:bg-foreground after:opacity-0 after:transition-[opacity,scale] after:duration-300 after:ease-out data-active:after:scale-x-100 data-active:after:opacity-100`;

// @hiaaryan: The one surface that pops open, and how: every menu and panel grows from where
// it was opened and fades, quickly, on the same curve.
export const POPUP =
  "relative flex origin-(--transform-origin) flex-col rounded-3xl border-b-2 border-foreground/10 bg-neutral-900 transition-[scale,opacity] duration-200 ease-out outline-none data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0";

// @hiaaryan: A menu and one of its rows, the same wherever one opens.
// @hiaaryan: Where a pill's menu opens: above it, from its left edge, over everything.
export const ABOVE = {
  side: "top",
  align: "start",
  sideOffset: 20,
  className: "z-9999",
} as const;
export const MENU = `${POPUP} max-h-[50vh] min-w-56 overflow-y-auto p-1.5`;

export const MENU_ITEM =
  "wora-ts relative flex cursor-pointer items-center justify-between gap-6 rounded-2xl px-3 py-2.5 text-xs text-foreground/70 outline-none data-highlighted:text-foreground";

export const MENU_RULE = "mx-3 my-1.5 h-px shrink-0 bg-foreground/10";

// @hiaaryan: The one highlight a menu's rows share, put first in it. It slides to whichever
// row is highlighted, by pointer or by key, and fades only where none is.
export function Glide() {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const bar = ref.current;
    const menu = bar?.parentElement;
    if (!bar || !menu) return;

    const follow = () => {
      const row = menu.querySelector<HTMLElement>("[data-highlighted]");
      // @hiaaryan: From nowhere it arrives in place: only a move between rows is a slide.
      const arriving = row && bar.style.opacity !== "1";
      bar.style.transitionProperty = arriving ? "opacity" : "";

      if (row) {
        bar.style.translate = `${row.offsetLeft}px ${row.offsetTop}px`;
        bar.style.width = `${row.offsetWidth}px`;
        bar.style.height = `${row.offsetHeight}px`;
      }
      bar.style.opacity = row ? "1" : "0";
    };

    const watch = new MutationObserver(follow);
    watch.observe(menu, {
      subtree: true,
      attributeFilter: ["data-highlighted"],
    });
    return () => watch.disconnect();
  }, []);

  return (
    <span
      ref={ref}
      aria-hidden
      className="pointer-events-none absolute top-0 left-0 rounded-2xl bg-foreground/10 opacity-0 transition-[translate,width,height,opacity] duration-200 ease-out"
    />
  );
}

export function Pill({
  className,
  ...props
}: React.ComponentProps<typeof motion.div>) {
  return (
    <motion.div
      transition={PILL_SPRING}
      className={cn(PILL, className)}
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
