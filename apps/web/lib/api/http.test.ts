import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
const { readBodyCapped, readJson } = await import("./http");

/** A chunked body with no Content-Length; counts how many chunks the server pulled. */
function streamingRequest(chunkCount: number, chunkSize: number) {
  let pulled = 0;
  const chunk = new TextEncoder().encode("x".repeat(chunkSize));
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (pulled >= chunkCount) return controller.close();
      pulled++;
      controller.enqueue(chunk);
    },
  });
  const req = new Request("http://localhost/api", { method: "POST", body, duplex: "half" } as RequestInit);
  return { req, pulled: () => pulled };
}

describe("readBodyCapped / readJson (SEC-10)", () => {
  it("stops reading a chunked body as soon as it passes the cap", async () => {
    const { req, pulled } = streamingRequest(10_000, 1024); // would be ~10 MB
    expect(req.headers.get("content-length")).toBeNull();
    expect(await readBodyCapped(req, 4096)).toEqual({ tooLarge: true });
    expect(pulled()).toBeLessThanOrEqual(6); // ~4 KB read, not 10 MB
  });

  it("returns 413 from readJson for an oversize chunked body, and 413 early for a large Content-Length", async () => {
    const { req } = streamingRequest(100, 1024);
    const r = await readJson(req, z.object({}), 1024);
    expect("error" in r && r.error.status).toBe(413);
    const declared = new Request("http://localhost/api", {
      method: "POST",
      headers: { "content-length": "999999" },
      body: "{}",
    });
    const r2 = await readJson(declared, z.object({}), 1024);
    expect("error" in r2 && r2.error.status).toBe(413);
  });

  it("reads a normal body exactly, including multi-byte UTF-8, at the cap boundary", async () => {
    const text = JSON.stringify({ name: "é♞" });
    const bytes = new TextEncoder().encode(text).length;
    const ok = await readJson(new Request("http://localhost/api", { method: "POST", body: text }), z.object({ name: z.string() }), bytes);
    expect(ok).toEqual({ data: { name: "é♞" } });
    const over = await readJson(new Request("http://localhost/api", { method: "POST", body: text }), z.object({ name: z.string() }), bytes - 1);
    expect("error" in over && over.error.status).toBe(413);
  });

  it("still rejects malformed JSON with 400", async () => {
    const r = await readJson(new Request("http://localhost/api", { method: "POST", body: "{nope" }), z.object({}), 1024);
    expect("error" in r && r.error.status).toBe(400);
  });
});
