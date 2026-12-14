// public/js/console/chat.js — chat with one agent (Wren §11.2).
//  Ask    -> POST /api/agents/:slug/chat, streamed as SSE events (text, tool, proposal, done, error).
//  Change -> POST /api/agents/:slug/jobs, then poll GET /api/jobs/:id (2 s, backing off to 5 s).
// Agent text is untrusted: paragraphs via textContent only. Streamed text is NOT announced token by token;
// the live region gets whole sentences (at most one announcement every 2.5 s) and a final line when done.

import { ApiError, api, streamChat } from "./api.js";
import { announce, clear, focusHeading, h, plural, setParagraphs, setTitle, timeEl, MINUS } from "./dom.js";
import { button, handleGate, inlineError } from "./errors.js";
import { buildWire, lastBoundary } from "./pure.js";
import { displayName, loadAgents } from "./agents.js";
import { isProposalId } from "./state.js";

const chats = new Map(); // slug -> chat (kept in memory while the tab is open, so "Back to chat" finds the conversation)

const TERMINAL = new Set(["done", "paused", "error", "failed", "cancelled", "canceled"]);
const JOB_WORDS = { queued: "Waiting to start", running: "Working", paused: "Paused at the time limit", done: "Finished", error: "Stopped with a problem" };
const SERVER_TEXT_OK = new Set(["claude_unconfigured", "jobs_unconfigured", "bad_messages", "job_trigger_failed", "job_not_created", "not_paused", "already_resumed", "agent_not_found", "job_not_found"]);
const EXAMPLES = ["What could you improve on the home page?", "Add a dish to Example Café", "Explain how Today's pick works"];
const CONTINUE_TEXT = "Please continue from where you stopped.";

export async function chatView(ctx, slug) {
  const view = ctx.view;
  setTitle("Chat");
  clear(view).append(h("section", { class: "stack" }, h("h1", { class: "title-1", tabindex: "-1", text: "Chat" }), h("p", { class: "caption", role: "status", text: "Opening chat" }), h("div", { class: "skeleton console-skel-card", "aria-hidden": "true" })));
  view.setAttribute("aria-busy", "true");
  focusHeading(view);
  let agents;
  try {
    agents = await loadAgents();
  } catch (e) {
    if (!ctx.alive()) return;
    if (handleGate(e, view, () => chatView(ctx, slug))) return;
    clear(view).append(h("section", { class: "stack" }, h("h1", { class: "title-1", tabindex: "-1", text: "Chat" }), inlineError("Couldn't open the chat", "Check your connection and try again.", [button("Try again", () => chatView(ctx, slug), "btn btn-primary")])));
    view.setAttribute("aria-busy", "false");
    focusHeading(view);
    return;
  }
  if (!ctx.alive()) return;
  const agent = agents.find((a) => a.slug === slug);
  view.setAttribute("aria-busy", "false");
  if (!agent) {
    clear(view).append(h("section", { class: "stack" },
      h("h1", { class: "title-1", tabindex: "-1", text: "We can't find that agent" }),
      h("p", { text: "It may have been renamed or removed." }),
      h("a", { class: "btn btn-primary", href: "/console", "data-route": true, text: "Back to agents" })));
    setTitle("Agent not found");
    focusHeading(view);
    return;
  }
  let chat = chats.get(slug);
  if (!chat) {
    chat = createChat(agent);
    chats.set(slug, chat);
  }
  clear(view).append(chat.root);
  setTitle(`Chat with ${displayName(agent)}`);
  focusHeading(chat.root);
  chat.enter(ctx);
  ctx.onLeave(() => chat.leave());
}

