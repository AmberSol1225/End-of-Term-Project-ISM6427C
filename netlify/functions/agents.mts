// GET /api/agents (console). The agent list, parsed at run time from the bundled
// .claude/agents/*.md, docs/agent-brains.md and knowledge/<slug>/ (no build script).
// Never returns a system prompt or any knowledge file content: titles only.
import type { Config } from "@netlify/functions";
import { listAgents } from "../lib/agents";
import { consoleGate, logLine } from "../lib/limits";
import { error, json, methodNotAllowed, NO_STORE } from "../lib/http";

export default async (req: Request): Promise<Response> => {
  const t0 = Date.now();
  if (req.method !== "GET") return methodNotAllowed(["GET"]);
  const gate = await consoleGate(req);
  if (!gate.ok) return gate.response;
  try {
    const agents = await listAgents();
    logLine({ route: "agents", status: 200, userId: gate.user.id, ms: Date.now() - t0 });
    return json(200, { agents }, { cache: NO_STORE });
  } catch {
    logLine({ route: "agents", status: 500, code: "agents_unavailable", userId: gate.user.id });
    return error(500, "agents_unavailable", "Couldn't load agents. The agent files may be missing from this build.");
  }
};

export const config: Config = {
  path: "/api/agents",
  method: "GET",
  rateLimit: { windowSize: 60, windowLimit: 30, aggregateBy: ["ip", "domain"] },
};
