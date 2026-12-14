// Netlify Blobs access for the Agent Console (netlify-blobs skill, docs/03 §3.4).
// Every console store uses strong consistency; every state change is a CAS
// (`onlyIfMatch`) and every creation is `onlyIfNew`. Never store secrets here.
import { getStore } from "@netlify/blobs";

export const STORES = {
  jobs: "agent-jobs",
  proposals: "proposals",
  counters: "counters",
} as const;
export type StoreName = (typeof STORES)[keyof typeof STORES];

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// ---------- records ----------

export type JobStatus = "queued" | "running" | "paused" | "done" | "error";

/** `content` of a stored message is the Claude API content (string or blocks). */
export type StoredMessage = { role: "user" | "assistant"; content: unknown };

export interface Job {
  id: string;
  status: JobStatus;
  agent: string; // slug
  model: string; // API model id
  input: { messages: StoredMessage[] };
  createdBy: string; // Supabase user id
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  finishedAt?: string;
  progress: { at: string; line: string }[];
  checkpoint?: StoredMessage[]; // only while paused
  resultText?: string;
  proposalIds: string[];
  error?: { code: string; message: string };
  pausedReason?: string;
  resumedFrom?: string;
  resumedBy?: string;
  usage?: { inputTokens: number; outputTokens: number };
}

export type ProposalStatus = "pending" | "approving" | "committed" | "rejected" | "stale" | "failed";

export interface ProposalFile {
  path: string;
  before: string | null; // content on main when proposed; null = file did not exist
  after: string | null; // proposed content; null = delete the file
  baseSha: string | null; // git blob sha on main when proposed; null = did not exist
}

export interface Proposal {
  id: string;
  status: ProposalStatus;
  agent: string; // slug
  agentName: string;
  model: string;
  title: string;
  summary: string;
  files: ProposalFile[];
  baseCommitSha: string; // head of the branch when proposed
  source: { kind: "chat" | "job"; jobId?: string };
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  // approve state machine
  attempt?: string; // lock id of the approve call that owns `approving`
  approvingSince?: string;
  candidateCommitSha?: string; // commit created but ref maybe not moved yet
  decidedBy?: string;
  decidedAt?: string;
  commitSha?: string;
  commitUrl?: string;
  rejectReason?: string;
  error?: { code: string; message: string };
  guardrailErrors?: { path: string; reason: string }[];
  staleFiles?: string[];
}

// ---------- store helpers ----------

export function store(name: StoreName) {
  return getStore({ name, consistency: "strong" });
}

export type Versioned<T> = { data: T; etag: string };

export async function readJSON<T>(name: StoreName, key: string): Promise<Versioned<T> | null> {
  const r = await store(name).getWithMetadata(key, { type: "json", consistency: "strong" });
  if (!r || r.data === null || r.data === undefined) return null;
  return { data: r.data as T, etag: r.etag ?? "" };
}

/** Create once. Returns false if the key already exists. */
export async function createJSON(name: StoreName, key: string, value: unknown): Promise<boolean> {
  const r = await store(name).setJSON(key, value, { onlyIfNew: true });
  return r.modified;
}

/** Compare-and-set. Returns false if someone else changed the blob since `etag`. */
export async function casJSON(name: StoreName, key: string, etag: string, value: unknown): Promise<boolean> {
  const r = await store(name).setJSON(key, value, { onlyIfMatch: etag });
  return r.modified;
}

/**
 * Read-modify-write with retries. `mutate` gets the current value and returns the
 * next value, or `null` to give up without writing (e.g. the state is no longer
 * the one you expected). Returns the written value, or null if aborted/missing.
 */
export async function updateJSON<T>(
  name: StoreName,
  key: string,
  mutate: (current: T) => T | null,
  tries = 6,
): Promise<T | null> {
  for (let i = 0; i < tries; i++) {
    const cur = await readJSON<T>(name, key);
    if (!cur) return null;
    const next = mutate(cur.data);
    if (next === null) return null;
    if (await casJSON(name, key, cur.etag, next)) return next;
  }
  throw new Error(`blobs: too much contention on ${name}`);
}

/** Lists keys of a store (paged), stopping after `max` keys. */
export async function listKeys(name: StoreName, max = 500): Promise<string[]> {
  const keys: string[] = [];
  for await (const page of store(name).list({ paginate: true })) {
    for (const b of page.blobs) {
      keys.push(b.key);
      if (keys.length >= max) return keys;
    }
  }
  return keys;
}

export const nowIso = () => new Date().toISOString();
