"use client";

import {
  AiMicIcon,
  AudioWave01Icon,
  Cosine01Icon,
  FullscreenIcon,
  InformationCircleIcon,
  Menu03Icon,
  VolumeHighIcon,
  WaveTriangleIcon,
} from "@hugeicons-pro/core-bulk-rounded";
import { HugeiconsIcon } from "@hugeicons/react";
import { LogicalPosition } from "@tauri-apps/api/dpi";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { AnimatePresence, motion } from "motion/react";
import { memo } from "react";

import { commands, type FileTags } from "@/bindings";
import { Slider, sliderValue } from "@/components/ui/slider";
import { clockPlaying } from "@/lib/clock";
import { BLUR_SWAP, PILL_SPRING } from "@/lib/motion";
import type { OutputChoice } from "@/lib/output";
import { cn, quality } from "@/lib/utils";

import { Equalizer } from "./equalizer";
import { Output } from "./output";
import { FormatBadge, PILL, Pill, TOGGLE } from "./pill";

export type PanelKind = "lyrics" | "queue" | null;

const VOLUME_VARIANTS = {
  open: { width: 112, marginLeft: 0, transition: PILL_SPRING },
  closed: {
    width: 0,
    marginLeft: -8,
    transition: { ...PILL_SPRING, bounce: 0 },
  },
};

// @hiaaryan: Each card icon's place along the pill: the mark above slides between these.
const STEP = 32;
const MARK = { lyrics: 0, queue: STEP };

const CARDS = [
  ["lyrics", AiMicIcon],
  ["queue", Menu03Icon],
] as const;

// @hiaaryan: How tall the scope and info windows open.
const TALL = 760;

// @hiaaryan: A window of its own. Asked for while open, it comes forward instead of a second.
async function show(
  label: string,
  title: string,
  width: number,
  height: number,
) {
  const open = await WebviewWindow.getByLabel(label);
  if (open) return void open.setFocus();

  new WebviewWindow(label, {
    url: clockPlaying() ? `/${label}?playing` : `/${label}`,
    title,
    width,
    height,
    backgroundColor: "#000",
    theme: "dark",
    hiddenTitle: true,
    titleBarStyle: "overlay",
    trafficLightPosition: new LogicalPosition(20, 25),
    resizable: false,
    maximizable: false,
  });
}

// @hiaaryan: Memoised: none of it depends on the position, which re-renders the player each second.
export const Toolbar = memo(function Toolbar({
  file,
  volume,
  setVolume,
  panel,
  setPanel,
  preview,
  onExpand,
  output,
}: {
  file: FileTags | undefined;
  volume: number;
  setVolume: (level: number) => void;
  panel: PanelKind;
  setPanel: React.Dispatch<React.SetStateAction<PanelKind>>;
  preview: string | undefined;
  onExpand: () => void;
  output: OutputChoice;
}) {
  const format = file ? quality(file) : "----";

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
          <div className="flex items-center gap-4">
            <Output choice={output} />
            <Equalizer />
            <HugeiconsIcon icon={VolumeHighIcon} size={16} />
          </div>
          <motion.div variants={VOLUME_VARIANTS} className="overflow-hidden">
            {/* @hiaaryan: Exclusive mode sends samples untouched, so there is no level to set
                here. */}
            <Slider
              className="wora-ts w-28 data-disabled:pointer-events-none data-disabled:opacity-40"
              disabled={output.exclusive}
              value={[output.exclusive ? 1 : volume]}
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

      {/* @hiaaryan: The slot is always here and takes only the room left over, so the pills never
          move. */}
      <div className="relative flex h-full min-w-0 flex-1 items-center justify-center px-4">
        <AnimatePresence mode="popLayout">
          {preview ? (
            <motion.p
              key={preview}
              dir="auto"
              {...BLUR_SWAP}
              className="max-w-full truncate text-xs"
            >
              {preview}
            </motion.p>
          ) : null}
        </AnimatePresence>
      </div>

      <div className="flex h-full items-center gap-2">
        <div className={cn(PILL, "h-full w-fit gap-4 text-foreground/50")}>
          <HugeiconsIcon
            icon={FullscreenIcon}
            size={16}
            className="cursor-pointer"
            onClick={onExpand}
          />
          <HugeiconsIcon
            icon={Cosine01Icon}
            size={16}
            className="cursor-pointer"
            onClick={() => show("visuals", "Wora Scope", 1200, TALL)}
          />
          <HugeiconsIcon
            icon={InformationCircleIcon}
            size={16}
            className="cursor-pointer"
            // @hiaaryan: A third as wide as this window is when asked.
            onClick={() => show("info", "Wora Info", innerWidth / 3, TALL)}
          />
        </div>

        <div className={cn(PILL, "relative h-full w-fit gap-4")}>
          <AnimatePresence>
            {panel ? (
              <motion.span
                initial={{ opacity: 0, scaleX: 0, x: MARK[panel] }}
                animate={{ opacity: 1, scaleX: 1, x: MARK[panel] }}
                exit={{ opacity: 0, scaleX: 0 }}
                transition={PILL_SPRING}
                className="pointer-events-none absolute -top-1.5 left-3.5 h-0.5 w-3 rounded-full bg-foreground"
              />
            ) : null}
          </AnimatePresence>
          {CARDS.map(([kind, icon]) => (
            <button
              key={kind}
              type="button"
              aria-label={kind}
              data-active={panel === kind || undefined}
              className={TOGGLE}
              onClick={() => setPanel((open) => (open === kind ? null : kind))}
            >
              <HugeiconsIcon icon={icon} size={16} />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
});
