"use client";

import { convertFileSrc } from "@tauri-apps/api/core";
import Image from "next/image";

import type { FileTags, MusicTags, TrackMetadata } from "@/bindings";
import { cn } from "@/lib/utils";

import { Buttons, Scrubber } from "./controls";
import { PILL } from "./pill";

export function Transport({
  music,
  file,
  cover,
  playing,
  position,
  setPosition,
  onScrub,
  onPreview,
  onExpand,
}: {
  music: MusicTags;
  file: FileTags | undefined;
  cover: TrackMetadata["cover"];
  playing: boolean;
  position: number;
  setPosition: (seconds: number) => void;
  // @hiaaryan: True while the handle is held, so the position poll stands down.
  onScrub: (active: boolean) => void;
  onPreview: (seconds: number | null) => void;
  onExpand: () => void;
}) {
  return (
    <div className={cn("relative h-16.5 w-full gap-10!", PILL)}>
      <div className="flex w-full max-w-[35%] items-center gap-3">
        <button
          type="button"
          aria-label="Open full screen"
          onClick={onExpand}
          className="wora-ts relative size-11 shrink-0 cursor-pointer hover:origin-bottom-right hover:scale-200"
        >
          <Image
            src={cover ? convertFileSrc(cover) : "/album.png"}
            alt=""
            fill
            className="rounded-xl"
          />
        </button>
        <div className="flex w-full flex-col overflow-hidden mask-r-from-75% text-nowrap">
          <p className="text-sm font-medium text-foreground">{music.title}</p>
          <p className="text-xs text-foreground/50">{music.artist}</p>
        </div>
      </div>

      <div className="relative flex h-full w-full flex-col items-center justify-end gap-1.5 px-2 py-px">
        <Buttons
          playing={playing}
          className="absolute top-0 gap-6 [&>svg:first-child]:mr-6 [&>svg:last-child]:ml-4"
        />

        <Scrubber
          position={position}
          duration={file?.duration}
          setPosition={setPosition}
          onScrub={onScrub}
          onPreview={onPreview}
        />
      </div>
    </div>
  );
}
