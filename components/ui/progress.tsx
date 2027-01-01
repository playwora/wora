"use client";

import { Progress } from "@base-ui/react/progress";
import { motion } from "motion/react";

import { BLUR_SWAP } from "@/lib/motion";
import { cn } from "@/lib/utils";

// @hiaaryan: How far a library scan has got, wherever one is started from.
export function Syncing({
  value = null,
  className,
}: {
  value?: number | null;
  className?: string;
}) {
  return (
    <motion.div
      {...BLUR_SWAP}
      className={cn("flex w-64 items-center gap-4 text-xs", className)}
    >
      <span className="text-nowrap opacity-50">Synchronizing Library</span>
      <Progress.Root className="w-full" value={value}>
        <Progress.Track className="h-1.5 w-full overflow-hidden rounded-full bg-foreground/10 will-change-transform">
          <Progress.Indicator className="wora-ts absolute rounded-full bg-foreground ease-in-out!" />
        </Progress.Track>
      </Progress.Root>
    </motion.div>
  );
}
