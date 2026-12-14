// Tiny static server for the test app. /api/* returns 503 here on purpose:
// every test must mock the API with page.route / context.route (no real TheMealDB calls).
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
const root = new URL("./app/", import.meta.url).pathname;
const types = { ".html": "text/html", ".js": "text/javascript", ".webmanifest": "application/manifest+json" };
const port = Number(process.env.PORT || 4173);
createServer(async (req, res) => {
  const path = new URL(req.url, "http://x").pathname;
  if (path.startsWith("/api/")) { res.writeHead(503, { "content-type": "application/json" }); return res.end('{"error":"not mocked"}'); }
  const file = normalize(join(root, path === "/" ? "index.html" : path));
  if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
  try { const body = await readFile(file); res.writeHead(200, { "content-type": types[extname(file)] || "application/octet-stream", "cache-control": "no-cache" }); res.end(body); }
  catch { res.writeHead(404); res.end("not found"); }
}).listen(port, () => console.log(`test app on http://localhost:${port}`));
