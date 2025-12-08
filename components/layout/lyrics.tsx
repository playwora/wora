"use client";

import type React from "react";
import { useEffect, useMemo, useRef } from "react";
import { cn } from "@/lib/utils";

export interface Line {
  id: string;
  text: string;
  bracketText?: string;
  start: number;
  position?: "above" | "below";
}

interface LyricsViewProps {
  lyrics: string;
  currentTime: number;
}

function parseLRC(lrcString: string): Line[] {
  const lines = lrcString.trim().split(/\r?\n/);
  const parsed: Line[] = [];
  const lrcRegex = /^\[(\d{2}):(\d{2})\.(\d{2,3})\]\s*(.*)$/;
  const bracketRegex = /[[(](.*?)[)\]]/;

  lines.forEach((line, index) => {
    const trimmed = line.trim();
    const match = trimmed.match(lrcRegex);
    if (!match) return;

    const minutes = Number(match[1]);
    const seconds = Number(match[2]);
    const fraction = Number(match[3]);
    const fractionIsMs = match[3].length === 3;

    let textRaw = match[4].trim();
    let bracketText: string | undefined;
    let position: "above" | "below" | undefined;

    const bracketMatch = bracketRegex.exec(textRaw);
    if (bracketMatch) {
      const bracketChunk = bracketMatch[0];
      const bracketInner = bracketMatch[1].trim();
      const bracketIndex = bracketMatch.index ?? -1;

      if (bracketIndex === 0) {
        const afterBracketPos = bracketChunk.length;
        if (
          textRaw.length >= afterBracketPos + 2 &&
          textRaw.slice(afterBracketPos, afterBracketPos + 2) === ", "
        ) {
          textRaw = textRaw.slice(afterBracketPos + 2).trim();
        } else {
          textRaw = textRaw.slice(afterBracketPos).trim();
        }
        bracketText = bracketInner;
        position = "above";
      } else {
        const before = textRaw.slice(0, bracketIndex);
        const after = textRaw.slice(bracketIndex + bracketChunk.length);
        textRaw = (before + after).trim();
        bracketText = bracketInner;
        position = "below";
      }
    }

    const fractionMs = fractionIsMs ? fraction : fraction * 10;
    const startInMs = (minutes * 60 + seconds) * 1000 + fractionMs;

    const start = Math.max(0, startInMs - 1000);

    parsed.push({
      id: String(index),
      text: textRaw || "...",
      bracketText,
      start,
      position,
    });
  });

  return parsed;
}

export function LyricsView({
  lyrics: lyricsInput,
  currentTime,
}: LyricsViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<(HTMLDivElement | null)[]>([]);

  const lyrics = useMemo(() => parseLRC(lyricsInput), [lyricsInput]);

  const activeLineIndex = useMemo(() => {
    if (!lyrics.length) return -1;

    // Before first line
    if (currentTime < lyrics[0].start) return -1;

    for (let i = 0; i < lyrics.length; i++) {
      const line = lyrics[i];
      const next = lyrics[i + 1];
      if (currentTime >= line.start && (!next || currentTime < next.start)) {
        return i;
      }
    }

    return lyrics.length - 1;
  }, [lyrics, currentTime]);

  // Center the active line using a CSS custom property
  useEffect(() => {
    if (!containerRef.current || !lyrics.length) return;

    const targetIndex = activeLineIndex === -1 ? 0 : activeLineIndex;
    const activeLine = lineRefs.current[targetIndex];
    if (!activeLine) return;

    const container = containerRef.current;
    const containerHeight = container.clientHeight;
    const lineHeight = activeLine.clientHeight;
    const lineTop = activeLine.offsetTop;

    const newOffset = containerHeight / 2 - lineHeight / 2 - lineTop;
    container.style.setProperty("--y-offset", `${newOffset}px`);
  }, [activeLineIndex, lyrics.length]);

  const effectiveActiveIndex = activeLineIndex === -1 ? 0 : activeLineIndex;

  return (
    <div className="relative flex h-screen max-h-[800px] w-full items-center justify-center overflow-hidden">
      <div
        ref={containerRef}
        className="relative flex h-full w-full max-w-4xl flex-col items-center overflow-hidden px-6"
        style={{ "--y-offset": "0px" } as React.CSSProperties}
      >
        <div className="lyrics-container flex w-full flex-col gap-10 py-[50vh]">
          {lyrics.map((line, index) => {
            const isActive = index === activeLineIndex;
            const distance = Math.abs(effectiveActiveIndex - index);

            const lineStyle = {
              "--line-delay": `${distance * 60}ms`,
              transform: "translateY(var(--y-offset)) translateZ(0)",
              transitionProperty: "transform",
              transitionDuration: "1200ms",
              transitionDelay: "var(--line-delay)",
              transitionTimingFunction: "cubic-bezier(0.25, 0.4, 0.25, 1)",
              willChange: "transform",
            } as React.CSSProperties;

            const textStyle: React.CSSProperties = {
              opacity: isActive ? 1 : 0.4,
              transform: `scale(${isActive ? 1 : 0.95}) translateZ(0)`,
              filter: isActive ? "blur(0px)" : "blur(2px)",
              transitionProperty: "opacity, transform, filter, color",
              transitionDuration: "500ms",
              transitionTimingFunction: "cubic-bezier(0.25, 0.1, 0.25, 1)",
              willChange: "opacity, transform",
            };

            return (
              <div
                key={line.id}
                ref={(el) => {
                  lineRefs.current[index] = el;
                }}
                className="lyric-line w-full origin-left text-left"
                style={lineStyle}
              >
                <div
                  className={cn(
                    "lyric-text origin-left cursor-pointer text-2xl font-semibold tracking-tight",
                    isActive ? "active text-white" : "text-white/30",
                  )}
                  style={textStyle}
                >
                  {line.bracketText && line.position === "above" && (
                    <div
                      className="mb-2 text-base text-white/50 first-letter:uppercase"
                      style={{
                        opacity: isActive ? 0.8 : 0.4,
                        transitionProperty: "opacity",
                        transitionDuration: "500ms",
                        transitionTimingFunction:
                          "cubic-bezier(0.25, 0.1, 0.25, 1)",
                      }}
                    >
                      {line.bracketText}
                    </div>
                  )}

                  <div className="text-pretty first-letter:uppercase">
                    {line.text}
                  </div>

                  {line.bracketText && line.position !== "above" && (
                    <div
                      className="mt-2 text-base text-white/50 first-letter:uppercase"
                      style={{
                        opacity: isActive ? 0.7 : 0.3,
                        transitionProperty: "opacity",
                        transitionDuration: "500ms",
                        transitionTimingFunction:
                          "cubic-bezier(0.25, 0.1, 0.25, 1)",
                      }}
                    >
                      {line.bracketText}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
