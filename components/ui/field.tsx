export const FIELD =
  "h-20 w-full rounded-full bg-linear-to-b from-background px-10 text-2xl shadow-[0_24px_80px] shadow-background select-text focus:outline-none";

// @hiaaryan: A border, so the hairlines bend with each cap, and masked, so they fade out round it.
export function FieldLines() {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 rounded-full border border-x-transparent border-t-foreground/7 border-b-foreground/15 mask-x-from-88% mask-x-to-98%"
    />
  );
}
