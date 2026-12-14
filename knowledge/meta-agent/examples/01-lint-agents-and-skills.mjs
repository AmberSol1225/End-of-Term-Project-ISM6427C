// Lints .claude/agents/*.md and .claude/skills/*/SKILL.md against the Claude Code docs
// (knowledge/meta-agent/docs/01) and this team's house rules, and checks that every agent
// has its knowledge folder and a "## Before you answer" section.
// Run from anywhere: node 01-lint-agents-and-skills.mjs [repo-root]
// Exit 1 on errors; warnings don't fail the run.
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";

// Minimal YAML subset used by our files: `key: value`, `key: "json string"`, and
// `key:` followed by `  - item` lines. Anything else is reported, never guessed.
export function parseFrontmatter(text) {
  if (!text.startsWith("---\n")) return { error: "file must start with --- frontmatter" };
  const end = text.indexOf("\n---\n", 4);
  if (end < 0) return { error: "frontmatter has no closing ---" };
  const lines = text.slice(4, end).split("\n");
  const data = {};
  let listKey = null;
  for (const [i, line] of lines.entries()) {
    if (!line.trim()) continue;
    const item = /^\s+-\s+(.+)$/.exec(line);
    if (item && listKey) { data[listKey].push(item[1].trim()); continue; }
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (!kv) return { error: `frontmatter line ${i + 2} is not a supported YAML form: ${JSON.stringify(line)}` };
    const [, key, raw] = kv;
    if (key in data) return { error: `duplicate key "${key}"` };
    if (raw === "") { data[key] = []; listKey = key; continue; }
    listKey = null;
    if (raw.startsWith('"')) {
      try { data[key] = JSON.parse(raw); } catch { return { error: `"${key}" has a badly quoted string` }; }
    } else if (/^(true|false)$/.test(raw)) data[key] = raw === "true";
    else {
      if (/: /.test(raw)) return { error: `"${key}" contains ": " unquoted; YAML would misread it, so quote the value` };
      data[key] = raw;
    }
  }
  return { data, body: text.slice(end + 5) };
}

