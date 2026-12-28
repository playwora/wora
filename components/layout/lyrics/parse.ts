import type { TimedLine } from "@/lib/lyrics";

import type { LyricProps, WordProps } from "./types";

const LRC_LINE = /^\[(\d{2}):(\d{2})\.(\d{2,3})\]\s*(.*)$/;
const BRACKET = /[[(](.*?)[)\]]/;
const BRACKETS = new RegExp(BRACKET, "g");
const BRACKET_MARKS = /[()[\]]/g;

const LEAD_MS = 1000;

// @hiaaryan: Shortest intro worth a placeholder; below this it would only flash.
const INTRO_MIN_MS = 1500;

// @hiaaryan: Held is long and short for it: "everything" over a second is a long word, "name" a
// note.
export const HELD_MIN_MS = 1000;
const HELD_MS_PER_LETTER = 150;

// @hiaaryan: lrclib gives a word no end, so it runs to the next word's start, capped so a rest is
// no wipe.
const MAX_WORD_MS = 5000;
const MIN_WORD_MS = 60;

// @hiaaryan: Letters and digits only: a cut bracket strands punctuation, which is no disagreement.
const bare = (text: string) => text.replace(/[^\p{L}\p{N}]+/gu, "");

interface Split {
  text: string;
  above?: string;
  below?: string[];
  // @hiaaryan: Where each bracket chunk sat in the raw text, so its words can be told apart.
  cuts: [number, number][];
}

// @hiaaryan: A bracket that opens the line captions it from above; every one after, from below.
function liftBrackets(raw: string): Split {
  const cuts: [number, number][] = [];
  const below: string[] = [];
  let text = "";
  let from = 0;

  for (const aside of raw.matchAll(BRACKETS)) {
    cuts.push([aside.index, aside.index + aside[0].length]);
    below.push(aside[1].trim());
    text += raw.slice(from, aside.index);
    from = aside.index + aside[0].length;
  }

  // @hiaaryan: A lifted bracket leaves its comma behind a space, or alone at the very start.
  return {
    text: (text + raw.slice(from))
      .replace(/\s+(?=,)|^, /g, "")
      .replace(/\s+/g, " ")
      .trim(),
    above: cuts[0]?.[0] === 0 ? below.shift() : undefined,
    below: below.length ? below : undefined,
    cuts,
  };
}

const unbracket = (raw: string) =>
  raw.replace(BRACKET_MARKS, "").replace(/\s+/g, " ").trim();

// @hiaaryan: Nothing left once the brackets are lifted means they were the lyric: shown as a line.
function splitBracket(raw: string): Split {
  const split = liftBrackets(raw);

  return split.text === "" ? { text: unbracket(raw), cuts: [] } : split;
}

// @hiaaryan: `startInMs` is the real time; the lead is applied here, once, for both formats.
function toLyric(id: string, startInMs: number, split: Split): LyricProps {
  return {
    id,
    text: split.text || "...",
    above: split.above,
    below: split.below,
    start: Math.max(0, startInMs - LEAD_MS),
  };
}

// @hiaaryan: Without a line at zero `activeLineIndex` stays -1 through the whole intro.
function withIntro(parsed: LyricProps[]) {
  const [first] = parsed;
  if (first && first.start >= INTRO_MIN_MS) {
    parsed.unshift({ id: "intro", text: "...", start: 0 });
  }

  return parsed;
}

export function parseLRC(lrc: string): LyricProps[] {
  const lines = lrc.trim().split(/\r?\n/);
  const parsed: LyricProps[] = [];

  for (let index = 0; index < lines.length; index++) {
    const trimmed = lines[index].trim();
    if (!trimmed) continue;

    const match = trimmed.match(LRC_LINE);
    if (!match) continue;

    const minutes = Number(match[1]);
    const seconds = Number(match[2]);
    const fraction = Number(match[3]);
    const fractionIsMs = match[3].length === 3;

    const fractionMs = fractionIsMs ? fraction : fraction * 10;
    const startInMs = (minutes * 60 + seconds) * 1000 + fractionMs;

    parsed.push(
      toLyric(String(index), startInMs, splitBracket(match[4].trim())),
    );
  }

  return withIntro(parsed);
}

// @hiaaryan: Nothing says when a line's last word stops, so it is held for most of the gap to the
// next.
const SUNG_SHARE = 0.6;

// @hiaaryan: Kept clear before the next line's first word, so it has taken the centre by then.
const ARRIVAL_MS = 400;

// @hiaaryan: Past this the gap is an instrumental break, not a note.
const MAX_FINAL_MS = 2500;

function finalEnd(start: number, marked: number | undefined, next?: number) {
  if (next === undefined || next <= start) return marked ?? start;

  const gap = next - start;
  const sung = Math.max((marked ?? start) - start, gap * SUNG_SHARE);
  const room = gap - Math.min(gap * (1 - SUNG_SHARE), ARRIVAL_MS);

  return start + Math.min(sung, room, MAX_FINAL_MS);
}

