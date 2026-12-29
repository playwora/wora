import { cn } from "@/lib/utils";

// @hiaaryan: A tick placed by a CSS length along its axis. Named ones are main ticks.
export type Mark = { at: string; name?: string };

// @hiaaryan: Rounded: the browser shortens long decimals in prebuilt HTML, failing hydration.
export const percent = (share: number) => `${+(100 * share).toFixed(3)}%`;

export const ladder = (
  low: number,
  high: number,
  steps: number,
  every: number,
) =>
  Array.from({ length: steps + 1 }, (_, step): Mark => ({
    at: percent(step / steps),
    name: step % every ? undefined : `${low + ((high - low) * step) / steps}`,
  }));

export const LABEL = "font-mono text-[10px] tracking-widest uppercase";

// @hiaaryan: Per side: the box, a mark's layout, the edge it is placed from, main and small tick
// sizes.
const SIDE = ["bottom", "h-px w-1.5", "h-px w-[3px]"] as const;
const UNDER = ["inset-x-0 top-full mt-4", "top-0 w-0 flex-col"] as const;
const DOWN = ["h-1.5 w-px", "h-[3px] w-px"] as const;

const AXES = {
  left: ["inset-y-0 right-full mr-4", "right-0 h-0 flex-row-reverse", ...SIDE],
  right: ["inset-y-0 left-full ml-4", "left-0 h-0", ...SIDE],
  below: [...UNDER, "left", ...DOWN],
  ago: [...UNDER, "right", ...DOWN],
} as const;

// @hiaaryan: The line figures stand on. It runs on past both end ticks and fades: a reading
// can lie beyond. `children` sit on the line, under its ticks.
export function Ruler({
  marks,
  lit,
  className,
  children,
}: {
  marks: Mark[];
  lit?: number;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={cn("relative h-px", className)}>
      <span className="absolute -inset-x-8 inset-y-0 bg-foreground/15 mask-x-from-[calc(100%-2rem)]" />
      {children}
      <Axis side="below" marks={marks} lit={lit} />
    </div>
  );
}

// @hiaaryan: Nothing here is moved by a transform, so every tick lands on whole pixels.
// The first `lit` ticks glow gold one after another, as a wave.
export function Axis({
  side,
  marks,
  lit = 0,
}: {
  side: keyof typeof AXES;
  marks: Mark[];
  lit?: number;
}) {
  const [box, mark, edge, main, small] = AXES[side];

  return (
    <div className={cn("pointer-events-none absolute", box)}>
      {marks.map(({ at, name }, index) => (
        <div
          key={at}
          className={cn("absolute flex items-center gap-1.5", mark)}
          style={{ [edge]: at }}
        >
          <span
            className={cn(
              "shrink-0",
              name === undefined
                ? [small, "bg-foreground/15"]
                : [main, "bg-amber-500"],
              index < lit && "wora-glow",
            )}
            style={{ animationDelay: `${index * 150}ms` }}
          />
          <span className="font-mono text-[9px] whitespace-nowrap">{name}</span>
        </div>
      ))}
    </div>
  );
}
