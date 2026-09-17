export interface LyricProps {
  id: string;
  text: string;
  bracket?: string;
  start: number;
  position?: "above" | "below";
  // @hiaaryan: A line that is only a bracket — "[Verse]" — so it renders as a caption, not a lyric.
  section?: boolean;
}

export interface ViewProps {
  lyrics: string;
  time: number;
  onSeek?: (timeInSeconds: number) => void;
}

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
