import Image from "next/image";

// @hiaaryan: The mark, at whatever size the surface wants. Pass an empty `alt` where it is decoration.
export function Logo({
  width,
  height,
  alt = "Wora Logo",
}: {
  width: number;
  height: number;
  alt?: string;
}) {
  return (
    <Image
      src="/wora.png"
      alt={alt}
      width={width}
      height={height}
      className="object-contain opacity-90 invert dark:invert-0"
    />
  );
}
