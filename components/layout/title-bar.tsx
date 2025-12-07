import Image from "next/image";

export default function TitleBar() {
  return (
    <div className="z-999 absolute flex items-center gap-2 top-0 mx-auto justify-center w-full py-4.5">
      <Image
        src="/wora.png"
        alt="Wora Logo"
        width={18}
        height={18}
        className="object-contain dark:invert-0 invert opacity-90"
      />
      <span className="text-xs">Wora</span>
    </div>
  );
}
