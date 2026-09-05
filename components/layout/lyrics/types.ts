import type React from "react";

export interface LyricProps {
  id: string;
  text: string;
  bracket?: string;
  start: number;
  position?: "above" | "below";
  /**
   * A line that is nothing but a bracket — "[Verse]", "(Chorus)". It marks a
   * section rather than being sung, so it renders in the line's own place at
   * the bracket's smaller size.
   */
  section?: boolean;
}

export interface ViewProps {
  lyrics: string;
  time: number;
  onSeek?: (timeInSeconds: number) => void;
}

export type CSSVarStyle = React.CSSProperties;

export interface LineProps {
  lyric: LyricProps;
  index: number;
  isActive: boolean;
  effectiveActiveIndex: number;
  shouldAnimateTransform: boolean;
  yOffset: number;
  lyricRef: (el: HTMLDivElement | null) => void;
  onSeek?: (timeInSeconds: number) => void;
  isUserScrolling: boolean;
}
