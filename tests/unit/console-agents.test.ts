import { beforeAll, describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import {
  buildAgent,
  getAgent,
  listAgents,
  loadKnowledge,
  parseAgentBrains,
  parseFrontmatter,
  resetAgentCache,
  resolveModel,
} from "../../netlify/lib/agents.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

beforeAll(() => {
  process.env.CONSOLE_FILES_ROOT = ROOT;
  resetAgentCache();
});

describe("agent registry (netlify/lib/agents.ts), read at run time", () => {
  it("parses frontmatter: quoted values and skill lists", () => {
    const fm = parseFrontmatter('---\nname: x-y\ndescription: "Ana, the Tester. Tests."\nmodel: haiku\nskills:\n  - a-b\n  - c\n---\nYou are **Ana**, calm.\n\nMore.');
    expect(fm?.data).toEqual({ name: "x-y", description: "Ana, the Tester. Tests.", model: "haiku", skills: ["a-b", "c"] });
    expect(fm?.body.startsWith("You are **Ana**")).toBe(true);
    expect(parseFrontmatter("no fence")).toBeNull();
  });

  it("resolves model aliases to API ids and defaults anything else to opus", () => {
    expect(resolveModel("sonnet")).toEqual({ alias: "sonnet", id: "claude-sonnet-5-5" });
    expect(resolveModel("haiku").id).toBe("claude-haiku-5-5");
    expect(resolveModel("claude-sonnet-5-5").alias).toBe("sonnet");
    for (const m of ["inherit", undefined, "fable", "gpt-x", "claude-opus-4-1"]) expect(resolveModel(m).id).toBe("claude-opus-5-5");
  });

  it("rejects an agent file whose name does not match its file name", () => {
    const text = "---\nname: other\ndescription: d\n---\nbody";
    expect(buildAgent("mine", text, new Map())).toBeNull();
  });

  it("reads the agent-brains table", () => {
    const rows = parseAgentBrains(readFileSync(`${ROOT}/docs/agent-brains.md`, "utf8"));
    expect(rows.get("agent-console-engineer")).toMatchObject({ name: "Dax", model: "opus" });
    expect(rows.get("restaurant-data-curator")?.model).toBe("haiku"); // "**haiku**" cleaned
  });

  it("lists every bundled agent, orchestrator first, with persona, role and knowledge titles only", async () => {
    const agents = await listAgents();
    expect(agents.length).toBeGreaterThanOrEqual(14);
    expect(agents[0].slug).toBe("orchestrator");
    const dax = agents.find((a) => a.slug === "agent-console-engineer")!;
    expect(dax).toMatchObject({ name: "agent-console-engineer", persona: "Dax", role: "Agent Console Engineer", model: "opus", modelId: "claude-opus-5-5" });
    expect(dax.skills).toContain("claude-api");
    expect(dax.knowledge.length).toBeGreaterThanOrEqual(5);
    expect(dax.knowledge[0]).toEqual({ title: "Claude Messages API and models", kind: "doc" });
    expect(dax.knowledge.some((k) => k.kind === "examples")).toBe(true);
    const wire = JSON.stringify(agents);
    expect(wire).not.toContain("Before you answer"); // no agent body (system prompt)
    expect(wire).not.toContain("Prefill is gone"); // no knowledge file content
    expect(wire).not.toContain("knowledgePaths");
    expect(agents.find((a) => a.slug === "restaurant-data-curator")?.modelId).toBe("claude-haiku-5-5");
  });

  it("looks agents up by slug only and never builds a path from input", async () => {
    expect(await getAgent("../CLAUDE")).toBeNull();
    expect(await getAgent("Agent-Console-Engineer")).toBeNull();
    expect(await getAgent("nope")).toBeNull();
    expect((await getAgent("meta-agent"))?.body).toContain("You are **Ivo**");
  });

  it("cuts knowledge to the byte budget, in a stable order", async () => {
    const dax = (await getAgent("agent-console-engineer"))!;
    const all = await loadKnowledge(dax);
    expect(all.files.map((f) => f.path)).toEqual(dax.knowledgePaths);
    const small = await loadKnowledge(dax, 3_000);
    expect(small.truncated).toBe(true);
    expect(small.files.reduce((n, f) => n + Buffer.byteLength(f.text), 0)).toBeLessThan(3_200);
  });
});
