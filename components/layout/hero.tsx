"use client";

import { ArrowLeft01Icon } from "@hugeicons-pro/core-solid-rounded";
import { HugeiconsIcon } from "@hugeicons/react";
import { motion } from "motion/react";
import Image from "next/image";
import { useRouter } from "next/navigation";

import { CHIP } from "@/components/layout/page-header";
import { Mosaic } from "@/components/ui/cover";
import { REVEAL_ON_MOUNT, revealTiming } from "@/lib/motion";
import { artSrc, cn, convertTime } from "@/lib/utils";

// @hiaaryan: How an album or a playlist opens: its art blurred behind, then the art beside
// what it is. `facts` lead the count and length of `songs`; `children` are its buttons.
export function Hero({
  kind,
  title,
  subtitle,
  facts = [],
  songs,
  covers,
  children,
}: {
  kind: string;
  title: string;
  subtitle?: string;
  facts?: (string | number | null | undefined)[];
  songs: { duration: number | null }[];
  covers: string[];
  children: React.ReactNode;
}) {
  const router = useRouter();
  const total = songs.reduce((sum, song) => sum + (song.duration ?? 0), 0);
  const count = `${songs.length} ${songs.length === 1 ? "song" : "songs"}`;

  return (
    <>
      {covers.length > 0 ? (
        <div className="wora-dome pointer-events-none fixed inset-x-0 top-0 -z-10 aspect-3/1 overflow-hidden">
          <Image
            src={artSrc(covers[0])}
            alt=""
            aria-hidden
            fill
            className="scale-110 object-cover object-bottom blur-2xl"
          />
        </div>
      ) : null}
      <motion.button
        type="button"
        {...REVEAL_ON_MOUNT}
        transition={revealTiming()}
        onClick={() => router.back()}
        className={cn(CHIP, "-mb-2")}
      >
        <HugeiconsIcon icon={ArrowLeft01Icon} size={14} />
        Back
      </motion.button>

      <motion.div
        {...REVEAL_ON_MOUNT}
        transition={revealTiming(0.05)}
        className="flex items-end gap-8"
      >
        <Mosaic covers={covers} className="size-56 rounded-3xl" />
        <div className="flex flex-col gap-2">
          {/* @hiaaryan: The title and subtitle are the thing's own; this says what kind it is. */}
          <p className="font-mono text-xs opacity-30">{kind}</p>
          <p className="text-2xl">{title}</p>
          {subtitle ? <p className="text-xs opacity-50">{subtitle}</p> : null}
          <p className="font-mono text-xs opacity-30">
            {[...facts.filter(Boolean), count, convertTime(total)].join(" · ")}
          </p>
          <div className="mt-2 flex gap-2">{children}</div>
        </div>
      </motion.div>
    </>
  );
}
