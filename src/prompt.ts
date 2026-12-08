/** Builds the per-attempt instruction. Holdout scores never appear here. */
import type { Card } from "./literature.js";
import { familyStats, type Plan } from "./search.js";
import type { Hypothesis, Program, State, TaskConfig } from "./types.js";

const MODE_TEXT: Record<string, string> = {
  refine: "REFINE. Improve the parent program. Prefer one substantive, well-reasoned change over many knob tweaks. Use the history below: build on changes that helped and avoid repeating ones that did not.",
  explore: "EXPLORE. Replace the core approach with a technique family that has NOT been tried (see the family table). Aim for a genuinely different mechanism, derived from first principles about the problem's structure, not a re-tuning. It may score lower at first; that is acceptable.",
  crossover: "CROSSOVER. Combine the strongest mechanism of the parent with the strongest mechanism of the second program into one coherent program.",
  independent: "Write the best program you can for this task, starting from the given baseline.",
};

export interface PromptExtras {
  cards?: Card[];
  /** Literature card this attempt must apply. */
  card?: Card;
  /** Director hypothesis this attempt must test. */
  hypothesis?: Hypothesis;
  steering?: string[];
  /** This attempt gets no carried state (a fresh-basin attempt). */
  fresh?: boolean;
}

export function buildPrompt(task: TaskConfig, state: State, plan: Plan, readProgram: (id: string) => Record<string, string>, extras: PromptExtras = {}): string {
  const { cards = [], card, hypothesis, steering = [], fresh = false } = extras;
  const maximize = task.direction === "maximize";
  const out: string[] = [];
  out.push(`# Task: ${task.name}`, "", task.goal.trim(), "");
  out.push(`Metric: \`score\`, to be ${maximize ? "MAXIMIZED" : "MINIMIZED"}. Editable files: ${task.files.map((f) => `\`${f}\``).join(", ")}.`);
  if (task.context?.length) out.push(`Read-only context files in this directory: ${task.context.map((f) => `\`${f}\``).join(", ")}.`);
  if (steering.length) {
    out.push("", "## Guidance from the researcher running this search (follow it unless it conflicts with the rules)", ...steering.map((text) => `- ${text}`));
  }
  out.push("", `## This attempt: ${MODE_TEXT[plan.mode]}`, "");
  if (hypothesis) {
    out.push(`Test this hypothesis from the research agenda (${hypothesis.id}). Implement it faithfully so the result is a fair test, even if you have doubts:`,
      `- **Hypothesis:** ${hypothesis.text}`, `- Rationale: ${hypothesis.rationale}`, `- Predicted effect: ${hypothesis.prediction}`,
      `Use family label \`${hypothesis.family}\`.`, "");
  } else if (card) {
    out.push(`Apply this technique from the literature review (adapt it; do not force it if it cannot fit, then pick the closest sound variant):`,
      `- **${card.name}** (${card.source})`, `- Mechanism: ${card.mechanism}`, `- Suggested application: ${card.application}`,
      `Use family label \`${card.family}\` unless you end up doing something different.`, "");
  } else if (cards.length && plan.mode !== "independent") {
    out.push("Techniques from the literature review you may draw on:", ...cards.slice(0, 8).map((c) => `- ${c.name} [${c.family}]: ${c.mechanism.slice(0, 220)}`), "");
  }

  out.push(`## Parent program ${plan.parent.id} (score ${fmt(plan.parent.score)}, family ${plan.parent.family})`);
  out.push("Its files are already in the current directory; edit them in place.");
  if (task.carry?.length && fresh) {
    out.push(`**Fresh-basin attempt.** The carried state (${task.carry.map((f) => `\`${f}\``).join(", ")}) is deliberately NOT provided this time: the lineage so far has been polishing one solution, and this attempt must find a different region of the search space (a different initialization, structure or construction), not re-derive the incumbent. Your program should still write its result to the same file(s), so that later attempts can continue from your solution if it is promising.`);
  } else if (task.carry?.length) {
    out.push(`State carried between generations: ${task.carry.map((f) => `\`${f}\``).join(", ")}. When your program is evaluated, the parent's copy is present in its working directory. Warm-starting from it is allowed and encouraged (compute accumulates across generations), and your program should write its improved state back to the same file(s). The evaluator re-validates every output, so a carried state never counts unless it is valid. The parent's copy is in this directory for you to inspect.`);
  }
  const siblings = state.programs.filter((q) => q.parent === plan.parent.id || q.second === plan.parent.id);
  if (siblings.length && plan.mode !== "independent") {
    out.push("", `### Already tried from this parent (${siblings.length}). Do NOT repeat these; build something different.`);
    for (const q of siblings.slice(-12)) out.push(`- ${q.delta || q.idea} → ${outcome(q, plan.parent, maximize)}`);
  }
  const weak = weakUnits(plan.parent, maximize);
  if (weak) out.push("", weak);
  if (plan.second) {
    out.push("", `## Second program ${plan.second.id} (score ${fmt(plan.second.score)}, family ${plan.second.family})`, `Idea: ${plan.second.idea}`);
    out.push(codeBlock(readProgram(plan.second.id)));
  }
  if (plan.inspirations.length) {
    out.push("", "## Strong programs from other lineages (for inspiration, do not copy blindly)");
    for (const insp of plan.inspirations) {
      out.push("", `### ${insp.id}: score ${fmt(insp.score)}, family ${insp.family}`, `Idea: ${insp.idea}`, codeBlock(readProgram(insp.id), 120));
    }
  }

  if (plan.mode !== "independent") {
    const families = familyStats(state, maximize);
    if (families.length) {
      out.push("", "## Technique families tried so far", "| family | attempts | valid | improved parent | best |", "|---|---|---|---|---|");
      for (const fam of families.slice(0, 15)) out.push(`| ${fam.family} | ${fam.attempts} | ${fam.valid} | ${fam.improvements} | ${fmt(fam.best)} |`);
    }
    const history = state.programs.filter((p) => p.mode !== "baseline" && p.parent !== plan.parent.id).slice(-14);
    if (history.length) {
      out.push("", "## Recent attempts elsewhere in the archive: change → outcome versus its parent");
      for (const p of history) {
        const parent = state.programs.find((q) => q.id === p.parent);
        out.push(`- ${p.id} [${p.family}] ${p.delta || p.idea} → ${outcome(p, parent, maximize)}`);
      }
    }
    if (state.lessons.length) out.push("", "## Lessons recorded by earlier attempts", ...state.lessons.map((l) => `- ${l}`));
    const agenda = (state.hypotheses ?? []).filter((h) => h.id !== hypothesis?.id).slice(-10);
    if (agenda.length) out.push("", "## Research agenda (hypotheses and verdicts so far)", ...agenda.map((h) => `- ${h.id} [${h.status}] ${h.text}`));
  }

  out.push("", "## Rules",
    "- Keep the program's interface (function names, signatures, output format) so the evaluator still runs it.",
    "- Do not special-case or hard-code evaluation instances; the champion is also scored on hidden data.",
    "- The evaluator is not in this directory. Reason carefully about correctness: an invalid program scores nothing.",
    "- Keep runtime modest: CPU only, standard library plus what the existing code already imports.",
    "", "## When done",
    "Write `evidra.json` in the current directory:",
    "```json",
    '{"idea": "one sentence: the mechanism and why it should help",',
    ' "family": "short technique-family label, e.g. best-fit-variant, lookahead, local-search",',
    ' "delta": "one sentence: exactly what changed versus the parent",',
    ' "lesson": "one sentence: a general insight from the history above that future attempts should know"}',
    "```", "Do not write anything else to disk besides the edited program files and evidra.json.");
  return out.join("\n");
}

