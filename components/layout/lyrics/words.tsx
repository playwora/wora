"use client";

import React, { Fragment, useEffect, useMemo, useRef } from "react";

import { clockMs, clockPlaying, subscribeClock } from "@/lib/clock";

import { HELD_MIN_MS } from "./parse";
import type { WordProps } from "./types";

// @hiaaryan: How long the swell takes to arrive and to leave. Slow on purpose: at 450ms the
// letters read as jumping up rather than rising.
const ATTACK_MS = 800;
const RELEASE_MS = 900;

// @hiaaryan: A short note gives the attack this share of itself, so it still peaks before
// the note is over.
const ATTACK_SHARE = 0.7;

// @hiaaryan: Each letter of a held word follows the one before by this much, so the word
// swells left to right instead of popping as a block.
const LETTER_STAGGER_MS = 70;

// @hiaaryan: A note at the threshold glows at this share of full; one HELD_RAMP_MS longer
// than that reaches all of it.
const HELD_FLOOR = 0.6;
const HELD_RAMP_MS = 1500;

// @hiaaryan: Letters are only safe to pull apart where each one is its own glyph. Split
// Devanagari or Arabic the same way and the shaping between letters is gone.
const SPLITTABLE = /^[\p{Script=Latin}\p{N}\p{P}\p{S}]+$/u;

const clamp = (value: number) => Math.min(1, Math.max(0, value));

// @hiaaryan: Ease-out, both ways: the swell arrives quickly and settles, and leaves quickly
// and trails off. Tried symmetric; it read as sluggish next to a note that starts on the beat.
// What made ease-out look like a snap before was the 450ms attack and unpromoted text, not
// the curve.
const ease = (x: number) => 1 - (1 - x) ** 3;

// @hiaaryan: 0 → 1 over the attack, held through the note, back to 0 after it ends.
function swell(now: number, start: number, end: number) {
  if (now <= start) return 0;

  if (now < end) {
    const attack = Math.min(ATTACK_MS, (end - start) * ATTACK_SHARE);

    return ease(clamp((now - start) / attack));
  }

  return 1 - ease(clamp((now - end) / RELEASE_MS));
}

const lettersOf = (text: string) =>
  SPLITTABLE.test(text) ? Array.from(text) : [text];

// @hiaaryan: Writes a custom property only when its value moved. Most words in a line are
// either finished or not started, so most frames touch one element.
function put(
  el: HTMLElement,
  name: string,
  value: number,
  seen: number[],
  slot: number,
) {
  const rounded = Math.round(value * 1000) / 1000;
  if (seen[slot] === rounded) return;

  seen[slot] = rounded;
  el.style.setProperty(name, String(rounded));
}

// @hiaaryan: Japanese and Chinese are written without spaces and may wrap between almost any
// two characters. A lyricsfile times them a phrase at a time, and a phrase in one no-wrap
// box ran straight off the card.
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

// @hiaaryan: The exceptions to "almost any": what may not begin a line, what may not end
// one, and Latin runs inside a phrase ("tattoo"), which stay whole.
const NO_START =
  /[\s、。，．・：；？！）］｝〉》」』】〕ー～…‥ゝゞ々ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮ,.!?)\]}:;%-]/u;
