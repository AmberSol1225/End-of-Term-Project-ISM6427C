// GET /api/proposals/:id (console). The stored proposal with, per file, before/after,
// a unified diff and whether the path and content rules allow it today (re-checked on
// every read with the same code Approve runs), plus today's approval allowance.
import type { Config, Context } from "@netlify/functions";
import { STORES, UUID_RE, readJSON, type Proposal } from "../lib/blobs";
import { unifiedDiff } from "../lib/diff";
import { checkChanges } from "../lib/pathPolicy";
import { scanForSecrets } from "../lib/secretScan";
import { COPY, approvalsUsedToday, consoleGate, maxApprovalsPerDay } from "../lib/limits";
import { badRequest, error, json, methodNotAllowed, NO_STORE } from "../lib/http";

/** Status words for the UI (docs/ux/flows-and-copy.md §11.3). */
const STATUS_LABEL: Record<Proposal["status"], string> = {
  pending: "Pending",
  approving: "Publishing",
  committed: "Published",
  rejected: "Rejected",
  stale: "Out of date",
  failed: "Not published",
};

function proposalView(p: Proposal, approvalsUsed: number, cap: number) {
  const policy = checkChanges(p.files.map((f) => ({ path: f.path, content: f.after })));
  const reasons = new Map<string, string[]>();
  if (!policy.ok) for (const e of policy.errors) reasons.set(e.path, [...(reasons.get(e.path) ?? []), e.reason]);
  const proposalErrors = policy.ok ? [] : policy.errors.filter((e) => !p.files.some((f) => f.path === e.path)).map((e) => e.reason);
  if (scanForSecrets(`${p.title}\n${p.summary}`).length) proposalErrors.push("the title or summary looks like it contains a secret");
  let added = 0;
  let removed = 0;
  const files = p.files.map((f) => {
    const d = unifiedDiff(f.path, f.before, f.after);
    added += d.added;
    removed += d.removed;
    const why = reasons.get(f.path);
    return {
      path: f.path,
      change: f.before === null ? "add" : f.after === null ? "delete" : "modify",
      allowed: !why,
      reason: why ? why.join("; ") : null,
      added: d.added,
      removed: d.removed,
      before: f.before,
      after: f.after,
      diff: d.diff,
    };
  });
  const blocked = files.filter((f) => !f.allowed).length + (proposalErrors.length ? 1 : 0);
  const approvalsLeftToday = Math.max(0, cap - approvalsUsed);
  return {
    id: p.id,
    status: p.status,
    statusLabel: STATUS_LABEL[p.status],
    agent: p.agent,
    agentName: p.agentName,
    model: p.model,
    title: p.title,
    summary: p.summary,
    source: p.source,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    baseCommitSha: p.baseCommitSha,
    decidedAt: p.decidedAt ?? null,
    decidedBy: p.decidedBy ?? null,
    commitSha: p.commitSha ?? null,
    commitUrl: p.commitUrl ?? null,
    rejectReason: p.rejectReason ?? null,
    error: p.error ?? null,
    staleFiles: p.staleFiles ?? [],
    proposalErrors,
    totals: { files: files.length, added, removed, blocked },
    files,
    approvalsLeftToday,
    approvalsCap: cap,
    canApprove: p.status === "pending" && blocked === 0 && approvalsLeftToday > 0,
  };
}

export default async (req: Request, context: Context): Promise<Response> => {
  if (req.method !== "GET") return methodNotAllowed(["GET"]);
  const gate = await consoleGate(req);
  if (!gate.ok) return gate.response;
  const id = context.params?.id ?? "";
  if (!UUID_RE.test(id)) return badRequest("Invalid proposal id.", "bad_proposal_id");
  const cur = await readJSON<Proposal>(STORES.proposals, id);
  if (!cur) return error(404, "proposal_not_found", COPY.proposalNotFound);
  return json(200, proposalView(cur.data, await approvalsUsedToday(), maxApprovalsPerDay()), { cache: NO_STORE });
};

export const config: Config = {
  path: "/api/proposals/:id",
  method: "GET",
  rateLimit: { windowSize: 60, windowLimit: 30, aggregateBy: ["ip", "domain"] },
};
