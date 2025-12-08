import Image from "next/image";

export default function TitleBar() {
  return (
    <div className="absolute top-0 z-999 mx-auto flex w-full items-center justify-center gap-2 py-4.5">
      <Image
        src="/wora.png"
        alt="Wora Logo"
        width={18}
        height={18}
        className="object-contain opacity-90 invert dark:invert-0"
      />
      <span className="text-xs">Wora</span>
    </div>
  );
}
