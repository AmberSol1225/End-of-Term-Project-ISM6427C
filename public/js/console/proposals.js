// public/js/console/proposals.js — proposals list (status filter) and the full-page review with Approve and Reject
// (Wren §11.3 to §11.6). The diff is rendered from DOM nodes with textContent only. +/- markers are text, not colour.

import { ApiError, api } from "./api.js";
import { announce, clear, externalLink, focusHeading, h, loadingBlock, plural, setTitle, sr, timeEl, MINUS } from "./dom.js";
import { button, handleGate, inlineError, loadError } from "./errors.js";
import { parseUnifiedDiff, shortSha } from "./pure.js";
import { STATUS_FILTERS, STATUS_WORDS, isProposalId } from "./state.js";

const SLUG = /^[a-z0-9-]{1,64}$/;

// ---------------------------------------------------------------------------------------------
// List

export async function proposalsView(ctx) {
  const view = ctx.view;
  setTitle("Proposals");
  const params = new URLSearchParams(location.search);
  let status = STATUS_FILTERS.some(([v]) => v === params.get("status")) ? params.get("status") : "pending";

  const select = h("select", { id: "status-filter", "aria-describedby": "proposals-meta" },
    STATUS_FILTERS.map(([v, label]) => h("option", { value: v, text: label, selected: v === status })));
  const meta = h("p", { class: "caption", id: "proposals-meta", role: "status" });
  const results = h("div", { class: "stack", "aria-busy": "true" });
  clear(view).append(h("section", { class: "stack" },
    h("h1", { class: "title-1", tabindex: "-1", text: "Proposals" }),
    h("p", { class: "meta", text: "Changes the agents drafted. Nothing is published until you approve it." }),
    h("div", { class: "field console-filter" }, h("label", { class: "field-label", for: "status-filter", text: "Status" }), select),
    meta, results));
  view.setAttribute("aria-busy", "false");
  focusHeading(view);

  const load = async () => {
    clear(results).setAttribute("aria-busy", "true");
    results.append(loadingBlock("Loading proposals", 3));
    try {
      const body = await api(`/api/proposals?status=${encodeURIComponent(status)}`);
      if (!ctx.alive()) return;
      clear(results).setAttribute("aria-busy", "false");
      const items = Array.isArray(body.proposals) ? body.proposals.filter((p) => p && isProposalId(p.id)) : [];
      meta.textContent = `${plural(items.length, "proposal", "proposals")}. ${approvalsText(body)}`;
      if (!items.length) {
        results.append(h("div", { class: "empty-state" },
          h("p", { class: "empty-state-title", text: status === "pending" ? "No proposals waiting" : "No proposals here" }),
          h("p", { text: "Ask an agent for a change in chat. A proposal appears here when it drafts one." }),
          h("a", { class: "btn btn-primary", href: "/console", "data-route": true, text: "Open agents" })));
        return;
      }
      const ul = h("ul", { class: "list console-proposal-list" });
      for (const p of items) {
        const files = Array.isArray(p.files) ? p.files.length : 0;
        ul.append(h("li", {},
          h("a", { class: "list-item", href: `/console/proposals/${encodeURIComponent(p.id)}`, "data-route": true },
            h("span", { class: "list-item-body" },
              h("span", { class: "list-item-title", text: String(p.title || "Untitled proposal") }),
              h("span", { class: "list-item-meta" }, `${p.agentName ? `${p.agentName} · ` : ""}${plural(files, "file", "files")} · `, timeEl(p.createdAt))),
            h("span", { class: "badge", text: STATUS_WORDS[p.status] || String(p.status) }))));
      }
      results.append(ul);
    } catch (e) {
      if (!ctx.alive()) return;
      if (handleGate(e, view, load)) return;
      clear(results).setAttribute("aria-busy", "false");
      results.append(loadError(e, "proposals", load));
    }
  };
  select.addEventListener("change", () => {
    status = select.value;
    const url = status === "pending" ? "/console/proposals" : `/console/proposals?status=${status}`;
    history.replaceState(null, "", url);
    load();
  });
  await load();
}

