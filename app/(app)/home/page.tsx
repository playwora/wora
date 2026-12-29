import { Mark } from "@/components/ui/mark";

// @hiaaryan: `h-full` is the scroll viewport's content box, so the mark centres in what is visible.
export default function Home() {
  return (
    <div className="flex h-full w-full items-center justify-center">
      <Mark reveal className="w-[min(27rem,47vh)]" />
    </div>
  );
}
