// POST /api/proposals/:id/approve (console). Body: {}.
// The ONLY code that writes to GitHub. One approved proposal = one atomic commit on main
// (D2, ADR 0002, github-commit-pipeline skill). Timeline, failure paths first:
//  1. requireRole (super_admin + aal2) -> Origin -> JSON body. Role never from the body.
//  2. Load (strong). committed -> 200 again (idempotent). approving with a live lock -> 409.
//  3. CAS pending -> approving with a fresh lock id (`attempt`). Double clicks lose the CAS.
//  4. Reserve a slot in MAX_APPROVALS_PER_DAY (D3). None left -> back to pending, 429.
//  5. Re-run checkChanges + secret scan on the STORED proposal, then checkAgainstTree on
//     main's real tree (symlinks, submodules, directories). Fail -> `failed`, 422.
//  6. Read head; per file: current blob sha == baseSha (change it), == sha of the proposed
//     content (already applied by an earlier attempt), else -> `stale`, 409.
//  7. blobs -> tree (base_tree) -> commit; save candidateCommitSha under the lock;
//     PATCH refs/heads/main force:false. Not a fast-forward -> redo 6-7 once, then 409.
//     Unknown PATCH outcome -> re-read the ref; ours -> committed, else back to pending.
//  8. committed + commitSha/commitUrl/decidedBy/decidedAt. Any other failure -> pending
//     with the error and the slot released. The ref only moves in step 7, so nothing is
//     ever half-committed.
import type { Config, Context } from "@netlify/functions";
import { randomUUID } from "node:crypto";
import { STORES, UUID_RE, nowIso, readJSON, updateJSON, type Proposal } from "../lib/blobs";
import {
  GitHubError,
  buildCommit,
  commitUrl,
  getFile,
  getHeadSha,
  getTree,
  gitBlobSha,
  githubConfig,
  moveBranch,
  type GitHubConfig,
} from "../lib/github";
import { checkAgainstTree, checkChanges, type FileChange } from "../lib/pathPolicy";
import { scanForSecrets } from "../lib/secretScan";
import {
  COPY,
  approvalsUsedToday,
  consoleGate,
  logLine,
  maxApprovalsPerDay,
  releaseApproval,
  reserveApproval,
} from "../lib/limits";
import { badRequest, error, json, methodNotAllowed, NO_STORE, readJson } from "../lib/http";

const LOCK_MS = 90_000; // longer than the 60 s function limit: an older lock belongs to a dead call

type Outcome =
  | { kind: "committed"; commitSha: string; newCommit: boolean }
  | { kind: "stale"; files: string[] }
  | { kind: "guardrail"; errors: { path: string; reason: string }[] }
  | { kind: "main_moved" }
  | { kind: "lost_lock" }
  | { kind: "github"; status: number; route: string };

const oneLine = (s: string, max: number) => s.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

function commitMessage(p: Proposal): string {
  const summary = p.summary.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "").trim().slice(0, 2000);
  return [`agent(${p.agent}): ${oneLine(p.title, 100)}`, summary, `Approved-in: Agent Console, proposal ${p.id}`]
    .filter(Boolean)
    .join("\n\n");
}

