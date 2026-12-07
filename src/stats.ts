/** Small, dependency-free statistics used by the champion gate. */

/** Deterministic PRNG (mulberry32) so gates are reproducible. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function mean(xs: number[]): number {
  return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : NaN;
}

export function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export interface PairedResult {
  n: number;
  meanDiff: number;
  lower: number;
  upper: number;
  wins: number;
  losses: number;
}

/** Paired bootstrap of the per-unit improvement of `candidate` over `reference`.
 *  Differences are oriented so positive always means "better". Returns the one-sided
 *  lower bound at `confidence` and the matching upper bound. */
export function pairedBootstrap(
  candidate: Record<string, number>,
  reference: Record<string, number>,
  maximize: boolean,
  confidence = 0.9,
  resamples = 2000,
  seed = 7,
): PairedResult | undefined {
  const diffs: number[] = [];
  for (const [id, c] of Object.entries(candidate)) {
    const r = reference[id];
    if (Number.isFinite(c) && Number.isFinite(r)) diffs.push(maximize ? c - r : r - c);
  }
  if (diffs.length < 5) return undefined;
  const rand = rng(seed);
  const means: number[] = [];
  for (let b = 0; b < resamples; b++) {
    let s = 0;
    for (let i = 0; i < diffs.length; i++) s += diffs[Math.floor(rand() * diffs.length)];
    means.push(s / diffs.length);
  }
  means.sort((a, b) => a - b);
  return {
    n: diffs.length,
    meanDiff: mean(diffs),
    lower: quantile(means, 1 - confidence),
    upper: quantile(means, confidence),
    wins: diffs.filter((d) => d > 1e-12).length,
    losses: diffs.filter((d) => d < -1e-12).length,
  };
}

/** True when a is strictly better than b in the given direction. */
export function better(a: number, b: number, maximize: boolean): boolean {
  return maximize ? a > b : a < b;
}

/** UCB1 pick among arms; unpulled arms first. */
export function ucb1(stats: Record<string, { pulls: number; wins: number }>, arms: string[]): string {
  const fresh = arms.find((arm) => !stats[arm] || stats[arm].pulls === 0);
  if (fresh) return fresh;
  const total = arms.reduce((s, arm) => s + stats[arm].pulls, 0);
  let best = arms[0];
  let bestValue = -Infinity;
  for (const arm of arms) {
    const { pulls, wins } = stats[arm];
    const value = wins / pulls + Math.sqrt((2 * Math.log(total)) / pulls);
    if (value > bestValue) { bestValue = value; best = arm; }
  }
  return best;
}

const BARS = "▁▂▃▄▅▆▇█";
export function sparkline(values: number[], width = 40): string {
  if (!values.length) return "";
  const step = Math.max(1, Math.ceil(values.length / width));
  const sampled = values.filter((_, i) => i % step === 0 || i === values.length - 1);
  const lo = Math.min(...sampled);
  const hi = Math.max(...sampled);
  return sampled.map((v) => BARS[hi === lo ? 3 : Math.round(((v - lo) / (hi - lo)) * (BARS.length - 1))]).join("");
}
