"use client";

import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

// @hiaaryan: How a row glides to its place, each a step later than the one nearer the anchor.
export const SLIDE_MS = 1200;
export const STAGGER_MS = 60;
export const SLIDE_EASE = "cubic-bezier(0.25, 0.4, 0.25, 1)";

// @hiaaryan: The offset that puts `row` in the middle of `box`.
export const centred = (box: HTMLElement, row: HTMLElement) =>
  box.clientHeight / 2 - row.clientHeight / 2 - row.offsetTop;

// @hiaaryan: How long a list is left where it was scrolled to before it glides back.
const IDLE_MS = 3000;

// @hiaaryan: A list its rows centre by one shared offset, `--y` on its container, that a
// wheel or a finger moves. Left alone it is `resetting`, on its way back, then at rest.
export function useFreeScroll(
  container: RefObject<HTMLElement | null>,
  // @hiaaryan: What holds the rows. A hand moves this one layer and no row is restyled:
  // `--y` on every wheel event was a style pass over all of them, and dropped frames.
  content: RefObject<HTMLElement | null>,
  // @hiaaryan: The offsets that centre the first row and the last, in either order.
  ends: () => number[] | null,
) {
  const [scrolling, setScrolling] = useState(false);
  const [resetting, setResetting] = useState(false);
  // @hiaaryan: Where the rows were last centred, and how far a hand has moved them since.
  const y = useRef(0);
  const moved = useRef(0);
  // @hiaaryan: Measured once per layout, not per event: reading layout after a style write
  // redoes styles.
  const bounds = useRef<number[] | null>(null);
  const timer = useRef<number | null>(null);
  const touch = useRef(0);

  // @hiaaryan: Stays where it is for as long as it is held, as under a finger.
  const hold = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    setResetting(false);
  }, []);

  const place = useCallback(
    (offset: number) => {
      y.current = offset;
      container.current?.style.setProperty("--y", `${offset}px`);
    },
    [container],
  );

  // @hiaaryan: Its own layer for as long as a hand has it, and none once handed back.
  // Set, never eased to: a class on it may time every property, and that fights the hand.
  const move = useCallback(
    (by: number | null) => {
      const style = content.current?.style;
      const off = by === null;

      moved.current = by ?? 0;
      style?.setProperty("transition", "none");
      style?.setProperty("will-change", off ? "" : "transform");
      style?.setProperty("transform", off ? "" : `translate3d(0, ${by}px, 0)`);
    },
    [content],
  );

  // @hiaaryan: Handed back to the rows with nothing moving, and drawn so before they are
  // let go: each then glides home from there in its own time.
  const back = useCallback(() => {
    hold();
    place(y.current + moved.current);
    move(null);
    void container.current?.offsetHeight;
    setResetting(true);

    timer.current = window.setTimeout(() => {
      setScrolling(false);
      setResetting(false);
    }, SLIDE_MS);
  }, [container, hold, move, place]);

  // @hiaaryan: Left alone from here on, and handed back if it stays so.
  const release = useCallback(() => {
    hold();
    timer.current = window.setTimeout(back, IDLE_MS);
  }, [hold, back]);

  // @hiaaryan: A wheel or a finger alike. No state changes after the first event of a scroll.
  const scrollBy = useCallback(
    (delta: number) => {
      bounds.current ??= ends()?.sort((a, b) => a - b) ?? null;
      if (!bounds.current) return;

      setScrolling(true);

      const [min, max] = bounds.current;
      const to = y.current + moved.current + delta;
      move(Math.max(min, Math.min(max, to)) - y.current);
      release();
    },
    [ends, move, release],
  );

  useEffect(() => hold, [hold]);

  return {
    scrolling,
    resetting,
    place,
    hold,
    release,
    back,
    // @hiaaryan: The layout changed, so the ends are measured again at the next scroll.
    forget: useCallback(() => {
      bounds.current = null;
    }, []),
    handlers: {
      onWheel: (event: React.WheelEvent) => scrollBy(-event.deltaY),
      onTouchStart: (event: React.TouchEvent) => {
        touch.current = event.touches[0]?.clientY ?? 0;
      },
      onTouchMove: (event: React.TouchEvent) => {
        const at = event.touches[0]?.clientY ?? 0;
        scrollBy(at - touch.current);
        touch.current = at;
      },
    },
  };
}