function approvalsText(body) {
  if (typeof body.approvalsLeftToday === "number" && typeof body.approvalsCap === "number") {
    return `${body.approvalsLeftToday} of ${body.approvalsCap} approvals left today.`;
  }
  return "";
}

// ---------------------------------------------------------------------------------------------
// Review

const dialogs = () => ({
  approve: document.getElementById("approve-dialog"),
  reject: document.getElementById("reject-dialog"),
});

const statsText = (t) => `${plural(t.files, "file", "files")} · +${t.added} ${MINUS}${t.removed}`;

export async function reviewView(ctx, id) {
  const view = ctx.view;
  setTitle("Proposal");
  clear(view).append(h("section", { class: "stack" },
    h("h1", { class: "title-1", tabindex: "-1", text: "Proposal" }),
    loadingBlock("Loading the proposal", 2)));
  view.setAttribute("aria-busy", "true");
  focusHeading(view);

  const load = async () => {
    let p;
    try {
      p = await api(`/api/proposals/${encodeURIComponent(id)}`);
    } catch (e) {
      if (!ctx.alive()) return;
      if (e && e.status === 404) {
        clear(view).append(h("section", { class: "stack" },
          h("h1", { class: "title-1", tabindex: "-1", text: "We can't find that proposal" }),
          h("p", { text: "It may be from an older session." }),
          h("a", { class: "btn btn-primary", href: "/console", "data-route": true, text: "Back to agents" })));
        view.setAttribute("aria-busy", "false");
        setTitle("Proposal not found");
        focusHeading(view);
        return;
      }
      if (handleGate(e, view, load)) return;
      clear(view).append(h("section", { class: "stack" }, h("h1", { class: "title-1", tabindex: "-1", text: "Proposal" }), loadError(e, "this proposal", load)));
      view.setAttribute("aria-busy", "false");
      focusHeading(view);
      return;
    }
    if (!ctx.alive()) return;
    view.setAttribute("aria-busy", "false");
    new Review(ctx, id, p, load).render(true);
  };
  await load();
}

class Review {
  constructor(ctx, id, p, reload) {
    this.ctx = ctx;
    this.id = id;
    this.p = p;
    this.reload = reload;
    this.busy = false;
    this.result = null; // {kind, title, message, ...} shown in the result area
  }

  backHref() {
    return SLUG.test(String(this.p.agent || "")) ? `/console/agents/${this.p.agent}` : "/console/proposals";
  }

  backLink(cls = "btn btn-secondary") {
    return h("a", { class: cls, href: this.backHref(), "data-route": true, text: "Back to chat" });
  }

  render(first = false) {
    const p = this.p;
    const t = p.totals || { files: (p.files || []).length, added: 0, removed: 0, blocked: 0 };
    const files = Array.isArray(p.files) ? p.files : [];
    const title = String(p.title || "Untitled proposal");
    const view = this.ctx.view;
    setTitle(title.length > 60 ? `${title.slice(0, 57)}…` : title);

    const result = h("div", { class: "console-result", id: "result", role: "status", tabindex: "-1" });
    this.resultEl = result;

    const root = h("section", { class: "stack console-review", "data-status": p.status },
      h("a", { class: "link link-block", href: this.backHref(), "data-route": true, text: "‹ Back to chat" }),
      h("h1", { class: "title-1", tabindex: "-1", text: title }),
      h("p", { class: "meta" },
        `Proposed by ${p.agentName || p.agent || "an agent"}`,
        p.model ? ` · ${p.model}` : "",
        " · ", timeEl(p.createdAt)),
      h("p", { class: "console-status" },
        h("strong", { text: "Status: " }),
        h("span", { class: "badge", "data-role": "status-word", text: String(p.statusLabel || STATUS_WORDS[p.status] || p.status) })),
      h("p", { class: "meta" }, h("span", { "aria-hidden": "true", text: statsText(t) }),
        sr(`${plural(t.files, "file", "files")}, ${t.added} lines added, ${t.removed} lines removed`)),
      p.summary ? paragraphs(String(p.summary)) : null,
      p.proposalErrors && p.proposalErrors.length
        ? h("div", { class: "alert alert-error" }, h("div", { class: "stack-sm" }, h("p", { class: "alert-title", text: "Blocked" }), p.proposalErrors.map((r) => h("p", { text: String(r) }))))
        : null,
      this.filesSection(files),
      this.changesSection(files),
      result,
      this.bar());
    clear(view).append(root);
    if (first) focusHeading(view);
    this.renderResult();
  }

