// Agent registry for the Agent Console, read at RUNTIME from the files bundled
// with the functions (netlify.toml included_files): .claude/agents/*.md,
// docs/agent-brains.md and knowledge/<slug>/{docs/*.md, examples/README.md}.
// There is no build script and no generated agents.json (project lead, 2026-12-14).
// Parsed once per function instance and cached in module scope.
//
// The agent body (its system prompt) and knowledge text are server-only: listAgents()
// never returns them, so they never reach the browser (docs/04 §4.2).
import { readdir, readFile, stat } from "node:fs/promises";
import { join, resolve } from "node:path";

export const MODEL_IDS = {
  opus: "claude-opus-5-5",
  sonnet: "claude-sonnet-5-5",
  haiku: "claude-haiku-5-5",
} as const;
export type ModelAlias = keyof typeof MODEL_IDS;

export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

export type KnowledgeTitle = { title: string; kind: "doc" | "examples" };

/** What the browser may see (GET /api/agents). Titles only, never file contents. */
export interface AgentInfo {
  slug: string;
  name: string; // frontmatter name (= slug), as in docs/04 §4.2
  persona: string; // display name, e.g. "Dax"
  role: string; // one line, e.g. "Agent Console Engineer"
  model: ModelAlias; // alias after resolution
  modelId: string; // API model id
  modelReason: string;
  personality: string;
  description: string;
  skills: string[];
  knowledge: KnowledgeTitle[];
}

/** Server-only view: the system prompt body and the knowledge file paths. */
export interface AgentDefinition extends AgentInfo {
  body: string;
  knowledgePaths: string[];
}

// ---------- parsing (pure, unit-tested) ----------

type FrontValue = string | string[];

/** Minimal YAML frontmatter parser for the subset our agent files use: `key: value`,
 *  quoted values, and `key:` followed by `  - item` lists. */
