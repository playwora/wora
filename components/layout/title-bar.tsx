"use client";

import { useState } from "react";

import { Mark } from "@/components/ui/mark";
import { useTauriEvent } from "@/lib/events";

// @hiaaryan: Clicks pass through it, to whatever the window is dragged by underneath.
export default function TitleBar({ name = "Wora" }: { name?: string }) {
  // @hiaaryan: A window opened mid-song has heard no event, so its address says it is playing.
  const [playing, setPlaying] = useState(
    () => globalThis.location?.search === "?playing",
  );

  useTauriEvent<{ playing: boolean }>("playback-change", (playback) =>
    setPlaying(playback.playing),
  );

  return (
    <div className="pointer-events-none absolute top-0 z-999 flex w-full items-center justify-center gap-2 py-4">
      <Mark loading={playing} className="w-5" />
      <span className="text-xs">{name}</span>
    </div>
  );
}