async function pipeline(p: Proposal, cfg: GitHubConfig, ownsLock: (x: Proposal) => boolean): Promise<Outcome> {
  // 5. guardrails on the stored proposal (never on anything the client sent)
  const policy = checkChanges(p.files.map((f) => ({ path: f.path, content: f.after })));
  if (!policy.ok) return { kind: "guardrail", errors: policy.errors };
  if (scanForSecrets(`${p.title}\n${p.summary}`).length) {
    return { kind: "guardrail", errors: [{ path: "(proposal)", reason: "the title or summary looks like it contains a secret" }] };
  }
  const changes: FileChange[] = policy.changes;
  const baseByPath = new Map(p.files.map((f) => [f.path, f.baseSha]));
  if (changes.length !== p.files.length || changes.some((c) => !baseByPath.has(c.path))) {
    return { kind: "guardrail", errors: [{ path: "(proposal)", reason: "stored files do not match the checked files" }] };
  }

  for (let round = 0; round < 2; round++) {
    // 6. snapshot main
    const head = await getHeadSha(cfg);
    const tree = await getTree(cfg, head);
    if (tree.truncated) return { kind: "guardrail", errors: [{ path: "(proposal)", reason: "the repository tree is too large to check" }] };
    const treeErrors = checkAgainstTree(changes, tree.entries);
    if (treeErrors.length) return { kind: "guardrail", errors: treeErrors };

    const current = await Promise.all(changes.map((c) => getFile(cfg, c.path, head)));
    const needs: FileChange[] = [];
    const stale: string[] = [];
    changes.forEach((c, i) => {
      const curSha = current[i]?.sha ?? null;
      const target = c.content === null ? null : gitBlobSha(c.content);
      if (curSha === target) return; // already applied (an earlier attempt committed it)
      if (curSha === (baseByPath.get(c.path) ?? null)) needs.push(c);
      else stale.push(c.path);
    });
    if (stale.length) return { kind: "stale", files: stale };
    if (needs.length === 0) return { kind: "committed", commitSha: p.candidateCommitSha ?? head, newCommit: false };

    // 7. build the commit, remember it under our lock, then move the branch (fast-forward only)
    const sha = await buildCommit(cfg, head, needs, commitMessage(p));
    const saved = await updateJSON<Proposal>(STORES.proposals, p.id, (x) =>
      ownsLock(x) ? { ...x, candidateCommitSha: sha, updatedAt: nowIso() } : null,
    );
    if (!saved) return { kind: "lost_lock" }; // another call took over: never move the ref without the lock

    let moved: "moved" | "not_fast_forward";
    try {
      moved = await moveBranch(cfg, sha);
    } catch (e) {
      // outcome unknown: ask GitHub where main is now
      const now = await getHeadSha(cfg).catch(() => null);
      if (now === sha) return { kind: "committed", commitSha: sha, newCommit: true };
      throw e;
    }
    if (moved === "moved") return { kind: "committed", commitSha: sha, newCommit: true };
    // not a fast-forward: main moved after our read; redo the conflict check once
  }
  return { kind: "main_moved" };
}

