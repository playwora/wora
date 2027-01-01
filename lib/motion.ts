const REVEAL_DURATION = 0.75;

// @hiaaryan: `--ease-out` from globals.css, in the tuple form motion wants.
const EASE_OUT: [number, number, number, number] = [0.33, 1, 0.68, 1];

// @hiaaryan: The reveal's timing, so no caller restates it. `delay` is the stagger.
export const revealTiming = (delay = 0) => ({
  duration: REVEAL_DURATION,
  delay,
  ease: EASE_OUT,
});

// @hiaaryan: A list's rows, each a beat after the one before.
export const stagger = (index: number) => revealTiming(index * 0.04);

// @hiaaryan: How a card's or a window's content shows once it is there: a plain fade.
export const FADE_IN = "animate-in duration-500 fade-in-0";

// @hiaaryan: One thing fading across to the next; how long is the caller's to say.
export const FADE = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  exit: { opacity: 0 },
};

// @hiaaryan: How content arrives on mount: from a blur, faded and a little low. Nothing
// reveals on scroll; a long list's rows are simply there.
export const REVEAL_ON_MOUNT = {
  initial: { opacity: 0, filter: "blur(14px)", y: 14 },
  animate: { opacity: 1, filter: "blur(0px)", y: 0 },
};

// @hiaaryan: A whole scrolling list, arriving once it is read: faded and a little low. No
// blur: a filter left on the list would hold every row of it in one surface.
const AWAY = { opacity: 0, y: 14 };
export const arrive = (ready: boolean) => ({
  initial: AWAY,
  animate: ready ? { opacity: 1, y: 0 } : AWAY,
  transition: revealTiming(),
});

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