export function parseFrontmatter(text: string): { data: Record<string, FrontValue>; body: string } | null {
  const src = text.replace(/^﻿/, "").replace(/\r\n/g, "\n");
  if (!src.startsWith("---\n")) return null;
  const end = src.indexOf("\n---", 4);
  if (end < 0) return null;
  const head = src.slice(4, end);
  const afterFence = src.indexOf("\n", end + 4);
  const body = afterFence < 0 ? "" : src.slice(afterFence + 1);
  const data: Record<string, FrontValue> = {};
  let listKey: string | null = null;
  for (const raw of head.split("\n")) {
    if (!raw.trim() || raw.trim().startsWith("#")) continue;
    const item = /^\s+-\s+(.*)$/.exec(raw);
    if (item && listKey) {
      (data[listKey] as string[]).push(unquote(item[1].trim()));
      continue;
    }
    const kv = /^([A-Za-z][\w-]*)\s*:\s*(.*)$/.exec(raw);
    if (!kv) continue;
    const [, key, value] = kv;
    if (value === "") {
      data[key] = [];
      listKey = key;
    } else {
      data[key] = unquote(value.replace(/\s+#.*$/, "").trim());
      listKey = null;
    }
  }
  return { data, body: body.trim() };
}

function unquote(v: string): string {
  if (v.length >= 2 && ((v[0] === '"' && v.at(-1) === '"') || (v[0] === "'" && v.at(-1) === "'"))) {
    return v.slice(1, -1).replace(/\\"/g, '"');
  }
  return v;
}

export function resolveModel(model: string | undefined): { alias: ModelAlias; id: string } {
  const m = (model ?? "").trim().toLowerCase();
  if (m in MODEL_IDS) return { alias: m as ModelAlias, id: MODEL_IDS[m as ModelAlias] };
  for (const [alias, id] of Object.entries(MODEL_IDS)) if (m === id) return { alias: alias as ModelAlias, id };
  // inherit, missing, or anything not on our allow-list -> opus (docs/04 §4.2)
  return { alias: "opus", id: MODEL_IDS.opus };
}

const cleanCell = (s: string) =>
  s
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1") // [text](link) -> text
    .replace(/[`*]/g, "")
    .trim();

/** Rows of the table in docs/agent-brains.md, keyed by agent slug. */
export function parseAgentBrains(md: string): Map<string, { name: string; model: string; modelReason: string; personality: string }> {
  const rows = new Map<string, { name: string; model: string; modelReason: string; personality: string }>();
  for (const line of md.split("\n")) {
    if (!line.startsWith("| `")) continue;
    const cells = line.split("|").slice(1, -1).map(cleanCell);
    if (cells.length < 5 || !SLUG_RE.test(cells[0])) continue;
    rows.set(cells[0], { name: cells[1], model: cells[2], modelReason: cells[3], personality: cells[4] });
  }
  return rows;
}

/** Builds the agent definition from one agent file plus its agent-brains row. */
export function buildAgent(
  fileSlug: string,
  text: string,
  brains: ReturnType<typeof parseAgentBrains>,
  knowledge: { path: string; title: string; kind: KnowledgeTitle["kind"] }[] = [],
): AgentDefinition | null {
  const fm = parseFrontmatter(text);
  if (!fm) return null;
  const name = typeof fm.data.name === "string" ? fm.data.name : "";
  const description = typeof fm.data.description === "string" ? fm.data.description : "";
  // Claude Code requires name + description; the slug must equal the file name.
  if (!name || !description || name !== fileSlug || !SLUG_RE.test(name)) return null;
  const row = brains.get(name);
  const model = resolveModel(typeof fm.data.model === "string" ? fm.data.model : undefined);
  const persona = /^\s*([^,.]{1,40}),\s+the\s+([^.]{1,80})\./.exec(description);
  const bodyName = /You are \*\*([^*]{1,40})\*\*/.exec(fm.body);
  const firstParagraph = fm.body.split(/\n\s*\n/)[0]?.replace(/\s+/g, " ").trim() ?? "";
  return {
    slug: name,
    name,
    persona: row?.name || bodyName?.[1] || persona?.[1] || name,
    role: persona?.[2]?.trim() || name.replace(/-/g, " "),
    model: model.alias,
    modelId: model.id,
    modelReason: row?.modelReason ?? "",
    personality: row?.personality || firstParagraph,
    description,
    skills: Array.isArray(fm.data.skills) ? fm.data.skills.filter((s) => SLUG_RE.test(s)) : [],
    knowledge: knowledge.map(({ title, kind }) => ({ title, kind })),
    body: fm.body,
    knowledgePaths: knowledge.map((k) => k.path),
  };
}

// ---------- file access ----------

async function isDir(p: string): Promise<boolean> {
  try {
    return (await stat(p)).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Where the bundled files live. On Netlify, included_files keep their paths relative
 * to the base directory; whether that is process.cwd() or LAMBDA_TASK_ROOT at run
 * time is UNVERIFIED, so we try both (and a few parents) and take the first folder
 * that has .claude/agents. CONSOLE_FILES_ROOT overrides it (tests, local runs).
 */
export async function findRoot(): Promise<string> {
  const candidates = [process.env.CONSOLE_FILES_ROOT, process.env.LAMBDA_TASK_ROOT, process.cwd()]
    .filter((c): c is string => !!c)
    .flatMap((c) => [c, resolve(c, ".."), resolve(c, "../.."), resolve(c, "../../..")]);
  for (const c of candidates) if (await isDir(join(c, ".claude", "agents"))) return c;
  throw new Error("agents: bundled .claude/agents folder not found");
}

/** Title of a knowledge file: its first "# " heading, else its file name. */
export function knowledgeTitle(text: string, fallback: string): string {
  const h = /^#\s+(.+)$/m.exec(text);
  return (h?.[1] ?? fallback).replace(/[`*]/g, "").trim().slice(0, 120);
}

async function knowledgeFiles(root: string, slug: string): Promise<{ path: string; title: string; kind: KnowledgeTitle["kind"] }[]> {
  const files: string[] = [];
  try {
    const docs = (await readdir(join(root, "knowledge", slug, "docs"))).filter((f) => /^[\w.-]+\.md$/.test(f)).sort();
    for (const f of docs) files.push(`knowledge/${slug}/docs/${f}`);
  } catch {
    /* no docs folder */
  }
  try {
    await stat(join(root, "knowledge", slug, "examples", "README.md"));
    files.push(`knowledge/${slug}/examples/README.md`);
  } catch {
    /* no examples README */
  }
  const out: { path: string; title: string; kind: KnowledgeTitle["kind"] }[] = [];
  for (const path of files) {
    const text = await readFile(join(root, path), "utf8");
    const kind = path.includes("/examples/") ? "examples" : "doc";
    out.push({ path, kind, title: knowledgeTitle(text, path.split("/").pop() ?? path) });
  }
  return out;
}

let cache: Promise<{ root: string; agents: Map<string, AgentDefinition> }> | null = null;

async function load(): Promise<{ root: string; agents: Map<string, AgentDefinition> }> {
  const root = await findRoot();
  let brainsMd = "";
  try {
    brainsMd = await readFile(join(root, "docs", "agent-brains.md"), "utf8");
  } catch {
    /* optional: fall back to the agent file */
  }
  const brains = parseAgentBrains(brainsMd);
  const agents = new Map<string, AgentDefinition>();
  const names = (await readdir(join(root, ".claude", "agents"))).filter((f) => f.endsWith(".md")).sort();
  for (const file of names) {
    const slug = file.slice(0, -3);
    if (!SLUG_RE.test(slug)) continue;
    const text = await readFile(join(root, ".claude", "agents", file), "utf8");
    const agent = buildAgent(slug, text, brains, await knowledgeFiles(root, slug));
    if (agent) agents.set(slug, agent);
  }
  return { root, agents };
}

function registry() {
  if (!cache) {
    cache = load();
    cache.catch(() => {
      cache = null; // do not cache a failure
    });
  }
  return cache;
}

/** Test hook: forget the cached registry. */
export function resetAgentCache(): void {
  cache = null;
}

/** Public list (orchestrator first, then by slug), with no system prompt or knowledge text. */
export async function listAgents(): Promise<AgentInfo[]> {
  const { agents } = await registry();
  return [...agents.values()]
    .sort((a, b) => (a.slug === "orchestrator" ? -1 : b.slug === "orchestrator" ? 1 : a.slug.localeCompare(b.slug)))
    .map(({ body: _body, knowledgePaths: _paths, ...info }) => info);
}

/** Looks a slug up in the registry. Never builds a path from user input. */
export async function getAgent(slug: string): Promise<AgentDefinition | null> {
  if (typeof slug !== "string" || !SLUG_RE.test(slug)) return null;
  const { agents } = await registry();
  return agents.get(slug) ?? null;
}

export const KNOWLEDGE_BUDGET_BYTES = 60_000;

/**
 * The agent's knowledge files, in a stable order, cut to `budget` bytes in total.
 * Stable order and content keep the prompt cache prefix identical across requests.
 */
export async function loadKnowledge(
  agent: AgentDefinition,
  budget = KNOWLEDGE_BUDGET_BYTES,
): Promise<{ files: { path: string; text: string }[]; truncated: boolean }> {
  const { root } = await registry();
  const files: { path: string; text: string }[] = [];
  let used = 0;
  let truncated = false;
  for (const rel of agent.knowledgePaths) {
    const text = await readFile(join(root, rel), "utf8");
    const bytes = Buffer.byteLength(text);
    if (used + bytes <= budget) {
      files.push({ path: rel, text });
      used += bytes;
      continue;
    }
    const room = budget - used;
    if (room > 500) {
      const cut = Buffer.from(text).subarray(0, room).toString("utf8").replace(/�$/, "");
      files.push({ path: rel, text: `${cut}\n[... truncated to fit the prompt budget ...]` });
    }
    truncated = true;
    break;
  }
  return { files, truncated };
}
