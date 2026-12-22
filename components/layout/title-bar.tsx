import { Logo } from "@/components/ui/logo";

export default function TitleBar() {
  return (
    <div className="absolute top-0 z-999 flex w-full items-center justify-center gap-2 py-4">
      <Logo width={18} height={18} />
      <span className="text-xs">Wora</span>
    </div>
  );
}
