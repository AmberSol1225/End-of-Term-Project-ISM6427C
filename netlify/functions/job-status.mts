// GET /api/jobs/:id (console). Job state with a strong read, for polling every 2-5 s.
// Never returns the stored input or checkpoint (large, and not needed by the UI).
import type { Config, Context } from "@netlify/functions";
import { STORES, UUID_RE, readJSON, type Job } from "../lib/blobs";
import { consoleGate } from "../lib/limits";
import { badRequest, error, json, methodNotAllowed, NO_STORE } from "../lib/http";

export default async (req: Request, context: Context): Promise<Response> => {
  if (req.method !== "GET") return methodNotAllowed(["GET"]);
  const gate = await consoleGate(req);
  if (!gate.ok) return gate.response;
  const id = context.params?.id ?? "";
  if (!UUID_RE.test(id)) return badRequest("Invalid job id.", "bad_job_id");
  const cur = await readJSON<Job>(STORES.jobs, id);
  if (!cur) return error(404, "job_not_found", "We can't find that job.");
  const j = cur.data;
  return json(
    200,
    {
      id: j.id,
      status: j.status,
      agent: j.agent,
      model: j.model,
      progress: j.progress,
      resultText: j.resultText ?? null,
      proposalIds: j.proposalIds,
      error: j.error ?? null,
      pausedReason: j.pausedReason ?? null,
      canContinue: j.status === "paused" && !j.resumedBy,
      resumedFrom: j.resumedFrom ?? null,
      resumedBy: j.resumedBy ?? null,
      usage: j.usage ?? null,
      createdAt: j.createdAt,
      startedAt: j.startedAt ?? null,
      finishedAt: j.finishedAt ?? null,
      updatedAt: j.updatedAt,
    },
    { cache: NO_STORE },
  );
};

export const config: Config = {
  path: "/api/jobs/:id",
  method: "GET",
  rateLimit: { windowSize: 60, windowLimit: 60, aggregateBy: ["ip", "domain"] },
};
