// @hiaaryan: The search pill's surface. The homepage trigger and the palette's input are the
// same field one layer apart, so the shape lives here and each adds only its own fill and blur.
export const FIELD =
  "h-20 w-full rounded-full bg-linear-to-b from-background px-10 text-2xl shadow-2xl shadow-background/50 select-text focus:outline-none";

// @hiaaryan: The pill's hairlines, inset by the cap radius and faded out before they reach it.
export function FieldLines() {
  return (
    <>
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-10 top-0 h-px bg-foreground/20 mask-x-from-60%"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-10 bottom-0 h-px bg-foreground/40 mask-x-from-60%"
      />
    </>
  );
}
