"use client";

import { motion } from "motion/react";

import { REVEAL_ON_MOUNT, revealTiming } from "@/lib/motion";

// @hiaaryan: The heading every page opens with, so titles sit in the same place throughout.
export function PageHeader({
  title,
  subtitle,
  delay = 0,
}: {
  title: string;
  subtitle?: string;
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
      {subtitle ? (
        <p className="font-mono text-xs opacity-30">{subtitle}</p>
      ) : null}
    </motion.div>
  );
}
