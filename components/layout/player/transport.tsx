"use client";

import {
  Backward02Icon,
  Forward02Icon,
  HeartAddIcon,
  PauseIcon,
  PlayIcon,
  ShuffleIcon,
} from "@hugeicons-pro/core-bulk-rounded";
import { HugeiconsIcon } from "@hugeicons/react";
import { convertFileSrc } from "@tauri-apps/api/core";
import Image from "next/image";

import {
  commands,
  type FileTags,
  type MusicTags,
  type TrackMetadata,
} from "@/bindings";
import { Slider, sliderValue } from "@/components/ui/slider";
import { cn, convertTime } from "@/lib/utils";

import { PILL } from "./pill";

// @hiaaryan: The player proper: what is playing, the transport, and where you are in it.
export function Transport({
  music,
  file,
  cover,
  playing,
  position,
  setPosition,
  onScrub,
}: {
  music: MusicTags;
  file: FileTags | undefined;
  cover: TrackMetadata["cover"];
  playing: boolean;
  position: number;
  setPosition: (seconds: number) => void;
  // @hiaaryan: True while the handle is held, so the position poll stands down.
  onScrub: (active: boolean) => void;
}) {
  return (
    <div className={cn("relative h-16.5 w-full gap-10!", PILL)}>
      <div className="flex w-full max-w-[35%] items-center gap-3">
        <div className="wora-ts relative aspect-square size-11 cursor-pointer hover:origin-bottom-right hover:scale-200">
          <Image
            src={cover ? convertFileSrc(cover) : "/album.png"}
            alt=""
            fill
            className="rounded-xl"
          />
        </div>
        <div className="flex w-full flex-col overflow-hidden mask-r-from-75% text-nowrap">
          <p className="flex items-center gap-2 text-sm font-medium text-foreground">
            {music.title}
          </p>
          <p className="text-xs text-foreground/50">{music.artist}</p>
        </div>
      </div>

      <div className="wora-ts relative flex h-full w-full flex-col items-center justify-end gap-1.5 px-2 py-px">
        <div className="absolute top-0 flex origin-bottom items-center justify-center gap-6 [&>svg]:cursor-pointer [&>svg]:text-foreground/50 [&>svg]:hover:text-foreground">
          <HugeiconsIcon icon={ShuffleIcon} className="mr-6" size={14} />
          <HugeiconsIcon
            icon={Backward02Icon}
            size={18}
            // @hiaaryan: The backend picks restart vs. step back; the poll keeps the UI in step.
            onClick={() => void commands.previous()}
          />
          <HugeiconsIcon
            icon={playing ? PauseIcon : PlayIcon}
            onClick={() => {
              // @hiaaryan: `playback-change` flips the icon, so nothing is set here.
              void (playing ? commands.pause() : commands.play());
            }}
            size={20}
          />
          <HugeiconsIcon
            icon={Forward02Icon}
            size={18}
            onClick={() => void commands.next()}
          />
          <HugeiconsIcon icon={HeartAddIcon} className="ml-4" size={14} />
        </div>

        <div className="flex w-full items-center justify-between font-mono text-xs text-foreground/50">
          <p>{convertTime(position)}</p>
          <p>{convertTime(file?.duration)}</p>
        </div>

        <Slider
          value={[position]}
          min={0}
          // @hiaaryan: Base UI rejects max <= min, and duration is absent until a track loads.
          max={Math.max(file?.duration ?? 0, 1)}
          step={1}
          className="w-full"
          onValueChange={(v) => {
            onScrub(true);
            setPosition(sliderValue(v));
          }}
          onValueCommitted={(v) => {
            const target = sliderValue(v);
            setPosition(target);
            onScrub(false);
            void commands.seek(target);
          }}
        />
      </div>
    </div>
  );
}
