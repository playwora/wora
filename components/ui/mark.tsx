"use client";

import { motion, type TargetAndTransition } from "motion/react";
import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

// @hiaaryan: The Figma frame's own numbers; it cannot be exported, as SVG has no progressive blur.
const PETAL =
  "M257.101 178.976C336.489 178.976 401.359 105.299 342.144 52.4208C304.557 18.8563 253.579 0 200.423 0C147.268 0 96.2893 18.8563 58.7026 52.4207C-0.512478 105.299 64.3572 178.976 143.746 178.976Z";
const WIDTH = 400.846;
const HEIGHT = 178.976;

// @hiaaryan: The frame's three layers, bottom first. A turn of `fold` degrees lays a petal flat.
const PETALS = [
  { at: "matrix(-1 0 0 -1 456.431 363.236)", fold: 0 },
  {
    at: "matrix(-0.707107 0.707107 -0.707107 -0.707107 461 177.556)",
    fold: 45,
  },
  {
    at: "matrix(-0.707107 -0.707107 0.707107 -0.707107 334.441 460.996)",
    fold: -45,
  },
];

// @hiaaryan: The part of the 512 frame the mark and its blur take up: what Figma exports.
const CROP = { x: 38.25, y: 51.25, width: 435.5, height: 410 };

// @hiaaryan: Where the petals' edges meet; they turn about it like a fan.
const HINGE = "50% 76.16%";

// @hiaaryan: How far shut a petal is: 1 before it opens, and part of the way again at work.
const SHUT = "(1 - var(--open) + var(--work))";

// @hiaaryan: A loop for one of the two states, each petal `lag` seconds behind the last.
const loop = (duration: number, lag: number) =>
  ({ repeat: Infinity, ease: "easeInOut", duration, delay: lag }) as const;

// @hiaaryan: A slow spring with little bounce, so a petal moves as if it had weight.
const pose = (
  index: number,
  loading?: boolean,
  working?: boolean,
): TargetAndTransition => ({
  "--open": 1,
  "--sway": loading ? [0, 7, 0, -7, 0] : 0,
  "--work": working ? [0, 0.45, 0] : 0,
  transition: {
    delay: index * 0.15,
    type: "spring",
    duration: 1.8,
    bounce: 0.3,
    // @hiaaryan: The upper petals trail the bottom one, so it sways and does not just tilt.
    ...(loading && { "--sway": loop(2.8, index * 0.12) }),
    // @hiaaryan: Each folds part of the way shut and fans out again, one after another.
    ...(working && { "--work": loop(2.4, index * 0.3) }),
  },
});

// @hiaaryan: From none at the sharp edge to this at the far one, fitted to Figma's 53px blur.
const BLUR = 23;
const STEPS = 12;
const STEP = HEIGHT / STEPS;

// @hiaaryan: Room round the petal for the blur to spread into before it is cut off.
const PAD = 120;
const BOX = {
  x: -PAD,
  y: -PAD,
  width: WIDTH + 2 * PAD,
  height: HEIGHT + 2 * PAD,
};

// @hiaaryan: Drawn once for the whole app: the blurs are too slow to run per petal.
let picture: Promise<string> | undefined;

const DENSITY = 2;

async function draw(svg: SVGSVGElement) {
  const image = new Image();
  const markup = new XMLSerializer().serializeToString(svg);
  image.src = `data:image/svg+xml,${encodeURIComponent(markup)}`;
  await image.decode();

  const canvas = document.createElement("canvas");
  canvas.width = BOX.width * DENSITY;
  canvas.height = BOX.height * DENSITY;
  canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);

  return canvas.toDataURL();
}

