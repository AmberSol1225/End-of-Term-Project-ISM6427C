// public/js/console/api.js — calls to /api/* for the console. The only network code the console has.
// Every call goes through authFetch (Bearer token; the token is never read here, logged or shown).
// Errors become ApiError with a fixed `code`; views map `code` to Wren's copy and never show raw statuses.

import { AuthError, authFetch } from "../auth.js";

export class ApiError extends Error {
  constructor(status, code, message, data) {
    super(code);
    this.name = "ApiError";
    this.status = status; // 0 = no response (network)
    this.code = code;
    this.serverMessage = typeof message === "string" ? message : "";
    this.data = data ?? null;
  }
  get offline() {
    return this.status === 0;
  }
}

const NEVER = new Promise(() => {}); // a page navigation (sign-in) is in progress; nothing more to render

function fromAuthError(e) {
  if (e instanceof AuthError) {
    if (e.code === "signed_out") return null;
    return new ApiError(0, e.code === "config_missing" ? "config_missing" : e.code === "offline" ? "offline" : "unavailable", "");
  }
  return new ApiError(0, navigator.onLine === false ? "offline" : "unavailable", "");
}

async function errorFrom(res) {
  const body = await res.json().catch(() => null);
  let code = body && typeof body.code === "string" ? body.code : "";
  if (!code && res.status === 429) code = "rate_limited";
  if (!code && res.status === 403) code = "bad_origin";
  if (!code) code = res.status >= 500 ? "server_error" : "failed";
  return new ApiError(res.status, code, body && body.error, body);
}

/** JSON request. Resolves with the parsed body, or throws ApiError. */
export async function api(path, { method = "GET", json, signal } = {}) {
  let res;
  try {
    res = await authFetch(
      path,
      { method, signal, headers: { accept: "application/json" }, ...(json !== undefined ? { body: JSON.stringify(json) } : {}) },
    );
  } catch (e) {
    if (e && e.name === "AbortError") throw e;
    const mapped = fromAuthError(e);
    if (!mapped) return NEVER;
    throw mapped;
  }
  if (!res.ok) throw await errorFrom(res);
  return res.json().catch(() => ({}));
}

// ---------------------------------------------------------------------------------------------
// Server-sent events over fetch (EventSource cannot POST or send a Bearer header).

/**
 * Pure SSE parser. Feed it decoded text chunks; it calls onEvent({event, data}) once per complete event
 * (events end with a blank line). One chunk may hold several events, or a fraction of one.
 */
export function createSseParser(onEvent) {
  let buf = "";
  return {
    push(chunk) {
      buf += chunk.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
      let idx;
      while ((idx = buf.indexOf("\n\n")) >= 0) {
        const raw = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        let event = "message";
        const data = [];
        for (const line of raw.split("\n")) {
          if (!line || line.startsWith(":")) continue; // comment / keep-alive
          const colon = line.indexOf(":");
          const field = colon < 0 ? line : line.slice(0, colon);
          let value = colon < 0 ? "" : line.slice(colon + 1);
          if (value.startsWith(" ")) value = value.slice(1);
          if (field === "event") event = value;
          else if (field === "data") data.push(value);
        }
        if (data.length) onEvent({ event, data: data.join("\n") });
      }
    },
  };
}

const SLUG_OK = /^[a-z0-9-]{1,64}$/;

/**
 * POST /api/agents/:slug/chat and call onEvent(evt) for each parsed event ({type: "text"|"tool"|"proposal"|"done"|"error", ...}).
 * Resolves true if the stream ended with a done or error event, false if it just stopped (connection dropped).
 * Rejects with ApiError (before the stream starts) or with AbortError (Stop button).
 */
export async function streamChat(slug, messages, signal, onEvent) {
  if (!SLUG_OK.test(slug)) throw new ApiError(0, "bad_agent", "");
  let res;
  try {
    res = await authFetch(`/api/agents/${slug}/chat`, {
      method: "POST",
      signal,
      headers: { accept: "text/event-stream" },
      body: JSON.stringify({ messages }),
    });
  } catch (e) {
    if (e && e.name === "AbortError") throw e;
    const mapped = fromAuthError(e);
    if (!mapped) return NEVER;
    throw mapped;
  }
  if (!res.ok) throw await errorFrom(res);
  if (!res.body) throw new ApiError(0, "unavailable", "");

  let terminal = false;
  const parser = createSseParser(({ event, data }) => {
    let evt;
    try {
      evt = JSON.parse(data);
    } catch {
      return; // ignore a malformed frame
    }
    if (!evt || typeof evt !== "object") return;
    if (typeof evt.type !== "string") evt.type = event;
    if (evt.type === "done" || evt.type === "error") terminal = true;
    onEvent(evt);
  });
  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8");
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      parser.push(decoder.decode(value, { stream: true }));
    }
    parser.push(decoder.decode() + "\n\n");
  } catch (e) {
    if (e && e.name === "AbortError") throw e;
    if (signal && signal.aborted) throw new DOMException("Aborted", "AbortError");
    return terminal;
  }
  return terminal;
}
