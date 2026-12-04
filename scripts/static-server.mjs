// A minimal static file server for the browser-based checks (evals, the
// accessibility audit, Lighthouse): serves the repo root the way GitHub
// Pages does, with "/" mapped to index.html.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
};

/**
 * Starts serving `root` on `port`; resolves once it's listening.
 * @param {number} port
 * @param {string} [root]
 * @returns {Promise<import("node:http").Server>}
 */
export function startStaticServer(port, root = process.cwd()) {
  const server = createServer(async (req, res) => {
    try {
      const urlPath = decodeURIComponent((req.url ?? "/").split("?")[0]);
      const safePath = normalize(urlPath === "/" ? "/index.html" : urlPath).replace(/^(\.\.[/\\])+/, "");
      const filePath = join(root, safePath);
      const data = await readFile(filePath);
      res.writeHead(200, {
        "Content-Type":
          MIME_TYPES[/** @type {keyof typeof MIME_TYPES} */ (extname(filePath))] || "application/octet-stream",
      });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end("Not found");
    }
  });
  return new Promise((resolve) => {
    server.listen(port, () => resolve(server));
  });
}
