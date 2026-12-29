"use client";

import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef } from "react";

// @hiaaryan: Per route, for the life of the session. The viewport itself never unmounts.
const positions = new Map<string, number>();

// @hiaaryan: Restores scroll per route: Next only restores `window.scrollY`, and the app scrolls a div.
export function useScrollMemory() {
  const viewport = useRef<HTMLDivElement>(null);
  const pathname = usePathname();

  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element) return;

    // @hiaaryan: Pathname only: per-album memory needs `useSearchParams` and a Suspense boundary.
    const target = positions.get(pathname) ?? 0;

    // @hiaaryan: Rows arrive after mount, so the page is too short and the browser clamps. Retry as it grows.
    let restored = false;
    const restore = () => {
      if (restored) return;
      element.scrollTop = target;
      restored = element.scrollTop === target;
    };

    restore();

    // @hiaaryan: A page now too short to reach it never would: the first scroll by hand ends it.
    const settle = () => void (restored = true);
    element.addEventListener("wheel", settle, { passive: true, once: true });

    const observer = new ResizeObserver(restore);
    observer.observe(element);
    if (element.firstElementChild) observer.observe(element.firstElementChild);

    // @hiaaryan: Recorded live: on the way out the shorter page has already clamped `scrollTop`.
    const remember = () => positions.set(pathname, element.scrollTop);
    element.addEventListener("scroll", remember, { passive: true });

    return () => {
      observer.disconnect();
      element.removeEventListener("scroll", remember);
      element.removeEventListener("wheel", settle);
    };
  }, [pathname]);

  return viewport;
}
