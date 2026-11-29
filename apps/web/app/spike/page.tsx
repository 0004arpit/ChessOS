import type { Metadata } from "next";
import { SpikeClient } from "./SpikeClient";

export const metadata: Metadata = { title: "Day-1 spike · ChessOS" };

export default function SpikePage() {
  return <SpikeClient />;
}
