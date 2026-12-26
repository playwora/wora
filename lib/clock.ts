"use client";

import { useEffect, useState } from "react";

// @hiaaryan: The backend reports position once a second, useless for a word that lasts 200ms.
// So the last reading is kept with when it arrived, and the time since is added. All in ms.
let anchor = { position: 0, at: 0, playing: false };

const listeners = new Set<() => void>();

// @hiaaryan: A reading this close to the prediction is a slower round trip, not a seek: no snap.
const SNAP_MS = 150;

// @hiaaryan: The share of a small disagreement taken per reading, so drift closes without a step
// back.
const SLEW = 0.25;

export function clockMs() {
  return anchor.playing
    ? anchor.position + (performance.now() - anchor.at)
    : anchor.position;
}

export function clockPlaying() {
  return anchor.playing;
}

export function syncClock(seconds: number, playing: boolean) {
  const reading = seconds * 1000;
  const predicted = clockMs();
  const error = reading - predicted;
  const steady = playing && anchor.playing && Math.abs(error) < SNAP_MS;

  anchor = {
    position: steady ? predicted + error * SLEW : reading,
    at: performance.now(),
    playing,
  };

  // @hiaaryan: Only a real discontinuity: play, pause, seek, a new track.
  if (!steady) listeners.forEach((listener) => listener());
}

export function subscribeClock(listener: () => void) {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

// @hiaaryan: Longest sleep before looking again, or a long instrumental misses every nudge.
const RECHECK_MS = 1000;

// @hiaaryan: The clock as React state, but only when it crosses one of `boundaries` (sorted, ms)
// or jumps: a lyric view renders per line change instead of per frame.
export function useClock(boundaries: number[]) {
  const [time, setTime] = useState(clockMs);

  useEffect(() => {
    let timer = 0;

    // @hiaaryan: The time React was last given. The next boundary is looked up from this, never
    // a fresh read: a timer firing a hair early then skipped the boundary, and its line with it.
    let told = 0;

    const tell = () => {
      told = clockMs();
      setTime(told);
    };

    const arm = () => {
      window.clearTimeout(timer);
      if (!clockPlaying()) return;

      const next = boundaries.find((boundary) => boundary > told);
      if (next === undefined) return;

      // @hiaaryan: Rounded up, so the timer lands on the far side of the boundary.
      const wait = Math.ceil(Math.max(0, next - clockMs()));

      timer = window.setTimeout(
        () => {
          if (clockMs() >= next) tell();
          arm();
        },
        Math.min(wait, RECHECK_MS),
      );
    };

    const jump = () => {
      tell();
      arm();
    };

    // @hiaaryan: Read on the way in too: new lyrics can land mid-song with no jump to announce
    // them.
    jump();

    const unsubscribe = subscribeClock(jump);

    return () => {
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, [boundaries]);

  return time;
}
