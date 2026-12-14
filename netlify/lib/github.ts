// GitHub REST client for the Agent Console (github-commit-pipeline skill, ADR 0002,
// D4 fine-grained token with Contents read/write on this repository only).
// Docs: https://docs.github.com/en/rest/repos/contents , /rest/git/refs ,
// /rest/git/commits , /rest/git/trees , /rest/git/blobs (api version 2022-11-28).
// The token is only ever placed in the Authorization header. Errors carry the
// HTTP status and the route template, never headers, bodies or file contents.
import { createHash } from "node:crypto";

export interface GitHubConfig {
  token: string;
  repo: string; // owner/name
  branch: string;
  apiUrl: string;
  timeoutMs?: number; // per request; default 10 s
}

export class GitHubError extends Error {
  constructor(
    public status: number,
    public route: string,
    public code = "github_error",
  ) {
    super(`GitHub ${route} -> ${status}`);
    this.name = "GitHubError";
  }
}

const REPO_RE = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
const BRANCH_RE = /^[A-Za-z0-9._/-]{1,100}$/;
const SHA_RE = /^[0-9a-f]{40}$/;

/** Returns null when the GitHub env vars are missing or malformed (callers answer 503). */
export function githubConfig(): GitHubConfig | null {
  const token = process.env.GITHUB_TOKEN ?? "";
  const repo = process.env.GITHUB_REPO ?? "";
  const branch = process.env.GITHUB_BRANCH || "main";
  const apiUrl = (process.env.GITHUB_API_URL || "https://api.github.com").replace(/\/+$/, "");
  if (!token || !REPO_RE.test(repo) || !BRANCH_RE.test(branch) || branch.includes("..")) return null;
  // The token travels in the Authorization header: plaintext http is allowed only to a loopback mock
  // (tests, e2e). Anything else must be https (security-expert, Wave C).
  if (!/^https:\/\/[^\s?#@]+$/.test(apiUrl) && !/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d{1,5})?$/.test(apiUrl)) return null;
  return { token, repo, branch, apiUrl };
}

export const commitUrl = (cfg: GitHubConfig, sha: string) => `https://github.com/${cfg.repo}/commit/${sha}`;

const encodePath = (path: string) => path.split("/").map(encodeURIComponent).join("/");

async function api<T>(
  cfg: GitHubConfig,
  method: string,
  route: string, // template for errors/logs, e.g. "GET /git/ref"
  path: string,
  body?: unknown,
): Promise<{ status: number; json: T }> {
  const res = await fetch(`${cfg.apiUrl}/repos/${cfg.repo}${path}`, {
    method,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${cfg.token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "agent-console",
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(cfg.timeoutMs ?? 10_000),
  });
  const json = (await res.json().catch(() => ({}))) as T;
  return { status: res.status, json };
}

async function ok<T>(p: Promise<{ status: number; json: T }>, route: string, expect: number[] = [200, 201]): Promise<T> {
  const r = await p;
  if (!expect.includes(r.status)) throw new GitHubError(r.status, route);
  return r.json;
}

/** Git blob sha of a UTF-8 text: sha1("blob <bytes>\0<content>"). */
export function gitBlobSha(content: string): string {
  const buf = Buffer.from(content, "utf8");
  return createHash("sha1").update(`blob ${buf.length}\0`).update(buf).digest("hex");
}

export async function getHeadSha(cfg: GitHubConfig): Promise<string> {
  const j = await ok(api<{ object?: { sha?: string } }>(cfg, "GET", "GET /git/ref", `/git/ref/heads/${cfg.branch}`), "GET /git/ref", [200]);
  const sha = j.object?.sha ?? "";
  if (!SHA_RE.test(sha)) throw new GitHubError(502, "GET /git/ref", "github_bad_response");
  return sha;
}

export const MAX_READ_BYTES = 100 * 1024;

/**
 * One file at `ref` via the Contents API. null = the file does not exist.
 * Throws GitHubError with code `not_a_file` for directories, symlinks and
 * submodules, and `not_text` / `too_large` when we cannot use the content.
 */
export async function getFile(
  cfg: GitHubConfig,
  path: string,
  ref: string,
): Promise<{ sha: string; content: string; size: number } | null> {
  const route = "GET /contents";
  const r = await api<{ type?: string; path?: string; sha?: string; size?: number; encoding?: string; content?: string } | unknown[]>(
    cfg,
    "GET",
    route,
    `/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`,
  );
  if (r.status === 404) return null;
  if (r.status !== 200) throw new GitHubError(r.status, route);
  const j = r.json;
  if (Array.isArray(j) || j.type !== "file") throw new GitHubError(422, route, "not_a_file");
  // GitHub documents that a symlink to a file is answered with the TARGET file's content (unverified here:
  // docs.github.com was not reachable from this session). If the answer names another path, a symlink was
  // followed: refuse, so a link under docs/ can never read a hard-denied file (security-expert, Wave C).
  if (typeof j.path === "string" && j.path !== path) throw new GitHubError(422, route, "not_a_file");
  if (!j.sha || !SHA_RE.test(j.sha)) throw new GitHubError(502, route, "github_bad_response");
  if ((j.size ?? 0) > 1024 * 1024 || j.encoding !== "base64" || typeof j.content !== "string") {
    throw new GitHubError(413, route, "too_large");
  }
  let content: string;
  try {
    content = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(j.content, "base64"));
  } catch {
    throw new GitHubError(415, route, "not_text");
  }
  if (content.includes("\u0000")) throw new GitHubError(415, route, "not_text");
  return { sha: j.sha, content, size: j.size ?? content.length };
}

export type TreeEntry = { path: string; mode: string; type: string };

/** Recursive tree at `ref` (GET /git/trees/{ref}?recursive=1). `truncated` = GitHub cut the list. */
export async function getTree(cfg: GitHubConfig, ref: string): Promise<{ entries: TreeEntry[]; truncated: boolean }> {
  const j = await ok(
    api<{ tree?: TreeEntry[]; truncated?: boolean }>(cfg, "GET", "GET /git/trees", `/git/trees/${encodeURIComponent(ref)}?recursive=1`),
    "GET /git/trees",
    [200],
  );
  const entries = (j.tree ?? [])
    .filter((e) => e && typeof e.path === "string" && typeof e.mode === "string" && typeof e.type === "string")
    .map((e) => ({ path: e.path, mode: e.mode, type: e.type }));
  return { entries, truncated: !!j.truncated };
}

/** Regular files (mode 100644/100755) under `dir` at `ref`. Symlinks and submodules are skipped. */
export async function listFiles(cfg: GitHubConfig, ref: string, dir: string): Promise<{ paths: string[]; truncated: boolean }> {
  const { entries, truncated } = await getTree(cfg, ref);
  const prefix = dir ? dir.replace(/\/+$/, "") + "/" : "";
  const paths = entries
    .filter((e) => e.type === "blob" && (e.mode === "100644" || e.mode === "100755"))
    .map((e) => e.path)
    .filter((p) => !prefix || p.startsWith(prefix));
  return { paths, truncated };
}

/**
 * Builds (but does not publish) one commit on top of `headSha` with every change:
 * blobs -> tree (with base_tree, so untouched files stay) -> commit.
 * `content: null` deletes the path. The branch ref is NOT moved here.
 */
export async function buildCommit(
  cfg: GitHubConfig,
  headSha: string,
  changes: { path: string; content: string | null }[],
  message: string,
): Promise<string> {
  const parent = await ok(api<{ tree?: { sha?: string } }>(cfg, "GET", "GET /git/commits", `/git/commits/${headSha}`), "GET /git/commits", [200]);
  const baseTree = parent.tree?.sha ?? "";
  if (!SHA_RE.test(baseTree)) throw new GitHubError(502, "GET /git/commits", "github_bad_response");

  const entries: { path: string; mode: "100644"; type: "blob"; sha: string | null }[] = [];
  for (const c of changes) {
    // serial on purpose: small proposals (<= 10 files) and gentle on the API
    if (c.content === null) {
      entries.push({ path: c.path, mode: "100644", type: "blob", sha: null });
      continue;
    }
    const blob = await ok(
      api<{ sha?: string }>(cfg, "POST", "POST /git/blobs", "/git/blobs", { content: c.content, encoding: "utf-8" }),
      "POST /git/blobs",
      [201],
    );
    // integrity check: GitHub must have stored exactly the bytes we reviewed
    if (blob.sha !== gitBlobSha(c.content)) throw new GitHubError(502, "POST /git/blobs", "github_bad_response");
    entries.push({ path: c.path, mode: "100644", type: "blob", sha: blob.sha });
  }
  const tree = await ok(
    api<{ sha?: string }>(cfg, "POST", "POST /git/trees", "/git/trees", { base_tree: baseTree, tree: entries }),
    "POST /git/trees",
    [201],
  );
  const commit = await ok(
    api<{ sha?: string }>(cfg, "POST", "POST /git/commits", "/git/commits", { message, tree: tree.sha, parents: [headSha] }),
    "POST /git/commits",
    [201],
  );
  if (!commit.sha || !SHA_RE.test(commit.sha)) throw new GitHubError(502, "POST /git/commits", "github_bad_response");
  return commit.sha;
}

/**
 * Moves the branch to `sha` with force:false (fast-forward only).
 * "moved" = done; "not_fast_forward" = the branch moved meanwhile (GitHub answers
 * 409 or 422 for that). Any other failure throws: the outcome is then UNKNOWN and
 * the caller must re-read the ref before deciding.
 */
export async function moveBranch(cfg: GitHubConfig, sha: string): Promise<"moved" | "not_fast_forward"> {
  const r = await api<{ object?: { sha?: string } }>(cfg, "PATCH", "PATCH /git/refs", `/git/refs/heads/${cfg.branch}`, {
    sha,
    force: false,
  });
  if (r.status === 200 && r.json.object?.sha === sha) return "moved";
  if (r.status === 409 || r.status === 422) return "not_fast_forward";
  throw new GitHubError(r.status, "PATCH /git/refs");
}