  filesSection(files) {
    const ul = h("ul", { class: "list console-files-list" });
    for (const f of files) {
      const kind = f.change === "add" ? "New file" : f.change === "delete" ? "Deleted file" : "";
      ul.append(h("li", { class: "list-item console-file-row", "data-allowed": String(Boolean(f.allowed)) },
        h("span", { class: "console-mark", "aria-hidden": "true", text: f.allowed ? "✓" : "✗" }),
        h("span", { class: "list-item-body" },
          h("span", { class: "list-item-title console-mono", text: String(f.path) }),
          f.allowed ? null : h("span", { class: "list-item-meta", text: f.reason ? String(f.reason) : "This path can't be changed from the console." }),
          kind ? h("span", { class: "list-item-meta", text: kind }) : null),
        h("span", { class: f.allowed ? "badge badge-success" : "badge badge-danger", text: f.allowed ? "Allowed" : "Blocked" }),
        h("span", { class: "caption console-mono" }, h("span", { "aria-hidden": "true", text: `+${f.added} ${MINUS}${f.removed}` }), sr(`${f.added} added, ${f.removed} removed`))));
    }
    return h("section", { class: "stack-sm", "aria-labelledby": "files-h" }, h("h2", { class: "section-title", id: "files-h", text: "Files" }), ul);
  }

  changesSection(files) {
    const wrapBox = h("input", { type: "checkbox", id: "wrap-lines" });
    const wrap = h("label", { class: "console-check", for: "wrap-lines" }, wrapBox, h("span", { text: "Wrap lines" }));
    const sec = h("section", { class: "stack-sm", "aria-labelledby": "changes-h" },
      h("div", { class: "section-head" }, h("h2", { class: "section-title", id: "changes-h", text: "Changes" }), wrap));
    wrapBox.addEventListener("change", () => sec.classList.toggle("console-wrap", wrapBox.checked));
    files.forEach((f, i) => sec.append(this.fileDiff(f, i === 0)));
    if (!files.length) sec.append(h("p", { text: "This proposal has no changes. There's nothing to approve." }));
    return sec;
  }

  fileDiff(f, open) {
    const lines = parseUnifiedDiff(f.diff);
    const code = h("code", {});
    for (const l of lines) {
      if (l.kind === "hunk") {
        code.append(h("span", { class: "dl dl-hunk" }, h("span", { class: "dl-mark", "aria-hidden": "true", text: " " }), h("span", { class: "dl-text", text: l.text })));
        continue;
      }
      const mark = l.kind === "add" ? "+" : l.kind === "del" ? MINUS : " ";
      const word = l.kind === "add" ? "Added: " : l.kind === "del" ? "Removed: " : "";
      code.append(h("span", { class: `dl dl-${l.kind}` },
        h("span", { class: "dl-mark", "aria-hidden": "true", text: mark }),
        word ? sr(word) : null,
        h("span", { class: "dl-text", text: l.text === "" ? "​" : l.text })));
    }
    const body = lines.length
      ? h("pre", { class: "console-diff", tabindex: "0", "aria-label": `Changes to ${f.path}` }, code)
      : h("p", { class: "caption", text: "No line changes to show." });
    const det = h("details", { class: "console-file-diff", open: open || null },
      h("summary", {}, h("h3", { class: "console-file-h console-mono", text: String(f.path) }), h("span", { class: "caption", "aria-hidden": "true", text: ` +${f.added} ${MINUS}${f.removed}` })),
      body);
    return det;
  }

