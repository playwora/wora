// @hiaaryan: The scroll-into-view reveal, shared so the grid and album page can't drift apart.
export const REVEAL = {
  initial: { opacity: 0, filter: "blur(14px)", y: 14 },
  whileInView: { opacity: 1, filter: "blur(0px)", y: 0 },
  // @hiaaryan: Re-runs each time a row re-enters, so scrolling back up animates too.
  viewport: { once: false, amount: 0.15 },
};

const REVEAL_DURATION = 0.75;

// @hiaaryan: `--ease-apple` from globals.css, in the tuple form motion wants.
const REVEAL_EASE: [number, number, number, number] = [0.25, 1, 0.5, 1];

// @hiaaryan: The reveal's timing, so no caller restates it. `delay` is the stagger.
export const revealTiming = (delay = 0) => ({
  duration: REVEAL_DURATION,
  delay,
  ease: REVEAL_EASE,
});

// @hiaaryan: The same reveal on mount, for short lists where scroll-triggering risks re-firing.
export const REVEAL_ON_MOUNT = {
  initial: REVEAL.initial,
  animate: REVEAL.whileInView,
};

// @hiaaryan: Content swapping out for other content: blur, fade and a small lift.
export const BLUR_SWAP = {
  initial: { opacity: 0, y: 5, filter: "blur(12px)" },
  animate: { opacity: 1, y: 0, filter: "blur(0px)" },
  exit: { opacity: 0, y: 5, filter: "blur(12px)" },
  transition: { duration: 0.3 },
};

// @hiaaryan: Springy resize for the player's pills. `bounce` is overshoot: 0 flat, 0.4 springs past.
export const PILL_SPRING = {
  type: "spring",
  duration: 0.5,
  bounce: 0.25,
} as const;
