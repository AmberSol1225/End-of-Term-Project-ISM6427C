// Spend and safety limits for the Agent Console, counted in Blobs (`counters`
// store, strong consistency, CAS updates so concurrent requests cannot overshoot).
// - tokens:{yyyy-mm-dd}     Claude tokens used today (UTC), CLAUDE_DAILY_TOKEN_BUDGET
// - approvals:{yyyy-mm-dd}  commits made today (UTC), MAX_APPROVALS_PER_DAY (D3, ADR 0003)
// - job-slots               running background jobs (at most 2, docs/04 §4.7)
// Plus the HMAC that authenticates agent-jobs -> agent-job-run (ADR 0006).
import { createHmac, timingSafeEqual } from "node:crypto";
import { requireRole, type AuthUser } from "./auth.ts";
import { STORES, readJSON, createJSON, casJSON } from "./blobs.ts";
import { checkOrigin, error } from "./http.ts";

// ---------- request gate (every console route) ----------

/**
 * 1. requireRole FIRST (token + super_admin + aal2, ADR 0010), before the body is read and
 *    before any Blobs, GitHub or Claude call.  2. For non-GET: same-origin check (S16).
 * The JSON content-type check happens in readJson.
 */
export async function consoleGate(req: Request): Promise<{ ok: true; user: AuthUser } | { ok: false; response: Response }> {
  const auth = await requireRole(req);
  if (!auth.ok) return auth;
  const bad = checkOrigin(req);
  if (bad) return { ok: false, response: bad };
  return auth;
}

/** One JSON log line: route, status, code, user id, duration. Never tokens, bodies or file contents. */
export function logLine(fields: { route: string; status: number; code?: string; userId?: string; ms?: number; [k: string]: unknown }): void {
  console.log(JSON.stringify({ at: "console", ...fields }));
}

/** Exact copy shared by every console route (docs/ux/flows-and-copy.md §11). */
export const COPY = {
  agentBudget: "The daily limit for agent replies is used up. Try again tomorrow.",
  approvalCap: (cap: number) => `Daily limit reached (${cap}). Try tomorrow.`,
  stale: "Not published: main changed since this proposal. Ask the agent to redo it.",
  blockedFile: "One file isn't allowed. Nothing was changed.",
  secretFile: "A file looks like it contains a secret. Nothing was changed.",
  commitFailed: "Nothing was changed. Try again.",
  proposalNotFound: "We can't find that proposal. It may be from an older session.",
} as const;

/** 429 with the separate code for "daily agent budget used" (not the approval cap). */
export const agentBudgetResponse = () => error(429, "agent_budget_used", COPY.agentBudget);

export const utcDay = (d = new Date()) => d.toISOString().slice(0, 10);

type Counter = { n: number };

/**
 * Atomically add `delta` to a counter, unless the result would exceed `limit`
 * (only checked for positive deltas). Never goes below 0.
 */
async function addToCounter(key: string, delta: number, limit = Infinity): Promise<{ ok: boolean; value: number }> {
  for (let i = 0; i < 8; i++) {
    const cur = await readJSON<Counter>(STORES.counters, key);
    const value = cur ? Number(cur.data.n) || 0 : 0;
    const next = Math.max(0, value + delta);
    if (delta > 0 && next > limit) return { ok: false, value };
    const written = cur
      ? await casJSON(STORES.counters, key, cur.etag, { n: next })
      : await createJSON(STORES.counters, key, { n: next });
    if (written) return { ok: true, value: next };
  }
  throw new Error("counters: too much contention");
}

async function readCounter(key: string): Promise<number> {
  const cur = await readJSON<Counter>(STORES.counters, key);
  return cur ? Number(cur.data.n) || 0 : 0;
}

function intEnv(name: string, fallback: number, max: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number(raw);
  // A set but unparseable value fails closed (0), it never means "unlimited".
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(Math.floor(n), max);
}

// ---------- Claude token budget ----------

export const DEFAULT_DAILY_TOKEN_BUDGET = 1_000_000;

export function dailyTokenBudget(): number {
  return intEnv("CLAUDE_DAILY_TOKEN_BUDGET", DEFAULT_DAILY_TOKEN_BUDGET, 1_000_000_000);
}

export async function tokensUsedToday(): Promise<number> {
  return readCounter(`tokens:${utcDay()}`);
}

export type TokenReservation = { day: string; reserved: number };

