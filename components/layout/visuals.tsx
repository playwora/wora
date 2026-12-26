"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { commands } from "@/bindings";
import { useTauriEvent } from "@/lib/events";
import { analyse, FLOOR, gather, SIZE, span } from "@/lib/spectrum";
import { cn } from "@/lib/utils";

// @hiaaryan: A reading opens with the track's rate, the frames played so far, and the frame it ends
// at.
const HEAD = 3;

const SILENCE = new Float32Array(2 * SIZE);

// @hiaaryan: Milliseconds without new frames before the music counts as stopped.
const LOOK = 150;

// @hiaaryan: Pixels a second the spectrogram travels, and heights a second a bar or meter falls.
const TRAVEL = 60;
const FALL = 1.2;

const BAR = 7;
const QUIETEST = -60;

// @hiaaryan: A level counts as sound from HEARD up over RUN bins, named after SETTLE seconds of
// music.
const HEARD = 0.1;
const RUN = 8;
const SETTLE = 10;

// @hiaaryan: A cut is half a kilohertz louder than the half above by CLIFF; under LOSSY hertz, an
// encoder's.
const CLIFF = 0.15;
const LOSSY = 19500;

const INK = "255 255 255";

const WAVE = SIZE / 2;
const USUAL = 44100;

// @hiaaryan: A tick placed by a CSS length along its axis. Named ones are main ticks.
type Mark = { at: string; name?: string };

// @hiaaryan: Rounded: the browser shortens long decimals in prebuilt HTML, failing hydration.
const percent = (share: number) => `${+(100 * share).toFixed(3)}%`;

const ladder = (low: number, high: number, steps: number, every: number) =>
  Array.from({ length: steps + 1 }, (_, step): Mark => ({
    at: percent(step / steps),
    name: step % every ? undefined : `${low + ((high - low) * step) / steps}`,
  }));

const LOUDNESS = ladder(QUIETEST, 0, 20, 4);
const LEVELS = ladder(FLOOR, 0, 12, 4);
const SWING = ladder(-1, 1, 8, 4);

const AGO = Array.from({ length: 61 }, (_, seconds): Mark => ({
  at: `${seconds * TRAVEL}px`,
  name: seconds % 5 ? undefined : seconds ? `${seconds}s` : "",
}));

const hertz = (pitch: number) =>
  pitch < 1000 ? `${Math.round(pitch)}` : `${pitch / 1000}k`;

// @hiaaryan: Counted from 1 kHz: a name every `octaves`, each gap cut into `parts`.
function pitches(rate: number, octaves: number, parts: number) {
  const [low, high] = span(rate);
  const marks: Mark[] = [];

  for (
    let step = Math.ceil((parts * Math.log2(low / 1000)) / octaves);
    ;
    step++
  ) {
    const pitch = 1000 * 2 ** ((step * octaves) / parts);
    if (pitch > high) return marks;

    marks.push({
      at: percent(Math.log(pitch / low) / Math.log(high / low)),
      name: step % parts ? undefined : hertz(pitch),
    });
  }
}

function times(rate: number) {
  const whole = (1000 * WAVE) / rate;
  const step = [1, 2, 5, 10, 20].find((step) => whole / step <= 6) ?? 50;

  return Array.from(
    { length: Math.floor((5 * whole) / step) + 1 },
    (_, fifth): Mark => ({
      at: percent((fifth * step) / 5 / whole),
      name: fifth % 5 ? undefined : `${(fifth * step) / 5}ms`,
    }),
  );
}

const LABEL = "font-mono text-[10px] tracking-widest text-foreground uppercase";

// @hiaaryan: Per side: the box, a mark's layout, the edge it is placed from, main and small tick
// sizes.
const AXES = {
  left: [
    "inset-y-0 right-full mr-4",
    "right-0 h-0 flex-row-reverse",
    "bottom",
    "h-px w-1.5",
    "h-px w-[3px]",
  ],
  right: [
    "inset-y-0 left-full ml-4",
    "left-0 h-0",
    "bottom",
    "h-px w-1.5",
    "h-px w-[3px]",
  ],
  below: [
    "inset-x-0 top-full mt-4",
    "top-0 w-0 flex-col",
    "left",
    "h-1.5 w-px",
    "h-[3px] w-px",
  ],
  ago: [
    "inset-x-0 top-full mt-4",
    "top-0 w-0 flex-col",
    "right",
    "h-1.5 w-px",
    "h-[3px] w-px",
  ],
} as const;

