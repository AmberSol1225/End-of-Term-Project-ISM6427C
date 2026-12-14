// GET /api/proposals?status=pending (console). Newest first, at most 50, summaries only
// (no file contents). status: pending (default) | approving | committed | rejected | stale | failed | all.
import type { Config } from "@netlify/functions";
import { STORES, listKeys, readJSON, type Proposal } from "../lib/blobs";
import { approvalsUsedToday, consoleGate, maxApprovalsPerDay } from "../lib/limits";
import { badRequest, json, methodNotAllowed, NO_STORE } from "../lib/http";

const STATUSES = ["pending", "approving", "committed", "rejected", "stale", "failed", "all"];

export default async (req: Request): Promise<Response> => {
  if (req.method !== "GET") return methodNotAllowed(["GET"]);
  const gate = await consoleGate(req);
  if (!gate.ok) return gate.response;
  const status = new URL(req.url).searchParams.get("status") ?? "pending";
  if (!STATUSES.includes(status)) return badRequest("Unknown status filter.", "bad_status");
  const keys = await listKeys(STORES.proposals, 200);
  const items: Proposal[] = [];
  for (const k of keys) {
    const p = await readJSON<Proposal>(STORES.proposals, k);
    if (p && (status === "all" || p.data.status === status)) items.push(p.data);
  }
  items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const cap = maxApprovalsPerDay();
  return json(
    200,
    {
      proposals: items.slice(0, 50).map((p) => ({
        id: p.id,
        status: p.status,
        agent: p.agent,
        agentName: p.agentName,
        title: p.title,
        files: p.files.map((f) => f.path),
        createdAt: p.createdAt,
        commitSha: p.commitSha ?? null,
      })),
      approvalsLeftToday: Math.max(0, cap - (await approvalsUsedToday())),
      approvalsCap: cap,
    },
    { cache: NO_STORE },
  );
};

export const config: Config = {
  path: "/api/proposals",
  method: "GET",
  rateLimit: { windowSize: 60, windowLimit: 30, aggregateBy: ["ip", "domain"] },
};
