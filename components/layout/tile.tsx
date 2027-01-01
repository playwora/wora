// @hiaaryan: A square of art over the plate that names it: an album, or a playlist.
// As wide as the grid cell it is in, so five fit a row at any window size.
export function Tile({
  name,
  children,
  ...props
}: { name: string } & React.ComponentProps<"button">) {
  return (
    <button type="button" aria-label={name} {...props}>
      <div className="flex w-full cursor-pointer flex-col">
        {/* @hiaaryan: `shadow`, not `drop-shadow`: the same look without a filter's surface. */}
        <div className="relative aspect-square w-full rounded-3xl shadow-[0_4px_3px_rgb(0_0_0/0.07),0_2px_2px_rgb(0_0_0/0.06)]">
          {children}
        </div>

        <div className="-mt-6 flex w-full flex-col overflow-hidden rounded-b-3xl border border-b-2 border-foreground/5 bg-foreground/10 px-5 pt-8 pb-3 text-left shadow-xl shadow-background/30">
          <div className="w-full mask-r-from-70%">
            <p className="text-xs text-nowrap">{name}</p>
          </div>
        </div>
      </div>
    </button>
  );
}