// @hiaaryan: Nothing here is moved by a transform, so every tick lands on whole pixels.
function Axis({ side, marks }: { side: keyof typeof AXES; marks: Mark[] }) {
  const [box, mark, edge, main, small] = AXES[side];

  return (
    <div className={cn("pointer-events-none absolute", box)}>
      {marks.map(({ at, name }) => (
        <div
          key={at}
          className={cn("absolute flex items-center gap-1.5", mark)}
          style={{ [edge]: at }}
        >
          <span
            className={cn(
              "shrink-0",
              name === undefined
                ? cn(small, "bg-foreground/15")
                : cn(main, "bg-amber-500"),
            )}
          />
          <span className="font-mono text-[9px] whitespace-nowrap text-foreground">
            {name}
          </span>
        </div>
      ))}
    </div>
  );
}

// @hiaaryan: Sizes a canvas to its pixels, which wipes it; otherwise clears it unless told to keep.
function fit(canvas: HTMLCanvasElement, keep = false) {
  const scale = window.devicePixelRatio;
  const width = Math.round(canvas.clientWidth * scale);
  const height = Math.round(canvas.clientHeight * scale);
  const context = canvas.getContext("2d")!;

  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  } else if (!keep) {
    context.clearRect(0, 0, width, height);
  }

  return context;
}

function Panel({
  name,
  canvas,
  className,
  picture,
  children,
}: {
  name: string;
  canvas: React.Ref<HTMLCanvasElement>;
  className?: string;
  picture?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={cn("relative min-h-0 min-w-0", className)}>
      <p className={cn(LABEL, "absolute bottom-full mb-5")}>{name}</p>
      <canvas
        ref={canvas}
        className={cn("absolute inset-0 size-full cursor-crosshair", picture)}
      />
      {children}
    </div>
  );
}