// @hiaaryan: Give it a width; the height follows. It fans open on arrival only with `reveal`,
// sways while `loading`, and folds and fans while `working`.
export function Mark({
  className,
  reveal,
  loading,
  working,
}: {
  className?: string;
  reveal?: boolean;
  loading?: boolean;
  working?: boolean;
}) {
  const source = useRef<SVGSVGElement>(null);
  const [petal, setPetal] = useState<string>();

  useEffect(() => {
    if (source.current) picture ??= draw(source.current);
    void picture?.then(setPetal);
  }, []);

  return (
    <div
      className={cn("relative", className)}
      style={{ aspectRatio: CROP.width / CROP.height }}
    >
      <span className="sr-only">wora</span>

      {/* @hiaaryan: What `draw` pictures: every blur strength, each masked to its band. Never
          painted here. */}
      {petal ? null : (
        <svg
          ref={source}
          aria-hidden
          viewBox={`${BOX.x} ${BOX.y} ${BOX.width} ${BOX.height}`}
          width={BOX.width}
          height={BOX.height}
          className="absolute size-0"
          style={{ isolation: "isolate" }}
        >
          <linearGradient
            id="mark-fade"
            gradientUnits="userSpaceOnUse"
            x2="0"
            y2={HEIGHT / 0.968}
          >
            <stop stopColor="#fff" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>

          {Array.from({ length: STEPS + 1 }, (_, step) => (
            <g
              key={step}
              mask={`url(#mark-band-${step})`}
              // @hiaaryan: The bands cross-fade, so they have to add up, not cover one another.
              style={{ mixBlendMode: "plus-lighter" }}
            >
              {/* @hiaaryan: A band peaks on its own line. The last never fades: past the far edge all
                  is full blur. */}
              <linearGradient
                id={`mark-ramp-${step}`}
                gradientUnits="userSpaceOnUse"
                x2="0"
                y1={(step - 1) * STEP}
                y2={(step + 1) * STEP}
              >
                <stop stopColor="#fff" stopOpacity="0" />
                <stop offset="0.5" stopColor="#fff" />
                <stop
                  offset="1"
                  stopColor="#fff"
                  stopOpacity={step === STEPS ? 1 : 0}
                />
              </linearGradient>
              <mask
                id={`mark-band-${step}`}
                maskUnits="userSpaceOnUse"
                {...BOX}
              >
                <rect {...BOX} fill={`url(#mark-ramp-${step})`} />
              </mask>
              <filter
                id={`mark-blur-${step}`}
                filterUnits="userSpaceOnUse"
                {...BOX}
              >
                <feGaussianBlur stdDeviation={(BLUR * step) / STEPS} />
              </filter>

              {/* @hiaaryan: WebKit clips a mask to what it covers; without this the blur is cut at
                  the petal's box. */}
              <rect {...BOX} fill="none" />
              <path
                d={PETAL}
                fill="url(#mark-fade)"
                filter={`url(#mark-blur-${step})`}
              />
            </g>
          ))}
        </svg>
      )}

      {petal
        ? PETALS.map(({ at, fold }, index) => (
            <motion.svg
              key={at}
              aria-hidden
              viewBox={`${CROP.x} ${CROP.y} ${CROP.width} ${CROP.height}`}
              className="absolute inset-0 size-full overflow-visible"
              // @hiaaryan: All read from how far shut it is: nothing shows for the last quarter,
              // solid by a quarter.
              style={{
                transformOrigin: HINGE,
                transform: `rotate(calc(${fold}deg * ${SHUT} + var(--sway) * 1deg)) scale(calc(1 - 0.2 * ${SHUT}))`,
                opacity: `calc((0.75 - ${SHUT}) / 0.5)`,
                // @hiaaryan: On a layer of its own while it loops, so a frame moves it unpainted.
                willChange: loading || working ? "transform" : undefined,
              }}
              initial={{ "--open": reveal ? 0 : 1, "--sway": 0, "--work": 0 }}
              animate={pose(index, loading, working)}
            >
              <image href={petal} transform={at} {...BOX} />
            </motion.svg>
          ))
        : null}
    </div>
  );
}
