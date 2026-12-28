"use client";

import Image from "next/image";

import { artSrc, cn } from "@/lib/utils";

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
      <Image src={artSrc(src)} alt="" fill className="object-cover" />
    </div>
  );
}