export function Visuals() {
  const spectrogram = useRef<HTMLCanvasElement>(null);
  const oscilloscope = useRef<HTMLCanvasElement>(null);
  const spectrum = useRef<HTMLCanvasElement>(null);
  const meter = useRef<HTMLCanvasElement>(null);

  const [rate, setRate] = useState(USUAL);

  // @hiaaryan: A name every two octaves up the spectrogram, so its names sit as far apart as the
  // others'.
  const upward = useMemo(() => pitches(rate, 2, 4), [rate]);
  const across = useMemo(() => pitches(rate, 1, 3), [rate]);
  const clock = useMemo(() => times(rate), [rate]);

  // @hiaaryan: Seconds of the past the spectrogram is wide enough to hold.
  const [reach, setReach] = useState(0);

  const [cut, setCut] = useState<{ at: string; name: string }>();

  const swapped = useRef(0);

  useTauriEvent("track-change", () => {
    swapped.current = performance.now();
  });

  useEffect(() => {
    const sound = new Float32Array(SIZE);
    const levels = new Float32Array(SIZE / 2);
    const most = new Float32Array(SIZE / 2);
    const sums = new Float64Array(SIZE / 2 + 1);
    let rows = new Float32Array(0);
    let heard = new Float32Array(0);
    let bars = new Float32Array(0);
    const sides = [0, 0];
    const peaks = [0, 0];

    let frame = 0;
    let stopped = false;
    let before = performance.now();
    let owed = 0;
    let drawn = 0;
    let asked = -Infinity;
    let changed = -Infinity;
    let played = -1;
    let end = 0;
    let pace = 0;
    let fits = 0;
    let listened = 0;
    let named = "";

    const draw = async (now: number) => {
      const wide = Math.floor((spectrogram.current?.clientWidth ?? 0) / TRAVEL);
      if (wide !== fits) setReach((fits = wide));

      const seconds = Math.min((now - before) / 1000, 0.1);
      const scale = window.devicePixelRatio;
      const fall = FALL * seconds;
      before = now;

      // @hiaaryan: Playing while the frame count was lately seen to move; otherwise read less
      // often.
      const moving = now - changed < LOOK;
      let data = SILENCE;

      if (moving || now - asked > LOOK) {
        asked = now;

        // @hiaaryan: Sound arrives a buffer at a time; asked for by the clock, it comes evenly.
        const read = await commands
          .scope(end + pace * seconds)
          .catch(() => undefined);
        if (stopped) return;

        if (read instanceof ArrayBuffer) {
          const [rate, count, upTo] = new Float64Array(read, 0, HEAD);

          // @hiaaryan: The first reading only sets the count: what it holds may be old.
          if (played >= 0 && count !== played) changed = now;
          if (moving) data = new Float32Array(read, 8 * HEAD);
          if (rate && rate !== pace) setRate(rate);

          played = count;
          end = upTo;
          pace = rate;
        }
      }

      const loudest = [0, 0];
      for (let index = 0; index < SIZE; index++) {
        const left = data[2 * index];
        const right = data[2 * index + 1];

        sound[index] = (left + right) / 2;

        // @hiaaryan: Only the newest quarter, about one frame's worth, or a single hit holds the
        // meter up.
        if (index >= (3 * SIZE) / 4) {
          loudest[0] = Math.max(loudest[0], Math.abs(left));
          loudest[1] = Math.max(loudest[1], Math.abs(right));
        }
      }

      analyse(sound, levels);

      // @hiaaryan: The loudest each pitch has been, emptied while the old track is still coming
      // through.
      if (now - swapped.current < 500) {
        most.fill(0);
        listened = 0;
      } else if (moving) {
        for (let bin = 0; bin < most.length; bin++) {
          if (levels[bin] > most[bin]) most[bin] = levels[bin];
        }
        listened += seconds;
      }

      // @hiaaryan: The treble ends at the top of the highest run of pitches that were heard.
      let edge = 0;
      for (let bin = most.length - 1, run = 0; bin > 0 && !edge; bin--) {
        run = most[bin] >= HEARD ? run + 1 : 0;
        if (run === RUN) edge = bin + RUN - 1;
      }

      // @hiaaryan: The steepest fall from one half kilohertz to the next, above where music can
      // end.
      const band = Math.round((500 * SIZE) / pace);
      let cliff = 0;
      let drop = CLIFF;
      for (let bin = 0; bin < most.length; bin++)
        sums[bin + 1] = sums[bin] + most[bin];
      for (let bin = 20 * band; bin < most.length - band; bin++) {
        const fall =
          (2 * sums[bin] - sums[bin - band] - sums[bin + band]) / band;
        if (fall >= drop) [cliff, drop] = [bin, fall];
      }

      const [low, high] = span(pace);
      const pitch = 100 * Math.round(((cliff || edge) * pace) / SIZE / 100);
      const verdict = !cliff
        ? ""
        : pitch < LOSSY
          ? "Likely lossy · "
          : pitch < 0.3 * pace
            ? "Likely upsampled · "
            : "";
      const name =
        listened < SETTLE || !edge ? "" : `${verdict}Cutoff ${pitch / 1000}k`;

      if (name !== named) {
        named = name;
        setCut(
          name
            ? {
                at: percent(Math.log(pitch / low) / Math.log(high / low)),
                name,
              }
            : undefined,
        );
      }

      if (spectrogram.current && moving) {
        const canvas = spectrogram.current;
        const context = fit(canvas, true);
        const { width, height } = canvas;

        // @hiaaryan: Another rate has another pitch axis, so the old picture is wiped.
        if (drawn !== pace) context.clearRect(0, 0, width, height);
        drawn = pace;

        // @hiaaryan: By the clock, so one speed on any display; the fraction of a pixel is carried
        // over.
        owed += seconds * TRAVEL * scale;
        const step = Math.floor(owed);
        owed -= step;

        if (step > 0 && height > 0) {
          if (rows.length !== height) rows = new Float32Array(height);
          gather(levels, pace, rows);

          // @hiaaryan: `copy` so the picture is moved, not painted over itself.
          context.globalCompositeOperation = "copy";
          context.drawImage(canvas, -step, 0);

          const column = context.createImageData(step, height);
          for (let at = 0; at < column.data.length; at += 4) {
            const row = height - 1 - Math.floor(at / 4 / step);

            column.data[at] = column.data[at + 1] = column.data[at + 2] = 255;
            column.data[at + 3] = 255 * rows[row] ** 3;
          }
          context.putImageData(column, width - step, 0);
        }
      }

      if (oscilloscope.current) {
        const canvas = oscilloscope.current;
        const context = fit(canvas);
        const { width, height } = canvas;

        // @hiaaryan: Started on a rising zero crossing, so a steady note stands still.
        let start = 1;
        while (start < WAVE && !(sound[start - 1] < 0 && sound[start] >= 0)) {
          start += 1;
        }

        context.beginPath();
        for (let x = 0; x <= width; x += scale) {
          const value = sound[start + Math.floor((x / width) * (WAVE - 1))];
          context.lineTo(x, (height / 2) * (1 - value));
        }
        context.lineWidth = 1.5 * scale;
        context.lineJoin = "round";
        context.strokeStyle = `rgb(${INK} / 0.85)`;
        context.stroke();
      }

      if (spectrum.current) {
        const canvas = spectrum.current;
        const context = fit(canvas);
        const { width, height } = canvas;
        const count = Math.floor(width / (BAR * scale));

        if (bars.length !== count) {
          bars = new Float32Array(count);
          heard = new Float32Array(count);
        }
        gather(levels, pace, heard);

        context.beginPath();
        for (let bar = 0; bar < count; bar++) {
          bars[bar] = Math.max(heard[bar], bars[bar] - fall);

          // @hiaaryan: Never shorter than its own width, so silence is a row of dots.
          const wide = (BAR - 3) * scale;
          const tall = Math.max(wide, bars[bar] * height);
          const left = (bar * width) / count;

          context.roundRect(left, height - tall, wide, tall, wide / 2);
        }
        context.fillStyle = `rgb(${INK} / 0.8)`;
        context.fill();
      }

      if (meter.current) {
        const canvas = meter.current;
        const context = fit(canvas);
        const { width, height } = canvas;
        const wide = width / 2 - 3 * scale;

        for (const side of [0, 1]) {
          const level = 1 - (20 * Math.log10(loudest[side] + 1e-9)) / QUIETEST;
          const left = side * (width - wide);

          // @hiaaryan: The peak line falls slower than the bar, so it can be read after it has
          // passed.
          sides[side] = Math.max(0, level, sides[side] - fall);
          peaks[side] = Math.max(sides[side], peaks[side] - fall / 4);

          context.fillStyle = `rgb(${INK} / 0.08)`;
          context.fillRect(left, 0, wide, height);
          context.fillStyle = `rgb(${INK} / 0.8)`;
          context.fillRect(left, height * (1 - sides[side]), wide, height);
          context.fillRect(left, height * (1 - peaks[side]), wide, 2 * scale);
        }
      }

      frame = requestAnimationFrame(draw);
    };

    frame = requestAnimationFrame(draw);

    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    // @hiaaryan: Rows of 5, 2 and 3 with as many named steps, so names sit one distance apart on
    // every chart.
    <div className="grid h-full w-full grid-cols-[1fr_auto] grid-rows-[5fr_2fr_3fr] gap-x-8 gap-y-27 px-20 pt-25 pb-20">
      <Panel name="Spectrogram" canvas={spectrogram} picture="mask-l-from-75%">
        <Axis side="left" marks={upward} />
        <Axis side="ago" marks={AGO.slice(0, reach + 1)} />
      </Panel>

      <Panel name="Peak" canvas={meter} className="row-span-3 w-9">
        <Axis side="right" marks={LOUDNESS} />
      </Panel>

      <Panel name="Oscilloscope" canvas={oscilloscope}>
        <Axis side="left" marks={SWING} />
        <Axis side="below" marks={clock} />
      </Panel>

      <Panel name="Spectrum" canvas={spectrum}>
        <Axis side="left" marks={LEVELS} />
        <Axis side="below" marks={across} />

        {cut ? (
          <div
            className="pointer-events-none absolute inset-y-0 w-px animate-in bg-amber-500/60 transition-[left] duration-500 fade-in"
            style={{ left: cut.at }}
          >
            <span className="absolute top-0 right-full mr-2 font-mono text-[9px] tracking-widest whitespace-nowrap text-amber-500 uppercase">
              {cut.name}
            </span>
          </div>
        ) : null}
      </Panel>
    </div>
  );
}
