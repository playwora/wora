"use client";

import { Geist, Geist_Mono, Maven_Pro } from "next/font/google";
import "./globals.css";
import { useEffect } from "react";
import { db } from "@/lib/db/proxy";
import { log } from "@/lib/logger";
import { migrate } from "@/lib/db/migrate";
import Image from "next/image";
import TitleBar from "@/components/layout/title-bar";
import { albums } from "@/lib/db/schema";

const mavenPro = Maven_Pro({
  variable: "--font-maven-pro",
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
        className={`${mavenPro.variable} ${geistMono.variable} overflow-hidden rounded-2xl bg-transparent antialiased`}
      >
        <TitleBar />
        {children}
      </body>
    </html>
  );
}
