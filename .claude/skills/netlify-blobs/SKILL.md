---
name: netlify-blobs
description: Using Netlify Blobs as this project's only database (jobs, proposals, counters, cache) with the right consistency and conditional writes. Use when reading or writing any stored state from a Netlify Function.
---

# Netlify Blobs

Docs read 2026-12-14: https://docs.netlify.com/build/data-and-storage/netlify-blobs/ . Background: `docs/03-architecture.md` §3.4.

## API
```ts
import { getStore } from "@netlify/blobs";
const jobs = getStore({ name: "agent-jobs", consistency: "strong" });
await jobs.setJSON(jobId, job, { onlyIfNew: true });            // create once
const { data, etag } = await jobs.getWithMetadata(jobId, { type: "json" });
const r = await jobs.setJSON(jobId, next, { onlyIfMatch: etag }); // compare-and-set
if (!r.modified) { /* someone else changed it: reload and retry or abort */ }
await jobs.delete(jobId);
for await (const page of jobs.list({ paginate: true })) { /* page.blobs */ }
```

## Consistency
- Default is **eventual**: new keys are visible immediately, but **updates and deletes can take up to 60 s** to reach every edge.
- Use **`consistency: "strong"`** for job status, proposals and counters. Eventual is fine for `meal-cache`.
- Last write wins, so use `onlyIfMatch` for any state transition (`pending → approving → committed`) and `onlyIfNew` for creation.

## Stores
| Store | Key | Holds |
|---|---|---|
| `agent-jobs` | jobId | status, agent, progress[], checkpoint, result, proposalId |
| `proposals` | proposalId | agent, summary, files[{path, content, baseSha}], status, commitSha, timestamps |
| `counters` | `tokens:{day}`, `approvals:{day}` | numbers |
| `meal-cache` | `lookup:{idMeal}` | normalised meal (optional) |

## Limits
Store name ≤ 64 bytes; key ≤ 600 bytes, not starting with `/`; object ≤ 5 GB; metadata ≤ 2 KB.

No `sessions` store and no `login:*` counters: sign-in is Supabase Auth (ADR 0009), and Supabase rate-limits its own auth endpoints.

## Never store
Passwords, API keys, tokens or raw IP addresses beyond a counter's hour bucket. Blobs are encrypted at rest, but keep secrets only in env vars.
