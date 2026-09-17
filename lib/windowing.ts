"use client";

import type { RefObject } from "react";
import { useEffect, useState } from "react";

import { scrollParent } from "./utils";

// @hiaaryan: Which rows of a uniform list to mount, so cost stays flat however far you scroll.
export function useWindowedRange(
  list: RefObject<HTMLElement | null>,
  { pitch, rows, overscan }: { pitch: number; rows: number; overscan: number },
) {
  // @hiaaryan: `span` is how many rows fit plus overscan, so it tracks the window height.
  const [range, setRange] = useState({ start: 0, span: 0 });

  useEffect(() => {
    const element = list.current;
    const host = scrollParent(element);
    if (!element || !host || !pitch) return;

    let frame = 0;

    const measure = () => {
      // @hiaaryan: From rects, not `scrollTop`: whatever sits above is not this list's to subtract.
      const above =
        host.getBoundingClientRect().top - element.getBoundingClientRect().top;
      const span = Math.ceil(host.clientHeight / pitch) + overscan * 2;
      const first = Math.floor(above / pitch) - overscan;
      const start = Math.max(0, Math.min(first, Math.max(0, rows - span)));

      // @hiaaryan: Same values return the old object, or every scroll frame re-renders.
      setRange((prev) =>
        prev.start === start && prev.span === span ? prev : { start, span },
      );
    };

    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };

    measure();
    host.addEventListener("scroll", onScroll, { passive: true });

    // @hiaaryan: A resized window fits a different number of rows.
    const observer = new ResizeObserver(measure);
    observer.observe(host);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      host.removeEventListener("scroll", onScroll);
    };
  }, [list, pitch, rows, overscan]);

  return range;
}
