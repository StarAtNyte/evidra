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
  /** Early finish needs at least this many EVALUATED experiments (a metric was recorded) in the campaign. Default 6. */
  minEvaluatedExperiments: number;
  /** Cycles to wait after the director-idle intervention before an idle campaign may finish early. Default 3. */
  idleGraceCycles: number;
  /** How far (fraction of target) one slide moves the wind-down start. Default 0.10. */
  slideStepFraction: number;
  /** A waiting hypothesis with a prior score at or above this counts as a reason to keep going. Default 0.6. */
  highPriorScore: number;
}

export const DEFAULT_BUDGET_SETTINGS: BudgetSettings = {
  mode: "soft", windDownFraction: 0.85, ceilingFraction: 1.5, tokenCeilingFraction: 1.5,
  stagnationCycles: 8, minEvaluatedExperiments: 6, idleGraceCycles: 3, improvementWindow: 3, slideStepFraction: 0.1, highPriorScore: 0.6,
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
    minEvaluatedExperiments: Math.max(1, Math.floor(merged.minEvaluatedExperiments)),
    idleGraceCycles: Math.max(1, Math.floor(merged.idleGraceCycles)),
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
  /** Set once by the compounding-bug migration: what was stored before the target was restored. */
  migratedFrom?: { targetMinutes: number; ceilingMinutes: number };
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

/**
 * Idempotent derivation of the soft state for a (re)started controller. The user's target (softBudget.targetMinutes) and the
 * derived ceiling (softBudget.ceilingMinutes === campaign.budgetMinutes) are separate persisted fields: a saved state is only
 * ever re-synced, never re-derived from the ceiling, so any number of resumes/restarts/takeovers leaves it unchanged.
 */
export function reconcileSoftBudget(input: { saved?: SoftBudgetState; budgetMinutes: number; agentTokenBudget?: number; firstRecordedBudgetMinutes?: number }, settings: BudgetSettings): SoftBudgetState {
  if (!input.saved) return initSoftBudget({ budgetMinutes: input.budgetMinutes, agentTokenBudget: input.agentTokenBudget }, settings);
  const restored = restoreCompoundedTarget(input.saved, input.firstRecordedBudgetMinutes, settings);
  // A migrated state is authoritative: campaign.budgetMinutes (the damaged ceiling) is rewritten from it by the caller.
  return restored !== input.saved ? restored : syncSoftBudget(input.saved, input.budgetMinutes, settings);
}

/**
 * Migration for campaigns damaged by the compounding bug (each resume re-derived ceiling = fraction * ceiling, so the "target"
 * became 1.5x, 2.25x, ... of what the operator asked for). When the first recorded budget F is known and the stored target is
 * F * ceilingFraction^k (k >= 1), restore the target to F and the ceiling to F * ceilingFraction. Operator extensions do not
 * match that geometric chain, so they are left alone.
 */
export function restoreCompoundedTarget(state: SoftBudgetState, firstRecorded: number | undefined, settings: BudgetSettings): SoftBudgetState {
  const fraction = settings.mode === "hard" ? 1 : settings.ceilingFraction;
  if (!firstRecorded || firstRecorded <= 0 || fraction <= 1 || state.targetMinutes <= firstRecorded || Math.abs(state.ceilingMinutes - Math.round(state.targetMinutes * fraction)) > 1) return state;
  let expected = firstRecorded;
  for (let step = 0; step < 12 && expected < state.targetMinutes * 1.001; step += 1) {
    expected = Math.round(expected * fraction);
    if (Math.abs(expected - state.targetMinutes) <= 1) return { ...state, targetMinutes: firstRecorded, ceilingMinutes: Math.round(firstRecorded * fraction), migratedFrom: { targetMinutes: state.targetMinutes, ceilingMinutes: state.ceilingMinutes } };
  }
  return state;
}

/** Controller state that must survive a resume/restart/takeover; rebuilding a campaign record without it caused the compounding bug. */
export function durableControllerFields<T extends { softBudget?: unknown; windDown?: unknown; idleIntervention?: unknown }>(saved: T): Pick<T, "softBudget" | "windDown" | "idleIntervention"> {
  return { ...(saved.softBudget ? { softBudget: saved.softBudget } : {}), ...(saved.windDown ? { windDown: saved.windDown } : {}), ...(saved.idleIntervention ? { idleIntervention: saved.idleIntervention } : {}) } as Pick<T, "softBudget" | "windDown" | "idleIntervention">;
}

/** Operator `budget add N`: the target and the ceiling both move by exactly N minutes, so repeated extension never compounds. */
export function extendSoftBudget(state: SoftBudgetState, additionalMinutes: number, _settings?: BudgetSettings): SoftBudgetState {
  return { ...state, targetMinutes: state.targetMinutes + additionalMinutes, ceilingMinutes: state.ceilingMinutes + additionalMinutes };
}

/** The earliest campaign budget on record (events written before the soft budget existed carry the operator's own number). */
export function firstRecordedBudgetMinutes(events: ReadonlyArray<{ payload: unknown }>, startedAt?: string): number | undefined {
  for (const event of events) {
    const payload = event.payload as { budgetMinutes?: unknown; startedAt?: unknown; softBudget?: { targetMinutes?: unknown } } | undefined;
    if (!payload || typeof payload.budgetMinutes !== "number" || !(payload.budgetMinutes > 0)) continue;
    if (startedAt && payload.startedAt !== undefined && payload.startedAt !== startedAt) continue;
    const target = payload.softBudget?.targetMinutes;
    return typeof target === "number" && target > 0 ? target : payload.budgetMinutes;
  }
  return undefined;
}

/** One row per controller cycle boundary: cumulative counters from the improvement ledger and training jobs. */
export interface CycleSnapshot { cycle: number; at: string; keptTotal: number; resolvedTotal: number; /** Experiments with a recorded metric so far; absent on snapshots written by older versions. */ evaluatedTotal?: number }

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
  /** Set once the controller has already run the director-idle intervention (see idle-policy). */
  idleIntervention?: { cycle: number; evaluatedTotal: number };
}

