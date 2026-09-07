/** The scroll-into-view reveal, shared so the grid and album page can't drift apart. */
export const REVEAL = {
  initial: { opacity: 0, filter: "blur(14px)", y: 14 },
  whileInView: { opacity: 1, filter: "blur(0px)", y: 0 },
  viewport: { once: true, amount: 0.15 },
};

export const REVEAL_DURATION = 0.75;

/** `--ease-apple` from globals.css, in the tuple form motion wants. */
export const REVEAL_EASE: [number, number, number, number] = [0.25, 1, 0.5, 1];

/** The same reveal driven by mount, for short lists where scroll-triggering only risks re-firing. */
export const REVEAL_ON_MOUNT = {
  initial: REVEAL.initial,
  animate: REVEAL.whileInView,
};

/** Content swapping out for other content: blur, fade and a small lift. */
export const BLUR_SWAP = {
  initial: { opacity: 0, y: 5, filter: "blur(12px)" },
  animate: { opacity: 1, y: 0, filter: "blur(0px)" },
  exit: { opacity: 0, y: 5, filter: "blur(12px)" },
  transition: { duration: 0.3 },
};

/** Springy resize for the player's pills, shared so they move as one system.
 * `bounce` is the overshoot: 0 settles flat, 0.4 visibly springs past and back. */
export const PILL_SPRING = {
  type: "spring",
  duration: 0.5,
  bounce: 0.25,
} as const;
