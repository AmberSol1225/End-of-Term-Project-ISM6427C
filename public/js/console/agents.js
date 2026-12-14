// public/js/console/agents.js — Agents page (Wren §11.1). Only runs after the gate passed.
import { api } from "./api.js";
import { clear, focusHeading, h, loadingBlock, plural, setTitle } from "./dom.js";
import { button, handleGate, inlineError, loadError } from "./errors.js";
import { state } from "./state.js";

const SLUG = /^[a-z0-9-]{1,64}$/;

/** Fetch (once) and cache the agent list. Throws ApiError. */
export async function loadAgents(force = false) {
  if (state.agents && !force) return state.agents;
  const body = await api("/api/agents");
  const list = Array.isArray(body.agents) ? body.agents.filter((a) => a && SLUG.test(String(a.slug))) : [];
  // orchestrator first, then alphabetical by display name
  list.sort((a, b) => (a.slug === "orchestrator" ? -1 : b.slug === "orchestrator" ? 1 : String(a.persona || a.name).localeCompare(String(b.persona || b.name))));
  state.agents = list;
  return list;
}

export const displayName = (a) => String(a.persona || a.name || a.slug);
const family = (m) => (typeof m === "string" && m ? m[0].toUpperCase() + m.slice(1) : "Unknown");

export async function agentsView(ctx) {
  const view = ctx.view;
  setTitle("Agents");
  const list = h("div", { class: "grid console-agents", "aria-busy": "true" });
  const root = h("section", { class: "stack" },
    h("h1", { class: "title-1", tabindex: "-1", text: "Agents" }),
    h("p", { class: "meta", text: "Pick an agent to ask a question or request a change." }),
    list);
  clear(view).append(root);
  view.setAttribute("aria-busy", "false");
  focusHeading(view);

  const load = async () => {
    clear(list).setAttribute("aria-busy", "true");
    list.append(loadingBlock("Loading agents", 4));
    try {
      const agents = await loadAgents(true);
      if (!ctx.alive()) return;
      clear(list).setAttribute("aria-busy", "false");
      if (!agents.length) {
        list.append(
          h("div", { class: "empty-state" },
            h("p", { class: "empty-state-title", text: "No agents found" }),
            h("p", { text: "The agent files may be missing from this build. Tell the project lead." }),
            button("Try again", load, "btn btn-primary")));
        return;
      }
      for (const a of agents) list.append(card(a));
    } catch (e) {
      if (!ctx.alive()) return;
      if (handleGate(e, view, load)) return;
      clear(list).setAttribute("aria-busy", "false");
      list.append(loadError(e, "agents", load));
    }
  };
  await load();
}

function card(a) {
  const name = displayName(a);
  const files = Array.isArray(a.knowledge) ? a.knowledge : [];
  const filesId = `files-${a.slug}`;
  const filesList = h("ul", { class: "console-plain console-files", id: filesId, hidden: true });
  for (const f of files) filesList.append(h("li", { text: f && f.title ? String(f.title) : "" }));
  const toggle = h("button", { type: "button", class: "btn btn-ghost btn-sm", "aria-expanded": "false", "aria-controls": filesId,
    on: { click: () => {
      const open = toggle.getAttribute("aria-expanded") === "true";
      toggle.setAttribute("aria-expanded", String(!open));
      filesList.hidden = open;
      toggle.textContent = open ? "Show files" : "Hide files";
    } }, text: "Show files" });
  return h("article", { class: "card console-agent", "data-agent": a.slug },
    h("div", { class: "card-body" },
      h("h2", { class: "card-title", text: name }),
      a.role ? h("p", { class: "card-meta", text: String(a.role) }) : null,
      h("p", { class: "console-model" },
        h("span", { class: "badge badge-accent", text: `Model: ${family(a.model)}` }),
        " ",
        h("span", { class: "caption console-mono", text: a.modelId ? String(a.modelId) : "" })),
      a.modelReason ? h("p", { class: "caption", text: `Why this model: ${a.modelReason}` }) : null,
      a.personality ? h("p", { class: "console-clamp", text: String(a.personality) }) : null,
      h("p", { class: "caption", text: files.length ? `Reads: knowledge/${a.slug}/ · ${plural(files.length, "file", "files")}` : `Reads: knowledge/${a.slug}/` }),
      files.length ? toggle : null,
      files.length ? filesList : null),
    h("div", { class: "card-footer" },
      h("a", { class: "btn btn-primary", href: `/console/agents/${a.slug}`, "data-route": true }, "Open chat", h("span", { class: "visually-hidden", text: ` with ${name}` }))));
}
