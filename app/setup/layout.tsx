"use client";

export default function SetupLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return <main className="relative h-dvh w-full font-mono">{children}</main>;
}
