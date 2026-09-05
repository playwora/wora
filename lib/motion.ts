/**
 * The reveal used for anything that scrolls into view.
 *
 * Shared so the grid and the album page can't drift apart — "the same
 * animation" should mean literally the same values, not a copy that slowly
 * stops matching.
 *
 * `once` keeps a element to a single reveal: re-running a blur on every pass is
 * both distracting and expensive.
 */
export const REVEAL = {
  initial: { opacity: 0, filter: "blur(14px)", y: 14 },
  whileInView: { opacity: 1, filter: "blur(0px)", y: 0 },
  viewport: { once: true, amount: 0.15 },
};

export const REVEAL_DURATION = 0.75;

/** `--ease-apple` from globals.css, in the tuple form motion wants. */
export const REVEAL_EASE: [number, number, number, number] = [0.25, 1, 0.5, 1];
