// POST /api/proposals/:id/reject (console). Body: {} or {reason: "<= 500 chars"}.
// pending -> rejected with a CAS; records decidedBy (Supabase user id) and decidedAt.
// Rejecting an already rejected proposal answers 200 again (idempotent).
import type { Config, Context } from "@netlify/functions";
import { STORES, UUID_RE, nowIso, readJSON, updateJSON, type Proposal } from "../lib/blobs";
import { COPY, consoleGate, logLine } from "../lib/limits";
import { badRequest, error, json, methodNotAllowed, NO_STORE, readJson } from "../lib/http";

export default async (req: Request, context: Context): Promise<Response> => {
  if (req.method !== "POST") return methodNotAllowed(["POST"]);
  const gate = await consoleGate(req);
  if (!gate.ok) return gate.response;
  const id = context.params?.id ?? "";
  if (!UUID_RE.test(id)) return badRequest("Invalid proposal id.", "bad_proposal_id");
  const body = await readJson(req, 4 * 1024);
  if (body instanceof Response) return body;
  if (!body || typeof body !== "object" || Array.isArray(body)) return badRequest("Send a JSON object.");
  const raw = (body as { reason?: unknown }).reason;
  if (raw !== undefined && typeof raw !== "string") return badRequest("Reason must be text.");
  const reason = typeof raw === "string" ? raw.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 500) : undefined;

  const cur = await readJSON<Proposal>(STORES.proposals, id);
  if (!cur) return error(404, "proposal_not_found", COPY.proposalNotFound);
  if (cur.data.status === "rejected") return json(200, { status: "rejected" }, { cache: NO_STORE });

  const at = nowIso();
  const next = await updateJSON<Proposal>(STORES.proposals, id, (p) =>
    p.status === "pending"
      ? { ...p, status: "rejected", decidedBy: gate.user.id, decidedAt: at, updatedAt: at, ...(reason ? { rejectReason: reason } : {}) }
      : null,
  );
  if (!next) {
    const now = await readJSON<Proposal>(STORES.proposals, id);
    const status = now?.data.status ?? "unknown";
    if (status === "rejected") return json(200, { status: "rejected" }, { cache: NO_STORE });
    return json(409, { error: "This proposal is no longer pending.", code: "not_pending", status }, { cache: NO_STORE });
  }
  logLine({ route: "proposal-reject", status: 200, userId: gate.user.id });
  return json(200, { status: "rejected" }, { cache: NO_STORE });
};

export const config: Config = {
  path: "/api/proposals/:id/reject",
  method: "POST",
  rateLimit: { windowSize: 60, windowLimit: 10, aggregateBy: ["ip", "domain"] },
};
