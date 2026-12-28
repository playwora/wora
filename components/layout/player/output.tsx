"use client";

import { Menu } from "@base-ui/react/menu";
import { Speaker01Icon, Tick02Icon } from "@hugeicons-pro/core-bulk-rounded";
import { HugeiconsIcon } from "@hugeicons/react";
import { memo, useCallback, useEffect, useState } from "react";

import { commands, type Output as Device } from "@/bindings";
import { chooseOutput, type OutputChoice } from "@/lib/output";

import { MARKED } from "./pill";

const ITEM =
  "wora-ts flex cursor-pointer items-center justify-between gap-6 rounded-2xl px-3 py-2 text-xs text-foreground/70 outline-none data-highlighted:bg-foreground/10 data-highlighted:text-foreground";

const TICK = <HugeiconsIcon icon={Tick02Icon} size={14} />;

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

  // @hiaaryan: Read before the first open, so the menu opens at full size, and again on every open.
  useEffect(load, [load]);

  return (
    <Menu.Root onOpenChange={(open) => open && load()}>
      <Menu.Trigger
        aria-label="Audio output"
        data-active={choice.exclusive || undefined}
        className={MARKED}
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
          <Menu.Popup className="flex max-h-[50vh] min-w-56 origin-(--transform-origin) flex-col overflow-y-auto rounded-3xl border-b-2 border-foreground/10 bg-foreground/10 p-1.5 backdrop-blur-3xl transition-[scale,opacity] duration-300 ease-apple outline-none data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0">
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

            <Menu.Separator className="mx-3 my-1.5 h-px shrink-0 bg-foreground/10" />

            <Menu.CheckboxItem
              checked={choice.exclusive}
              onCheckedChange={(exclusive) =>
                chooseOutput({ ...choice, exclusive })
              }
              className={ITEM}
            >
              Exclusive mode
              <Menu.CheckboxItemIndicator>{TICK}</Menu.CheckboxItemIndicator>
            </Menu.CheckboxItem>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
});