export default async (req: Request, context: Context): Promise<Response> => {
  const t0 = Date.now();
  if (req.method !== "POST") return methodNotAllowed(["POST"]);
  const gate = await consoleGate(req);
  if (!gate.ok) return gate.response;
  const userId = gate.user.id;
  const id = context.params?.id ?? "";
  if (!UUID_RE.test(id)) return badRequest("Invalid proposal id.", "bad_proposal_id");
  const body = await readJson(req, 1024);
  if (body instanceof Response) return body;
  if (!body || typeof body !== "object" || Array.isArray(body)) return badRequest("Send a JSON object.");

  const base = githubConfig();
  if (!base) return error(503, "github_unconfigured", "Publishing isn't set up yet. Tell the project lead.");
  const cfg: GitHubConfig = { ...base, timeoutMs: 8_000 };
  const cap = maxApprovalsPerDay();
  const allowance = async () => ({ approvalsLeftToday: Math.max(0, cap - (await approvalsUsedToday())), approvalsCap: cap });
  const log = (status: number, code?: string) => logLine({ route: "proposal-approve", status, code, userId, ms: Date.now() - t0 });

  const committedResponse = async (p: Proposal, already: boolean) => {
    log(200, already ? "already_committed" : undefined);
    return json(200, { status: "committed", commitSha: p.commitSha, commitUrl: p.commitUrl, alreadyCommitted: already, ...(await allowance()) }, { cache: NO_STORE });
  };
  const notPending = (p: Proposal) => {
    if (p.status === "stale") return error(409, "stale", COPY.stale);
    if (p.status === "approving") return error(409, "in_progress", "This proposal is being published right now.");
    return json(409, { error: "This proposal is no longer pending.", code: "not_pending", status: p.status }, { cache: NO_STORE });
  };

  // 2. load
  const cur = await readJSON<Proposal>(STORES.proposals, id);
  if (!cur) return error(404, "proposal_not_found", COPY.proposalNotFound);
  if (cur.data.status === "committed") return committedResponse(cur.data, true);

  // 3. take the lock
  const attempt = randomUUID();
  const lockExpired = (p: Proposal) => p.status === "approving" && Date.now() - Date.parse(p.approvingSince ?? "") > LOCK_MS;
  const locked = await updateJSON<Proposal>(STORES.proposals, id, (p) =>
    p.status === "pending" || lockExpired(p)
      ? { ...p, status: "approving", attempt, approvingSince: nowIso(), decidedBy: userId, error: undefined, updatedAt: nowIso() }
      : null,
  );
  if (!locked) {
    const now = await readJSON<Proposal>(STORES.proposals, id);
    if (now?.data.status === "committed") return committedResponse(now.data, true);
    log(409, "not_pending");
    return now ? notPending(now.data) : error(404, "proposal_not_found", COPY.proposalNotFound);
  }
  const ownsLock = (p: Proposal) => p.status === "approving" && p.attempt === attempt;
  const unlock = (patch: Partial<Proposal>) =>
    updateJSON<Proposal>(STORES.proposals, id, (p) =>
      ownsLock(p) ? { ...p, ...patch, attempt: undefined, approvingSince: undefined, updatedAt: nowIso() } : null,
    );

  // 4. daily cap
  const slot = await reserveApproval();
  if (!slot) {
    await unlock({ status: "pending", error: { code: "approval_cap", message: COPY.approvalCap(cap) } });
    log(429, "approval_cap");
    return json(429, { error: COPY.approvalCap(cap), code: "approval_cap", ...(await allowance()) }, { cache: NO_STORE });
  }

  let out: Outcome;
  try {
    out = await pipeline(locked, cfg, ownsLock);
  } catch (e) {
    out = e instanceof GitHubError ? { kind: "github", status: e.status, route: e.route } : { kind: "github", status: 0, route: "network" };
  }

  if (out.kind === "committed") {
    if (!out.newCommit) await releaseApproval(slot); // no new deploy was triggered by this call
    const at = nowIso();
    const sha = out.commitSha;
    // persist even if the lock timed out meanwhile: the commit is on main either way
    const done = await updateJSON<Proposal>(STORES.proposals, id, (p) =>
      p.status === "committed"
        ? null
        : {
            ...p,
            status: "committed",
            commitSha: sha,
            commitUrl: commitUrl(cfg, sha),
            decidedBy: userId,
            decidedAt: at,
            attempt: undefined,
            approvingSince: undefined,
            error: undefined,
            updatedAt: at,
          },
    );
    const final = done ?? (await readJSON<Proposal>(STORES.proposals, id))?.data;
    return committedResponse(final ?? { ...locked, commitSha: sha, commitUrl: commitUrl(cfg, sha) }, false);
  }

  await releaseApproval(slot);
  if (out.kind === "stale") {
    await unlock({ status: "stale", staleFiles: out.files, error: { code: "stale", message: COPY.stale } });
    log(409, "stale");
    return json(409, { error: COPY.stale, code: "stale", status: "stale", files: out.files }, { cache: NO_STORE });
  }
  if (out.kind === "guardrail") {
    const secret = out.errors.some((e) => /secret/i.test(e.reason));
    const message = secret ? COPY.secretFile : COPY.blockedFile;
    await unlock({ status: "failed", guardrailErrors: out.errors, error: { code: "guardrail_failed", message } });
    log(422, "guardrail_failed");
    return json(422, { error: message, code: "guardrail_failed", status: "failed", errors: out.errors }, { cache: NO_STORE });
  }
  if (out.kind === "lost_lock") {
    log(409, "in_progress");
    return error(409, "in_progress", "This proposal is being published right now.");
  }
  if (out.kind === "main_moved") {
    await unlock({ status: "pending", error: { code: "main_moved", message: COPY.commitFailed } });
    log(409, "main_moved");
    return json(409, { error: COPY.commitFailed, code: "main_moved", status: "pending" }, { cache: NO_STORE });
  }
  await unlock({ status: "pending", error: { code: "github_error", message: COPY.commitFailed } });
  logLine({ route: "proposal-approve", status: 502, code: "github_error", githubStatus: out.status, githubRoute: out.route, userId });
  return json(502, { error: COPY.commitFailed, code: "github_error", status: "pending" }, { cache: NO_STORE });
};

export const config: Config = {
  path: "/api/proposals/:id/approve",
  method: "POST",
  rateLimit: { windowSize: 60, windowLimit: 5, aggregateBy: ["ip", "domain"] },
};
