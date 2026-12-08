/** Search policy: which program to start from, what to ask for, and whether a result is new.
 *
 *  Techniques (see README for sources):
 *  - island archive with periodic migration (FunSearch / AlphaEvolve)
 *  - rank-weighted parent sampling discounted by child count (ShinkaEvolve)
 *  - novelty rejection of near-duplicate code before evaluation (ShinkaEvolve)
 *  - best-shot inspirations from other islands (FunSearch)
 *  - parent→child change descriptions with outcomes, i.e. contrastive feedback (DeltaEvolve)
 *  - an explore quota that forces untried technique families */
import { better, rng } from "./stats.js";
import type { Mode, Program, SearchConfig, State, Strategy } from "./types.js";

export interface Plan {
  mode: Mode;
  island: number;
  parent: Program;
  second?: Program;
  inspirations: Program[];
}

export function valid(state: State): Program[] {
  return state.programs.filter((program) => program.status === "ok" && program.score !== undefined);
}

export function plan(state: State, strategy: Strategy, config: SearchConfig, maximize: boolean, seed: number): Plan {
  const random = rng(seed);
  const baseline = state.programs.find((program) => program.id === state.baselineId)!;
  const champion = state.programs.find((program) => program.id === state.championId) ?? baseline;
  if (strategy === "independent") return { mode: "independent", island: 0, parent: baseline, inspirations: [] };
  if (strategy === "greedy") return { mode: "refine", island: 0, parent: champion, inspirations: [] };

  const island = state.iteration % state.islands.length;
  const members = state.islands[island]
    .map((id) => state.programs.find((program) => program.id === id))
    .filter((program): program is Program => !!program && program.status === "ok");
  const pool = members.length ? members : [baseline];

  const mix = { refine: 0.6, explore: 0.25, crossover: 0.15, ...config.mix };
  const total = mix.refine + mix.explore + mix.crossover;
  const roll = random() * total;
  let mode: Mode = roll < mix.refine ? "refine" : roll < mix.refine + mix.explore ? "explore" : "crossover";
  const all = valid(state);
  if (mode === "crossover" && new Set(all.map((program) => program.family)).size < 2) mode = "refine";

  const young = mode === "refine" ? youngFreshLineage(state, config.freshRefines ?? 3, maximize) : undefined;
  const parent = young ?? (mode === "explore" ? islandBest(pool, maximize) : sampleParent(pool, maximize, random));
  let second: Program | undefined;
  if (mode === "crossover") {
    const others = all.filter((program) => program.family !== parent.family);
    second = sampleParent(others, maximize, random);
  }
  const k = config.inspirations ?? 2;
  const inspirations = sortByScore(all.filter((program) => program.id !== parent.id && program.id !== second?.id && program.island !== island), maximize)
    .filter(distinctFamilies())
    .slice(0, k);
  return { mode, island, parent, second, inspirations };
}

/** A new fresh-basin lineage cannot compete with an incumbent that has had many more
 *  generations of compute, so its first `reserved` refines are guaranteed: returns the best
 *  member of the newest lineage still owed refines, or undefined. */
export function youngFreshLineage(state: State, reserved: number, maximize: boolean): Program | undefined {
  const roots = state.programs.filter((p) => p.fresh && p.status === "ok" && p.score !== undefined).reverse();
  for (const root of roots) {
    const lineage = state.programs.filter((p) => p.freshRoot === root.id);
    if (lineage.filter((p) => p.mode === "refine").length >= reserved) continue;
    return sortByScore(lineage.filter((p) => p.status === "ok" && p.score !== undefined), maximize)[0] ?? root;
  }
  return undefined;
}

/** Weight ∝ exp(3·rank) / (1 + children): good programs are favored, over-mined ones less so. */
export function sampleParent(pool: Program[], maximize: boolean, random: () => number): Program {
  const sorted = sortByScore(pool, maximize).reverse(); // worst → best
  const weights = sorted.map((program, i) => Math.exp(3 * (sorted.length > 1 ? i / (sorted.length - 1) : 1)) / (1 + program.children));
  const total = weights.reduce((s, w) => s + w, 0);
  let roll = random() * total;
  for (let i = 0; i < sorted.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return sorted[i];
  }
  return sorted[sorted.length - 1];
}

