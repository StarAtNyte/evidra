/** Terminal dashboard: plain ANSI, no dependencies. Rendered from State alone, so the same
 *  view works live during `run --tui` and from another terminal with `watch`. */
import { champion } from "./loop.js";
import { fmt } from "./prompt.js";
import { routeTable } from "./router.js";
import { familyStats } from "./search.js";
import { better, sparkline } from "./stats.js";
import { truncate } from "./tui-kit.js";
import type { Program, State, TaskConfig } from "./types.js";

const c = {
  dim: (s: string) => `\x1b[2m${s}\x1b[22m`,
  bold: (s: string) => `\x1b[1m${s}\x1b[22m`,
  green: (s: string) => `\x1b[32m${s}\x1b[39m`,
  red: (s: string) => `\x1b[31m${s}\x1b[39m`,
  yellow: (s: string) => `\x1b[33m${s}\x1b[39m`,
  cyan: (s: string) => `\x1b[36m${s}\x1b[39m`,
};

export function bestSoFar(state: State, maximize: boolean): number[] {
  const out: number[] = [];
  let best: number | undefined;
  for (const program of state.programs) {
    if (program.champion && program.score !== undefined && (best === undefined || better(program.score, best, maximize))) best = program.score;
    if (best !== undefined) out.push(best);
  }
  return out;
}

export function render(state: State, task: TaskConfig, width = process.stdout.columns || 100, footer = ""): string {
  const maximize = task.direction === "maximize";
  const champ = champion(state);
  const base = state.programs.find((p) => p.id === state.baselineId);
  const attempts = state.programs.filter((p) => p.mode !== "baseline");
  const count = (status: string) => attempts.filter((p) => p.status === status).length;
  const gain = base?.score !== undefined && champ.score !== undefined ? (champ.score - base.score) * (maximize ? 1 : -1) : undefined;
  const line = c.dim("─".repeat(Math.min(width, 110)));
  const out: string[] = [];

  out.push(`${c.bold("evidra")} ${c.dim("·")} ${task.name} ${c.dim(`· ${state.strategy} · ${task.direction}`)}`);
  out.push(line);
  out.push(`champion ${c.bold(c.green(fmt(champ.score)))} ${c.dim(champ.id)}  baseline ${fmt(base?.score)}  gain ${gain !== undefined ? (gain >= 0 ? c.green(`+${fmt(gain)}`) : c.red(fmt(gain))) : "—"}` +
    (champ.holdout !== undefined ? `  holdout ${fmt(champ.holdout)}` : ""));
  const refs = Object.entries(task.references ?? {}).map(([name, value]) => `${name} ${fmt(value)}`).join("  ");
  if (refs) out.push(c.dim(`reference  ${refs}`));
  const curve = bestSoFar(state, maximize).map((v) => (maximize ? v : -v)); // taller = better
  const inflight = Math.max(0, state.iteration - attempts.length);
  const mins = Math.round((Date.parse(state.updatedAt) - Date.parse(state.startedAt)) / 60000);
  out.push(`progress ${c.cyan(sparkline(curve, 50))}  ${c.dim(`taller is better · ${mins} min · ${inflight} in flight`)}`);
  out.push(`attempts ${attempts.length}  ${c.green(`valid ${count("ok")}`)}  ${c.yellow(`dup ${count("duplicate")}`)}  ${c.red(`invalid ${count("invalid")}  agent-err ${count("agent_error")}`)}  champions ${attempts.filter((p) => p.champion).length}  cost $${state.costUsd.toFixed(2)}`);

  const families = familyStats(state, maximize).slice(0, 8);
  if (families.length) {
    out.push(line, c.dim("family                                    tried valid improved  best"));
    for (const fam of families) out.push(`${fam.family.padEnd(40).slice(0, 40)}  ${String(fam.attempts).padStart(5)} ${String(fam.valid).padStart(5)} ${String(fam.improvements).padStart(8)}  ${fmt(fam.best)}`);
  }
  const routes = routeTable(state).filter((r) => r.pulls > 0);
  if (routes.length) {
    out.push(line, c.dim("routing (learned)   model successes/pulls avg$"));
    const byRole = new Map<string, string[]>();
    for (const r of routes) {
      const cell = `${r.model.replace(/^claude-/, "")} ${r.wins}/${r.pulls} $${(r.costUsd / Math.max(1, r.pulls)).toFixed(3)}`;
      byRole.set(r.role, [...(byRole.get(r.role) ?? []), cell]);
    }
    for (const [role, cells] of byRole) out.push(`${role.padEnd(11)} ${cells.join(c.dim("  |  "))}`);
  }
  if (state.islands.length > 1) {
    out.push(line, state.islands.map((ids, i) => {
      const best = ids.map((id) => state.programs.find((p) => p.id === id)).filter((p): p is Program => p?.status === "ok")
        .reduce<number | undefined>((b, p) => (b === undefined || better(p.score!, b, maximize) ? p.score : b), undefined);
      return `island ${i}: ${ids.length} progs, best ${fmt(best)}`;
    }).join(c.dim("  │  ")));
  }
  out.push(line);
  for (const p of attempts.slice(-12)) {
    const mark = p.champion ? c.green("★") : p.status === "ok" ? " " : p.status === "duplicate" ? c.yellow("≈") : c.red("✗");
    const score = p.score !== undefined ? fmt(p.score).padStart(10) : p.status.padStart(10);
    const text = `${p.id} ${p.mode.padEnd(9)} ${score}  [${p.family}] ${p.delta || p.idea}`;
    out.push(`${mark} ${text.slice(0, Math.max(40, Math.min(width, 110) - 2))}`);
  }
  if (footer) out.push(line, c.dim(footer));
  return out.map((text) => truncate(text, width)).join("\n");
}

/** Redraw in place on a TTY. */
export function draw(text: string): void {
  process.stdout.write(`\x1b[H\x1b[2J${text}\n`);
}
