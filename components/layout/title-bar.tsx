import { Mark } from "@/components/ui/mark";

// @hiaaryan: Clicks pass through it, to whatever the window is dragged by underneath.
export default function TitleBar({
  name = "Wora",
  loading,
}: {
  name?: string;
  loading?: boolean;
}) {
  return (
    <div className="pointer-events-none absolute top-0 z-999 flex w-full items-center justify-center gap-2 py-4">
      <Mark loading={loading} className="w-4.5" />
      <span className="text-xs">{name}</span>
    </div>
  );
}
