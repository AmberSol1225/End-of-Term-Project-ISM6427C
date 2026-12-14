// POST /api/agents/:slug/jobs (console). Starts a background agent job.
// Body: {messages:[...]} (same rules as chat) or {resumeFrom: "<paused job id>"}.
// Timeline: requireRole -> Origin -> agent -> body -> config + budget -> job slot (max 2)
// -> agent-jobs/{id} = queued (onlyIfNew) -> signed trigger of agent-job-run (ADR 0006)
// -> 202 {jobId}. If the trigger is not accepted, the job is marked error and the slot freed.
import type { Config, Context } from "@netlify/functions";
import { randomUUID } from "node:crypto";
import { getAgent, SLUG_RE } from "../lib/agents";
import { MAX_CHAT_BYTES, claudeConfigured, validateChatBody } from "../lib/claude";
import { STORES, UUID_RE, createJSON, nowIso, readJSON, updateJSON, type Job, type StoredMessage } from "../lib/blobs";
import {
  acquireJobSlot,
  agentBudgetResponse,
  consoleGate,
  dailyTokenBudget,
  internalSecretConfigured,
  logLine,
  releaseJobSlot,
  signInternal,
  tokensUsedToday,
} from "../lib/limits";
import { badRequest, error, json, methodNotAllowed, NO_STORE, readJson } from "../lib/http";

export default async (req: Request, context: Context): Promise<Response> => {
  const t0 = Date.now();
  if (req.method !== "POST") return methodNotAllowed(["POST"]);
  const gate = await consoleGate(req);
  if (!gate.ok) return gate.response;
  const userId = gate.user.id;

  const slug = context.params?.slug ?? "";
  const agent = SLUG_RE.test(slug) ? await getAgent(slug) : null;
  if (!agent) return error(404, "agent_not_found", "We can't find that agent.");

  const body = await readJson(req, MAX_CHAT_BYTES);
  if (body instanceof Response) return body;

  if (!claudeConfigured()) return error(503, "claude_unconfigured", "Agents aren't set up yet. Tell the project lead.");
  if (!internalSecretConfigured()) return error(503, "jobs_unconfigured", "Background jobs aren't set up yet. Tell the project lead.");
  if ((await tokensUsedToday()) >= dailyTokenBudget()) return agentBudgetResponse();

  const jobId = randomUUID();
  let messages: StoredMessage[];
  let resumedFrom: string | undefined;
  const resumeFrom = (body as { resumeFrom?: unknown })?.resumeFrom;
  if (resumeFrom !== undefined) {
    if (typeof resumeFrom !== "string" || !UUID_RE.test(resumeFrom)) return badRequest("Invalid job id.", "bad_job_id");
    const old = await readJSON<Job>(STORES.jobs, resumeFrom);
    if (!old || old.data.agent !== agent.slug) return error(404, "job_not_found", "We can't find that job.");
    if (old.data.status !== "paused" || !old.data.checkpoint?.length) return error(409, "not_paused", "Only a paused job can continue.");
    // claim the checkpoint once: a double click cannot start two continuations
    const claimed = await updateJSON<Job>(STORES.jobs, resumeFrom, (j) =>
      j.status === "paused" && !j.resumedBy ? { ...j, resumedBy: jobId, updatedAt: nowIso() } : null,
    );
    if (!claimed) return error(409, "already_resumed", "This job has already been continued.");
    messages = old.data.checkpoint;
    resumedFrom = resumeFrom;
  } else {
    const v = validateChatBody(body);
    if (!v.ok) return badRequest(v.message, "bad_messages");
    messages = v.messages;
  }

  if (!(await acquireJobSlot(jobId))) {
    if (resumedFrom) await updateJSON<Job>(STORES.jobs, resumedFrom, (j) => (j.resumedBy === jobId ? { ...j, resumedBy: undefined } : null));
    return error(429, "too_many_jobs", "Two jobs are already running. Wait for one to finish.");
  }

  const at = nowIso();
  const job: Job = {
    id: jobId,
    status: "queued",
    agent: agent.slug,
    model: agent.modelId,
    input: { messages },
    createdBy: userId,
    createdAt: at,
    updatedAt: at,
    progress: [{ at, line: resumedFrom ? "Continuing from the paused job" : "Waiting to start" }],
    proposalIds: [],
    ...(resumedFrom ? { resumedFrom } : {}),
  };
  if (!(await createJSON(STORES.jobs, jobId, job))) {
    await releaseJobSlot(jobId);
    return error(500, "job_not_created", "Couldn't start the job. Try again.");
  }

  // only the job id crosses to the background function (256 KB limit; inputs live in Blobs)
  let accepted = false;
  try {
    const site = context.site?.url || process.env.URL || new URL(req.url).origin;
    const headers = signInternal(jobId);
    const res = await fetch(new URL("/api/agent-job-run", site), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(headers ?? {}) },
      body: JSON.stringify({ jobId }),
      signal: AbortSignal.timeout(10_000),
    });
    accepted = res.status === 202;
  } catch {
    accepted = false;
  }
  if (!accepted) {
    await updateJSON<Job>(STORES.jobs, jobId, (j) =>
      j.status === "queued"
        ? { ...j, status: "error", error: { code: "job_trigger_failed", message: "The job couldn't start. Try again." }, updatedAt: nowIso() }
        : null,
    );
    await releaseJobSlot(jobId);
    logLine({ route: "agent-jobs", status: 502, code: "job_trigger_failed", userId, ms: Date.now() - t0 });
    return error(502, "job_trigger_failed", "The job couldn't start. Try again.");
  }
  logLine({ route: "agent-jobs", status: 202, agent: agent.slug, userId, ms: Date.now() - t0 });
  return json(202, { jobId, status: "queued" }, { cache: NO_STORE });
};

export const config: Config = {
  path: "/api/agents/:slug/jobs",
  method: "POST",
  rateLimit: { windowSize: 60, windowLimit: 3, aggregateBy: ["ip", "domain"] },
};
