/** Learned model routing. Nothing is hardcoded about which model does what: you list the models,
 *  and a cost-aware Thompson-sampling bandit learns per role (refine, explore, crossover,
 *  independent, repair) which model yields the most successes per dollar.
 *
 *  - Each (role, model) arm keeps a Beta posterior over its success rate. Statistics from the
 *    same model in other roles act as a weak prior, so a new role starts informed.
 *  - The sampled success rate is divided by relative cost^costWeight: cheap models win when
 *    they do the job, expensive ones must earn their price.
 *  - When the search stalls (no champion for `stallAfter` attempts), cost is ignored for that
 *    pick, so the router pays for quality exactly when cheap attempts stop working.
 *  - `pin` optionally restricts a role to some models; it is still learned among them. */
import { rng } from "./stats.js";
import type { AgentConfig, Mode, State } from "./types.js";

export type Role = Exclude<Mode, "baseline"> | "repair" | "director";

export interface Routing {
  /** Restrict a role to these models (still learned among them). Optional. */
  pin?: Partial<Record<Role, string[]>>;
  /** 0 ignores cost, 1 divides success rate by full relative cost. Default 0.5. */
  costWeight?: number;
  stallAfter?: number;
  /** Relative gain below which a new champion does not count as progress (for stall detection). Default 1e-6. */
  minGain?: number;
  /** Weight of other-role statistics as a prior. Default 0.3. */
  share?: number;
}

export interface Arm { pulls: number; wins: number; costUsd: number }
export interface Pick { model?: string; reason: string }

export const DEFAULT_CLAUDE_MODELS = ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5"];

function arms(state: State, role: Role): Record<string, Arm> {
  return ((state.routes ??= {})[role] ??= {});
}

function totals(state: State, model: string, except?: Role): Arm {
  const out: Arm = { pulls: 0, wins: 0, costUsd: 0 };
  for (const [role, byModel] of Object.entries(state.routes ?? {})) {
    const arm = byModel[model];
    if (!arm || role === except) continue;
    out.pulls += arm.pulls;
    out.wins += arm.wins;
    out.costUsd += arm.costUsd;
  }
  return out;
}

export function pickModel(state: State, agent: AgentConfig, role: Role, iteration: number): Pick {
  const routing = agent.routing ?? {};
  const pool = routing.pin?.[role] ?? agent.models ?? [];
  let pick: Pick;
  if (pool.length === 0) pick = { reason: "agent default" };
  else if (pool.length === 1) pick = { model: pool[0], reason: "only model" };
  else {
    const stall = role !== "repair" && role !== "independent" && stalled(state, routing.stallAfter ?? 8, routing.minGain ?? 1e-6);
    const random = rng(iteration * 104729 + role.length * 7919);
    const costWeight = stall ? 0 : routing.costWeight ?? 0.5;
    const share = routing.share ?? 0.3;
    const avgCost = (m: string) => { const t = totals(state, m); return t.pulls && t.costUsd > 0 ? t.costUsd / t.pulls : undefined; };
    const known = pool.map(avgCost).filter((c): c is number => c !== undefined);
    const cheapest = known.length ? Math.min(...known) : 1;
    let best = pool[0];
    let bestValue = -Infinity;
    for (const model of pool) {
      const own = arms(state, role)[model] ?? { pulls: 0, wins: 0, costUsd: 0 };
      const other = totals(state, model, role);
      const a = 1 + own.wins + share * other.wins;
      const b = 1 + (own.pulls - own.wins) + share * (other.pulls - other.wins);
      const cost = avgCost(model);
      const relCost = cost === undefined ? 1 : Math.max(1, cost / cheapest); // unknown cost: optimistic
      const value = betaSample(a, b, random) / Math.pow(relCost, costWeight);
      if (value > bestValue) { bestValue = value; best = model; }
    }
    pick = { model: best, reason: stall ? `${role}: stalled, cost ignored` : `${role}: learned` };
  }
  if (pick.model) (arms(state, role)[pick.model] ??= { pulls: 0, wins: 0, costUsd: 0 }).pulls++;
  return pick;
}

export function recordOutcome(state: State, role: Role, model: string | undefined, success: boolean, costUsd = 0): void {
  if (!model) return;
  const arm = (arms(state, role)[model] ??= { pulls: 0, wins: 0, costUsd: 0 });
  if (success) arm.wins++;
  arm.costUsd += costUsd;
}

/** No meaningful champion (relative gain >= minGain) in the last `n` attempts. Micro-gains
 *  from polishing one solution do not count, so they cannot hide a stall. */
export function stalled(state: State, n: number, minGain = 1e-6): boolean {
  const attempts = state.programs.filter((p) => p.mode !== "baseline");
  return attempts.length >= n && !attempts.slice(-n).some((p) => p.champion && (p.gain ?? Infinity) >= minGain);
}

/** Beta(a, b) via two Gamma draws (Marsaglia–Tsang). */
export function betaSample(a: number, b: number, random: () => number): number {
  const x = gammaSample(a, random);
  const y = gammaSample(b, random);
  return x / (x + y);
}

function gammaSample(shape: number, random: () => number): number {
  if (shape < 1) return gammaSample(shape + 1, random) * Math.pow(random() || 1e-12, 1 / shape);
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x: number, v: number;
    do {
      const u1 = random() || 1e-12, u2 = random();
      x = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = random();
    if (u < 1 - 0.0331 * x ** 4 || Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}

/** Per-role summary for the dashboard and report. */
export function routeTable(state: State): Array<{ role: string; model: string } & Arm> {
  return Object.entries(state.routes ?? {}).flatMap(([role, byModel]) =>
    Object.entries(byModel).map(([model, arm]) => ({ role, model, ...arm })));
}
