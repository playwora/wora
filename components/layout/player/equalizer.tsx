"use client";

import { Popover } from "@base-ui/react/popover";
import { SlidersVerticalIcon } from "@hugeicons-pro/core-bulk-rounded";
import { HugeiconsIcon } from "@hugeicons/react";
import { memo, useEffect, useState } from "react";

import { commands } from "@/bindings";
import { Axis, LABEL, ladder, type Mark, percent } from "@/components/ui/axis";
import { Slider, sliderValue } from "@/components/ui/slider";
import { saved } from "@/lib/saved";
import { cn } from "@/lib/utils";

import { MARKED } from "./pill";

// @hiaaryan: The bands as the backend has them, and how far each one moves, in decibels.
const BANDS = ["31", "62", "125", "250", "500", "1k", "2k", "4k", "8k", "16k"];
const RANGE = 12;

const FLAT = BANDS.map(() => 0);

// @hiaaryan: A tick every 2 dB up the side, and one under the middle of each band.
const LEVELS = ladder(-RANGE, RANGE, 12, 3);
const PITCHES = BANDS.map((name, index): Mark => ({
  at: percent((index + 0.5) / BANDS.length),
  name,
}));

const [useGains, setGains] = saved("wora:equalizer", FLAT);

export const Equalizer = memo(function Equalizer() {
  const gains = useGains();
  // @hiaaryan: The gains while a handle is held: the backend hears of them once it is let go.
  const [held, setHeld] = useState<number[]>();
  const shown = held ?? gains;
  const flat = shown.every((gain) => gain === 0);

  // @hiaaryan: The backend starts flat, so it is told only of gains actually set.
  useEffect(() => {
    if (gains !== FLAT) void commands.equalize(gains);
  }, [gains]);

  return (
    <Popover.Root>
      <Popover.Trigger
        aria-label="Equalizer"
        data-active={!flat || undefined}
        className={MARKED}
      >
        <HugeiconsIcon icon={SlidersVerticalIcon} size={16} />
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Positioner
          side="top"
          align="start"
          sideOffset={20}
          className="z-9999"
        >
          <Popover.Popup className="flex origin-(--transform-origin) flex-col gap-5 rounded-3xl border-b-2 border-foreground/10 bg-foreground/10 p-5 backdrop-blur-3xl transition-[scale,opacity] duration-300 ease-apple outline-none data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0">
            <div className="flex justify-between">
              <p className={LABEL}>Equalizer</p>
              <button
                type="button"
                disabled={flat}
                onClick={() => setGains(FLAT)}
                className={cn(
                  LABEL,
                  "wora-ts cursor-pointer text-foreground/50 hover:text-foreground disabled:pointer-events-none disabled:opacity-40",
                )}
              >
                Flat
              </button>
            </div>

            {/* @hiaaryan: The margins are the room the two axes take outside the box. */}
            <div className="relative mb-10 ml-11 flex h-32">
              {BANDS.map((band, index) => (
                <Slider
                  key={band}
                  aria-label={`${band} Hz`}
                  orientation="vertical"
                  className="w-8"
                  min={-RANGE}
                  max={RANGE}
                  step={0.5}
                  value={shown[index]}
                  onValueChange={(gain) =>
                    setHeld(shown.with(index, sliderValue(gain)))
                  }
                  onValueCommitted={(gain) => {
                    setGains(shown.with(index, sliderValue(gain)));
                    setHeld(undefined);
                  }}
                />
              ))}
              <Axis side="left" marks={LEVELS} />
              <Axis side="below" marks={PITCHES} />
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
});