function createChat(agent) {
  const name = displayName(agent);
  const slug = agent.slug;
  const turns = []; // [{role, content}] what the server will see (via buildWire)
  const st = { busy: false, controller: null, job: null, budgetUsed: false, lastUser: "", ctx: null };

  // ---- DOM ----------------------------------------------------------------------------------
  const log = h("div", { class: "chat-log console-log", role: "log", "aria-live": "off", "aria-label": `Conversation with ${name}` });
  const typing = h("p", { class: "caption console-typing", role: "status" });
  const reason = h("p", { class: "caption console-reason", id: "composer-reason" });
  const box = h("textarea", { id: "composer-text", rows: "2", autocomplete: "off", placeholder: `Ask ${name} a question`, "aria-describedby": "composer-reason composer-hint mode-hint" });
  const sendBtn = h("button", { type: "submit", class: "btn btn-primary", text: "Send" });
  const stopBtn = h("button", { type: "button", class: "btn btn-secondary", hidden: true, text: "Stop", on: { click: () => stop() } });
  const hint = h("p", { class: "caption", id: "composer-hint" });
  const modeAsk = h("input", { type: "radio", name: "mode", id: "mode-ask", value: "ask", checked: true });
  const modeChange = h("input", { type: "radio", name: "mode", id: "mode-change", value: "change" });
  const modeHint = h("p", { class: "field-hint", id: "mode-hint", text: "Ask: quick answers. Change: the agent drafts an edit you review. Nothing is published until you approve." });

  const form = h("form", { class: "console-composer glass", novalidate: true, "aria-label": `Message to ${name}`,
    on: { submit: (ev) => { ev.preventDefault(); send(); } } },
    h("fieldset", { class: "console-modes" },
      h("legend", { class: "caption", text: "What do you want to do?" }),
      h("div", { class: "cluster" },
        h("label", { class: "console-radio", for: "mode-ask" }, modeAsk, h("span", { text: "Ask" })),
        h("label", { class: "console-radio", for: "mode-change" }, modeChange, h("span", { text: "Change" })))),
    h("div", { class: "field" },
      h("label", { class: "field-label", for: "composer-text", text: `Message to ${name}` }),
      box),
    h("div", { class: "cluster" }, sendBtn, stopBtn),
    reason);
  const notes = h("div", { class: "console-chat-notes stack-sm" },
    modeHint,
    hint,
    h("p", { class: "caption", text: "AI replies can be wrong. Check anything important." }));

  const empty = h("div", { class: "console-empty" },
    h("p", { class: "title-3", text: `Ask ${name} for a change, or a question.` }),
    h("div", { class: "cluster" }, EXAMPLES.map((t) => h("button", { type: "button", class: "chip", on: { click: () => { box.value = t; box.focus(); } }, text: t }))));
  log.append(empty);

  const about = h("details", { class: "console-about" },
    h("summary", { text: "About this agent" }),
    h("div", { class: "stack-sm" },
      agent.role ? h("p", { text: String(agent.role) }) : null,
      h("p", { class: "caption", text: `Model: ${agent.modelId || agent.model || "unknown"}${agent.modelReason ? `. ${agent.modelReason}` : ""}` }),
      agent.personality ? h("p", { text: String(agent.personality) }) : null,
      agent.description ? h("p", { class: "caption", text: String(agent.description) }) : null));

  const root = h("section", { class: "stack console-chat", "data-agent": slug },
    h("div", { class: "cluster cluster-between" },
      h("a", { class: "link link-block", href: "/console", "data-route": true, text: "‹ Agents" })),
    h("h1", { class: "title-1", tabindex: "-1", text: `Chat with ${name}` }),
    about,
    h("div", { class: "chat" }, log, typing),
    notes,
    form);

  // ---- helpers ------------------------------------------------------------------------------
  const nearBottom = () => window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 240;
  function put(node) {
    const stick = nearBottom();
    if (empty.isConnected) empty.remove();
    log.append(node);
    if (stick) node.scrollIntoView({ block: "nearest" });
    return node;
  }
  const mode = () => (modeChange.checked ? "change" : "ask");
  function refreshComposer() {
    const offline = navigator.onLine === false;
    box.placeholder = mode() === "change" ? "Describe the change you want" : `Ask ${name} a question`;
    sendBtn.textContent = mode() === "change" ? "Request change" : "Send";
    const blocked = offline || st.budgetUsed;
    sendBtn.disabled = st.busy || blocked;
    if (blocked) sendBtn.setAttribute("aria-disabled", "true");
    else sendBtn.removeAttribute("aria-disabled");
    modeAsk.disabled = modeChange.disabled = st.busy;
    stopBtn.hidden = !st.busy;
    box.disabled = offline || st.budgetUsed;
    reason.textContent = offline ? "You're offline. Agents need a connection." : st.budgetUsed ? "The daily limit for agent replies is used up. Try again tomorrow." : "";
    const phone = !window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    hint.textContent = phone ? "Press Send to send." : "Enter sends. Shift+Enter makes a new line.";
  }
  const setBusy = (b) => { st.busy = b; refreshComposer(); };

  modeAsk.addEventListener("change", refreshComposer);
  modeChange.addEventListener("change", refreshComposer);
  box.addEventListener("keydown", (ev) => {
    const desktop = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    if (ev.key === "Enter" && !ev.shiftKey && !ev.isComposing && desktop) {
      ev.preventDefault();
      send();
    }
  });
  const onNet = () => refreshComposer();

  function authorLine(who, iso = new Date().toISOString()) {
    return h("span", { class: "msg-author" }, who, " · ", timeEl(iso));
  }
  function addUser(text) {
    const body = h("div", { class: "console-body" });
    setParagraphs(body, text);
    return put(h("div", { class: "msg-user", "data-role": "user" }, authorLine("You"), body));
  }
  function addAgent() {
    const body = h("div", { class: "console-body" });
    const el = h("div", { class: "msg-agent", "data-role": "agent" }, authorLine(name), body);
    put(el);
    return { el, body };
  }
  function addNote(text, cls = "console-note") {
    return put(h("p", { class: cls, text }));
  }
  function addError(title, message, actions = []) {
    return put(inlineError(title, message, actions));
  }

  // ---- tool lines and proposal cards ---------------------------------------------------------
  const openTools = new Map();
  function toolLine(evt) {
    const tool = String(evt.name || "tool");
    const detail = evt.detail ? ` · ${String(evt.detail)}` : "";
    if (evt.status === "start") {
      const el = put(h("div", { class: "msg-tool", "data-role": "tool", text: `${tool} · working…` }));
      openTools.set(tool, el);
      return;
    }
    const el = openTools.get(tool) || put(h("div", { class: "msg-tool", "data-role": "tool" }));
    openTools.delete(tool);
    el.textContent = `${tool} · ${evt.status === "error" ? "failed" : "done"}${detail}`;
  }
  function proposalCard(id, title, files, totals) {
    if (!isProposalId(id)) return;
    const n = Array.isArray(files) ? files.length : typeof files === "number" ? files : totals ? totals.files : 0;
    const meta = totals
      ? `${plural(n, "file", "files")} · +${totals.added} ${MINUS}${totals.removed}`
      : n ? plural(n, "file", "files") : "";
    put(h("article", { class: "card console-proposal-card", "data-proposal": id },
      h("div", { class: "card-body" },
        h("p", { class: "eyebrow", text: "Proposed change · Pending" }),
        h("p", { class: "card-title", text: String(title || "Proposed change") }),
        meta ? h("p", { class: "card-meta", text: meta }) : null,
        h("div", {}, h("a", { class: "btn btn-secondary", href: `/console/proposals/${encodeURIComponent(id)}`, "data-route": true }, "Review changes", h("span", { class: "visually-hidden", text: `: ${title || "proposed change"}` }))))));
  }

  // ---- sending ------------------------------------------------------------------------------
  async function send() {
    const text = box.value.trim();
    if (!text || st.busy || sendBtn.disabled) return;
    st.lastUser = text;
    box.value = "";
    addUser(text);
    turns.push({ role: "user", content: text });
    if (mode() === "change") await runChange();
    else await runAsk();
  }

  function failSend(err, { restore = true } = {}) {
    // drop the unanswered user turn from what the server will see, keep the text for another try
    if (restore) {
      if (turns.length && turns[turns.length - 1].role === "user") turns.pop();
      if (!box.value) box.value = st.lastUser;
    }
    const view = st.ctx && st.ctx.view;
    if (err && err.name === "ApiError" && !["rate_limited", "offline", "agent_budget_used"].includes(err.code) && view && err.status !== 0) {
      if (err.status === 401 || err.status === 403 || (err.status === 503 && err.code === "auth_unavailable")) {
        if (handleGate(err, view, () => st.ctx && st.ctx.navigate(location.pathname, { replace: true }))) return;
      }
    }
    const code = err && err.code;
    const retry = button("Try again", () => { send(); }, "btn btn-primary");
    if (code === "agent_budget_used") {
      st.budgetUsed = true;
      refreshComposer();
      addError("The daily limit for agent replies is used up", "Try again tomorrow.");
    } else if (code === "rate_limited") {
      addError("Too many requests", "Wait a minute and try again. Your message was kept.", [retry]);
    } else if (err && err.status === 0 && (err.code === "offline" || navigator.onLine === false)) {
      addError("You're offline", "Agents need a connection. Your message was kept.", [retry]);
    } else if (code === "too_many_jobs") {
      // Wren §14.1 h / §14.2: no Try again button, because it would fail again at once. "Two" mirrors the server cap
      // (netlify/functions/agent-jobs.mts); change both together.
      addError("Two jobs are already running", "Wait for one to finish, then send your request again.");
    } else if (SERVER_TEXT_OK.has(code) && err.serverMessage) {
      addError(`${name} couldn't answer`, err.serverMessage, [retry]);
    } else {
      addError(`${name} couldn't answer`, "Your message was kept. Try sending it again.", [retry]);
    }
  }

  function makeAnnouncer() {
    let sent = 0;
    let last = 0;
    let any = false;
    return {
      feed(full) {
        const now = Date.now();
        if (now - last < 2500) return;
        const rest = full.slice(sent);
        const end = lastBoundary(rest);
        if (end > 0) {
          const chunk = rest.slice(0, end).trim();
          if (chunk) {
            announce(chunk);
            any = true;
            last = now;
          }
          sent += end;
        }
      },
      finish(full) {
        const rest = full.slice(sent).trim();
        if (!any) announce(`${name} replied. ${full.trim().slice(0, 200)}`);
        else if (rest) announce(rest.slice(0, 200));
        else announce(`${name} finished replying.`);
      },
    };
  }

  async function runAsk() {
    setBusy(true);
    const controller = new AbortController();
    st.controller = controller;
    const bubble = addAgent();
    typing.textContent = `${name} is writing…`;
    const ann = makeAnnouncer();
    let reply = "";
    let done = null;
    let streamErr = null;
    let aborted = false;
    let terminal = false;
    try {
      terminal = await streamChat(slug, buildWire(turns), controller.signal, (evt) => {
        if (evt.type === "text" && typeof evt.text === "string") {
          reply += evt.text;
          setParagraphs(bubble.body, reply);
          ann.feed(reply);
        } else if (evt.type === "tool") toolLine(evt);
        else if (evt.type === "proposal") proposalCard(evt.id, evt.title, evt.files);
        else if (evt.type === "done") done = evt;
        else if (evt.type === "error") streamErr = evt;
      });
    } catch (e) {
      if (e && e.name === "AbortError") aborted = true;
      else streamErr = e;
    }
    typing.textContent = "";
    st.controller = null;
    setBusy(false);

    if (!reply) bubble.el.remove();
    if (reply) turns.push({ role: "assistant", content: reply });

    if (aborted) {
      if (reply) bubble.body.append(h("p", { class: "console-note", text: "(stopped)" }));
      else {
        if (turns.length && turns[turns.length - 1].role === "user") turns.pop();
        box.value = st.lastUser;
        addNote("(stopped)");
      }
      if (root.isConnected) announce(`${name} stopped.`);
      return;
    }
    if (streamErr || (!done && !terminal)) {
      if (reply) {
        bubble.body.append(h("p", { class: "console-note", text: "This reply stopped early." }));
        if (!bubble.el.isConnected) put(bubble.el);
        announce(`${name}'s reply stopped early.`);
      } else if (streamErr && streamErr.type === "error") {
        failSend(new ApiError(200, String(streamErr.code || "failed"), streamErr.message));
      } else {
        failSend(streamErr instanceof ApiError ? streamErr : new ApiError(0, navigator.onLine === false ? "offline" : "unavailable", ""));
      }
      return;
    }
    if (reply) ann.finish(reply);
    else announce(`${name} finished.`);
    if (done) afterDone(done, reply, bubble);
  }

  function afterDone(done, reply, bubble) {
    const outcome = done.outcome;
    if (outcome === "deadline" || outcome === "max_turns") {
      bubble.body.append(h("p", { class: "console-note", text: "This reply stopped early (time limit)." }));
      bubble.body.append(h("div", { class: "cluster" }, button("Continue as a background job", () => continueAsJob(), "btn btn-secondary")));
    } else if (outcome === "max_tokens") {
      bubble.body.append(h("p", { class: "console-note", text: "This reply was cut off because it got too long." }));
    } else if (outcome === "refused") {
      bubble.body.append(h("p", { class: "console-note", text: `${name} didn't answer that one.` }));
    }
    if (!reply && outcome === "done") {
      if (!(done.proposalIds && done.proposalIds.length)) bubble.body.append(h("p", { class: "console-note", text: `${name} had nothing to add.` }));
    }
    if (!bubble.el.isConnected && bubble.body.children.length) put(bubble.el);
  }

  function stop() {
    if (st.controller) st.controller.abort();
  }

  // ---- background jobs ----------------------------------------------------------------------
  async function runChange() {
    setBusy(true);
    await startJob(buildWire(turns), { restoreOnFail: true });
  }

  async function continueAsJob() {
    if (st.busy) return;
    addUser(CONTINUE_TEXT);
    turns.push({ role: "user", content: CONTINUE_TEXT });
    st.lastUser = CONTINUE_TEXT;
    setBusy(true);
    await startJob(buildWire(turns), { restoreOnFail: true });
  }

  async function startJob(messages, { restoreOnFail }) {
    let res;
    try {
      res = await api(`/api/agents/${slug}/jobs`, { method: "POST", json: { messages } });
    } catch (e) {
      setBusy(false);
      failSend(e, { restore: restoreOnFail });
      return;
    }
    if (!res || typeof res.jobId !== "string") {
      setBusy(false);
      failSend(new ApiError(500, "job_not_created", ""), { restore: restoreOnFail });
      return;
    }
    beginJob(res.jobId, messages);
  }

  function beginJob(jobId, messages) {
    const status = h("p", { class: "console-job-status", role: "status", text: "Waiting to start" });
    const steps = h("ol", { class: "console-steps" });
    const actions = h("div", { class: "cluster console-actions-row" });
    const card = put(h("article", { class: "card console-job", "data-job": jobId },
      h("div", { class: "card-body stack-sm" },
        h("p", { class: "eyebrow", text: "Background job" }),
        status,
        h("details", {}, h("summary", { text: "Show steps" }), steps),
        actions)));
    const job = { id: jobId, messages, status, steps, actions, card, n: 0, shown: 0, fails: 0, timer: null, lastText: 0, done: false, stopped: false };
    st.job = job;
    const stopWatching = button("Stop waiting", () => {
      job.stopped = true;
      window.clearTimeout(job.timer);
      st.job = null;
      status.textContent = "Stopped waiting. The job may still finish; look in Proposals later.";
      clear(actions);
      setBusy(false);
    }, "btn btn-ghost btn-sm");
    job.stopBtn = stopWatching;
    actions.append(stopWatching);
    schedule(job);
  }

  function schedule(job) {
    window.clearTimeout(job.timer);
    if (job.done || job.stopped) return;
    const delay = Math.min(5000, 2000 + Math.floor(job.n / 5) * 1000);
    job.timer = window.setTimeout(() => tick(job), delay);
  }

  async function tick(job) {
    if (job.done || job.stopped || st.job !== job) return;
    job.n++;
    try {
      const j = await api(`/api/jobs/${encodeURIComponent(job.id)}`);
      job.fails = 0;
      if (job.stopped || st.job !== job) return;
      renderJob(job, j);
      if (TERMINAL.has(j.status)) {
        job.done = true;
        await finishJob(job, j);
        return;
      }
    } catch (e) {
      job.fails++;
      if (e && e.name === "ApiError" && (e.status === 401 || e.status === 403)) {
        if (st.ctx && handleGate(e, st.ctx.view, () => {})) return;
      }
      if (job.fails >= 4) {
        job.status.textContent = "Couldn't check the job.";
        clear(job.actions).append(button("Try again", () => { job.fails = 0; clear(job.actions); job.actions.append(job.stopBtn); schedule(job); }, "btn btn-primary btn-sm"), job.stopBtn);
        return;
      }
    }
    schedule(job);
  }

  function renderJob(job, j) {
    const lines = Array.isArray(j.progress) ? j.progress.map((p) => String(p && p.line ? p.line : "")).filter(Boolean) : [];
    for (; job.shown < lines.length; job.shown++) job.steps.append(h("li", { text: lines[job.shown] }));
    const latest = lines[lines.length - 1] || "";
    const word = JOB_WORDS[j.status] || "Working";
    const text = j.status === "running" || j.status === "queued" ? `${word}${latest ? `: ${latest}` : ""}` : word;
    const now = Date.now();
    if (TERMINAL.has(j.status) || now - job.lastText >= 5000 || job.lastText === 0) {
      if (job.status.textContent !== text) job.status.textContent = text; // polite status, at most every 5 s
      job.lastText = now;
    }
  }

  async function finishJob(job, j) {
    st.job = null;
    clear(job.actions);
    if (j.status === "done") {
      job.status.textContent = "Finished";
      if (j.resultText) {
        const b = addAgent();
        setParagraphs(b.body, String(j.resultText));
        turns.push({ role: "assistant", content: String(j.resultText) });
      }
      announce(`${name} finished the job.`);
      const ids = Array.isArray(j.proposalIds) ? j.proposalIds.filter(isProposalId) : [];
      for (const id of ids) {
        try {
          const p = await api(`/api/proposals/${encodeURIComponent(id)}`);
          proposalCard(id, p.title, p.files ? p.files.map((f) => f.path) : [], p.totals);
        } catch {
          proposalCard(id, "Proposed change", []);
        }
      }
    } else if (j.status === "paused") {
      job.status.textContent = "Paused at the time limit.";
      announce("The job paused at the time limit.");
      if (j.canContinue) {
        const btn = button("Continue", async () => {
          btn.disabled = true;
          try {
            const r = await api(`/api/agents/${slug}/jobs`, { method: "POST", json: { resumeFrom: job.id } });
            clear(job.actions);
            setBusy(true);
            beginJob(r.jobId, job.messages);
          } catch (e) {
            btn.disabled = false;
            failSend(e, { restore: false });
          }
        }, "btn btn-primary");
        job.actions.append(btn);
        setBusy(false);
        return;
      }
    } else {
      job.status.textContent = "Stopped with a problem.";
      if (j.error && j.error.message) job.actions.append(h("p", { class: "caption", text: String(j.error.message) }));
      job.actions.append(button("Try again", () => {
        clear(job.actions);
        setBusy(true);
        startJob(job.messages, { restoreOnFail: false });
      }, "btn btn-primary btn-sm"));
      announce("The job stopped with a problem.");
      setBusy(false);
      return;
    }
    setBusy(false);
  }

  // ---- lifecycle ----------------------------------------------------------------------------
  return {
    root,
    enter(ctx) {
      st.ctx = ctx;
      window.addEventListener("online", onNet);
      window.addEventListener("offline", onNet);
      refreshComposer();
      if (st.job && !st.job.done && !st.job.stopped) schedule(st.job);
    },
    leave() {
      window.removeEventListener("online", onNet);
      window.removeEventListener("offline", onNet);
      if (st.controller) st.controller.abort();
      if (st.job) window.clearTimeout(st.job.timer);
    },
  };
}