  // ---- bottom bar and states ------------------------------------------------------------------
  bar() {
    const p = this.p;
    const bar = h("div", { class: "console-bar glass", role: "group", "aria-label": "Decision" });
    this.barEl = bar;
    if (p.status === "pending") {
      const blocked = (p.totals && p.totals.blocked) > 0;
      const rejectBtn = button("Reject", () => this.openReject(), "btn btn-secondary");
      rejectBtn.id = "reject-btn";
      this.rejectBtn = rejectBtn;
      const stakes = h("p", { class: "caption", text: "Approving publishes these changes to the live site." });
      if (blocked) {
        bar.append(h("p", { class: "caption", id: "approve-reason", text: `Approve is off because ${plural(p.totals.blocked, "file is", "files are")} blocked.` }), h("div", { class: "console-bar-actions" }, rejectBtn));
      } else {
        const approveBtn = h("button", { type: "button", class: "btn btn-primary", id: "approve-btn", text: "Approve…", on: { click: () => this.openApprove() } });
        this.approveBtn = approveBtn;
        const noneLeft = p.approvalsLeftToday === 0;
        if (noneLeft || !p.canApprove) {
          approveBtn.setAttribute("aria-disabled", "true");
          approveBtn.setAttribute("aria-describedby", "approve-reason");
          bar.append(h("p", { class: "caption", id: "approve-reason", text: noneLeft ? `Daily limit reached (${p.approvalsCap}). Try tomorrow.` : "Approve isn't available for this proposal." }));
        } else bar.append(stakes);
        bar.append(h("div", { class: "console-bar-actions" }, rejectBtn, approveBtn));
      }
    } else {
      bar.append(h("div", { class: "console-bar-actions" }, this.backLink("btn btn-primary")));
    }
    return bar;
  }

  /** Result area under the changes: success, stale, rejected, failure. Replaces the bar's choices when the proposal is no longer pending. */
  renderResult() {
    const p = this.p;
    const el = this.resultEl;
    clear(el);
    const box = (cls, title, lines, actions = []) =>
      el.append(h("div", { class: `alert ${cls}`, "data-result": title }, h("div", { class: "stack-sm" },
        h("p", { class: "alert-title", text: title }),
        lines.map((l) => (l instanceof Node ? l : h("p", { text: l }))),
        actions.length ? h("div", { class: "cluster console-actions-row" }, actions) : null)));
    const r = this.result;
    const commitLink = () => {
      const sha = shortSha(p.commitSha);
      return externalLink(p.commitUrl, sha ? `View commit ${sha}` : "View commit");
    };
    if (r && r.kind === "busy") {
      el.append(h("p", { text: "Publishing…" }));
      return;
    }
    if (p.status === "committed") {
      const sha = shortSha(p.commitSha);
      if (r && r.already) box("alert-success", "Already published", ["This proposal was approved a moment ago."], [commitLink()].filter(Boolean));
      else box("alert-success", `✓ Published${sha ? ` · commit ${sha}` : ""} · deploying`,
        ["The site is redeploying. People with the app open will see “New version available” when it’s ready."], [commitLink()].filter(Boolean));
    } else if (p.status === "approving") {
      box("alert-info", "Publishing", ["This proposal is being published right now."], [button("Check again", () => this.reload(), "btn btn-secondary")]);
    } else if (p.status === "rejected") {
      box("alert-warning", "Proposal rejected.", p.rejectReason ? [`Reason: ${p.rejectReason}`] : ["Nothing was published."], [this.backLink()]);
    } else if (p.status === "stale") {
      box("alert-warning", "Out of date", ["Not published: main changed since this proposal. Ask the agent to redo it."], [this.backLink()]);
    } else if (p.status === "failed") {
      box("alert-error", "Not published", [r && r.message ? r.message : "One file isn't allowed. Nothing was changed."], [this.backLink()]);
    }
    if (r && r.kind === "error") {
      box("alert-error", r.title, [r.message], r.actions || []);
    }
  }

