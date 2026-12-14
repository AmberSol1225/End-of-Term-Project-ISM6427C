// POST /api/agents/:slug/chat (console). Streams one agent turn as server-sent events.
// Timeline: requireRole -> Origin -> agent lookup -> JSON body (<= 32 KB, <= 20 turns)
// -> config + daily budget -> SSE stream of the tool loop (own deadline 50 s, 6 model calls).
// Before the stream starts, failures are JSON {error, code}. After it starts, they are an
// `error` event. The stream always ends with exactly one `done` or one `error` event.
import type { Config, Context } from "@netlify/functions";
import { getAgent, SLUG_RE } from "../lib/agents";
import { CHAT_LIMITS, MAX_CHAT_BYTES, claudeConfigured, runAgentLoop, validateChatBody, type LoopEvent } from "../lib/claude";
import { agentBudgetResponse, consoleGate, dailyTokenBudget, logLine, tokensUsedToday } from "../lib/limits";
import { badRequest, error, methodNotAllowed, readJson } from "../lib/http";

const enc = new TextEncoder();
const frame = (event: string, data: Record<string, unknown>) =>
  enc.encode(`event: ${event}\ndata: ${JSON.stringify({ type: event, ...data })}\n\n`);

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
  const v = validateChatBody(body);
  if (!v.ok) return badRequest(v.message, "bad_messages");

  if (!claudeConfigured()) return error(503, "claude_unconfigured", "Agents aren't set up yet. Tell the project lead.");
  if ((await tokensUsedToday()) >= dailyTokenBudget()) return agentBudgetResponse();

  const cancel = new AbortController();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const send = (event: string, data: Record<string, unknown>) => {
        if (closed) return;
        try {
          controller.enqueue(frame(event, data));
        } catch {
          closed = true; // client went away
        }
      };
      let status = 200;
      let code: string | undefined;
      try {
        const r = await runAgentLoop({
          agent,
          messages: v.messages,
          userId,
          source: { kind: "chat" },
          limits: CHAT_LIMITS,
          startedAt: t0,
          signal: cancel.signal,
          onEvent: (e: LoopEvent) => {
            const { type, ...rest } = e;
            send(type, rest);
          },
        });
        if (r.error && r.outcome !== "deadline" && r.outcome !== "max_turns" && r.outcome !== "max_tokens") {
          code = r.error.code;
          send("error", { code: r.error.code, message: r.error.message, proposalIds: r.proposalIds });
        } else {
          send("done", {
            outcome: r.outcome,
            stopReason: r.stopReason,
            truncated: r.outcome !== "done",
            proposalIds: r.proposalIds,
            usage: r.usage,
          });
        }
      } catch {
        status = 500;
        code = "internal";
        send("error", { code: "internal", message: "Something went wrong. Try again." });
      } finally {
        logLine({ route: "agent-chat", status, code, agent: agent.slug, userId, ms: Date.now() - t0 });
        if (!closed) {
          closed = true;
          try {
            controller.close();
          } catch {
            /* already closed */
          }
        }
      }
    },
    cancel() {
      cancel.abort();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Accel-Buffering": "no",
    },
  });
};

export const config: Config = {
  path: "/api/agents/:slug/chat",
  method: "POST",
  rateLimit: { windowSize: 60, windowLimit: 10, aggregateBy: ["ip", "domain"] },
};
