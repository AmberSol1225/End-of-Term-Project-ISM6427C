// Shared response helpers for every Netlify Function (orchestrator foundation, docs/03 §3.5).
// Netlify [[headers]] rules do not apply to function responses, so each response sets its own.

export type ErrorBody = { error: string; code: string };

const BASE_HEADERS: Record<string, string> = {
  "Content-Type": "application/json; charset=utf-8",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
};

/** Cache policy for anonymous, cacheable GETs (recipes, restaurants). */
export const PUBLIC_CACHE = "public, max-age=300";
/** Cache policy for anything per-user, console, or config. */
export const NO_STORE = "no-store";

export function json(
  status: number,
  body: unknown,
  opts: { cache?: string; headers?: Record<string, string> } = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...BASE_HEADERS, "Cache-Control": opts.cache ?? NO_STORE, ...(opts.headers ?? {}) },
  });
}

/** Error response in the contract shape `{error, code}`; never cached. */
export function error(status: number, code: string, message: string, headers: Record<string, string> = {}): Response {
  const body: ErrorBody = { error: message, code };
  return json(status, body, { cache: NO_STORE, headers });
}

export const notFound = (message = "Not found.") => error(404, "not_found", message);
export const badRequest = (message: string, code = "bad_request") => error(400, code, message);
export const methodNotAllowed = (allow: string[]) =>
  error(405, "method_not_allowed", "Method not allowed.", { Allow: allow.join(", ") });

/** Origin check for state-changing requests (docs/04 §4.7). Returns an error Response or null. */
export function checkOrigin(req: Request): Response | null {
  if (req.method === "GET" || req.method === "HEAD") return null;
  const site = process.env.URL ?? "";
  const origin = req.headers.get("origin");
  const fetchSite = req.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin") return error(403, "bad_origin", "That request was blocked. Reload the page and try again.");
  if (origin && site && origin !== new URL(site).origin && origin !== new URL(req.url).origin) {
    return error(403, "bad_origin", "That request was blocked. Reload the page and try again.");
  }
  return null;
}

/** Read a JSON body with a size cap. Returns the parsed value or an error Response. */
export async function readJson<T = unknown>(req: Request, maxBytes = 64 * 1024): Promise<T | Response> {
  const ct = req.headers.get("content-type") ?? "";
  if (!ct.toLowerCase().startsWith("application/json")) return error(415, "bad_content_type", "Send JSON.");
  const text = await req.text();
  if (new TextEncoder().encode(text).length > maxBytes) return error(413, "too_large", "Request is too large.");
  try {
    return JSON.parse(text) as T;
  } catch {
    return badRequest("Request body is not valid JSON.");
  }
}
