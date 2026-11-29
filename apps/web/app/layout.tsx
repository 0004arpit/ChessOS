import type { Metadata } from "next";
import type { ReactNode } from "react";
import { DesktopOnly } from "@/components/DesktopOnly";
import "./globals.css";

export const metadata: Metadata = {
  title: "ChessOS",
  description: "Game analysis for Chess.com players under 2000. Engine runs in your browser.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased">
        <DesktopOnly>
          <main className="mx-auto max-w-6xl px-8 py-10">{children}</main>
        </DesktopOnly>
      </body>
    </html>
  );
}
