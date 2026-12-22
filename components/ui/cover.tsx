"use client";

import { convertFileSrc } from "@tauri-apps/api/core";
import Image from "next/image";

import { cn } from "@/lib/utils";

// @hiaaryan: Album art with its fallback. The wrapper carries the size and the radius, and
// `overflow-hidden` clips the fill image to it, so one component covers every size in the app.
export function Cover({
  src,
  className,
}: {
  src?: string | null;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "relative aspect-square shrink-0 overflow-hidden",
        className,
      )}
    >
      <Image
        src={src ? convertFileSrc(src) : "/album.png"}
        alt=""
        fill
        sizes="96px"
        loading="lazy"
        decoding="async"
        className="object-cover"
        unoptimized
      />
    </div>
  );
}
