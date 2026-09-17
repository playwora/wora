import type { LyricProps } from "./types";

const LRC_LINE = /^\[(\d{2}):(\d{2})\.(\d{2,3})\]\s*(.*)$/;
const BRACKET = /[[(](.*?)[)\]]/;

// @hiaaryan: A line that is only a bracket — "[Verse 1]" — marks a section rather than a lyric.
const SECTION_ONLY = /^[[(].*[)\]]$/;

const LEAD_MS = 1000;

// @hiaaryan: Shortest intro worth a placeholder; below this it would only flash.
const INTRO_MIN_MS = 1500;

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

    let textRaw = match[4].trim();
    let bracket: string | undefined;
    let position: "above" | "below" | undefined;

    const bracketMatch = BRACKET.exec(textRaw);
    if (bracketMatch) {
      const bracketChunk = bracketMatch[0];
      const bracketInner = bracketMatch[1].trim();
      const bracketIndex = bracketMatch.index ?? -1;

      if (bracketIndex === 0) {
        const afterBracketPos = bracketChunk.length;
        const hasCommaSpace =
          textRaw.slice(afterBracketPos, afterBracketPos + 2) === ", ";
        textRaw = textRaw
          .slice(afterBracketPos + (hasCommaSpace ? 2 : 0))
          .trim();
        bracket = bracketInner;
        position = "above";
      } else {
        const before = textRaw.slice(0, bracketIndex);
        const after = textRaw.slice(bracketIndex + bracketChunk.length);
        textRaw = (before + after).trim();
        bracket = bracketInner;
        position = "below";
      }
    }

    const fractionMs = fractionIsMs ? fraction : fraction * 10;
    const startInMs = (minutes * 60 + seconds) * 1000 + fractionMs;

    const start = Math.max(0, startInMs - LEAD_MS);

    // @hiaaryan: Bracket was the whole line, so promote it instead of captioning an empty "...".
    const sectionLabel = textRaw === "" ? bracket : undefined;

    parsed.push({
      id: String(index),
      text: sectionLabel ?? (textRaw || "..."),
      bracket: sectionLabel === undefined ? bracket : undefined,
      start,
      position: sectionLabel === undefined ? position : undefined,
      section: sectionLabel !== undefined,
    });
  }

  // @hiaaryan: Without a line at zero `activeLineIndex` stays -1 through the whole intro.
  const [first] = parsed;
  if (first && first.start >= INTRO_MIN_MS) {
    parsed.unshift({ id: "intro", text: "...", start: 0 });
  }

  return parsed;
}

// @hiaaryan: Plain lyrics carry no timing, so a line is only its text and its order.
export function parsePlain(text: string): LyricProps[] {
  return text
    .trim()
    .split(/\r?\n/)
    .map((line, index) => {
      const trimmed = line.trim();
      const section = SECTION_ONLY.test(trimmed);

      return {
        id: String(index),
        text: section ? trimmed.slice(1, -1).trim() : trimmed,
        start: 0,
        section,
      };
    })
    .filter((line) => line.text !== "");
}
