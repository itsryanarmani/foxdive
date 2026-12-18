// A tiny static server for the fixture pages (E2E, bench, `foxdive try`).
// It listens on 127.0.0.1; http://localhost:<port> reaches it too, which
// gives the multi-tab tests a second site.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const DIR = fileURLToPath(new URL(".", import.meta.url));
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".png": "image/png", ".json": "application/json" };

export function startFixtures(port = 0) {
  const server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname)).replace(/^([/\\])+/, "");
    if (req.method === "POST") {
      res.writeHead(200, { "content-type": "text/html" });
      res.end("<!doctype html><title>Sent</title><p class=ok>Sent.</p>");
      return;
    }
    const file = join(DIR, path || "shop.html");
    if (!file.startsWith(DIR) || file.endsWith("server.mjs")) { res.writeHead(404); res.end(); return; }
    try {
      const body = await readFile(file);
      res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
      res.end(body);
    } catch {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("not found");
    }
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => {
    const { port: p } = server.address();
    resolve({ port: p, url: `http://127.0.0.1:${p}`, alt: `http://localhost:${p}`, close: () => new Promise((r) => server.close(() => r())) });
  }));
}