const NO_END = /[（［｛〈《「『【〔([{]/u;
const RUN = /[\p{Script=Latin}\p{N}'’]/u;

// @hiaaryan: `loose` marks a piece the line may wrap around without a space.
type Piece = WordProps & { loose?: boolean };

// @hiaaryan: An unspaced phrase becomes one piece per character, each given its share of the
// phrase's time. The drift is linear, so it crosses the pieces exactly as it crossed the
// phrase. A held phrase stays whole: its glow and lift belong to the word, not a character.
function loosen(word: WordProps): Piece[] {
  if (!UNSPACED.test(word.text)) return [word];
  if (word.held) return [{ ...word, loose: true }];

  const units: string[] = [];
  let last = "";

  for (const char of Array.from(word.text)) {
    const joins =
      units.length > 0 &&
      (NO_START.test(char) ||
        NO_END.test(last) ||
        (RUN.test(char) && RUN.test(last)));

    if (joins) units[units.length - 1] += char;
    else units.push(char);

    last = char;
  }

  const total = Array.from(word.text).length;
  const span = word.end - word.start;
  let done = 0;

  return units.map((text, index) => {
    const start = word.start + (span * done) / total;
    done += Array.from(text).length;

    return {
      text,
      start,
      end: word.start + (span * done) / total,
      space: index === units.length - 1 && word.space,
      held: false,
      loose: true,
    };
  });
}

// @hiaaryan: How long the drift takes to cross each piece. Not simply the piece's own time:
// that runs to the next word's start, so a word before a breath crawled and a quick one
// flashed, and the drift lurched from one speed to another all the way along the line. Each
// piece is instead held near the line's own pace: the median time per letter, which the
// breaths and the quick words do not move. The drift still starts on the word's first
// moment; it may finish before the next word, or run on a little into it.
const MIN_PACE_MS = 40;
const MAX_PACE_MS = 130;

// @hiaaryan: How far a piece may stray from that pace, either way. The same factor faster
// as slower, so the band is centred on the pace the song itself has and nothing here speeds
// the drift up or slows it down.
const TOLERANCE = 1.25;

// @hiaaryan: The least time any piece gets, so "I" and "a" are a drift and not a blink.
const MIN_SWEEP_MS = 180;

// @hiaaryan: Roughly how wide a piece is, in Latin letters. A kana or kanji is about two.
const weigh = (text: string) =>
  Array.from(text).reduce(
    (sum, char) =>
      sum + (UNSPACED.test(char) ? 2 : /[\p{L}\p{N}]/u.test(char) ? 1 : 0),
    0,
  ) || 1;

function pace(pieces: Piece[]): number[] {
  const rates = pieces
    .filter((piece) => !piece.held)
    .map((piece) => (piece.end - piece.start) / weigh(piece.text))
    .sort((a, b) => a - b);

  const typical = Math.min(
    MAX_PACE_MS,
    Math.max(MIN_PACE_MS, rates[Math.floor(rates.length / 2)] ?? 0),
  );

  return pieces.map((piece) => {
    const own = piece.end - piece.start;

    // @hiaaryan: A held note keeps its full length. Its slow drift is the point of it.
    if (piece.held) return own;

    const natural = weigh(piece.text) * typical;

    return Math.max(
      MIN_SWEEP_MS,
      Math.min(Math.max(own, natural / TOLERANCE), natural * TOLERANCE),
    );
  });
}

export const Words = React.memo(function Words({
  words,
  active,
}: {
  words: WordProps[];
  active: boolean;
}) {
  const root = useRef<HTMLSpanElement>(null);

  const pieces = useMemo(() => words.flatMap(loosen), [words]);
  const sweeps = useMemo(() => pace(pieces), [pieces]);

  // @hiaaryan: Syllables of one word share a no-wrap box; otherwise the line could break
  // between "Whoa-" and "oh". A box ends at a space, and on either side of a loose piece
  // unless that would strand punctuation at the start or end of a line.
  const groups = useMemo(() => {
    const grouped: Piece[][] = [[]];

    pieces.forEach((piece, index) => {
      grouped[grouped.length - 1].push(piece);

      const next = pieces[index + 1];
      const wraps =
        next !== undefined &&
        (piece.loose || next.loose) &&
        !NO_START.test(Array.from(next.text)[0] ?? "") &&
        !NO_END.test(Array.from(piece.text).at(-1) ?? "");

      if (piece.space || wraps) grouped.push([]);
    });

    return grouped.filter((group) => group.length > 0);
  }, [pieces]);

  useEffect(() => {
    const host = root.current;
    if (!active || !host) return;

    // @hiaaryan: Document order is `pieces` order, so a cell and its piece share an index.
    const cells = Array.from(
      host.querySelectorAll<HTMLElement>("[data-cell]"),
    ).map((el) => ({
      el,
      letters: Array.from(el.querySelectorAll<HTMLElement>("[data-letter]")),
      seen: [] as number[],
    }));

    // @hiaaryan: Past this nothing in the line is still moving, so the loop can stop and
    // not spin through an instrumental.
    const settled =
      Math.max(...pieces.map((piece) => piece.end)) +
      RELEASE_MS +
      LETTER_STAGGER_MS * Math.max(...cells.map((cell) => cell.letters.length));

    let frame = 0;

    const paint = () => {
      const now = clockMs();

      for (let index = 0; index < cells.length; index++) {
        const word = pieces[index];
        const cell = cells[index];
        if (!word) break;

        const length = word.end - word.start;
        // @hiaaryan: Linear within the piece; an ease-out ran the bright edge well ahead of
        // the voice. What evens the drift out is the length it is given, not a curve.
        put(
          cell.el,
          "--t",
          clamp((now - word.start) / sweeps[index]),
          cell.seen,
          0,
        );

        if (!word.held) continue;

        const reach =
          HELD_FLOOR +
          (1 - HELD_FLOOR) * clamp((length - HELD_MIN_MS) / HELD_RAMP_MS);
        const stagger = Math.min(
          LETTER_STAGGER_MS,
          (length * 0.5) / cell.letters.length,
        );

        put(
          cell.el,
          "--g",
          swell(now, word.start, word.end) * reach,
          cell.seen,
          1,
        );

        for (let letter = 0; letter < cell.letters.length; letter++) {
          put(
            cell.letters[letter],
            "--l",
            swell(now - letter * stagger, word.start, word.end) * reach,
            cell.seen,
            2 + letter,
          );
        }
      }

      if (clockPlaying() && now < settled) frame = requestAnimationFrame(paint);
    };

    // @hiaaryan: Also the paused case: a seek while paused still has to redraw the line once.
    const repaint = () => {
      cancelAnimationFrame(frame);
      paint();
    };

    repaint();

    const unsubscribe = subscribeClock(repaint);

    return () => {
      cancelAnimationFrame(frame);
      unsubscribe();

      // @hiaaryan: The glow and the lift are cleared so they ease out under the CSS transition
      // that only applies once the line is no longer active. `--t` is left alone on purpose:
      // the mask is fading to uniform anyway, and zeroing it would dim every sung word at once.
      for (const cell of cells) {
        cell.el.style.removeProperty("--g");
        for (const letter of cell.letters) letter.style.removeProperty("--l");
      }
    };
  }, [active, pieces, sweeps]);

  return (
    <span ref={root}>
      {groups.map((group, index) => (
        <Fragment key={index}>
          <span className="lyric-word">
            {group.map((word, part) =>
              word.held ? (
                <span
                  key={part}
                  data-cell
                  data-text={word.text}
                  className="lyric-held"
                >
                  <span className="lyric-ink">
                    {lettersOf(word.text).map((letter, at) => (
                      <span key={at} data-letter className="lyric-letter">
                        {letter}
                      </span>
                    ))}
                  </span>
                </span>
              ) : (
                <span key={part} data-cell className="lyric-ink">
                  {word.text}
                </span>
              ),
            )}
          </span>
          {group[group.length - 1].space && " "}
        </Fragment>
      ))}
    </span>
  );
});
