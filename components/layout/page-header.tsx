"use client";

import { motion } from "motion/react";

import { REVEAL_ON_MOUNT, revealTiming } from "@/lib/motion";

// @hiaaryan: A page's pill buttons; each adds only its own spacing and states.
export const CHIP =
  "flex w-fit cursor-pointer items-center gap-2 rounded-full bg-foreground/10 px-4 py-2 text-xs transition-colors duration-300 hover:bg-foreground/15 disabled:pointer-events-none disabled:opacity-40";

// @hiaaryan: The heading every page opens with, so titles sit in the same place throughout.
// Always with a line under the title; `children` are what the page does, at its right.
export function PageHeader({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children?: React.ReactNode;
}) {
  return (
    <motion.div
      {...REVEAL_ON_MOUNT}
      transition={revealTiming()}
      className="flex items-end justify-between"
    >
      <div className="flex flex-col gap-1">
        <p className="text-2xl">{title}</p>
        <p className="font-mono text-xs opacity-30">{subtitle}</p>
      </div>
      {children}
    </motion.div>
  );
}