  // ---- approve ------------------------------------------------------------------------------
  openApprove() {
    if (this.busy || !this.p.canApprove) return;
    const d = dialogs().approve;
    const n = (this.p.totals && this.p.totals.files) || (this.p.files || []).length;
    d.querySelector("#approve-title").textContent = `Publish ${plural(n, "file change", "file changes")} to the live site?`;
    const left = this.p.approvalsLeftToday;
    const cap = this.p.approvalsCap;
    d.querySelector("#approve-msg").textContent =
      "This commits to main and redeploys the live site. Undoing it means rolling back in Netlify." + (typeof left === "number" && typeof cap === "number" ? ` ${left} of ${cap} approvals left today.` : "");
    const cancel = d.querySelector("#approve-cancel");
    const confirm = d.querySelector("#approve-confirm");
    cancel.disabled = confirm.disabled = false;
    d.removeAttribute("aria-busy");
    const onCancelEv = (ev) => { if (this.busy) ev.preventDefault(); }; // Esc does nothing while the request is in flight
    const onCancelBtn = () => { if (!this.busy) d.close("cancel"); };
    const onConfirm = () => this.approve(d, cancel, confirm);
    const onClose = () => {
      cancel.removeEventListener("click", onCancelBtn);
      confirm.removeEventListener("click", onConfirm);
      d.removeEventListener("cancel", onCancelEv);
      d.removeEventListener("close", onClose);
      const target = document.getElementById("approve-btn") || document.getElementById("reject-btn");
      if (target && this.p.status === "pending" && !this.result) target.focus();
    };
    cancel.addEventListener("click", onCancelBtn);
    confirm.addEventListener("click", onConfirm);
    d.addEventListener("cancel", onCancelEv);
    d.addEventListener("close", onClose);
    d.showModal();
    d.querySelector("#approve-title").focus(); // no default button: Enter does nothing until a button is focused
  }

  async approve(d, cancel, confirm) {
    if (this.busy) return;
    this.busy = true;
    cancel.disabled = confirm.disabled = true;
    d.setAttribute("aria-busy", "true");
    this.result = { kind: "busy" };
    this.renderResult();
    announce("Publishing…");
    let res = null;
    let err = null;
    try {
      res = await api(`/api/proposals/${encodeURIComponent(this.id)}/approve`, { method: "POST", json: {} });
    } catch (e) {
      err = e;
    }
    this.busy = false;
    d.removeAttribute("aria-busy");
    d.close("done");
    if (res) {
      this.p = { ...this.p, status: "committed", statusLabel: "Published", commitSha: res.commitSha || null, commitUrl: res.commitUrl || null, canApprove: false,
        ...(typeof res.approvalsLeftToday === "number" ? { approvalsLeftToday: res.approvalsLeftToday } : {}) };
      this.result = { kind: "ok", already: Boolean(res.alreadyCommitted) };
      this.afterChange(`Published${res.commitSha ? `, commit ${shortSha(res.commitSha)}` : ""}. The site is deploying.`);
      return;
    }
    this.handleApproveError(err);
  }

  handleApproveError(e) {
    const retry = () => { this.result = null; this.render(); this.openApprove(); };
    const code = e && e.code;
    const status = e && e.status;
    const cap = e && e.data && typeof e.data.approvalsCap === "number" ? e.data.approvalsCap : this.p.approvalsCap;
    if (status === 401 || status === 403) {
      if (handleGate(e, this.ctx.view, () => this.reload())) return;
    }
    if (code === "stale") {
      this.p = { ...this.p, status: "stale", statusLabel: "Out of date", canApprove: false };
      this.result = { kind: "stale" };
      return this.afterChange("Out of date. Not published: main changed since this proposal. Ask the agent to redo it.");
    }
    if (code === "approval_cap") {
      this.p = { ...this.p, approvalsLeftToday: 0, canApprove: false, ...(cap ? { approvalsCap: cap } : {}) };
      this.result = null;
      return this.afterChange(`Daily limit reached (${cap}). Try tomorrow.`);
    }
    if (code === "guardrail_failed") {
      const secret = e.serverMessage && /secret/i.test(e.serverMessage);
      this.p = { ...this.p, status: "failed", statusLabel: "Not published", canApprove: false };
      this.result = { kind: "guard", message: secret ? "A file looks like it contains a secret. Nothing was changed." : "One file isn't allowed. Nothing was changed." };
      return this.afterChange("Not published. " + this.result.message);
    }
    if (code === "not_pending" || code === "in_progress") {
      this.result = null;
      announce("This proposal changed. Reloading it.");
      return this.reload();
    }
    if (code === "github_error" || code === "main_moved" || code === "github_unconfigured") {
      this.result = { kind: "error", title: "Couldn't publish", message: code === "github_unconfigured" && e.serverMessage ? e.serverMessage : "Nothing was changed. Try again.", actions: code === "github_unconfigured" ? [] : [button("Try again", retry, "btn btn-primary")] };
      return this.afterChange("Couldn't publish. Nothing was changed.");
    }
    if (status === 0 || code === "rate_limited") {
      this.result = { kind: "error", title: status === 0 ? "You're offline" : "Too many requests", message: status === 0 ? "Approve needs a connection. Nothing was changed." : "Wait a minute and try again. Nothing was changed.", actions: [button("Try again", retry, "btn btn-primary")] };
      return this.afterChange("Not published. Nothing was changed.");
    }
    this.result = { kind: "error", title: "Couldn't publish", message: "Nothing was changed. Try again.", actions: [button("Try again", retry, "btn btn-primary")] };
    this.afterChange("Couldn't publish. Nothing was changed.");
  }

