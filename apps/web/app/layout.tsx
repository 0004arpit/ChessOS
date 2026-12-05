import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import type { ReactNode } from "react";
import { DesktopOnly } from "@/components/DesktopOnly";
import "./globals.css";

export const metadata: Metadata = {
  title: "Chessus",
  description: "Game analysis for Chess.com players under 2000. Engine runs in your browser.",
};

// Self-hosted by next/font at build time, so the CSP's font-src 'self' holds (plan R12).
const sans = Geist({ subsets: ["latin"], variable: "--font-geist-sans", display: "swap" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono", display: "swap" });

/** Every route group layout renders <main id="main">, the skip link's target. */
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body className="bg-canvas font-sans text-body-sm text-fg antialiased">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-(--z-toast) focus:rounded-control focus:bg-fg focus:px-3 focus:py-2 focus:text-label focus:text-canvas"
        >
          Skip to content
        </a>
        <DesktopOnly>{children}</DesktopOnly>
      </body>
    </html>
  );
}
