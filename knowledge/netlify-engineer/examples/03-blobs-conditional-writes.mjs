// Example 3: Netlify Blobs conditional writes (onlyIfNew / onlyIfMatch) for the
// daily approval cap (D3: 10/day) and the proposal state machine.
// The real API is `import { getStore } from "@netlify/blobs"`; here an in-memory store
// mirrors the documented contract: set/setJSON resolve { modified, etag } and omit etag
// when nothing was written; get(key, {type:"json"}) returns null when missing.
// Docs: knowledge/netlify-engineer/docs/03-netlify-blobs.md
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

export function memoryStore() {
  const m = new Map();
  const tick = () => new Promise((r) => setTimeout(r, Math.random() * 3)); // interleave like the network
  return {
    async getWithMetadata(key) {
      await tick();
      const e = m.get(key);
      return e ? { data: JSON.parse(e.value), etag: e.etag, metadata: e.metadata } : null;
    },
    async get(key, { type } = {}) {
      const r = await this.getWithMetadata(key);
      return r ? (type === "json" ? r.data : JSON.stringify(r.data)) : null;
    },
    async setJSON(key, value, { metadata = {}, onlyIfNew, onlyIfMatch } = {}) {
      await tick();
      const cur = m.get(key);
      if (onlyIfNew && cur) return { modified: false };
      if (onlyIfMatch && (!cur || cur.etag !== onlyIfMatch)) return { modified: false };
      const etag = `"${randomUUID()}"`;
      m.set(key, { value: JSON.stringify(value), etag, metadata });
      return { modified: true, etag };
    },
  };
}

// Compare-and-swap increment with a cap. Returns the new count, or null when capped.
export async function takeApprovalSlot(store, day, cap = 10, maxTries = 20) {
  const key = `approvals/${day}`;
  for (let i = 0; i < maxTries; i++) {
    const cur = await store.getWithMetadata(key);
    if (!cur) {
      const r = await store.setJSON(key, { count: 1 }, { onlyIfNew: true });
      if (r.modified) return 1;
      continue; // someone else created it first: retry with their etag
    }
    if (cur.data.count >= cap) return null;
    const r = await store.setJSON(key, { count: cur.data.count + 1 }, { onlyIfMatch: cur.etag });
    if (r.modified) return cur.data.count + 1;
  }
  throw new Error("too much contention, try again");
}

// pending -> approved exactly once, even if Approve is clicked twice at the same time.
export async function approveProposal(store, id) {
  const cur = await store.getWithMetadata(`proposals/${id}`);
  if (!cur) return "missing";
  if (cur.data.status !== "pending") return `already-${cur.data.status}`;
  const r = await store.setJSON(`proposals/${id}`, { ...cur.data, status: "approved" }, { onlyIfMatch: cur.etag });
  return r.modified ? "approved" : "lost-race";
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const store = memoryStore();
  // 25 approvals race for the same day: exactly 10 may win.
  const results = await Promise.all(Array.from({ length: 25 }, () => takeApprovalSlot(store, "2026-12-14")));
  const wins = results.filter((r) => r !== null).sort((a, b) => a - b);
  assert.deepEqual(wins, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal((await store.get("approvals/2026-12-14", { type: "json" })).count, 10);
  console.log(`25 concurrent approvals -> ${wins.length} allowed, ${results.length - wins.length} capped`);

  // Creating a proposal twice with onlyIfNew keeps the first.
  const id = randomUUID();
  assert.equal((await store.setJSON(`proposals/${id}`, { status: "pending", v: 1 }, { onlyIfNew: true })).modified, true);
  const dup = await store.setJSON(`proposals/${id}`, { status: "pending", v: 2 }, { onlyIfNew: true });
  assert.equal(dup.modified, false); assert.equal(dup.etag, undefined, "etag omitted when nothing written");

  const clicks = await Promise.all([approveProposal(store, id), approveProposal(store, id), approveProposal(store, id)]);
  assert.equal(clicks.filter((c) => c === "approved").length, 1, JSON.stringify(clicks));
  assert.equal(await approveProposal(store, id), "already-approved");
  assert.equal(await approveProposal(store, "nope"), "missing");
  assert.equal(await store.get("does-not-exist"), null);
  console.log(`3 simultaneous Approve clicks -> ${JSON.stringify(clicks)}`);
  console.log("OK 03-blobs-conditional-writes");
}
