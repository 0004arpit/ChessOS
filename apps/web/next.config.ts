import type { NextConfig } from "next";
import { securityHeaders } from "./lib/security/headers";

const nextConfig: NextConfig = {
  transpilePackages: ["@chessos/core"],
  poweredByHeader: false,
  // Deliberately NO Cross-Origin-Opener-Policy / Cross-Origin-Embedder-Policy:
  // the lite single-threaded Stockfish build does not need cross-origin isolation,
  // and COEP would break Chess.com avatars and OAuth popups later.
  async headers() {
    return [
      {
        // Baseline security headers on every route (SEC-05): CSP, frame denial, nosniff, ...
        source: "/(.*)",
        headers: securityHeaders({
          supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
          dev: process.env.NODE_ENV === "development",
        }),
      },
      {
        source: "/stockfish/:file*.wasm",
        headers: [{ key: "Content-Type", value: "application/wasm" }],
      },
      {
        // ~1.7 MB engine; the file name carries the Stockfish version, so a day of caching is safe.
        source: "/stockfish/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400" }],
      },
    ];
  },
};

export default nextConfig;
