"use client";

import { JetBrains_Mono, Maven_Pro } from "next/font/google";
import { useEffect } from "react";

import TitleBar from "@/components/layout/title-bar";
import { migrate } from "@/lib/db/migrate";
import { db } from "@/lib/db/proxy";
import { log } from "@/lib/logger";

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
  useEffect(() => {
    db.run("SELECT 1")
      .then(async () => {
        log("Database connection successful", "info");
        await migrate();
      })
      .catch((error) => {
        log(`Database connection failed: ${error}`, "error");
      });

    new Audio("/startup.mp3").play();
  }, []);

  return (
    <html lang="en" className="dark relative">
      <body
        className={`${mavenPro.variable} ${jetBrainsMono.variable} overflow-hidden rounded-2xl bg-transparent antialiased select-none`}
      >
        <TitleBar />
        {children}
      </body>
    </html>
  );
}
