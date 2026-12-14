// Tiny static server for the example site (localhost counts as a secure context).
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".webmanifest": "application/manifest+json", ".png": "image/png", ".json": "application/json" };
export function serve(port = 0) {
  const root = new URL("./site/", import.meta.url);
  const server = createServer(async (req, res) => {
    let path = new URL(req.url, "http://x").pathname;
    if (path.endsWith("/")) path += "index.html";
    try {
      const body = await readFile(new URL("." + path, root));
      res.writeHead(200, { "content-type": TYPES[extname(path)] ?? "application/octet-stream", "cache-control": "no-cache" });
      res.end(body);
    } catch { res.writeHead(404); res.end("not found"); }
  });
  return new Promise((ok) => server.listen(port, "127.0.0.1", () => ok(server)));
}
