"use client";

import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { useEffect } from "react";
import { Command } from "@tauri-apps/plugin-shell";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  useEffect(() => {
    (async () => {
      const cmd = Command.sidecar("binaries/server", ["initialize"]);
      await cmd.spawn();
      console.info("Wora → Connected to Sidecar");
    })();
  }, []);

  return (
    <html lang="en" className="dark">
      <body
        className={`${geistSans.variable} ${geistMono.variable} rounded-2xl overflow-hidden bg-transparent antialiased`}
      >
        {children}
      </body>
    </html>
  );
}
