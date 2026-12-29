"use client";

import { Menu } from "@base-ui/react/menu";
import { Switch } from "@base-ui/react/switch";
import { Speaker01Icon, Tick02Icon } from "@hugeicons-pro/core-bulk-rounded";
import { HugeiconsIcon } from "@hugeicons/react";
import { memo, useCallback, useEffect, useState } from "react";

import { commands, type Output as Device } from "@/bindings";
import { chooseOutput, type OutputChoice } from "@/lib/output";
import { saved } from "@/lib/saved";
import { useSignal } from "@/lib/signal";
import { cn } from "@/lib/utils";

import { MARKED, MENU, MENU_ITEM as ITEM, MENU_RULE } from "./pill";

const TICK = <HugeiconsIcon icon={Tick02Icon} size={14} />;

const [useReplayGain, setReplayGain] = saved("wora:replaygain", false);

// @hiaaryan: A menu row that is on or off. The row is what is clicked and reached by key;
// the switch only shows it, so it takes no click or focus of its own.
function Toggle({
  children,
  ...props
}: React.ComponentProps<typeof Menu.CheckboxItem>) {
  return (
    <Menu.CheckboxItem className={ITEM} {...props}>
      {children}
      <Switch.Root
        checked={props.checked}
        readOnly
        tabIndex={-1}
        className="pointer-events-none flex h-4 w-7 rounded-full bg-foreground/15 p-0.5 transition-colors duration-300 ease-out data-checked:bg-foreground"
      >
        <Switch.Thumb className="size-3 rounded-full bg-foreground transition-[translate,background-color] duration-300 ease-out data-checked:translate-x-3 data-checked:bg-background" />
      </Switch.Root>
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
            <Menu.RadioGroup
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

            <Menu.Separator className={MENU_RULE} />

            <Toggle
              checked={choice.exclusive}
              onCheckedChange={(exclusive) =>
                chooseOutput({ ...choice, exclusive })
              }
            >
              Exclusive mode
            </Toggle>

            <Toggle checked={levelled} onCheckedChange={setReplayGain}>
              ReplayGain
            </Toggle>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
});
