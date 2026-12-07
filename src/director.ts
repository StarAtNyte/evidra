/** Research director: every few attempts a strong model reads the whole record (attempts, their
 *  outcomes, families, lessons, literature cards, earlier hypotheses and verdicts) and writes
 *  falsifiable hypotheses. Explore attempts then test them one at a time and each hypothesis
 *  gets a verdict, so the search accumulates tested knowledge instead of anecdotes.
 *  (After AlphaResearch's idea-then-verify loop and AI co-scientist's hypothesis agenda.) */
import { runTask } from "./agent.js";
import { loadCards } from "./literature.js";
import { champion } from "./loop.js";
import { codeBlock, fmt } from "./prompt.js";
import { familyStats } from "./search.js";
import { better } from "./stats.js";
import type { Workspace } from "./store.js";
import type { AgentConfig, Hypothesis, Program, State } from "./types.js";

export function directorDue(state: State, every: number): boolean {
  if (state.strategy !== "evolve" || every <= 0) return false;
  const attempts = state.programs.filter((p) => p.mode !== "baseline");
  const since = attempts.filter((p) => p.iteration > (state.lastDirected ?? 0)).length;
  return attempts.filter((p) => p.status === "ok").length >= 2 && since >= every;
}

export async function direct(ws: Workspace, state: State, agent: AgentConfig, iteration: number): Promise<{ added: number; costUsd?: number; error?: string }> {
  state.lastDirected = iteration;
  const model = agent.routing?.pin?.director?.[0] ?? agent.models?.at(-1);
  const run = await runTask(ws, agent, model, directorPrompt(ws), { "record.md": record(ws, state) }, ["hypotheses.json"], { stage: "director" });
  if (run.error || !run.files["hypotheses.json"]) return { added: 0, costUsd: run.costUsd, error: run.error ?? "no hypotheses.json written" };
  let parsed: unknown;
  try { parsed = JSON.parse(run.files["hypotheses.json"]); } catch { return { added: 0, costUsd: run.costUsd, error: "hypotheses.json is not JSON" }; }
  const list = (Array.isArray(parsed) ? parsed : []) as Array<Record<string, unknown>>;
  const hypotheses = (state.hypotheses ??= []);
  let added = 0;
  for (const item of list.slice(0, 4)) {
    const text = typeof item.text === "string" ? item.text.trim().slice(0, 500) : "";
    if (!text || hypotheses.some((h) => h.text === text)) continue;
    const str = (k: string) => (typeof item[k] === "string" ? (item[k] as string).slice(0, 500) : "");
    hypotheses.push({
      id: `h${String(hypotheses.length + 1).padStart(2, "0")}`, text, rationale: str("rationale"), prediction: str("prediction"),
      family: str("family") || "unspecified", status: "open", tests: [], createdAt: iteration,
    });
    added++;
  }
  ws.log("director", { added, model, costUsd: run.costUsd });
  return { added, costUsd: run.costUsd };
}

/** Least-tested open hypothesis. */
export function nextHypothesis(state: State): Hypothesis | undefined {
  return (state.hypotheses ?? []).filter((h) => h.status === "open").sort((a, b) => a.tests.length - b.tests.length || a.createdAt - b.createdAt)[0];
}

/** Verdict after a test: supported if it produced a champion, refuted after two valid tests that
 *  did not beat their parents; invalid tests leave it open (the idea was not really tried). */
export function recordTest(state: State, id: string, program: Program, parent: Program, maximize: boolean): void {
  const h = state.hypotheses?.find((x) => x.id === id);
  if (!h) return;
  h.tests.push(program.id);
  if (program.champion) { h.status = "supported"; return; }
  const valid = h.tests.map((t) => state.programs.find((p) => p.id === t) ?? program).filter((p) => p.status === "ok" && p.score !== undefined);
  const beat = program.status === "ok" && program.score !== undefined && parent.score !== undefined && better(program.score, parent.score, maximize);
  if (beat) h.status = "inconclusive"; // helped its parent but not enough to become champion
  else if (valid.length >= 2) h.status = "refuted";
  else if (h.tests.length >= 3) h.status = "inconclusive";
}

