"use client";

import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef } from "react";

/** Per route, for the life of the session. The viewport itself never unmounts. */
const positions = new Map<string, number>();

/**
 * Remembers a scroll container's position per route and puts it back on return.
 * Next only restores `window.scrollY`, which never moves here — the app scrolls
 * a `ScrollArea.Viewport` div that outlives every navigation.
 *
 * Returns the ref to hand to that viewport.
 */
export function useScrollMemory() {
  const viewport = useRef<HTMLDivElement>(null);
  const pathname = usePathname();

  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element) return;

    // Read from the DOM, not `useSearchParams`: that would force the whole
    // layout into a Suspense boundary under `output: "export"`.
    const key = window.location.pathname + window.location.search;
    const target = positions.get(key) ?? 0;

    // Rows arrive from the database after mount, so the page can still be too
    // short to hold the old position and the browser clamps it. Retry as it grows.
    let restored = false;
    const restore = () => {
      if (restored) return;
      element.scrollTop = target;
      restored = element.scrollTop === target;
    };

    restore();

    const observer = new ResizeObserver(restore);
    observer.observe(element);
    if (element.firstElementChild) observer.observe(element.firstElementChild);

    // Recorded live rather than on teardown: leaving for a shorter page clamps
    // `scrollTop` the moment the new content commits, so reading it on the way
    // out would store that clamped value instead of where the user actually was.
    const remember = () => positions.set(key, element.scrollTop);
    element.addEventListener("scroll", remember, { passive: true });

    return () => {
      observer.disconnect();
      element.removeEventListener("scroll", remember);
    };
  }, [pathname]);

  return viewport;
}
