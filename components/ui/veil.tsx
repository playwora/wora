"use client";

import { CollapseIcon } from "@hugeicons-pro/core-bulk-rounded";
import { useEffect } from "react";

import { commands } from "@/bindings";
import { Notice } from "@/components/ui/notice";
import { useTauriEvent } from "@/lib/events";

// @hiaaryan: How long after the last change the window counts as still.
const SETTLE_MS = 250;

// @hiaaryan: The least a full-screen switch is veiled for, in case the page is never told
// it is over. Normally it is: see `back` below.
const SWITCH_MS = 900;

let node: HTMLDivElement | null = null;
let timer = 0;
let until = 0;
let switching = 0;

// @hiaaryan: A drag that pauses sends nothing, the same as one that has ended, so the window
// itself is asked whether a hand is still on its edge before the veil comes off. A page that
// is hidden is mid-switch, and a fade started there would not be seen.
async function lift() {
  const held =
    document.hidden || (await commands.resizing().catch(() => false));

  if (held) veil();
  else if (performance.now() >= until) delete node?.dataset.on;
}

// @hiaaryan: Drops the veil for at least `ms`. Calls only ever extend it, so a resize in the
// middle of a switch cannot lift it early.
function veil(ms = SETTLE_MS) {
  if (!node) return;

  // @hiaaryan: Written to the element, not to state: a drag fires this every frame.
  node.dataset.on = "";
  until = Math.max(until, performance.now() + ms);

  window.clearTimeout(timer);
  timer = window.setTimeout(lift, until - performance.now());
}

// @hiaaryan: A window that is changing size shows every layout it passes through on the
// way. The app goes to black for as long as that lasts and comes back once it is still
// and nobody is holding it.
export function Veil() {
  // @hiaaryan: The backend holds every full-screen switch — the green button, the menu, the
  // app's own — and asks here first, so the window only moves once the black has arrived.
  useTauriEvent("fullscreen-request", async () => {
    // @hiaaryan: A second ask while one is under way would toggle straight back.
    if (performance.now() < switching) return;
    switching = performance.now() + SWITCH_MS;

    veil(SWITCH_MS);

    // @hiaaryan: macOS pictures the window the moment it is asked to move, and animates that
    // picture. So the fade has to have ended, and its last frame been drawn, before the ask.
    await Promise.allSettled(
      node?.getAnimations().map((fade) => fade.finished) ?? [],
    );
    await new Promise((drawn) => requestAnimationFrame(drawn));
    await commands.fullscreen();
  });

  useEffect(() => {
    const settle = () => veil();

    // @hiaaryan: macOS stops the page dead for the length of a full-screen switch: no timers,
    // no frames, and it is hidden. It comes back at the new size with every layout still to
    // do, so the veil waits that out instead of lifting on the first, busiest frame.
    const back = () => {
      if (!document.hidden && node?.hasAttribute("data-on")) veil();
    };

    window.addEventListener("resize", settle);
    document.addEventListener("visibilitychange", back);

    return () => {
      window.removeEventListener("resize", settle);
      document.removeEventListener("visibilitychange", back);
    };
  }, []);

  return (
    <div
      ref={(element) => {
        node = element;
      }}
      aria-hidden
      // @hiaaryan: Quicker in than out: it has to be there before the window has moved far,
      // and there is no hurry once it has stopped. Kept on its own layer, so starting and
      // ending a fade never repaints what is underneath.
      className="pointer-events-none fixed inset-0 z-99999 bg-background opacity-0 transition-opacity duration-500 ease-out will-change-[opacity] data-on:opacity-100 data-on:duration-250 data-on:ease-in-out"
    >
      <Notice icon={{ name: CollapseIcon }}>
        Window is being masked to protect content shift.
      </Notice>
    </div>
  );
}
