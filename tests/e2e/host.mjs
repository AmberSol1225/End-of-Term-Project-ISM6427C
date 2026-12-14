// Local host for the REAL Netlify functions (netlify/functions/*.mts) plus the static site (public/).
//
// Why this exists instead of `netlify dev`: in this container `npx netlify dev --offline` starts, loads the 15
// functions, then dies with "Netlify CLI has terminated unexpectedly: fetch failed" while setting up the Edge
// Functions environment (it downloads a bootstrap bundle; no route to it here). There is no flag to skip that step.
// So this host does what netlify dev does for our code, nothing more:
//   - bundles every function with esbuild (the same bundler netlify.toml names), packages left external;
//   - routes by each function's own `config.path` / `config.method`, passes a Netlify-like Context
//     ({params, ip, geo, site, waitUntil}); `config.background` functions answer 202 at once and run on;
//   - serves public/ with the [[redirects]] and [[headers]] rules read from netlify.toml (the CSP's hosted
//     Supabase origin is swapped for the fake's origin, everything else is the real header);
//   - gives @netlify/blobs a real local Blobs server (the same BlobsServer netlify dev uses).
// NOT emulated: `config.rateLimit` (Netlify's edge enforces it), CDN caching, deploy contexts.
import { build } from "esbuild";
import { BlobsServer } from "@netlify/blobs/server";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, existsSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { extname, join, normalize, sep } from "node:path";
import { pathToFileURL } from "node:url";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
};

/** Minimal reader for the [[redirects]] and [[headers]] tables in netlify.toml (flat string keys only). */
export function parseNetlifyToml(text) {
  const redirects = [];
  const headers = [];
  let cur = null;
  let inValues = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (line === "[[redirects]]") {
      cur = { type: "redirect" };
      redirects.push(cur);
      inValues = false;
    } else if (line === "[[headers]]") {
      cur = { type: "header", values: {} };
      headers.push(cur);
      inValues = false;
    } else if (line === "[headers.values]") {
      inValues = true;
    } else if (line.startsWith("[")) {
      cur = null;
    } else if (cur) {
      const m = /^([A-Za-z0-9_-]+)\s*=\s*"(.*)"\s*$/.exec(line);
      if (!m) continue;
      if (inValues) cur.values[m[1]] = m[2].replace(/\\"/g, '"');
      else cur[m[1]] = m[1] === "status" ? Number(m[2]) : m[2];
    }
  }
  // status is a bare number in toml; re-read it
  for (const r of redirects) if (!r.status) r.status = 200;
  return { redirects, headers };
}

