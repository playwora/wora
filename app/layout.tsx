"use client";

import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { useEffect } from "react";
import { createSchema, db } from "@/lib/db/proxy";
import { log } from "@/components/app/logger";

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
    // check connection to db
    db.run("SELECT 1")
      .then(() => {
        log("Database connection successful", "info");
      })
      .catch((error) => {
        log(`Database connection failed: ${error}`, "error");
      });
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
