// What every spec receives: the running stack plus small helpers (HTTP to the host, SSE parsing,
// token minting, proposing through the fake Claude, seeding the Blobs store, browser contexts).
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { getStore } from "@netlify/blobs";
import { USERS } from "../../fakes/supabase.mjs";

const require = createRequire(import.meta.url);

export function parseSse(text) {
  const events = [];
  for (const block of text.split("\n\n")) {
    if (!block.trim()) continue;
    let event = "message";
    let data = "";
    for (const line of block.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) data += line.slice(5).trim();
    }
    let json = null;
    try {
      json = JSON.parse(data);
    } catch {
      /* keep null */
    }
    events.push({ event, data: json });
  }
  return events;
}

/** A 1x1 transparent PNG, served for every meal photo so tests never reach themealdb.com. */
export const PNG_1X1 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

export function makeCtx({ root, host, supabase, claude, github, mealdb, secrets, logs }) {
  const ctx = {
    root,
    url: host.url,
    host,
    supabase,
    claude,
    github,
    mealdb,
    secrets,
    logs,
    USERS,
    browser: null,

    /** Fetch from the host. POST/PUT/DELETE default to JSON and a same-origin Origin, like the real pages. */
    async api(path, { method = "GET", token = null, body, headers = {}, origin = "same", raw = null } = {}) {
      const h = { ...headers };
      if (token) h.authorization = `Bearer ${token}`;
      if (method !== "GET" && method !== "HEAD") {
        if (!("content-type" in h)) h["content-type"] = "application/json";
        if (origin === "same") h.origin = host.url;
        else if (origin) h.origin = origin;
      }
      const res = await fetch(host.url + path, {
        method,
        headers: h,
        body: raw ?? (body === undefined ? (method === "GET" ? undefined : "{}") : JSON.stringify(body)),
        redirect: "manual",
      });
      const text = await res.text();
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {
        /* not json */
      }
      return { status: res.status, headers: res.headers, text, json };
    },

    /** Access token for a fixture user. aal defaults: super_admin aal2 for superAal2, aal1 for the rest. */
    token(key = "superAal2", opts = {}) {
      const aal = opts.aal ?? (key === "superAal2" ? "aal2" : "aal1");
      return supabase.mint({ user: USERS[key], aal, ...opts });
    },

    /** POST a chat turn and parse the SSE stream. */
    async chat(slug, text, { token, messages } = {}) {
      const t = token ?? (await ctx.token("superAal2"));
      const r = await ctx.api(`/api/agents/${slug}/chat`, { method: "POST", token: t, body: { messages: messages ?? [{ role: "user", content: text }] } });
      return { ...r, events: r.status === 200 ? parseSse(r.text) : [] };
    },

    /**
     * Ask the fake agent to propose `changes` ([{path, content}]). Returns the SSE events, the proposal id
     * (null when the rules rejected it) and the text the model got back from the propose_changes tool.
     */
    async propose(changes, { title = "E2E change", summary = "Created by the end-to-end suite.", token, slug = "frontend-engineer" } = {}) {
      const name = `p${randomUUID()}`;
      claude.presets.set(name, { title, summary, changes });
      const before = claude.requests.length;
      const r = await ctx.chat(slug, `Please change things. [[propose:@${name}]]`, { token });
      const proposalEvent = r.events.find((e) => e.event === "proposal");
      const toolEvents = r.events.filter((e) => e.event === "tool" && e.data?.name === "propose_changes");
      // the follow-up request carries the tool_result the function produced
      let toolResult = null;
      for (const req of claude.requests.slice(before)) {
        const last = req.body?.messages?.[req.body.messages.length - 1];
        if (Array.isArray(last?.content)) toolResult = last.content.find((b) => b.type === "tool_result")?.content ?? toolResult;
      }
      return { ...r, proposalId: proposalEvent?.data?.id ?? null, toolEvents, toolResult };
    },

    async approve(id, token) {
      return ctx.api(`/api/proposals/${id}/approve`, { method: "POST", token: token ?? (await ctx.token("superAal2")), body: {} });
    },
    async proposal(id, token) {
      return ctx.api(`/api/proposals/${id}`, { token: token ?? (await ctx.token("superAal2")) });
    },
    async proposalList(token) {
      return ctx.api(`/api/proposals`, { token: token ?? (await ctx.token("superAal2")) });
    },

    /** Write a proposal straight into the proposals store, bypassing propose (for approve-time guardrail tests). */
    async seedProposal({ files, title = "Seeded", summary = "Seeded by the e2e suite.", status = "pending" }) {
      const id = randomUUID();
      const now = new Date().toISOString();
      const head = github.head();
      const proposal = {
        id,
        status,
        agent: "frontend-engineer",
        agentName: "Ines",
        model: "claude-sonnet-5-5",
        title,
        summary,
        files,
        baseCommitSha: head,
        source: { kind: "chat" },
        createdBy: USERS.superAal2.id,
        createdAt: now,
        updatedAt: now,
      };
      await getStore({ name: "proposals", consistency: "strong" }).setJSON(id, proposal, { onlyIfNew: true });
      return id;
    },

    /** Playwright, loaded lazily so API-only runs do not need a browser. */
    async launch() {
      if (!ctx.browser) {
        const { chromium } = require("playwright");
        ctx.browser = await chromium.launch({ args: ["--no-sandbox"] });
      }
      return ctx.browser;
    },

    /**
     * A fresh browser context aimed at the host. Meal photos from themealdb.com get a 1x1 PNG, every other
     * third-party request is aborted and recorded in `external` (tests assert it stays empty).
     */
    async newPage({ session = null, ...opts } = {}) {
      const browser = await ctx.launch();
      const context = await browser.newContext({ baseURL: host.url, ...opts });
      const external = [];
      await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => {
        const u = route.request().url();
        if (/^https:\/\/www\.themealdb\.com\/images\//.test(u)) return route.fulfill({ status: 200, contentType: "image/png", body: PNG_1X1 });
        external.push(u);
        return route.abort();
      });
      if (session) {
        // supabase-js (public/js/auth.js) keeps its session in sessionStorage under "sb-console".
        await context.addInitScript(
          ([key, value]) => {
            if (!window.sessionStorage.getItem(key)) window.sessionStorage.setItem(key, value);
          },
          ["sb-console", JSON.stringify(session)],
        );
      }
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      return { context, page, external, errors, close: () => context.close() };
    },

    /** A supabase-js style session object for a fixture user. */
    async sessionFor(key, aal = "aal2") {
      return supabase.session(USERS[key], aal);
    },
  };
  return ctx;
}