const globToRe = (g) => new RegExp("^" + g.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$");

export async function startHost({ root, supabaseUrl, env = {} }) {
  const work = mkdtempSync(join(tmpdir(), "soflo-e2e-"));
  const buildDir = join(root, "tests/e2e/.build");
  rmSync(buildDir, { recursive: true, force: true });
  mkdirSync(buildDir, { recursive: true });

  // ---- 1. Blobs: the local server netlify dev uses, and the context @netlify/blobs reads from the environment ----
  const blobsToken = randomBytes(16).toString("hex");
  const blobsServer = new BlobsServer({ directory: join(work, "blobs"), token: blobsToken });
  const { port: blobsPort } = await blobsServer.start();
  const blobsUrl = `http://localhost:${blobsPort}`;
  process.env.NETLIFY_BLOBS_CONTEXT = Buffer.from(
    JSON.stringify({ deployID: "0", edgeURL: blobsUrl, siteID: "e2e-site", token: blobsToken, uncachedEdgeURL: blobsUrl, primaryRegion: "dev" }),
  ).toString("base64");

  // ---- 2. Bundle and load the functions ----
  const fnDir = join(root, "netlify/functions");
  const entries = readdirSync(fnDir).filter((f) => f.endsWith(".mts")).map((f) => join(fnDir, f));
  await build({
    entryPoints: entries,
    outdir: buildDir,
    bundle: true,
    splitting: true, // shared modules (auth key cache, mealdb cache) are one instance, as in a warm function
    format: "esm",
    platform: "node",
    target: "node22",
    packages: "external",
    outExtension: { ".js": ".mjs" },
    logLevel: "silent",
    sourcemap: false,
  });
  const routes = [];
  for (const f of entries) {
    const name = f.split(sep).pop().replace(/\.mts$/, "");
    const mod = await import(pathToFileURL(join(buildDir, name + ".mjs")).href);
    const cfg = mod.config ?? {};
    const paths = [].concat(cfg.path ?? []);
    for (const p of paths) {
      const keys = [];
      const re = new RegExp("^" + p.replace(/\/+$/, "").replace(/:([A-Za-z_]+)/g, (_, k) => (keys.push(k), "([^/]+)")) + "/?$");
      routes.push({ name, re, keys, method: cfg.method ?? null, background: !!cfg.background, handler: mod.default });
    }
  }

  // ---- 3. Static rules from netlify.toml ----
  const toml = parseNetlifyToml(readFileSync(join(root, "netlify.toml"), "utf8"));
  const publicDir = join(root, "public");
  const hostedSupabase = /https:\/\/[a-z0-9]{20}\.supabase\.co/g;

  const transforms = new Map(); // static path -> (text) => text; lets a test serve a "new release" of a file (sw.js version bump)
  const responses = []; // every response the host sent: {method, path, status, headers, body}
  const logs = [];
  let siteUrl = "";

  function staticFile(urlPath) {
    const clean = normalize(decodeURIComponent(urlPath)).replace(/^([/\\])+/, "");
    const base = join(publicDir, clean);
    if (!base.startsWith(publicDir)) return null;
    const tries = [base, base + ".html", join(base, "index.html")];
    for (const p of tries) {
      try {
        if (statSync(p).isFile()) return p;
      } catch {
        /* next */
      }
    }
    return null;
  }

  function headersFor(urlPath) {
    const h = {};
    for (const rule of toml.headers) {
      if (!globToRe(rule.for).test(urlPath)) continue;
      for (const [k, v] of Object.entries(rule.values)) h[k] = v.replace(hostedSupabase, supabaseUrl);
    }
    return h;
  }

  function record(entry) {
    responses.push(entry);
    if (responses.length > 5000) responses.shift();
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, siteUrl || "http://127.0.0.1");
    const path = url.pathname;
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const bodyBuf = Buffer.concat(chunks);

    // ---- function route? ----
    const route = routes.find((r) => r.re.test(path) && (!r.method || r.method === req.method));
    if (route) {
      const m = route.re.exec(path);
      const params = Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(", ") : v);
      const ac = new AbortController();
      res.on("close", () => {
        if (!res.writableFinished) ac.abort();
      });
      const request = new Request(url, {
        method: req.method,
        headers,
        body: ["GET", "HEAD"].includes(req.method) ? undefined : bodyBuf,
        signal: ac.signal,
      });
      const context = {
        params,
        ip: "203.0.113.9",
        geo: {},
        site: { url: siteUrl },
        deploy: { context: "dev" },
        requestId: randomBytes(6).toString("hex"),
        waitUntil: (p) => void Promise.resolve(p).catch(() => {}),
      };
      if (route.background) {
        res.writeHead(202);
        res.end();
        Promise.resolve(route.handler(request, context)).catch((e) => console.error(JSON.stringify({ at: "background", route: route.name, err: String(e?.message ?? e) })));
        record({ method: req.method, path, status: 202, headers: {}, body: "" });
        return;
      }
      let out;
      try {
        out = await route.handler(request, context);
      } catch (e) {
        console.error(JSON.stringify({ at: "function_crash", route: route.name, err: String(e?.message ?? e) }));
        res.writeHead(500, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "Function crashed.", code: "crash" }));
        record({ method: req.method, path, status: 500, headers: {}, body: "" });
        return;
      }
      const outHeaders = {};
      out.headers.forEach((v, k) => (outHeaders[k] = v));
      res.writeHead(out.status, outHeaders);
      const entry = { method: req.method, path, status: out.status, headers: outHeaders, body: "" };
      if (out.body) {
        const reader = out.body.getReader();
        const dec = new TextDecoder();
        res.on("close", () => reader.cancel().catch(() => {}));
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (entry.body.length < 500_000) entry.body += dec.decode(value, { stream: true });
            if (!res.write(value)) await new Promise((r) => res.once("drain", r));
          }
        } catch {
          /* client went away */
        }
      }
      res.end();
      record(entry);
      return;
    }

    // ---- static ----
    let file = staticFile(path);
    let status = 200;
    if (!file) {
      const rule = toml.redirects.find((r) => globToRe(r.from).test(path));
      if (rule) file = staticFile(rule.to);
    }
    if (!file && path.startsWith("/api/")) {
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "No such API route.", code: "not_found" }));
      record({ method: req.method, path, status: 404, headers: {}, body: "" });
      return;
    }
    if (!file) {
      status = 404;
      file = existsSync(join(publicDir, "404.html")) ? join(publicDir, "404.html") : null;
    }
    const extra = headersFor(path);
    if (!file) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8", ...extra });
      res.end("Not found");
      record({ method: req.method, path, status: 404, headers: extra, body: "Not found" });
      return;
    }
    let buf = readFileSync(file);
    const tf = transforms.get(path);
    if (tf) buf = Buffer.from(tf(buf.toString("utf8")));
    res.writeHead(status, { "content-type": MIME[extname(file)] ?? "application/octet-stream", ...extra });
    res.end(req.method === "HEAD" ? undefined : buf);
    // static bodies are not kept (public/ is scanned from disk); only the headers matter
    record({ method: req.method, path, status, headers: extra, body: "" });
  });

  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  siteUrl = `http://127.0.0.1:${server.address().port}`;
  process.env.URL = siteUrl;
  Object.assign(process.env, env);

  return {
    url: siteUrl,
    routes: routes.map((r) => ({ name: r.name, method: r.method, background: r.background, pattern: String(r.re) })),
    responses,
    logs,
    /** Serve a modified copy of a static file, e.g. host.transform("/sw.js", (t) => t.replace(...)); pass null to undo. */
    transform(path, fn) {
      if (fn) transforms.set(path, fn);
      else transforms.delete(path);
    },
    blobs: { url: blobsUrl },
    async close() {
      await new Promise((r) => {
        server.closeAllConnections?.();
        server.close(r);
      });
      await blobsServer.stop?.();
      rmSync(work, { recursive: true, force: true });
      rmSync(buildDir, { recursive: true, force: true });
    },
  };
}