export type BudgetAction = "continue" | "wind-down" | "stop-at-ceiling" | "early-finish" | "idle-intervene";

export interface BudgetAssessment {
  action: BudgetAction;
  reasons: string[];
  /** When the wind-down start slides, its new fraction of the target. */
  slideToFraction?: number;
  stagnation?: { cycles: number; diagnosis: string };
  /** The director produced no evaluated experiment across the stagnation window. */
  idle?: { cycles: number; diagnosis: string; evaluatedTotal: number; intervened: boolean };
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
      const latest = input.history[input.history.length - 1]!;
      const before = input.history[input.history.length - 1 - stagnation.cycles]!;
      const evaluatedTotal = latest.evaluatedTotal;
      const idleWindow = evaluatedTotal !== undefined && before.evaluatedTotal !== undefined && evaluatedTotal - before.evaluatedTotal <= 0;
      if (idleWindow) {
        const idleDiagnosis = `Director idle: no experiment was evaluated in the last ${stagnation.cycles} cycles (${evaluatedTotal} evaluated in the whole campaign, ${Math.round(usedFraction * 100)}% of the target used). The cycles produced proposals or inspections but no runnable experiment, so there is no evidence to judge the search by.`;
        const idle = { cycles: stagnation.cycles, diagnosis: idleDiagnosis, evaluatedTotal: evaluatedTotal!, intervened: Boolean(input.idleIntervention) };
        const iv = input.idleIntervention;
        if (!iv) return { ...base, action: "idle-intervene", reasons: [idleDiagnosis], idle, projectedEndMinutes: elapsedMinutes, extendReasons: [] };
        const cyclesSince = input.history.filter((entry) => entry.cycle > iv.cycle).length;
        if (cyclesSince >= settings.idleGraceCycles && evaluatedTotal! <= iv.evaluatedTotal) {
          const diagnosis = `${idleDiagnosis} Idle persisted for ${cyclesSince} cycle(s) after the intervention at cycle ${iv.cycle} (cooldowns relaxed, the director re-asked with the idle reason); finishing early.`;
          return { ...base, action: "early-finish", reasons: [diagnosis], stagnation: { cycles: stagnation.cycles, diagnosis }, idle: { ...idle, diagnosis }, projectedEndMinutes: elapsedMinutes, extendReasons: [] };
        }
        // Inside the grace period: keep going so the intervention has a chance to produce an experiment.
        return { ...base, action: "continue", reasons: [`director idle; intervention at cycle ${iv.cycle}, ${cyclesSince}/${settings.idleGraceCycles} grace cycle(s) used`], idle, projectedEndMinutes: projected(elapsedMinutes), extendReasons: [] };
      }
      // Snapshots from before experiment counting existed carry no evaluated count; they keep the old cycle-based rule.
      const enough = evaluatedTotal === undefined || evaluatedTotal >= settings.minEvaluatedExperiments;
      if (enough) {
        const diagnosis = `No kept result and no resolved evidence in the last ${stagnation.cycles} cycles${evaluatedTotal === undefined ? "" : ` (${evaluatedTotal} experiments evaluated)`} (${Math.round(usedFraction * 100)}% of the target used). Remaining hypotheses are not producing evidence; finishing early rather than burning budget.`;
        return { ...base, action: "early-finish", reasons: [diagnosis], stagnation: { cycles: stagnation.cycles, diagnosis }, projectedEndMinutes: elapsedMinutes, extendReasons: [] };
      }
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
