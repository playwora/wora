"use client";

import { Menu } from "@base-ui/react/menu";
import { Speaker01Icon, Tick02Icon } from "@hugeicons-pro/core-bulk-rounded";
import { HugeiconsIcon } from "@hugeicons/react";
import { memo, useCallback, useEffect, useState } from "react";

import { commands, type Output as Device } from "@/bindings";
import { Switch } from "@/components/ui/switch";
import { chooseOutput, type OutputChoice } from "@/lib/output";
import { saved } from "@/lib/saved";
import { useSignal } from "@/lib/signal";
import { cn } from "@/lib/utils";

import { Glide, MARKED, MENU, MENU_ITEM as ITEM } from "./pill";

const TICK = <HugeiconsIcon icon={Tick02Icon} size={14} />;

const [useReplayGain, setReplayGain] = saved("wora:replaygain", false);

// @hiaaryan: A menu row that is on or off, and the switch only shows it: the row takes the
// click and the key. Inset as far as the rows in the well, so every label lines up.
function Toggle({
  children,
  ...props
}: React.ComponentProps<typeof Menu.CheckboxItem>) {
  return (
    <Menu.CheckboxItem className={`${ITEM} mx-1`} {...props}>
      {children}
      <Switch
        checked={props.checked}
        readOnly
        tabIndex={-1}
        className="pointer-events-none"
      />
    </Menu.CheckboxItem>
  );
}

export const Output = memo(function Output({
  choice,
}: {
  choice: OutputChoice;
}) {
  const [devices, setDevices] = useState<Device[]>([]);

  const load = useCallback(
    () =>
      void commands.outputs().then(setDevices, () => {
        // @hiaaryan: The list it already has is still the best one to show.
      }),
    [],
  );

  const signal = useSignal();
  const levelled = useReplayGain();
  // @hiaaryan: The backend starts without it, and hears of it here on launch and on a change.
  useEffect(() => void commands.replaygain(levelled), [levelled]);

  // @hiaaryan: Read before the first open, so the menu opens at full size, and again on every open.
  useEffect(load, [load]);

  return (
    <Menu.Root onOpenChange={(open) => open && load()}>
      <Menu.Trigger
        aria-label="Audio output"
        data-active={choice.exclusive || undefined}
        // @hiaaryan: The line over it turns gold while the samples reach the device untouched.
        data-perfect={signal?.perfect || undefined}
        className={cn(MARKED, "data-perfect:after:bg-amber-300")}
      >
        <HugeiconsIcon icon={Speaker01Icon} size={16} />
      </Menu.Trigger>

      <Menu.Portal>
        <Menu.Positioner
          side="top"
          align="start"
          sideOffset={20}
          className="z-9999"
        >
          <Menu.Popup className={MENU}>
            <Glide />
            {/* @hiaaryan: The devices take the top of the card in a lighter shade, out to its
                edges; the switches stand on the card below. */}
            <Menu.RadioGroup
              className="-mx-1.5 -mt-1.5 mb-1.5 rounded-b-[1.25rem] bg-neutral-800 p-2.5"
              value={choice.device ?? ""}
              onValueChange={(device: string) =>
                chooseOutput({ ...choice, device: device || null })
              }
            >
              <Menu.RadioItem value="" className={ITEM}>
                System default
                <Menu.RadioItemIndicator>{TICK}</Menu.RadioItemIndicator>
              </Menu.RadioItem>

              {devices.map((device) => (
                <Menu.RadioItem
                  key={device.id}
                  value={device.id}
                  className={ITEM}
                >
                  {device.name}
                  <Menu.RadioItemIndicator>{TICK}</Menu.RadioItemIndicator>
                </Menu.RadioItem>
              ))}
            </Menu.RadioGroup>

            <Toggle
              checked={choice.exclusive}
              onCheckedChange={(exclusive) =>
                chooseOutput({ ...choice, exclusive })
              }
            >
              Exclusive mode
            </Toggle>

            {/* @hiaaryan: Offered only where the playing track has a level to play at. */}
            {signal?.replaygain ? (
              <Toggle checked={levelled} onCheckedChange={setReplayGain}>
                ReplayGain
              </Toggle>
            ) : null}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
});
