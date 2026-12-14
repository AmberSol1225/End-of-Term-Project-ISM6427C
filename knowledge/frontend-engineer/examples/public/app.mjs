// Page script for chat.html. External file because CSP is script-src 'self' (no inline scripts).
import { streamChat } from "./chat-client.mjs";
import { renderReply } from "./render.mjs";
const log = document.getElementById("log"), state = document.getElementById("state"), stop = document.getElementById("stop");
let ctl;
const agent = new URLSearchParams(location.search).get("agent") || "orchestrator"; // validated in streamChat
document.getElementById("f").addEventListener("submit", (e) => {
  e.preventDefault();
  const q = document.getElementById("q").value.trim(); if (!q) return;
  const you = document.createElement("p"); you.textContent = "You: " + q; log.append(you);
  let text = ""; const live = document.createElement("div"); live.className = "reply"; log.append(live);
  ctl = new AbortController(); stop.disabled = false; state.textContent = "Assistant is typing…";
  streamChat({ agent, messages: [{ role: "user", content: q }], signal: ctl.signal,
    onDelta: (t) => { text += t; live.replaceChildren(renderReply(text)); },
    onDone: (d) => { stop.disabled = true; state.textContent = d.stopped ? "Stopped" : d.truncated ? "Reply cut short (time limit)" : "Done"; },
    onError: (m) => { stop.disabled = true; state.textContent = m; } });
});
stop.addEventListener("click", () => ctl?.abort());
