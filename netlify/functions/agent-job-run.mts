// POST /api/agent-job-run: internal background function (ADR 0006). Never called by the
// browser and never with a user token. Netlify answers 202 before this code runs, retries a
// THROWN error after 1 and 2 minutes, and caps the run at 15 min. So this handler:
// - never throws (every path returns normally),
// - verifies x-internal-ts / x-internal-sig (HMAC-SHA256 of "<jobId>.<ts>", 300 s window),
// - does nothing unless the job is `queued`, and claims it with a CAS (queued -> running):
//   a retry or a duplicate call is a no-op,
// - stops at its own 13-minute deadline / 15 turns / budget and saves a checkpoint (paused).
import type { Config } from "@netlify/functions";
import { getAgent } from "../lib/agents";
import { JOB_LIMITS, runAgentLoop, type LoopEvent } from "../lib/claude";
import { STORES, UUID_RE, nowIso, readJSON, updateJSON, type Job } from "../lib/blobs";
import { logLine, releaseJobSlot, verifyInternal } from "../lib/limits";

const line = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 120);
const MAX_PROGRESS = 100;

function progressLine(e: LoopEvent): string | null {
  if (e.type === "proposal") return line(`Drafted ${e.files.length} file change${e.files.length === 1 ? "" : "s"}: ${e.title}`);
  if (e.type !== "tool" || e.status === "start") return null;
  const ok = e.status === "ok";
  if (e.name === "read_file") return line(ok ? `Read ${e.detail}` : `Couldn't read ${e.detail || "a file"}`);
  if (e.name === "list_files") return line(ok ? `Listed ${e.detail}` : `Couldn't list ${e.detail || "files"}`);
  if (e.name === "propose_changes") return ok ? null : "A proposal was rejected by the rules; the agent is fixing it";
  return null;
}

async function runJob(req: Request): Promise<string> {
  let jobId = "";
  try {
    const text = await req.text();
    if (text.length > 1024) return "body_too_large";
    jobId = String((JSON.parse(text) as { jobId?: unknown }).jobId ?? "");
  } catch {
    return "bad_body";
  }
  if (!UUID_RE.test(jobId)) return "bad_job_id";
  const bad = verifyInternal(jobId, req.headers.get("x-internal-ts"), req.headers.get("x-internal-sig"));
  if (bad) return bad;

  const cur = await readJSON<Job>(STORES.jobs, jobId);
  if (!cur) return "job_not_found";
  if (cur.data.status !== "queued") return "not_queued"; // retries and duplicates stop here
  const startedAt = Date.now();
  const claimed = await updateJSON<Job>(STORES.jobs, jobId, (j) =>
    j.status === "queued"
      ? { ...j, status: "running", startedAt: new Date(startedAt).toISOString(), updatedAt: nowIso(), progress: [...j.progress, { at: nowIso(), line: "Working" }] }
      : null,
  );
  if (!claimed) return "not_queued";

  const finish = async (patch: Partial<Job>, lastLine?: string) => {
    await updateJSON<Job>(STORES.jobs, jobId, (j) =>
      j.status === "running"
        ? {
            ...j,
            ...patch,
            progress: lastLine ? [...j.progress, { at: nowIso(), line: lastLine }].slice(-MAX_PROGRESS) : j.progress,
            finishedAt: nowIso(),
            updatedAt: nowIso(),
          }
        : null,
    );
    await releaseJobSlot(jobId);
  };

  try {
    const agent = await getAgent(claimed.agent);
    if (!agent) {
      await finish({ status: "error", error: { code: "agent_not_found", message: "That agent no longer exists." } });
      return "agent_not_found";
    }
    const r = await runAgentLoop({
      agent,
      messages: claimed.input.messages,
      userId: claimed.createdBy,
      source: { kind: "job", jobId },
      limits: JOB_LIMITS,
      startedAt,
      onEvent: async (e) => {
        const l = progressLine(e);
        const pid = e.type === "proposal" ? e.id : null;
        if (!l && !pid) return;
        await updateJSON<Job>(STORES.jobs, jobId, (j) =>
          j.status === "running"
            ? {
                ...j,
                progress: l ? [...j.progress, { at: nowIso(), line: l }].slice(-MAX_PROGRESS) : j.progress,
                proposalIds: pid ? [...j.proposalIds, pid] : j.proposalIds,
                updatedAt: nowIso(),
              }
            : null,
        );
      },
    });
    const common = { usage: r.usage, proposalIds: r.proposalIds, resultText: r.finalText.slice(0, 20_000) };
    if (r.outcome === "deadline" || r.outcome === "max_turns") {
      const reason = r.outcome === "deadline" ? "Paused at the time limit" : "Paused after the maximum number of steps";
      await finish({ ...common, status: "paused", pausedReason: r.outcome, checkpoint: r.messages }, reason);
    } else if (r.outcome === "done" || r.outcome === "max_tokens") {
      await finish({ ...common, status: "done" }, r.outcome === "max_tokens" ? "Finished (the reply hit the length limit)" : "Finished");
    } else {
      await finish({ ...common, status: "error", error: r.error ?? { code: "job_failed", message: "Stopped with a problem. Try again." } }, "Stopped with a problem");
    }
    return r.outcome;
  } catch {
    await finish({ status: "error", error: { code: "job_failed", message: "Stopped with a problem. Try again." } }).catch(() => undefined);
    return "job_failed";
  }
}

export default async (req: Request): Promise<Response> => {
  const t0 = Date.now();
  let result = "internal";
  try {
    result = await runJob(req);
  } catch {
    result = "internal";
  }
  // a reason code only: never the headers, the secret or the job content
  logLine({ route: "agent-job-run", status: 202, code: result, ms: Date.now() - t0 });
  return new Response(null, { status: 202 });
};

export const config: Config = {
  path: "/api/agent-job-run",
  method: "POST",
  background: true,
};