const MODELS = new Set(["sonnet", "opus", "haiku", "fable", "inherit"]);
const EFFORTS = new Set(["low", "medium", "high", "xhigh", "max"]);
const AGENT_FIELDS = new Set(["name", "description", "tools", "disallowedTools", "model", "permissionMode", "mcpServers", "hooks", "maxTurns", "autoCompactWindow", "skills", "initialPrompt", "memory", "effort", "background", "omitClaudeMd", "isolation", "color"]);
const SKILL_FIELDS = new Set(["name", "description", "when_to_use", "argument-hint", "disable-model-invocation", "user-invocable", "allowed-tools", "model", "effort", "context", "agent", "hooks", "paths", "shell", "metadata"]);
const SECRET_RE = /(sk-ant-[A-Za-z0-9_-]{10,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/;
const splitTools = (v) => (Array.isArray(v) ? v : String(v ?? "").match(/[A-Za-z]+(\([^)]*\))?/g) || []);

export function lintRepo(root) {
  const errors = [], warnings = [];
  const E = (f, m) => errors.push(`${f}: ${m}`), W = (f, m) => warnings.push(`${f}: ${m}`);
  const agentsDir = join(root, ".claude/agents"), skillsDir = join(root, ".claude/skills");
  const skillNames = new Set(readdirSync(skillsDir).filter((d) => statSync(join(skillsDir, d)).isDirectory()));
  const agentFiles = readdirSync(agentsDir).filter((f) => f.endsWith(".md"));
  const agentNames = new Set(agentFiles.map((f) => f.slice(0, -3)));
  const usedSkills = new Set();
  let descChars = 0;

  for (const f of agentFiles) {
    const p = `.claude/agents/${f}`, text = readFileSync(join(agentsDir, f), "utf8");
    const { data, body, error } = parseFrontmatter(text);
    if (error) { E(p, error); continue; }
    for (const k of Object.keys(data)) if (!AGENT_FIELDS.has(k)) W(p, `unknown frontmatter field "${k}"`);
    if (!data.name) E(p, "missing name");
    else {
      if (data.name.length > 256 || data.name.includes(":")) E(p, "name must be ≤ 256 chars with no ':'");
      if (`${data.name}.md` !== f) E(p, `name "${data.name}" should match the file name`);
    }
    if (!data.description) E(p, "missing description"); else descChars += data.description.length;
    if (data.model && !MODELS.has(data.model) && !/^claude-[a-z0-9-]+$/.test(data.model)) E(p, `model "${data.model}" is not sonnet/opus/haiku/fable/inherit or a full ID`);
    if (data.effort && !EFFORTS.has(data.effort)) E(p, `effort "${data.effort}" is not low/medium/high/xhigh/max`);
    const skills = data.skills ?? [];
    if (!Array.isArray(skills)) E(p, "skills must be a YAML list");
    else {
      if (skills.length > 32) E(p, `${skills.length} skills; only the first 32 are preloaded`);
      if (new Set(skills).size !== skills.length) W(p, "skills list has duplicates");
      for (const s of skills) { usedSkills.add(s); if (!skillNames.has(s)) E(p, `skill "${s}" not found in .claude/skills/`); }
    }
    const tools = splitTools(data.tools), denied = splitTools(data.disallowedTools);
    if (data.name === "orchestrator") {
      const agentTool = tools.find((t) => t.startsWith("Agent"));
      if (!agentTool) E(p, "the orchestrator needs the Agent tool");
      const allowed = /\(([^)]*)\)/.exec(agentTool || "")?.[1]?.split(",").map((s) => s.trim()).filter(Boolean) || [];
      for (const a of allowed) if (!agentNames.has(a)) E(p, `Agent(...) lists unknown agent "${a}"`);
      for (const a of agentNames) if (a !== "orchestrator" && !allowed.includes(a)) W(p, `Agent(...) does not list "${a}", so it can't be delegated to under claude --agent`);
    } else if (!denied.includes("Agent") || tools.some((t) => t.startsWith("Agent"))) E(p, "experts must have disallowedTools: Agent and no Agent in tools (hand-offs go through the orchestrator)");
    if (SECRET_RE.test(text)) E(p, "looks like it contains a secret");
    if (/claude-(opus|sonnet|haiku|fable)-\d/.test(body)) W(p, "body names a dated model ID; prefer the model field");
    // Knowledge folder and the "Before you answer" section.
    const kn = join(root, "knowledge", data.name || f.slice(0, -3));
    for (const sub of ["docs", "examples"]) {
      const d = join(kn, sub);
      if (!existsSync(d) || readdirSync(d).length === 0) E(p, `knowledge/${data.name}/${sub}/ is missing or empty`);
    }
    if (existsSync(join(kn, "docs"))) for (const doc of readdirSync(join(kn, "docs")).filter((x) => x.endsWith(".md")))
      if (!/https:\/\//.test(readFileSync(join(kn, "docs", doc), "utf8").split("\n").slice(0, 12).join("\n")))
        E(`knowledge/${data.name}/docs/${doc}`, "needs a source link (https://…) near the top");
    const bya = /^## Before you answer\n([\s\S]*?)(?=^## |$(?![\s\S]))/m.exec(body);
    if (!bya) E(p, 'missing "## Before you answer" section');
    else if (!bya[1].includes(`knowledge/${data.name}/`) || !/prefer/i.test(bya[1])) E(p, `"Before you answer" must point at knowledge/${data.name}/ and say to prefer it over memory`);
  }

  // docs/agent-brains.md must list every agent with the same name and model as its file,
  // and each agent body must open with "You are **Name**".
  const brainsFile = join(root, "docs/agent-brains.md");
  if (!existsSync(brainsFile)) E("docs/agent-brains.md", "missing");
  else {
    const rows = new Map();
    for (const m of readFileSync(brainsFile, "utf8").matchAll(/^\| `([a-z0-9-]+)` \| ([^|]+?) \| \**([a-z]+)\** \|(?:[^|]*\|){2} \[?`?(knowledge\/[a-z0-9-]+\/)`?/gm))
      rows.set(m[1], { name: m[2].trim(), model: m[3], folder: m[4] });
    for (const f of agentFiles) {
      const slug = f.slice(0, -3), p = `.claude/agents/${f}`;
      const { data, body } = parseFrontmatter(readFileSync(join(agentsDir, f), "utf8"));
      const persona = /^You are \*\*([^*]+)\*\*/m.exec(body || "");
      if (!persona) { E(p, 'body must open with "You are **<first name>**, …"'); continue; }
      const row = rows.get(slug);
      if (!row) { E("docs/agent-brains.md", `no row for ${slug}`); continue; }
      if (row.name !== persona[1]) E("docs/agent-brains.md", `${slug}: name "${row.name}" but the agent file says "${persona[1]}"`);
      if (row.model !== (data?.model || "inherit")) E("docs/agent-brains.md", `${slug}: model "${row.model}" but the agent file says "${data?.model}"`);
      if (row.folder !== `knowledge/${slug}/`) E("docs/agent-brains.md", `${slug}: knowledge folder should be knowledge/${slug}/`);
    }
    for (const slug of rows.keys()) if (!agentNames.has(slug)) E("docs/agent-brains.md", `row for unknown agent ${slug}`);
  }

  for (const s of skillNames) {
    const p = `.claude/skills/${s}/SKILL.md`, file = join(skillsDir, s, "SKILL.md");
    if (!existsSync(file)) { E(p, "missing SKILL.md"); continue; }
    const text = readFileSync(file, "utf8");
    const { data, error } = parseFrontmatter(text);
    if (error) { E(p, error); continue; }
    for (const k of Object.keys(data)) if (!SKILL_FIELDS.has(k)) W(p, `unknown frontmatter field "${k}"`);
    if (data.name && data.name !== s) E(p, `name "${data.name}" should equal the folder name`);
    const desc = (data.description || "") + (data.when_to_use || "");
    if (!data.description) E(p, "missing description (Claude uses it to decide when to load the skill)");
    if (desc.length > 1536) E(p, `description + when_to_use is ${desc.length} chars; the listing truncates at 1,536`);
    if (data["disable-model-invocation"] === true && usedSkills.has(s)) E(p, "disable-model-invocation blocks preloading, but an agent lists this skill");
    const lines = text.split("\n").length;
    if (lines >= 500) E(p, `${lines} lines; keep SKILL.md under 500`);
    if (SECRET_RE.test(text)) E(p, "looks like it contains a secret");
    if (!usedSkills.has(s)) W(p, "no agent preloads this skill");
  }
  return { errors, warnings, stats: { agents: agentNames.size, skills: skillNames.size, agentDescChars: descChars } };
}

// Self-test of the parser on the forms our files use, and on forms it must refuse.
{
  const ok = parseFrontmatter('---\nname: qa-engineer\ndescription: "Owns quality: tests."\ndisallowedTools: Agent\nskills:\n  - a\n  - b\n---\nBody');
  assert.deepEqual(ok.data, { name: "qa-engineer", description: "Owns quality: tests.", disallowedTools: "Agent", skills: ["a", "b"] });
  assert.match(parseFrontmatter("---\ndescription: Owns quality: tests.\n---\n").error, /quote the value/);
  assert.match(parseFrontmatter("name: x\n").error, /must start with ---/);
  assert.match(parseFrontmatter("---\nname: a\nname: b\n---\n").error, /duplicate key/);
  console.log("parser self-test: our YAML forms parse; unquoted ': ', missing ---, duplicate keys are refused");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const root = process.argv[2] || new URL("../../../", import.meta.url).pathname;
  const { errors, warnings, stats } = lintRepo(root);
  for (const w of warnings) console.log(`warn  ${w}`);
  for (const e of errors) console.log(`ERROR ${e}`);
  console.log(`${stats.agents} agents, ${stats.skills} skills, agent descriptions ${stats.agentDescChars} chars total`);
  if (errors.length) { console.log(`${errors.length} error(s)`); process.exit(1); }
  console.log("OK 01-lint-agents-and-skills");
}
