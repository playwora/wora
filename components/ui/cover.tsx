"use client";

import Image from "next/image";

import { artSrc, cn } from "@/lib/utils";

// @hiaaryan: Album art with its fallback. The wrapper carries the size and the radius, and
// `overflow-hidden` clips the fill image to it, so one component covers every size in the app.
export function Cover({
  src,
  className,
  loading,
}: {
  src?: string | null;
  className?: string;
  loading?: "eager";
}) {
  return (
    <div
      className={cn(
        "relative aspect-square shrink-0 overflow-hidden",
        className,
      )}
    >
      <Image
        src={artSrc(src)}
        alt=""
        fill
        loading={loading}
        className="object-cover"
      />
    </div>
  );
}

// @hiaaryan: A playlist's art: four of its covers once it has four, and until then its first.
// A caller can size the gaps to suit.
export function Mosaic({
  covers,
  className,
}: {
  covers: string[];
  className?: string;
}) {
  // @hiaaryan: Read at once: this art opens a page or heads a list, never far down one.
  if (covers.length < 4)
    return <Cover src={covers[0]} className={className} loading="eager" />;

  return (
    <div
      className={cn(
        "grid aspect-square shrink-0 grid-cols-2 gap-1.5 overflow-hidden p-1.5 *:rounded-2xl",
        className,
      )}
    >
      {covers.slice(0, 4).map((cover) => (
        <Cover key={cover} src={cover} loading="eager" />
      ))}
    </div>
  );
}
