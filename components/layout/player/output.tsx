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

import { ABOVE, Glide, MARKED, MENU, MENU_ITEM as ITEM } from "./pill";

const TICK = <HugeiconsIcon icon={Tick02Icon} size={14} />;
// @hiaaryan: No device of its own: whichever one the system is playing through.
const DEFAULT = { id: "", name: "System default" };

const [useReplayGain, setReplayGain] = saved("wora:replaygain", false);

// @hiaaryan: A menu row that is on or off, and the switch only shows it: the row takes the
// click and the key.
function Toggle({
  children,
  ...props
}: React.ComponentProps<typeof Menu.CheckboxItem>) {
  return (
    <Menu.CheckboxItem className={ITEM} {...props}>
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
        <Menu.Positioner {...ABOVE}>
          <Menu.Popup className={MENU}>
            <Glide />
            {/* @hiaaryan: The devices take the top of the card in a lighter shade, out to its
                edges; the switches stand on the card below. */}
            <Menu.RadioGroup
              className="-mx-1.5 -mt-1.5 mb-1.5 rounded-b-[1.25rem] bg-neutral-800 p-1.5"
              value={choice.device ?? ""}
              onValueChange={(device: string) =>
                chooseOutput({ ...choice, device: device || null })
              }
            >
              {[DEFAULT, ...devices].map(({ id, name }) => (
                <Menu.RadioItem key={id} value={id} className={ITEM}>
                  {name}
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

            {/* @hiaaryan: Offered only where the playing track has a level to play at, with
                what that level rests on in gold: its tags, or the audit. */}
            {signal?.replaygain ? (
              <Toggle checked={levelled} onCheckedChange={setReplayGain}>
                <span className="flex items-center gap-2">
                  ReplayGain
                  <span className="text-[10px] tracking-widest text-amber-400 uppercase">
                    {signal.replaygain}
                  </span>
                </span>
              </Toggle>
            ) : null}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
});
