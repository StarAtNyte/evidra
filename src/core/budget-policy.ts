/**
 * Soft, progress-aware campaign budget.
 *
 * The time and token budgets are TARGETS, not cliffs. Wind-down starts around
 * windDownFraction of the target, but slides later while the campaign is still
 * productive (a kept improvement in the last K cycles, an in-flight training job
 * that can still finish, or a high-prior idea waiting). The only hard stop is the
 * ceiling (default 150% of target, for time and for tokens). A campaign may also
 * finish EARLY when it stagnates (no kept result and no resolved evidence in N cycles).
 * Everything here is pure so it can be tested with a fake clock.
 */
export interface BudgetSettings {
  /** "soft" (default): target + sliding wind-down + ceiling. "hard": legacy, the target is the ceiling. */
  mode: "soft" | "hard";
  /** Wind-down starts at this fraction of the target (time or tokens, whichever is further along). Default 0.85. */
  windDownFraction: number;
  /** Hard ceiling as a multiple of the target for wall-clock time. Default 1.5. */
  ceilingFraction: number;
  /** Hard ceiling as a multiple of the token target (tokens/provider cost). Default 1.5. */
  tokenCeilingFraction: number;
  /** Cycles without a kept result and without resolved evidence before an early finish. Default 8. */
  stagnationCycles: number;
  /** A kept improvement within this many recent cycles slides the wind-down later. Default 3. */
  improvementWindow: number;
  /** How far (fraction of target) one slide moves the wind-down start. Default 0.10. */
  slideStepFraction: number;
  /** A waiting hypothesis with a prior score at or above this counts as a reason to keep going. Default 0.6. */
  highPriorScore: number;
}

export const DEFAULT_BUDGET_SETTINGS: BudgetSettings = {
  mode: "soft", windDownFraction: 0.85, ceilingFraction: 1.5, tokenCeilingFraction: 1.5,
  stagnationCycles: 8, improvementWindow: 3, slideStepFraction: 0.1, highPriorScore: 0.6,
};

export function resolveBudgetSettings(partial: Partial<BudgetSettings> | undefined): BudgetSettings {
  const merged = { ...DEFAULT_BUDGET_SETTINGS, ...(partial ?? {}) };
  const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));
  return {
    mode: merged.mode === "hard" ? "hard" : "soft",
    windDownFraction: clamp(merged.windDownFraction, 0.1, 1),
    ceilingFraction: Math.max(1, merged.ceilingFraction),
    tokenCeilingFraction: Math.max(1, merged.tokenCeilingFraction),
    stagnationCycles: Math.max(2, Math.floor(merged.stagnationCycles)),
    improvementWindow: Math.max(1, Math.floor(merged.improvementWindow)),
    slideStepFraction: clamp(merged.slideStepFraction, 0.01, 1),
    highPriorScore: merged.highPriorScore,
  };
}

/** Durable per-campaign state kept on the campaign record (campaign.softBudget). */
export interface SoftBudgetState {
  targetMinutes: number;
  /** Hard stop; campaign.budgetMinutes is kept equal to this so every legacy budget check is the ceiling. */
  ceilingMinutes: number;
  targetTokens?: number;
  ceilingTokens?: number;
  /** Current wind-down start as a fraction of the target; grows when the controller slides it. */
  windDownFraction: number;
  windDownStartedAt?: string;
  slides: Array<{ at: string; elapsedMinutes: number; toFraction: number; reasons: string[] }>;
}

export function initSoftBudget(input: { budgetMinutes: number; agentTokenBudget?: number }, settings: BudgetSettings): SoftBudgetState {
  const hard = settings.mode === "hard";
  const ceilingFraction = hard ? 1 : settings.ceilingFraction;
  const tokens = input.agentTokenBudget && input.agentTokenBudget > 0 ? input.agentTokenBudget : undefined;
  return {
    targetMinutes: input.budgetMinutes,
    ceilingMinutes: Math.round(input.budgetMinutes * ceilingFraction),
    ...(tokens ? { targetTokens: tokens, ceilingTokens: Math.round(tokens * (hard ? 1 : settings.tokenCeilingFraction)) } : {}),
    windDownFraction: settings.windDownFraction,
    slides: [],
  };
}

/**
 * Reconcile the soft state with a campaign.budgetMinutes that an operator changed (`budget add`):
 * the new total becomes the new ceiling and the target is scaled with it.
 */
export function syncSoftBudget(state: SoftBudgetState, budgetMinutes: number, settings: BudgetSettings): SoftBudgetState {
  if (budgetMinutes === state.ceilingMinutes) return state;
  const ceilingFraction = settings.mode === "hard" ? 1 : settings.ceilingFraction;
  return { ...state, ceilingMinutes: budgetMinutes, targetMinutes: Math.round(budgetMinutes / ceilingFraction) };
}

