// Manual tool loop per https://platform.claude.com/docs/en/agents-and-tools/tool-use/handle-tool-calls
// - append the assistant content unchanged, answer EVERY tool_use with a tool_result,
// - tool_result blocks first in the user turn, is_error on failure, cap the turns.
// Claude is mocked with scripted responses so this runs offline and costs nothing.
import assert from "node:assert/strict";

export const TOOLS = [{
  name: "mealdb_lookup",
  description: "Looks up one full TheMealDB recipe by its numeric idMeal and returns name, area, category and the paired ingredient list. Use it after you already know an id (from the restaurant data or a search). It does not search by name and returns an error for unknown ids. Never invent ingredients that are not in its result.",
  input_schema: { type: "object", properties: { idMeal: { type: "string", pattern: "^[0-9]+$", description: "TheMealDB id, e.g. 52772" } }, required: ["idMeal"] },
}];

const RECIPES = { "52772": { name: "Teriyaki Chicken Casserole", area: "Japanese", ingredients: ["soy sauce", "water", "brown sugar"] } };
async function runTool(name, input) {
  if (name !== "mealdb_lookup") throw new Error(`Unknown tool ${name}`);
  const r = RECIPES[input.idMeal];
  if (!r) throw new Error(`No meal with id ${input.idMeal}`);
  return JSON.stringify(r);
}

export async function agentLoop({ callClaude, messages, maxTurns = 15 }) {
  for (let turn = 1; turn <= maxTurns; turn++) {
    const res = await callClaude({ model: "claude-sonnet-5-5", max_tokens: 2048, tools: TOOLS, messages });
    messages.push({ role: "assistant", content: res.content });           // unchanged
    if (res.stop_reason !== "tool_use") return { res, turns: turn, messages };
    const results = [];
    for (const block of res.content.filter((b) => b.type === "tool_use")) {
      try { results.push({ type: "tool_result", tool_use_id: block.id, content: await runTool(block.name, block.input) }); }
      catch (e) { results.push({ type: "tool_result", tool_use_id: block.id, content: String(e.message), is_error: true }); }
    }
    messages.push({ role: "user", content: results });                    // tool_results only, first
  }
  return { res: null, turns: maxTurns, stopped: "max_turns", messages };
}

// ---- scripted Claude ----
function scripted(responses) { let i = 0; const seen = []; return { seen, call: async (req) => { seen.push(structuredClone(req)); return responses[i++]; } }; }
const claude = scripted([
  { stop_reason: "tool_use", content: [{ type: "text", text: "Let me check two ids." },
    { type: "tool_use", id: "toolu_1", name: "mealdb_lookup", input: { idMeal: "52772" } },
    { type: "tool_use", id: "toolu_2", name: "mealdb_lookup", input: { idMeal: "99999" } }] },
  { stop_reason: "end_turn", content: [{ type: "text", text: "Teriyaki Chicken Casserole (Japanese) is the closest home recipe; id 99999 does not exist." }] },
]);
const out = await agentLoop({ callClaude: claude.call, messages: [{ role: "user", content: "Find a home recipe for teriyaki chicken." }] });
console.log("final:", out.res.content[0].text, "| turns:", out.turns);
const toolTurn = claude.seen[1].messages.at(-1);
console.log("tool results sent:", toolTurn.content.map((b) => ({ id: b.tool_use_id, is_error: b.is_error ?? false })));
assert.equal(out.turns, 2);
assert.equal(toolTurn.role, "user");
assert.deepEqual(toolTurn.content.map((b) => b.type), ["tool_result", "tool_result"]); // one per tool_use, nothing before them
assert.equal(toolTurn.content[1].is_error, true);
assert.equal(claude.seen[1].messages[1].content.length, 3);                             // assistant content kept unchanged
assert.deepEqual(claude.seen[1].tools, TOOLS);                                               // same tools every turn

const looping = scripted(Array(20).fill({ stop_reason: "tool_use", content: [{ type: "tool_use", id: "t", name: "mealdb_lookup", input: { idMeal: "52772" } }] }));
const capped = await agentLoop({ callClaude: looping.call, messages: [{ role: "user", content: "loop" }], maxTurns: 3 });
console.log("runaway loop ->", capped.stopped, "after", capped.turns, "turns");
assert.equal(capped.stopped, "max_turns");
assert.ok(/^[a-zA-Z0-9_-]{1,128}$/.test(TOOLS[0].name));
console.log("OK 02-tool-loop");
