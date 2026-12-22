"use client";

import { useEffect, useState } from "react";

// @hiaaryan: The backend reports position once a second, which is fine for a seek bar and
// useless for a word that lasts 200ms. So the last reading is kept with the moment it arrived,
// and everything in between is that reading plus the time elapsed. All in milliseconds.
let anchor = { position: 0, at: 0, playing: false };

const listeners = new Set<() => void>();

// @hiaaryan: A reading this close to the prediction is the same playback seen through a slower
// round trip, not a seek. Snapping to it would hitch every word once a second.
const SNAP_MS = 150;

// @hiaaryan: The share of a small disagreement taken per reading, so drift is closed over a
// few seconds without the clock ever stepping backwards by a visible amount.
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

  // @hiaaryan: Only a real discontinuity — play, pause, seek, a new track. A nudge changes
  // nothing a listener would schedule differently.
  if (!steady) listeners.forEach((listener) => listener());
}

export function subscribeClock(listener: () => void) {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

// @hiaaryan: Longest sleep before looking at the clock again; a timer armed across a long
// instrumental would otherwise miss every nudge the clock took in the meantime.
const RECHECK_MS = 1000;

// @hiaaryan: The clock as React state, but only when it crosses one of `boundaries` (sorted,
// ms) or jumps. A lyric view cares which line is current, not what time it is, so it renders
// per line change instead of per frame.
export function useClock(boundaries: number[]) {
  const [time, setTime] = useState(clockMs);

  useEffect(() => {
    let timer = 0;

    // @hiaaryan: The time React was last given. The next boundary is looked up from this and
    // never from a fresh read of the clock: the timer can fire a hair early, find the
    // boundary not yet reached, and by the time a second read picked what to wait for the
    // clock had crossed it. That line was then never announced, and the one before it stayed
    // lit until the line after took over.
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

      // @hiaaryan: Rounded up, so the timer lands on the far side of the boundary instead of
      // spinning through the last fraction of a millisecond before it.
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

    // @hiaaryan: Read on the way in as well: new lyrics can land mid-song with no jump to
    // announce them, and the state would still hold the time the last set was shown at.
    jump();

    const unsubscribe = subscribeClock(jump);

    return () => {
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, [boundaries]);

  return time;
}