/** One row per controller cycle boundary: cumulative counters from the improvement ledger and training jobs. */
export interface CycleSnapshot { cycle: number; at: string; keptTotal: number; resolvedTotal: number }

export interface JobEta { experimentId?: string; status?: string; etaMinutes: number | null }

export interface BudgetInput {
  settings: BudgetSettings;
  state: SoftBudgetState;
  elapsedMinutes: number;
  tokensUsed: number;
  /** Oldest first, including a snapshot for the current boundary. */
  history: CycleSnapshot[];
  jobs: JobEta[];
  /** Highest prior score among open hypotheses, when any is known. */
  topPriorScore?: number;
  windDownActive: boolean;
}

export type BudgetAction = "continue" | "wind-down" | "stop-at-ceiling" | "early-finish";

export interface BudgetAssessment {
  action: BudgetAction;
  reasons: string[];
  /** When the wind-down start slides, its new fraction of the target. */
  slideToFraction?: number;
  stagnation?: { cycles: number; diagnosis: string };
  usedFraction: number;
  timeFraction: number;
  tokenFraction?: number;
  windDownStartMinutes: number;
  ceilingMinutes: number;
  /** Where the campaign is expected to end (wind-down start or elapsed, plus the longest fitting job), capped at the ceiling. */
  projectedEndMinutes: number;
  /** Why the budget may extend past the target right now (empty when nothing justifies it). */
  extendReasons: string[];
}

/** True when a job's ETA completes before the ceiling. Unknown ETAs never fit. */
export function jobFits(job: JobEta, elapsedMinutes: number, ceilingMinutes: number): boolean {
  return job.etaMinutes !== null && job.etaMinutes !== undefined && elapsedMinutes + job.etaMinutes <= ceilingMinutes;
}

/** Split in-flight jobs into those allowed to finish (ETA fits before the ceiling) and those to suspend. */
export function partitionJobs<T extends JobEta>(jobs: T[], elapsedMinutes: number, ceilingMinutes: number): { keep: T[]; suspend: T[] } {
  const keep: T[] = []; const suspend: T[] = [];
  for (const job of jobs) (jobFits(job, elapsedMinutes, ceilingMinutes) ? keep : suspend).push(job);
  return { keep, suspend };
}

function keptRecently(history: CycleSnapshot[], window: number): boolean {
  if (history.length < 2) return false;
  const latest = history[history.length - 1]!;
  const before = history[Math.max(0, history.length - 1 - window)]!;
  return latest.keptTotal > before.keptTotal;
}

/** Stagnation: no new kept result and no new resolved evidence across the last N cycles. */
export function detectStagnation(history: CycleSnapshot[], cycles: number): { stagnant: boolean; cycles: number } {
  if (history.length < cycles + 1) return { stagnant: false, cycles: 0 };
  const latest = history[history.length - 1]!;
  const before = history[history.length - 1 - cycles]!;
  return { stagnant: latest.keptTotal === before.keptTotal && latest.resolvedTotal === before.resolvedTotal, cycles };
}

