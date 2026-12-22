import type { TimedLine } from "@/lib/lyrics";

// @hiaaryan: One timed unit of a line. Usually a word, sometimes a syllable of one — lrclib
// splits "Whoa-oh" in two — so `space` is what says where a word actually ends.
export interface WordProps {
  text: string;
  // @hiaaryan: Real times in ms. The line's own `start` is pulled early; these are not.
  start: number;
  end: number;
  space: boolean;
  // @hiaaryan: Sung long for its length, so it earns the glow.
  held: boolean;
}

export interface LyricProps {
  id: string;
  text: string;
  // @hiaaryan: Bracketed asides lifted out of the line: one that opened it, and one from
  // anywhere after. A line can carry both — "(Ah) make my heart race (ah)".
  above?: string;
  below?: string;
  start: number;
  // @hiaaryan: Only on word-synced lines.
  words?: WordProps[];
  // @hiaaryan: The captions' own words, where the timing reaches into the brackets.
  aboveWords?: WordProps[];
  belowWords?: WordProps[];
}

export interface ViewProps {
  lyrics: string;
  // @hiaaryan: Word-synced lines. When present they are the lyrics, and `lyrics` is unused.
  lines?: TimedLine[];
  onSeek?: (timeInSeconds: number) => void;
  // @hiaaryan: The full-screen player's size.
  big?: boolean;
}

export interface LineProps {
  lyric: LyricProps;
  index: number;
  isActive: boolean;
  effectiveActiveIndex: number;
  shouldAnimateTransform: boolean;
  lyricRef: (el: HTMLDivElement | null) => void;
  onSeek?: (timeInSeconds: number) => void;
  isUserScrolling: boolean;
}
