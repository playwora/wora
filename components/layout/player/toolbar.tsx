"use client";

import {
  AiMicIcon,
  AudioWave01Icon,
  InformationCircleIcon,
  Menu03Icon,
  VolumeHighIcon,
  WaveTriangleIcon,
} from "@hugeicons-pro/core-bulk-rounded";
import { HugeiconsIcon } from "@hugeicons/react";
import { motion } from "motion/react";

import { commands, type FileTags } from "@/bindings";
import { Slider, sliderValue } from "@/components/ui/slider";
import { PILL_SPRING } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { FormatBadge, PILL, Pill } from "./pill";

export type PanelKind = "lyrics" | "queue" | null;

// @hiaaryan: The row above the player: what the file is, how loud, and which card is open.
export function Toolbar({
  file,
  volume,
  setVolume,
  panel,
  setPanel,
}: {
  file: FileTags | undefined;
  volume: number;
  setVolume: (level: number) => void;
  panel: PanelKind;
  setPanel: React.Dispatch<React.SetStateAction<PanelKind>>;
}) {
  const format = !file
    ? "----"
    : file.hi_res
      ? "Hi-Res Lossless"
      : file.lossless
        ? "Lossless"
        : "Lossy";

  return (
    <div className="flex h-8.5 w-full items-center justify-between gap-2">
      <div className="flex h-full items-center gap-2">
        <FormatBadge
          icon={file?.hi_res ? AudioWave01Icon : WaveTriangleIcon}
          label={format}
        />
        <Pill
          layout="position"
          initial="closed"
          animate="closed"
          whileHover="open"
          className="relative h-full w-fit"
        >
          <HugeiconsIcon icon={VolumeHighIcon} size={18} />
          <motion.div
            variants={{
              open: { width: 112, marginLeft: 0, transition: PILL_SPRING },
              closed: {
                width: 0,
                marginLeft: -8,
                transition: { ...PILL_SPRING, bounce: 0 },
              },
            }}
            className="overflow-hidden"
          >
            <Slider
              className="w-28"
              value={[volume]}
              min={0}
              max={1}
              step={0.01}
              // @hiaaryan: Dragging moves the handle only; a drag is hundreds of events.
              onValueChange={(v) => setVolume(sliderValue(v))}
              onValueCommitted={(v) => {
                const next = sliderValue(v);
                setVolume(next);
                void commands.volume(next);
              }}
            />
          </motion.div>
        </Pill>
      </div>

      <div className={cn("relative h-full w-fit gap-4!", PILL)}>
        <HugeiconsIcon icon={InformationCircleIcon} size={16} />
        <HugeiconsIcon
          icon={AiMicIcon}
          size={16}
          className={cn(
            "cursor-pointer",
            panel === "lyrics" ? "text-foreground" : "text-foreground/50",
          )}
          onClick={() =>
            setPanel((open) => (open === "lyrics" ? null : "lyrics"))
          }
        />
        <HugeiconsIcon
          icon={Menu03Icon}
          size={16}
          className={cn(
            "cursor-pointer",
            panel === "queue" ? "text-foreground" : "text-foreground/50",
          )}
          onClick={() =>
            setPanel((open) => (open === "queue" ? null : "queue"))
          }
        />
      </div>
    </div>
  );
}
