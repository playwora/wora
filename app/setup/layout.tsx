"use client";

export default function SetupLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return <main className="font-mono relative w-full h-dvh">{children}</main>;
}