/** Reserve an estimate before a Claude call. Refuses if it would pass today's budget. */
export async function reserveTokens(estimate: number): Promise<TokenReservation | null> {
  const day = utcDay();
  const reserved = Math.max(1, Math.ceil(estimate));
  const r = await addToCounter(`tokens:${day}`, reserved, dailyTokenBudget());
  return r.ok ? { day, reserved } : null;
}

/** After the call: replace the estimate with the real usage (may be more or less). */
export async function settleTokens(res: TokenReservation, actual: number): Promise<void> {
  const delta = Math.ceil(actual) - res.reserved;
  if (delta !== 0) await addToCounter(`tokens:${res.day}`, delta);
}

// ---------- approvals per day (D3) ----------

export function maxApprovalsPerDay(): number {
  return intEnv("MAX_APPROVALS_PER_DAY", 10, 100);
}

export async function approvalsUsedToday(): Promise<number> {
  return readCounter(`approvals:${utcDay()}`);
}

export async function reserveApproval(): Promise<{ day: string } | null> {
  const day = utcDay();
  const r = await addToCounter(`approvals:${day}`, 1, maxApprovalsPerDay());
  return r.ok ? { day } : null;
}

export async function releaseApproval(slot: { day: string }): Promise<void> {
  await addToCounter(`approvals:${slot.day}`, -1);
}

// ---------- background job slots ----------

export const MAX_RUNNING_JOBS = 2;
const SLOT_TTL_MS = 16 * 60_000; // a background function cannot live longer than 15 min
type Slots = { ids: Record<string, number> };

/** Take one of the MAX_RUNNING_JOBS slots for `jobId`. Expired slots are pruned. */
export async function acquireJobSlot(jobId: string, now = Date.now()): Promise<boolean> {
  for (let i = 0; i < 8; i++) {
    const cur = await readJSON<Slots>(STORES.counters, "job-slots");
    const ids: Record<string, number> = {};
    for (const [id, t] of Object.entries(cur?.data.ids ?? {})) if (now - t < SLOT_TTL_MS) ids[id] = t;
    if (ids[jobId]) return true;
    if (Object.keys(ids).length >= MAX_RUNNING_JOBS) return false;
    ids[jobId] = now;
    const ok = cur
      ? await casJSON(STORES.counters, "job-slots", cur.etag, { ids })
      : await createJSON(STORES.counters, "job-slots", { ids });
    if (ok) return true;
  }
  throw new Error("job-slots: too much contention");
}

export async function releaseJobSlot(jobId: string): Promise<void> {
  for (let i = 0; i < 8; i++) {
    const cur = await readJSON<Slots>(STORES.counters, "job-slots");
    if (!cur || !(jobId in (cur.data.ids ?? {}))) return;
    const ids = { ...cur.data.ids };
    delete ids[jobId];
    if (await casJSON(STORES.counters, "job-slots", cur.etag, { ids })) return;
  }
}

// ---------- internal HMAC (ADR 0006) ----------

const MAX_SKEW_S = 300;

function internalSecret(): string | null {
  const s = process.env.INTERNAL_SECRET ?? "";
  return s.length >= 32 ? s : null;
}

export const internalSecretConfigured = () => internalSecret() !== null;

/** Headers for agent-jobs -> agent-job-run: x-internal-ts and x-internal-sig. */
export function signInternal(jobId: string, nowS = Math.floor(Date.now() / 1000)): Record<string, string> | null {
  const secret = internalSecret();
  if (!secret) return null;
  const ts = String(nowS);
  const sig = createHmac("sha256", secret).update(`${jobId}.${ts}`).digest("base64url");
  return { "x-internal-ts": ts, "x-internal-sig": sig };
}

/** Returns a reason code on failure (for logs), or null when the signature is valid. */
export function verifyInternal(
  jobId: string,
  ts: string | null,
  sig: string | null,
  nowS = Math.floor(Date.now() / 1000),
): string | null {
  const secret = internalSecret();
  if (!secret) return "internal_unconfigured";
  if (!ts || !/^\d{1,12}$/.test(ts) || !sig || !/^[A-Za-z0-9_-]{43}$/.test(sig)) return "sig_missing";
  if (Math.abs(nowS - Number(ts)) > MAX_SKEW_S) return "sig_expired";
  const expected = createHmac("sha256", secret).update(`${jobId}.${ts}`).digest();
  const given = Buffer.from(sig, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return "sig_invalid";
  return null;
}
