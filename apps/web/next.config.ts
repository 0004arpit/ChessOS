import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@chessos/core"],
  // Deliberately NO Cross-Origin-Opener-Policy / Cross-Origin-Embedder-Policy:
  // the lite single-threaded Stockfish build does not need cross-origin isolation,
  // and COEP would break Chess.com avatars and OAuth popups later.
  async headers() {
    return [
      {
        source: "/stockfish/:file*.wasm",
        headers: [{ key: "Content-Type", value: "application/wasm" }],
      },
    ];
  },
};

export default nextConfig;
