"use client";

import { JetBrains_Mono, Maven_Pro } from "next/font/google";
import { usePathname } from "next/navigation";

import TitleBar from "@/components/layout/title-bar";
import { Veil } from "@/components/ui/veil";
import { useLite } from "@/lib/effects";

import "./globals.css";

const mavenPro = Maven_Pro({
  variable: "--font-maven-pro",
  subsets: ["latin"],
});

const jetBrainsMono = JetBrains_Mono({
  variable: "--font-jet-brains-mono",
  subsets: ["latin"],
});

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // @hiaaryan: Splash, visuals and info are windows of their own: no title bar, nothing to veil.
  const path = usePathname();
  const splash = path === "/splash";
  const bare = splash || path === "/visuals" || path === "/info";
  const lite = useLite();

  return (
    <html lang="en" className="dark relative" data-lite={lite || undefined}>
      <body
        className={`${mavenPro.variable} ${jetBrainsMono.variable} ${splash ? "bg-transparent" : "bg-background"} overflow-hidden antialiased select-none`}
      >
        {bare ? null : <TitleBar />}
        {children}
        {bare ? null : <Veil />}
      </body>
    </html>
  );
}