type Placed = Pick<LyricProps, "aboveWords" | "belowWords"> & {
  words: WordProps[];
};

// @hiaaryan: `undefined` when the words do not spell `text`: they would animate text that is not
// there.
function spelled(run: WordProps[], text = ""): WordProps[] | undefined {
  const last = run.at(-1);

  if (!last || bare(run.map((word) => word.text).join("")) !== bare(text)) {
    return undefined;
  }

  // @hiaaryan: The word before a bracket still has the space that led up to it.
  last.space = false;

  // @hiaaryan: `first-letter:uppercase` cannot reach into the inline-blocks the words become.
  run[0].text = run[0].text.replace(/\p{L}/u, (letter) => letter.toUpperCase());

  return run;
}

// @hiaaryan: Lines a line's timed words up against the line and each caption. `next` is the next
// start.
function placeWords(
  line: TimedLine,
  raw: string,
  split: Split,
  next?: number,
): Placed | undefined {
  const source = line.words;
  if (!source || split.text === "") return undefined;

  // @hiaaryan: A line that was nothing but brackets: its words still carry them, and the view must
  // not.
  const unwrapped = split.cuts.length === 0 && BRACKET.test(raw);

  const words: WordProps[] = [];
  const asides: WordProps[][] = split.cuts.map(() => []);
  let cursor = 0;

  for (let index = 0; index < source.length; index++) {
    const word = source[index];
    const written = word.text.trim();
    if (!written) continue;

    const at = raw.indexOf(written, cursor);
    if (at === -1) return undefined;

    cursor = at + written.length;

    // @hiaaryan: A word inside a bracket belongs to that caption, without the marks: "(ah)," is
    // "ah".
    const until = cursor;
    const hit = split.cuts.findIndex(([from, to]) => at < to && until > from);
    const cut = split.cuts[hit];
    const text = cut
      ? raw.slice(Math.max(at, cut[0] + 1), Math.min(until, cut[1] - 1)).trim()
      : unwrapped
        ? unbracket(written)
        : written;
    if (!text) continue;

    const end =
      word.end ??
      source[index + 1]?.start ??
      finalEnd(word.start, line.end, next);
    const duration = Math.min(
      MAX_WORD_MS,
      Math.max(MIN_WORD_MS, end - word.start),
    );
    const letters = text.match(/[\p{L}\p{N}]/gu)?.length ?? 1;

    (cut ? asides[hit] : words).push({
      text,
      start: word.start,
      end: word.start + duration,
      space: /\s/.test(raw[cursor] ?? ""),
      held: duration >= HELD_MIN_MS && duration / letters >= HELD_MS_PER_LETTER,
    });
  }

  if (!spelled(words, split.text)) return undefined;

  const aboveWords =
    split.above === undefined
      ? undefined
      : spelled(asides.shift() ?? [], split.above);
  const below = asides.map((run, index) => spelled(run, split.below?.[index]));

  // @hiaaryan: Captions swap by their timing, so one that is not spelled leaves them all untimed.
  return {
    words,
    aboveWords,
    belowWords: below.every((run) => run !== undefined) ? below : undefined,
  };
}

export function parseTimed(lines: TimedLine[]): LyricProps[] {
  const parsed: LyricProps[] = [];

  // @hiaaryan: When the previous line's last word stops: the next may not take over before this.
  let busyUntil = 0;

  lines.forEach((line, index) => {
    const raw = line.text.trim();
    const split = splitBracket(raw);
    const lyric = toLyric(String(index), line.start, split);
    const after = lines[index + 1];
    const placed = placeWords(
      line,
      raw,
      split,
      after && (after.words?.[0]?.start ?? after.start),
    );

    // @hiaaryan: Everything sung on the line, captions included.
    const sung = [
      placed?.aboveWords,
      placed?.words,
      ...(placed?.belowWords ?? []),
    ].flatMap((run) => run ?? []);

    // @hiaaryan: Waiting is capped at the line's own first word, so an overlapping line does not
    // arrive sung.
    const opens = sung.length
      ? Math.min(...sung.map((word) => word.start))
      : line.start;
    lyric.start = Math.min(Math.max(lyric.start, busyUntil), opens);

    if (placed) {
      Object.assign(lyric, placed);
      busyUntil = Math.max(...sung.map((word) => word.end));
    }

    parsed.push(lyric);
  });

  return withIntro(parsed);
}

export function parsePlain(text: string): LyricProps[] {
  return text
    .trim()
    .split(/\r?\n/)
    .map((line) => splitBracket(line.trim()))
    .filter((split) => split.text !== "")
    .map((split, index) => toLyric(String(index), 0, split));
}
