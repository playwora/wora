"use client";

import { motion } from "motion/react";

import { REVEAL_ON_MOUNT, revealTiming } from "@/lib/motion";

// @hiaaryan: A page's pill buttons; each adds only its own spacing and states.
export const CHIP =
  "flex w-fit cursor-pointer items-center gap-2 rounded-full bg-foreground/10 px-4 py-2 text-xs transition-colors duration-300 hover:bg-foreground/15";

// @hiaaryan: The heading every page opens with, so titles sit in the same place throughout.
// Always with a line under the title, so every page starts at the same height.
export function PageHeader({
  title,
  subtitle,
  delay = 0,
}: {
  title: string;
  subtitle: string;
  // @hiaaryan: Lets a page stagger its header behind something that reveals first.
  delay?: number;
}) {
  return (
    <motion.div
      {...REVEAL_ON_MOUNT}
      transition={revealTiming(delay)}
      className="flex flex-col gap-1"
    >
      <p className="text-2xl">{title}</p>
      <p className="font-mono text-xs opacity-30">{subtitle}</p>
    </motion.div>
  );
}
