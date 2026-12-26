"use client";

import { CollapseIcon } from "@hugeicons-pro/core-bulk-rounded";
import { useEffect } from "react";

import { commands } from "@/bindings";
import { Notice } from "@/components/ui/notice";
import { useTauriEvent } from "@/lib/events";

const SETTLE_MS = 250;

// @hiaaryan: The least a full-screen switch is veiled for, in case the page is never told it is
// over.
const SWITCH_MS = 900;

let node: HTMLDivElement | null = null;
let timer = 0;
let until = 0;
let switching = 0;

// @hiaaryan: A paused drag sends nothing, so the window is asked if it is held. Hidden means
// mid-switch.
async function lift() {
  const held =
    document.hidden || (await commands.resizing().catch(() => false));

  if (held) veil();
  else if (performance.now() >= until) delete node?.dataset.on;
}

// @hiaaryan: Calls only ever extend the veil, so a resize mid-switch cannot lift it early.
function veil(ms = SETTLE_MS) {
  if (!node) return;

  // @hiaaryan: Written to the element, not to state: a drag fires this every frame.
  node.dataset.on = "";
  until = Math.max(until, performance.now() + ms);

  window.clearTimeout(timer);
  timer = window.setTimeout(lift, until - performance.now());
}

// @hiaaryan: The app goes to black while its window changes size, and comes back once it is still.
export function Veil() {
  // @hiaaryan: The backend asks here before any full-screen switch, so the window moves once black
  // arrives.
  useTauriEvent("fullscreen-request", async () => {
    // @hiaaryan: A second ask while one is under way would toggle straight back.
    if (performance.now() < switching) return;
    switching = performance.now() + SWITCH_MS;

    veil(SWITCH_MS);

    // @hiaaryan: macOS animates a picture taken when asked, so the fade's last frame must be drawn
    // first.
    await Promise.allSettled(
      node?.getAnimations().map((fade) => fade.finished) ?? [],
    );
    await new Promise((drawn) => requestAnimationFrame(drawn));
    await commands.fullscreen();
  });

  useEffect(() => {
    const settle = () => veil();

    // @hiaaryan: macOS returns the page from a switch with every layout still to do; the veil waits
    // that out.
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
      // @hiaaryan: Quicker in than out, and on its own layer so a fade never repaints what is
      // underneath.
      className="pointer-events-none fixed inset-0 z-99999 bg-background opacity-0 transition-opacity duration-500 ease-out will-change-[opacity] data-on:opacity-100 data-on:duration-250 data-on:ease-in-out"
    >
      <Notice icon={{ name: CollapseIcon }}>
        Window is being masked to protect content shift.
      </Notice>
    </div>
  );
}
