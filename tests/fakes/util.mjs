// Shared helpers for the local fake upstreams (Supabase, Claude, GitHub, TheMealDB).
// Every fake listens on 127.0.0.1 with a random port and keeps an in-memory request log.
import http from "node:http";

/** Start an http server on 127.0.0.1 with a random port. `handler(req, res, url, body)`; body is the raw text. */
export async function listen(handler) {
  const server = http.createServer(async (req, res) => {
    try {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = Buffer.concat(chunks).toString("utf8");
      await handler(req, res, new URL(req.url, "http://127.0.0.1"), body);
    } catch (e) {
      if (!res.headersSent) res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ message: "fake server crashed", detail: String(e?.message ?? e) }));
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return {
    server,
    port,
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}

export function sendJson(res, status, body, headers = {}) {
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(body === undefined ? "" : JSON.stringify(body));
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