function outcome(p: Program, parent: Program | undefined, maximize: boolean): string {
  if (p.status === "duplicate" && !p.verdict.startsWith("behaviorally")) return "rejected as near-identical code";
  if (p.status === "duplicate" && p.verdict.startsWith("behaviorally")) {
    return `no effect: same decisions as ${p.verdict.split(" ")[3]?.replace(":", "")}`;
  }
  if (p.status !== "ok" || p.score === undefined) return `failed (${(p.error ?? p.status).split("\n")[0].slice(0, 100)})`;
  if (parent?.score === undefined) return `score ${fmt(p.score)}`;
  const diff = (p.score - parent.score) * (maximize ? 1 : -1);
  const tag = diff > 0 ? "IMPROVED" : diff < 0 ? "worse" : "no change";
  const gate = !p.champion && p.verdict.startsWith("better on average") ? " — gain was within noise" : p.verdict.startsWith("overfit") ? " — overfit" : "";
  return `${fmt(p.score)} (${tag}, ${diff >= 0 ? "+" : ""}${fmt(diff)})${p.champion ? " ★ champion" : gate}`;
}

function weakUnits(program: Program, maximize: boolean): string | undefined {
  if (!program.units) return undefined;
  const entries = Object.entries(program.units).sort((a, b) => (maximize ? a[1] - b[1] : b[1] - a[1]));
  if (entries.length < 4) return undefined;
  return `Weakest evaluation units for this parent: ${entries.slice(0, 5).map(([id, s]) => `${id}=${fmt(s)}`).join(", ")}.`;
}

export function codeBlock(files: Record<string, string>, maxLines = 400): string {
  return Object.entries(files).map(([file, text]) => {
    const lines = text.split("\n");
    const body = lines.length > maxLines ? [...lines.slice(0, maxLines), `... (${lines.length - maxLines} more lines)`].join("\n") : text;
    return `\`${file}\`\n\`\`\`\n${body}\n\`\`\``;
  }).join("\n");
}

export function fmt(x: number | undefined): string {
  if (x === undefined || !Number.isFinite(x)) return "—";
  const abs = Math.abs(x);
  return abs !== 0 && (abs < 1e-3 || abs >= 1e6) ? x.toExponential(3) : Number(x.toPrecision(6)).toString();
}