export function sortByScore(programs: Program[], maximize: boolean): Program[] {
  return [...programs].sort((a, b) => (better(a.score!, b.score!, maximize) ? -1 : better(b.score!, a.score!, maximize) ? 1 : 0));
}

function islandBest(pool: Program[], maximize: boolean): Program {
  return sortByScore(pool, maximize)[0];
}

function distinctFamilies(): (program: Program) => boolean {
  const seen = new Set<string>();
  return (program) => (seen.has(program.family) ? false : (seen.add(program.family), true));
}

/** Copy each island's best into the next island (ring topology). */
export function migrate(state: State, maximize: boolean): void {
  if (state.islands.length < 2) return;
  const bests = state.islands.map((ids) => islandBestId(state, ids, maximize));
  bests.forEach((id, i) => {
    const target = state.islands[(i + 1) % state.islands.length];
    if (id && !target.includes(id)) target.push(id);
  });
}

function islandBestId(state: State, ids: string[], maximize: boolean): string | undefined {
  const programs = ids.map((id) => state.programs.find((program) => program.id === id)).filter((p): p is Program => !!p && p.status === "ok");
  return programs.length ? sortByScore(programs, maximize)[0].id : undefined;
}

// ---------- novelty ----------

const shingleCache = new Map<string, Set<string>>();

export function shingles(code: string, k = 5): Set<string> {
  const cached = shingleCache.get(code);
  if (cached) return cached;
  const tokens = code
    .replace(/"""[\s\S]*?"""|'''[\s\S]*?'''|\/\*[\s\S]*?\*\//g, " ")
    .replace(/#[^\n]*|\/\/[^\n]*/g, " ")
    .match(/[A-Za-z_][A-Za-z0-9_]*|\d+(?:\.\d+)?|[^\sA-Za-z0-9_]/g) ?? [];
  const out = new Set<string>();
  for (let i = 0; i + k <= tokens.length; i++) out.add(tokens.slice(i, i + k).join(" "));
  if (!out.size && tokens.length) out.add(tokens.join(" "));
  shingleCache.set(code, out);
  return out;
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size && !b.size) return 1;
  let inter = 0;
  for (const item of a) if (b.has(item)) inter++;
  return inter / (a.size + b.size - inter);
}

/** Highest similarity to any archived program, and which one. */
export function nearest(code: string, archive: Array<{ id: string; code: string }>): { id?: string; similarity: number } {
  const mine = shingles(code);
  let best: { id?: string; similarity: number } = { similarity: 0 };
  for (const other of archive) {
    const similarity = jaccard(mine, shingles(other.code));
    if (similarity > best.similarity) best = { id: other.id, similarity };
  }
  return best;
}

// ---------- family statistics for prompts and reports ----------

export interface FamilyStat { family: string; attempts: number; valid: number; best?: number; improvements: number }

export function familyStats(state: State, maximize: boolean): FamilyStat[] {
  const byFamily = new Map<string, FamilyStat>();
  for (const program of state.programs) {
    if (program.mode === "baseline") continue;
    const stat = byFamily.get(program.family) ?? { family: program.family, attempts: 0, valid: 0, improvements: 0 };
    stat.attempts++;
    if (program.status === "ok" && program.score !== undefined) {
      stat.valid++;
      if (stat.best === undefined || better(program.score, stat.best, maximize)) stat.best = program.score;
      const parent = state.programs.find((p) => p.id === program.parent);
      if (parent?.score !== undefined && better(program.score, parent.score, maximize)) stat.improvements++;
    }
    byFamily.set(program.family, stat);
  }
  return [...byFamily.values()].sort((a, b) => b.attempts - a.attempts);
}
