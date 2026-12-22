import type { TimedLine } from "@/lib/lyrics";

import type { LyricProps, WordProps } from "./types";

const LRC_LINE = /^\[(\d{2}):(\d{2})\.(\d{2,3})\]\s*(.*)$/;
const BRACKET = /[[(](.*?)[)\]]/;
const BRACKET_MARKS = /[()[\]]/g;

const LEAD_MS = 1000;

// @hiaaryan: Shortest intro worth a placeholder; below this it would only flash.
const INTRO_MIN_MS = 1500;

// @hiaaryan: A word is "held" when it lasts this long and is short for it. Both halves matter:
// "everything" over a second is just a long word, while "name" over a second is a note.
export const HELD_MIN_MS = 1000;
const HELD_MS_PER_LETTER = 150;

// @hiaaryan: lrclib gives a word no end, so its end is the next word's start — which silently
// includes any breath between them. The cap keeps a long rest from becoming a ten-second wipe.
const MAX_WORD_MS = 5000;
const MIN_WORD_MS = 60;

// @hiaaryan: Letters and digits only. Cutting a bracket out of a line strands its punctuation
// — "karma (karma), perfume" leaves " , " behind — and that must not count as a disagreement.
const bare = (text: string) => text.replace(/[^\p{L}\p{N}]+/gu, "");

interface Split {
  text: string;
  above?: string;
  below?: string;
  // @hiaaryan: Where each bracket chunk sat in the raw text, so its words can be told apart.
  cuts: [number, number][];
}

// @hiaaryan: A bracket that opens the line captions it from above; the first one after that
// captions it from below. Each is looked for on its own, so a line with both loses both —
// it used to keep the second in the lyric, as "(ah)" trailing the line it echoes.
function liftBrackets(raw: string): Split {
  const cuts: [number, number][] = [];
  let above: string | undefined;
  let from = 0;

  const lead = BRACKET.exec(raw);

  if (lead && lead.index === 0) {
    const afterBracketPos = lead[0].length;
    const hasCommaSpace =
      raw.slice(afterBracketPos, afterBracketPos + 2) === ", ";

    above = lead[1].trim();
    cuts.push([0, afterBracketPos]);
    from = afterBracketPos + (hasCommaSpace ? 2 : 0);
  }

  const rest = raw.slice(from);
  const aside = BRACKET.exec(rest);

  if (!aside) return { text: rest.trim(), above, cuts };

  const end = aside.index + aside[0].length;
  cuts.push([from + aside.index, from + end]);

  return {
    text: (rest.slice(0, aside.index) + rest.slice(end)).trim(),
    above,
    below: aside[1].trim(),
    cuts,
  };
}

const unbracket = (raw: string) =>
  raw.replace(BRACKET_MARKS, "").replace(/\s+/g, " ").trim();

// @hiaaryan: Nothing left once the brackets are lifted means they were the lyric — "(Ooh)"
// sung on a line of its own. That is a line like any other, shown without the brackets,
// rather than a caption with no line to sit on.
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

// @hiaaryan: Nothing says when a line's last word stops. Lyricsfiles leave word ends out, and
// the line's own `end_ms` is not a measurement: uploads either stamp it a beat after the last
// word starts (so held endings never glowed) or copy the next line's start into it (so the
// next line got no time to arrive). What is known is the gap to the next line's first word,
// so the ending is placed inside it: the singer is taken to hold for most of the gap and
// breathe for the rest.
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

// @hiaaryan: Closes off one run of words — the line's, or a caption's. `undefined` whenever
// they do not spell `text`, because words that do not would animate text that is not there.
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

// @hiaaryan: Lines up a line's timed words against the text the view will actually show: the
// line itself, and each caption lifted out of it. `undefined` — the line then falls back to
// plain line-level — when the words do not spell the line.
// @hiaaryan: `next` is when the following line's first word starts, if there is one.
function placeWords(
  line: TimedLine,
  raw: string,
  split: Split,
  next?: number,
): Placed | undefined {
  const source = line.words;
  if (!source || split.text === "") return undefined;

  // @hiaaryan: Brackets in the line and none of them cut out: the line was nothing but
  // brackets, so its words still carry them — "(Ooh", "ooh)" — and the view must not.
  const unwrapped = split.cuts.length === 0 && BRACKET.test(raw);

  const words: WordProps[] = [];
  const above: WordProps[] = [];
  const below: WordProps[] = [];
  let cursor = 0;

  for (let index = 0; index < source.length; index++) {
    const word = source[index];
    const written = word.text.trim();
    if (!written) continue;

    const at = raw.indexOf(written, cursor);
    if (at === -1) return undefined;

    cursor = at + written.length;

    // @hiaaryan: A word inside a bracket belongs to that caption, and is only the part of it
    // between the marks: "(ah)," is "ah". The first cut is the caption above when there is one.
    const until = cursor;
    const cut = split.cuts.find(([from, to]) => at < to && until > from);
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
    const run = !cut
      ? words
      : cut === split.cuts[0] && split.above !== undefined
        ? above
        : below;

    run.push({
      text,
      start: word.start,
      end: word.start + duration,
      space: /\s/.test(raw[cursor] ?? ""),
      held: duration >= HELD_MIN_MS && duration / letters >= HELD_MS_PER_LETTER,
    });
  }

  if (!spelled(words, split.text)) return undefined;

  return {
    words,
    aboveWords: spelled(above, split.above),
    belowWords: spelled(below, split.below),
  };
}

export function parseTimed(lines: TimedLine[]): LyricProps[] {
  const parsed: LyricProps[] = [];

  // @hiaaryan: When the previous line's last word stops. Only one line is ever active, so the
  // next one may not take over before this, lead or no lead.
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

    // @hiaaryan: Everything sung on the line, captions included: an echo in brackets is as
    // much a part of it as the words it follows.
    const sung = [
      placed?.aboveWords,
      placed?.words,
      placed?.belowWords,
    ].flatMap((run) => run ?? []);

    // @hiaaryan: Waiting is capped at the line's own first word. Where two lines genuinely
    // overlap, the newer one wins rather than arriving with its opening words already sung.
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

// @hiaaryan: Plain lyrics carry no timing, so a line is its text, its captions and its order.
export function parsePlain(text: string): LyricProps[] {
  return text
    .trim()
    .split(/\r?\n/)
    .map((line) => splitBracket(line.trim()))
    .filter((split) => split.text !== "")
    .map((split, index) => toLyric(String(index), 0, split));
}
