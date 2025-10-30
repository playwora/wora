"use client";

import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { useEffect } from "react";
import { db } from "@/lib/db/proxy";
import { log } from "@/lib/logger";
import { migrate } from "@/lib/db/migrate";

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
    <html lang="en" className="dark">
      <body
        className={`${geistSans.variable} ${geistMono.variable} rounded-2xl overflow-hidden bg-transparent antialiased`}
      >
        {children}
      </body>
    </html>
  );
}