export function assessBudget(input: BudgetInput): BudgetAssessment {
  const { settings, state, elapsedMinutes, tokensUsed } = input;
  const timeFraction = state.targetMinutes > 0 ? elapsedMinutes / state.targetMinutes : 1;
  const tokenFraction = state.targetTokens ? tokensUsed / state.targetTokens : undefined;
  const usedFraction = Math.max(timeFraction, tokenFraction ?? 0);
  const windDownStartMinutes = state.windDownFraction * state.targetMinutes;
  const longestFitting = Math.max(0, ...partitionJobs(input.jobs, elapsedMinutes, state.ceilingMinutes).keep.map((job) => job.etaMinutes ?? 0));
  const base = {
    usedFraction, timeFraction, ...(tokenFraction === undefined ? {} : { tokenFraction }), windDownStartMinutes, ceilingMinutes: state.ceilingMinutes,
  };
  const projected = (anchor: number): number => Math.min(state.ceilingMinutes, Math.max(anchor, elapsedMinutes) + longestFitting);

  // Hard stop: the only thing that ends a campaign irrespective of progress.
  const timeCeiling = elapsedMinutes >= state.ceilingMinutes;
  const tokenCeiling = Boolean(state.ceilingTokens && tokensUsed >= state.ceilingTokens);
  if (timeCeiling || tokenCeiling) {
    return { ...base, action: "stop-at-ceiling", reasons: [timeCeiling ? `time ceiling reached (${Math.round(elapsedMinutes)}/${state.ceilingMinutes} min)` : `token ceiling reached (${tokensUsed}/${state.ceilingTokens})`], projectedEndMinutes: elapsedMinutes, extendReasons: [] };
  }
  // Early finish is as valid as running out of budget; during wind-down the closing steps are already running.
  if (!input.windDownActive) {
    const stagnation = detectStagnation(input.history, settings.stagnationCycles);
    const credibleJob = input.jobs.some((job) => jobFits(job, elapsedMinutes, state.ceilingMinutes));
    if (stagnation.stagnant && !credibleJob) {
      const diagnosis = `No kept result and no resolved evidence in the last ${stagnation.cycles} cycles (${Math.round(usedFraction * 100)}% of the target used). Remaining hypotheses are not producing evidence; finishing early rather than burning budget.`;
      return { ...base, action: "early-finish", reasons: [diagnosis], stagnation: { cycles: stagnation.cycles, diagnosis }, projectedEndMinutes: elapsedMinutes, extendReasons: [] };
    }
  }
  if (input.windDownActive) return { ...base, action: "wind-down", reasons: ["wind-down in progress"], projectedEndMinutes: projected(elapsedMinutes), extendReasons: [] };

  const extendReasons: string[] = [];
  if (settings.mode === "soft") {
    if (keptRecently(input.history, settings.improvementWindow)) extendReasons.push(`a kept improvement landed in the last ${settings.improvementWindow} cycles`);
    const fitting = input.jobs.filter((job) => jobFits(job, elapsedMinutes, state.ceilingMinutes));
    if (fitting.length) extendReasons.push(`${fitting.length} training/eval job(s) in flight with an ETA that fits before the ceiling (longest ${Math.round(Math.max(...fitting.map((job) => job.etaMinutes ?? 0)))} min)`);
    if (input.topPriorScore !== undefined && input.topPriorScore >= settings.highPriorScore) extendReasons.push(`a high-prior hypothesis is waiting (prior ${input.topPriorScore.toFixed(2)} >= ${settings.highPriorScore})`);
  }
  const reached = usedFraction >= state.windDownFraction;
  if (!reached) return { ...base, action: "continue", reasons: [], projectedEndMinutes: projected(Math.max(windDownStartMinutes, elapsedMinutes)), extendReasons };
  if (extendReasons.length) {
    const toFraction = Math.min(state.ceilingMinutes / state.targetMinutes, Math.max(state.windDownFraction, usedFraction) + settings.slideStepFraction);
    // Never slide the start past the point where closing has room before the ceiling.
    if (toFraction * state.targetMinutes < state.ceilingMinutes - 1e-9) {
      return { ...base, action: "continue", reasons: [`wind-down slid to ${(toFraction * 100).toFixed(0)}% of target: ${extendReasons.join("; ")}`], slideToFraction: toFraction, projectedEndMinutes: projected(toFraction * state.targetMinutes), extendReasons };
    }
  }
  return { ...base, action: "wind-down", reasons: [`reached ${(state.windDownFraction * 100).toFixed(0)}% of the budget target (${(usedFraction * 100).toFixed(0)}% used)${extendReasons.length ? "; nothing left to slide into" : "; no progress signal justifies extending"}`], projectedEndMinutes: projected(elapsedMinutes), extendReasons };
}

/** Compact one-line budget display for `daemon status`. */
export function formatBudgetLine(input: { state?: SoftBudgetState; elapsedMinutes: number; tokensUsed: number; assessment?: BudgetAssessment; windDownActive?: boolean }): string {
  const { state, assessment } = input;
  if (!state) return `${Math.round(input.elapsedMinutes)} min · ${input.tokensUsed} tokens`;
  const parts = [
    `target ${state.targetMinutes} min${state.targetTokens ? ` / ${state.targetTokens} tok` : ""}`,
    `used ${Math.round(input.elapsedMinutes)} min${state.targetTokens ? ` / ${input.tokensUsed} tok` : ` · ${input.tokensUsed} tok`}`,
    `ceiling ${state.ceilingMinutes} min${state.ceilingTokens ? ` / ${state.ceilingTokens} tok` : ""}`,
  ];
  if (assessment) parts.push(`projected end ~${Math.round(assessment.projectedEndMinutes)} min`);
  parts.push(input.windDownActive ? "WIND-DOWN active" : `wind-down at ${Math.round(state.windDownFraction * state.targetMinutes)} min`);
  const why = assessment?.extendReasons.length ? `may extend: ${assessment.extendReasons.join("; ")}` : assessment?.stagnation ? `stagnating: ${assessment.stagnation.diagnosis}` : "no reason to extend";
  return `${parts.join(" · ")}\n           ${why}`;
}