  /** Re-render with the new state, say it politely, and move focus to the result (the Approve button may be gone). */
  afterChange(spoken) {
    this.render();
    announce(spoken);
    const target = this.resultEl && this.resultEl.firstElementChild ? this.resultEl : document.getElementById("approve-btn") || document.querySelector("h1");
    if (target) {
      target.setAttribute("tabindex", "-1");
      target.focus();
      target.scrollIntoView({ block: "center" });
    }
  }

  // ---- reject -------------------------------------------------------------------------------
  openReject() {
    if (this.busy) return;
    const d = dialogs().reject;
    const reason = d.querySelector("#reject-reason");
    const cancel = d.querySelector("#reject-cancel");
    const confirm = d.querySelector("#reject-confirm");
    reason.value = "";
    cancel.disabled = confirm.disabled = false;
    const onCancelBtn = () => { if (!this.busy) d.close("cancel"); };
    const onCancelEv = (ev) => { if (this.busy) ev.preventDefault(); };
    const onConfirm = async () => {
      if (this.busy) return;
      this.busy = true;
      cancel.disabled = confirm.disabled = true;
      d.setAttribute("aria-busy", "true");
      let err = null;
      try {
        await api(`/api/proposals/${encodeURIComponent(this.id)}/reject`, { method: "POST", json: reason.value.trim() ? { reason: reason.value.trim() } : {} });
      } catch (e) {
        err = e;
      }
      this.busy = false;
      d.removeAttribute("aria-busy");
      const text = reason.value.trim();
      d.close("done");
      if (!err) {
        this.p = { ...this.p, status: "rejected", statusLabel: "Rejected", canApprove: false, rejectReason: text || null };
        this.result = null;
        return this.afterChange("Proposal rejected.");
      }
      if (err.status === 401 || err.status === 403) {
        if (handleGate(err, this.ctx.view, () => this.reload())) return;
      }
      if (err.code === "not_pending") return this.reload();
      this.result = { kind: "error", title: err.status === 0 ? "You're offline" : "Couldn't reject", message: err.status === 0 ? "Rejecting needs a connection. Nothing was changed." : "Nothing was changed. Try again.", actions: [button("Try again", () => { this.result = null; this.render(); this.openReject(); }, "btn btn-primary")] };
      this.afterChange("Couldn't reject. Nothing was changed.");
    };
    const onClose = () => {
      cancel.removeEventListener("click", onCancelBtn);
      confirm.removeEventListener("click", onConfirm);
      d.removeEventListener("cancel", onCancelEv);
      d.removeEventListener("close", onClose);
      const target = document.getElementById("reject-btn");
      if (target && this.p.status === "pending") target.focus();
    };
    cancel.addEventListener("click", onCancelBtn);
    confirm.addEventListener("click", onConfirm);
    d.addEventListener("cancel", onCancelEv);
    d.addEventListener("close", onClose);
    d.showModal();
    d.querySelector("#reject-title").focus();
  }
}

function paragraphs(text) {
  const box = h("div", { class: "console-summary stack-sm" });
  for (const part of text.replace(/\r\n/g, "\n").split(/\n{2,}/)) if (part.trim()) box.append(h("p", { text: part.trim() }));
  return box;
}