function directorPrompt(ws: Workspace): string {
  const maximize = ws.task.direction === "maximize";
  return [
    `# Research director: ${ws.task.name}`, "", ws.task.goal.trim(), "",
    `Metric \`score\`, ${maximize ? "maximize" : "minimize"}. \`record.md\` holds the full record of this search: the champion program, every attempt with its change and outcome, technique families, lessons, literature cards and earlier hypotheses with verdicts.`,
    "", "## Your job",
    "Think like a scientist. Study the record and find what it says about the problem's structure: which mechanisms produced real gains, which failed and why, where the champion is still weak, and what has not been tried. Then propose 3–4 **falsifiable hypotheses** for the next experiments.",
    "- Each must be concrete enough for an engineer to implement in one attempt, and must not be a near-repeat of anything in the record.",
    "- Prefer hypotheses that would teach us the most: mechanisms, not parameter tweaks.",
    "- At least one should be a genuinely new direction (a different algorithmic idea or a principled derivation), not a refinement.",
    "- Do not repeat refuted hypotheses; you may refine an inconclusive one if you say what is different.",
    "", "Write `hypotheses.json`:",
    "```json",
    '[{"text": "what to change, concretely", "rationale": "why the record suggests it should help", "prediction": "expected effect on the score, e.g. -0.05 or +0.002, and on which units", "family": "short-kebab-label"}]',
    "```",
  ].join("\n");
}

function record(ws: Workspace, state: State): string {
  const maximize = ws.task.direction === "maximize";
  const champ = champion(state);
  const out: string[] = [`# Record (${state.programs.length - 1} attempts)`, "", `## Champion ${champ.id}: score ${fmt(champ.score)} (family ${champ.family})`, champ.idea, codeBlock(ws.readProgram(champ.id), 300)];
  out.push("", "## Families", "| family | attempts | valid | improved parent | best |", "|---|---|---|---|---|");
  for (const f of familyStats(state, maximize)) out.push(`| ${f.family} | ${f.attempts} | ${f.valid} | ${f.improvements} | ${fmt(f.best)} |`);
  out.push("", "## Attempts (oldest first): parent → id [family] change → outcome");
  for (const p of state.programs.filter((q) => q.mode !== "baseline")) {
    const parent = state.programs.find((q) => q.id === p.parent);
    const diff = p.score !== undefined && parent?.score !== undefined ? (p.score - parent.score) * (maximize ? 1 : -1) : undefined;
    const outcome = p.status !== "ok" ? `${p.status}: ${(p.error ?? p.verdict).split("\n")[0].slice(0, 120)}`
      : `${fmt(p.score)} (${diff !== undefined ? (diff >= 0 ? "+" : "") + fmt(diff) : "?"} vs parent)${p.champion ? " CHAMPION" : ""}; ${p.verdict.slice(0, 100)}`;
    out.push(`- ${p.parent} → ${p.id} [${p.family}]${p.hypothesis ? ` tests ${p.hypothesis}` : ""} ${p.delta || p.idea} → ${outcome}`);
  }
  if (state.lessons.length) out.push("", "## Lessons", ...state.lessons.map((l) => `- ${l}`));
  const cards = loadCards(ws);
  if (cards.length) out.push("", "## Literature cards", ...cards.map((c) => `- ${c.name} [${c.family}] (${c.source}): ${c.mechanism}`));
  if (state.hypotheses?.length) {
    out.push("", "## Earlier hypotheses");
    for (const h of state.hypotheses) out.push(`- ${h.id} [${h.status}] ${h.text} (predicted: ${h.prediction}; tests: ${h.tests.join(", ") || "none"})`);
  }
  return out.join("\n");
}
