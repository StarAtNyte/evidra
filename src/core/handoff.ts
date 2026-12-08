import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ResearchStore } from "./store.js";
import { campaignElapsedMinutes } from "./campaign.js";
import { campaignAgentTokens } from "./usage.js";
import { readImprovementLedger, type ImprovementEntry } from "./improvement-ledger.js";
import { championExperimentIds } from "./ratchet.js";
import { listTraining, trainingBriefs, type TrainingState } from "./training.js";
import { assessBudget, resolveBudgetSettings, type BudgetAssessment, type CycleSnapshot, type SoftBudgetState } from "./budget-policy.js";

/**
 * The durable handoff: everything a successor session (human or agent) needs to continue a campaign without the
 * session that ran it. Written at every wind-down, on SIGTERM/stop, on stale-heartbeat takeover and at the ceiling.
 * HANDOFF.json is machine-readable; FINAL_REPORT.md is the same content for people.
 */
export interface HandoffJob { experimentId: string; status: string; elapsedMinutes: number; timeoutMinutes: number; checkpointDir: string; outputPath: string; resumeToken?: string; resumeCommand?: string; suspendReason?: string; failure?: string }
export interface HandoffEvidenceRow { experimentId: string; title?: string; family?: string; techniqueClass: string; stage: string; verdict: string; accepted: boolean; improvement?: number | null; ci?: { lower: number; upper: number; confidence: number; matched: number }; reason: string }
export interface HandoffHoldout { experimentId: string; metric: number | null; reference: number | null; kept: boolean | null; closing: boolean }

export interface Handoff {
  schemaVersion: 1;
  writtenAt: string;
  /** Why it was written: wind-down, sigterm, takeover, ceiling, early-finish, completed, manual. */
  reason: string;
  projectRoot: string;
  stateDirectory: string;
  campaign?: { status?: string; goal?: string; startedAt?: string; cycle?: number; step?: string | null; windDown?: { startedAt: string; reasons: string[] }; idleIntervention?: { cycle: number; at: string; evaluatedTotal: number; diagnosis: string; actions: string[] } };
  metric?: { name: string; direction: "maximize" | "minimize" };
  budget?: { mode: string; target: SoftBudgetState | { targetMinutes: number }; usedMinutes: number; tokensUsed: number; slides: SoftBudgetState["slides"]; assessment?: Pick<BudgetAssessment, "action" | "reasons" | "projectedEndMinutes" | "extendReasons" | "usedFraction"> };
  champion?: {
    experimentId: string; metric: number | null; idea?: string; worktree?: string; weights?: string;
    pairedCi?: HandoffEvidenceRow["ci"]; ledgerVerdict?: string; holdout: HandoffHoldout[]; independentlyConfirmed: boolean;
    /** True only when the promotion gates passed (kept by the paired ratchet, holdout not regressed, validation not rejected). Nothing is ever submitted externally. */
    submissionCandidate: boolean; gateNotes: string[];
  };
  nearMisses: Array<HandoffEvidenceRow & { holdout?: HandoffHoldout }>;
  ledgerByClass: Record<string, { kept: number; refuted: number; inconclusive: number; unevaluated: number; examples: Array<Pick<HandoffEvidenceRow, "experimentId" | "title" | "verdict" | "improvement" | "reason">> }>;
  jobs: { inFlight: HandoffJob[]; suspended: HandoffJob[]; completed: HandoffJob[]; failed: HandoffJob[] };
  openHypotheses: Array<{ id: string; title: string; family?: string; priorScore?: number; expectedDelta?: number; needsTraining?: boolean }>;
  candidateArtifacts: Array<{ kind: string; path: string; exists: boolean }>;
  finalize?: { exitCode: number | null; finishedAt?: string; experimentId?: string };
  nextActions: string[];
  resume: { command: string[]; display: string; fromHandoff: string };
}

export const handoffPath = (stateDirectory: string): string => join(stateDirectory, "HANDOFF.json");
export const finalReportPath = (stateDirectory: string): string => join(stateDirectory, "FINAL_REPORT.md");

function writeAtomic(path: string, text: string): void {
  mkdirSync(join(path, ".."), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, path);
}

function readJson<T>(path: string): T | undefined { try { return JSON.parse(readFileSync(path, "utf8")) as T; } catch { return undefined; } }

/** Prior score of a hypothesis payload in [0, 1], when it carries one. */
export function hypothesisPriorScore(payload: Record<string, unknown> | undefined): number | undefined {
  if (!payload) return undefined;
  for (const key of ["priorScore", "priorityScore", "probabilityOfSuccess"]) {
    const value = payload[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return undefined;
}

function jobView(state: TrainingState): HandoffJob {
  return {
    experimentId: state.experimentId, status: state.status, elapsedMinutes: Math.round(state.priorSeconds / 60), timeoutMinutes: state.timeoutMinutes,
    checkpointDir: state.checkpointDir, outputPath: state.outputPath,
    ...(state.suspended ? { resumeToken: state.suspended.resumeToken, resumeCommand: state.suspended.resumeCommand, suspendReason: state.suspended.reason } : {}),
    ...(state.failure ? { failure: `${state.failure.cls}: ${state.failure.reason}` } : {}),
  };
}

const REFUTING = new Set(["no_gain", "regressed", "holdout_regressed", "replication_holdout_disagrees"]);

export function resumeCommandFor(stateDirectory: string): string[] {
  const config = readJson<{ startArgs?: string[] }>(join(stateDirectory, "daemon", "config.json"));
  const base = (config?.startArgs ?? []).filter((arg) => arg !== "--resume" && arg !== "--skip-baseline");
  return ["challenge", "start", ...base, "--resume", "--skip-baseline"];
}

/** Highest prior score among hypotheses no experiment has consumed yet. */
export function topOpenPriorScore(store: ResearchStore, since?: string): number | undefined {
  const consumed = new Set(store.experiments().map((row) => String((row.payload as { hypothesisId?: unknown }).hypothesisId ?? "")));
  const scores = store.hypotheses().filter((row) => !consumed.has(row.id) && (!since || row.createdAt >= since)).map((row) => hypothesisPriorScore(row.payload as Record<string, unknown>)).filter((value): value is number => value !== undefined);
  return scores.length ? Math.max(...scores) : undefined;
}

/** Snapshots recorded at each controller cycle boundary (event budget.cycle.snapshot). */
export function readCycleHistory(store: ResearchStore, campaignStartedAt: string | undefined): CycleSnapshot[] {
  return store.eventsByType("budget.cycle.snapshot")
    .map((event) => event.payload as CycleSnapshot & { campaignStartedAt?: string })
    .filter((payload) => !campaignStartedAt || payload.campaignStartedAt === campaignStartedAt)
    .map(({ cycle, at, keptTotal, resolvedTotal, evaluatedTotal }) => ({ cycle, at, keptTotal, resolvedTotal, ...(typeof evaluatedTotal === "number" ? { evaluatedTotal } : {}) }));
}

/** Experiments of this campaign that produced a metric (a recorded stage result with a finite metric). */
export function countEvaluatedExperiments(store: ResearchStore, campaignStartedAt: string | undefined): number {
  const evaluated = new Set<string>();
  for (const event of store.eventsByType("experiment.stage.result_recorded")) {
    if (campaignStartedAt && event.createdAt < campaignStartedAt) continue;
    const payload = event.payload as { experimentId?: unknown; metric?: unknown };
    if (typeof payload.metric === "number" && Number.isFinite(payload.metric)) evaluated.add(String(payload.experimentId ?? event.createdAt));
  }
  return evaluated.size;
}

/** Cumulative kept / resolved counters from the improvement ledger and finished training jobs. */
export function progressCounters(stateDirectory: string, root: string, campaignStartedAt: string | undefined): { keptTotal: number; resolvedTotal: number } {
  const entries = readImprovementLedger(stateDirectory).filter((entry) => !campaignStartedAt || !entry.campaignStartedAt || entry.campaignStartedAt === campaignStartedAt);
  const kept = entries.filter((entry) => entry.accepted && entry.stage === "full").length;
  const trainingResolved = listTraining(root).filter((state) => state.status === "completed" || state.status === "failed").length;
  return { keptTotal: kept, resolvedTotal: entries.length + trainingResolved };
}

export interface CollectInput { root: string; stateDirectory: string; statePath: string; reason: string; now?: Date }

/** Gather the full handoff from durable state only (no live process, no adapter, no session). */
export function collectHandoff(input: CollectInput): Handoff {
  const now = input.now ?? new Date();
  const competition = readJson<{ metric?: { name?: string; direction?: string }; evaluator?: { holdoutCommand?: unknown }; budget?: Record<string, unknown>; submission?: { finalizeCommand?: unknown }; workspacePath?: string }>(join(input.root, "competition.json"));
  const metric = competition?.metric?.name ? { name: competition.metric.name, direction: (competition.metric.direction === "minimize" ? "minimize" : "maximize") as "maximize" | "minimize" } : undefined;
  const holdoutConfigured = Boolean(competition?.evaluator?.holdoutCommand);
  const jobsAll = listTraining(input.root);
  const handoff: Handoff = {
    schemaVersion: 1, writtenAt: now.toISOString(), reason: input.reason, projectRoot: input.root, stateDirectory: input.stateDirectory,
    ...(metric ? { metric } : {}),
    nearMisses: [], ledgerByClass: {}, jobs: { inFlight: [], suspended: [], completed: [], failed: [] }, openHypotheses: [], candidateArtifacts: [], nextActions: [],
    resume: { command: [], display: "", fromHandoff: "evidra resume --from-handoff" },
  };
  for (const state of jobsAll) {
    const bucket = state.status === "queued" || state.status === "running" ? "inFlight" : state.status === "suspended" ? "suspended" : state.status === "completed" ? "completed" : "failed";
    handoff.jobs[bucket].push(jobView(state));
  }
  const command = resumeCommandFor(input.stateDirectory);
  handoff.resume = { command, display: `evidra ${command.join(" ")}`, fromHandoff: "evidra resume --from-handoff" };

  if (!existsSync(input.statePath)) { handoff.nextActions = ["No campaign state found; start one with `evidra challenge start` (or `evidra daemon install`)."]; return handoff; }
  const store = new ResearchStore(input.statePath);
  try {
    const campaign = store.campaign() as (Record<string, unknown> & { status?: string; goal?: string; startedAt?: string; currentCycle?: number; softBudget?: SoftBudgetState; windDown?: { startedAt: string; reasons: string[] }; idleIntervention?: { cycle: number; at: string; evaluatedTotal: number; diagnosis: string; actions: string[] }; budgetMinutes?: number; runtime?: { agentTokenBudget?: number } }) | undefined;
    const startedAt = campaign?.startedAt;
    if (campaign) handoff.campaign = { status: campaign.status, goal: campaign.goal, startedAt, cycle: campaign.currentCycle, step: store.schedulerState().currentStep, ...(campaign.windDown ? { windDown: campaign.windDown } : {}), ...(campaign.idleIntervention ? { idleIntervention: campaign.idleIntervention } : {}) };
    // Budget.
    if (campaign && startedAt) {
      const settings = resolveBudgetSettings(competition?.budget as never);
      const elapsed = campaignElapsedMinutes(campaign as Parameters<typeof campaignElapsedMinutes>[0], now.getTime());
      const tokens = campaignAgentTokens(store.eventsByType("research.agent.usage"), startedAt);
      const soft = campaign.softBudget;
      const briefs = trainingBriefs(input.root, now.getTime());
      const assessment = soft ? assessBudget({ settings, state: soft, elapsedMinutes: elapsed, tokensUsed: tokens, history: readCycleHistory(store, startedAt), jobs: briefs.map((b) => ({ experimentId: b.experimentId, etaMinutes: b.etaMinutes })), windDownActive: Boolean(campaign.windDown) }) : undefined;
      handoff.budget = { mode: settings.mode, target: soft ?? { targetMinutes: campaign.budgetMinutes ?? 0 }, usedMinutes: Math.round(elapsed), tokensUsed: tokens, slides: soft?.slides ?? [], ...(assessment ? { assessment: { action: assessment.action, reasons: assessment.reasons, projectedEndMinutes: assessment.projectedEndMinutes, extendReasons: assessment.extendReasons, usedFraction: assessment.usedFraction } } : {}) };
    }
    // Ledger.
    const ledger: ImprovementEntry[] = readImprovementLedger(input.stateDirectory).filter((entry) => !startedAt || !entry.campaignStartedAt || entry.campaignStartedAt === startedAt);
    const experiments = store.experiments();
    const hypothesesById = new Map(store.hypotheses().map((row) => [row.id, row.payload as Record<string, unknown>]));
    const experimentById = new Map(experiments.map((row) => [row.id, row.payload as Record<string, unknown>]));
    const titleOf = (id: string): string | undefined => {
      const hypothesisId = experimentById.get(id)?.hypothesisId;
      const title = typeof hypothesisId === "string" ? hypothesesById.get(hypothesisId)?.title : undefined;
      return typeof title === "string" ? title : undefined;
    };
    const rowOf = (entry: ImprovementEntry): HandoffEvidenceRow => ({
      experimentId: entry.experimentId, title: entry.title ?? titleOf(entry.experimentId), family: entry.family, techniqueClass: entry.techniqueClass ?? entry.family ?? "unclassified",
      stage: entry.stage, verdict: entry.verdict, accepted: entry.accepted, improvement: entry.improvement,
      ...(entry.ci ? { ci: { lower: entry.ci.lower, upper: entry.ci.upper, confidence: entry.ci.confidence, matched: entry.ci.matched } } : {}), reason: entry.reason.slice(0, 240),
    });
    for (const entry of ledger) {
      const row = rowOf(entry);
      const bucket = (handoff.ledgerByClass[row.techniqueClass] ??= { kept: 0, refuted: 0, inconclusive: 0, unevaluated: 0, examples: [] });
      if (entry.accepted && entry.stage === "full") bucket.kept += 1;
      else if (REFUTING.has(entry.verdict)) bucket.refuted += 1;
      else bucket.inconclusive += 1;
      if (bucket.examples.length < 4) bucket.examples.push({ experimentId: row.experimentId, title: row.title, verdict: row.verdict, improvement: row.improvement, reason: row.reason });
    }
    // Unevaluated (never finished training / infrastructure / resource): not evidence against the idea.
    for (const event of store.eventsByType("experiment.training.failed")) {
      const id = String((event.payload as { experimentId?: unknown }).experimentId ?? "");
      const family = String((hypothesesById.get(String(experimentById.get(id)?.hypothesisId ?? ""))?.formulationFamily ?? "trained-model"));
      (handoff.ledgerByClass[family] ??= { kept: 0, refuted: 0, inconclusive: 0, unevaluated: 0, examples: [] }).unevaluated += 1;
    }
    for (const job of jobsAll.filter((state) => state.status === "suspended")) {
      const family = String((hypothesesById.get(String(experimentById.get(job.experimentId)?.hypothesisId ?? ""))?.formulationFamily ?? "trained-model"));
      (handoff.ledgerByClass[family] ??= { kept: 0, refuted: 0, inconclusive: 0, unevaluated: 0, examples: [] }).unevaluated += 1;
    }
    // Holdout evidence.
    const holdouts: HandoffHoldout[] = [...store.eventsByType("experiment.holdout.completed").map((e) => ({ e, closing: false })), ...store.eventsByType("experiment.holdout.closing").map((e) => ({ e, closing: true }))]
      .filter(({ e }) => !startedAt || e.createdAt >= startedAt)
      .map(({ e, closing }) => { const p = e.payload as { experimentId?: string; metric?: number | null; reference?: number | null; kept?: boolean | null }; return { experimentId: String(p.experimentId ?? ""), metric: p.metric ?? null, reference: p.reference ?? null, kept: p.kept ?? null, closing }; })
      .filter((row) => row.experimentId && row.experimentId !== "original");
    // Champion.
    const championId = championExperimentIds(store, startedAt).at(-1);
    if (championId) {
      const champEvent = store.eventsByType("experiment.champion.updated").filter((e) => (e.payload as { experimentId?: string }).experimentId === championId).at(-1);
      const champPayload = champEvent?.payload as { metric?: number } | undefined;
      const fullEntry = [...ledger].reverse().find((entry) => entry.experimentId === championId && entry.stage === "full" && entry.accepted);
      const championHoldout = holdouts.filter((row) => row.experimentId === championId);
      const replicationOk = store.eventsByType("experiment.autonomous.replication.completed").some((e) => { const p = e.payload as { parentId?: string; exitCode?: number; independent?: boolean }; return p.parentId === championId && p.exitCode === 0 && p.independent !== false; })
        || store.eventsByType("experiment.validation.reassessed").some((e) => { const p = e.payload as { experimentId?: string; acceptance?: { accepted?: boolean } }; return p.experimentId === championId && p.acceptance?.accepted === true; });
      const validation = store.eventsByType("experiment.validation.assessed").filter((e) => (e.payload as { experimentId?: string }).experimentId === championId).at(-1)?.payload as { acceptance?: { accepted?: boolean } } | undefined;
      const gateNotes: string[] = [];
      const ratchetKept = Boolean(fullEntry);
      if (!ratchetKept) gateNotes.push("no accepted paired-ratchet entry for the champion in the ledger");
      const holdoutRow = championHoldout.at(-1);
      const holdoutOk = !holdoutConfigured || (holdoutRow !== undefined && holdoutRow.kept !== false);
      if (holdoutConfigured && !holdoutRow) gateNotes.push("holdout configured but not yet run on the champion");
      if (holdoutRow && holdoutRow.kept === false) gateNotes.push("holdout regressed");
      const validationOk = validation?.acceptance?.accepted !== false;
      if (!validationOk) gateNotes.push("validation engine did not accept the champion");
      const experimentPayload = experimentById.get(championId) as { worktreePath?: string; hypothesisId?: string; parent?: string } | undefined;
      const owner = experimentPayload?.parent ?? championId;
      const weightsJob = jobsAll.find((state) => state.experimentId === owner && state.status === "completed");
      handoff.champion = {
        experimentId: championId, metric: champPayload?.metric ?? fullEntry?.candidateMetric ?? null, idea: titleOf(championId), worktree: experimentPayload?.worktreePath,
        ...(weightsJob ? { weights: weightsJob.outputPath } : {}), ...(fullEntry?.ci ? { pairedCi: { lower: fullEntry.ci.lower, upper: fullEntry.ci.upper, confidence: fullEntry.ci.confidence, matched: fullEntry.ci.matched } } : {}),
        ...(fullEntry ? { ledgerVerdict: fullEntry.verdict } : {}), holdout: championHoldout, independentlyConfirmed: replicationOk,
        submissionCandidate: ratchetKept && holdoutOk && validationOk, gateNotes,
      };
      if (handoff.champion.worktree) handoff.candidateArtifacts.push({ kind: "champion-worktree", path: handoff.champion.worktree, exists: existsSync(handoff.champion.worktree) });
      if (weightsJob) handoff.candidateArtifacts.push({ kind: "champion-weights", path: weightsJob.outputPath, exists: existsSync(weightsJob.outputPath) });
    }
    // Near misses: best non-champion full-stage results with a positive improvement that were not kept.
    const seen = new Set<string>(championId ? [championId] : []);
    const near = ledger.filter((entry) => entry.stage === "full" && !entry.accepted && typeof entry.improvement === "number" && entry.improvement > 0)
      .sort((a, b) => (b.improvement ?? 0) - (a.improvement ?? 0));
    for (const entry of near) {
      if (seen.has(entry.experimentId) || handoff.nearMisses.length >= 3) continue;
      seen.add(entry.experimentId);
      const holdout = holdouts.filter((row) => row.experimentId === entry.experimentId).at(-1);
      handoff.nearMisses.push({ ...rowOf(entry), ...(holdout ? { holdout } : {}) });
      const worktree = (experimentById.get(entry.experimentId) as { worktreePath?: string } | undefined)?.worktreePath;
      if (worktree) handoff.candidateArtifacts.push({ kind: "near-miss-worktree", path: worktree, exists: existsSync(worktree) });
    }
    for (const job of jobsAll) handoff.candidateArtifacts.push({ kind: `training-${job.status}`, path: job.checkpointDir, exists: existsSync(job.checkpointDir) });
    for (const [kind, path] of [["improvement-ledger", join(input.stateDirectory, "IMPROVEMENTS.md")], ["final-artifacts", join(input.stateDirectory, "final", "final.json")]] as const) handoff.candidateArtifacts.push({ kind, path, exists: existsSync(path) });
    const final = readJson<{ exitCode?: number | null; finishedAt?: string; experimentId?: string }>(join(input.stateDirectory, "final", "final.json"));
    if (final) handoff.finalize = { exitCode: final.exitCode ?? null, finishedAt: final.finishedAt, experimentId: final.experimentId };
    // Open hypotheses (no experiment has consumed them), ranked by prior score then expected delta.
    const consumed = new Set(experiments.map((row) => String((row.payload as { hypothesisId?: unknown }).hypothesisId ?? "")).filter(Boolean));
    handoff.openHypotheses = store.hypotheses().filter((row) => !consumed.has(row.id) && (!startedAt || row.createdAt >= startedAt)).map((row) => {
      const p = row.payload as Record<string, unknown>;
      const delta = (p.expectedMetricDelta as { median?: number } | undefined)?.median ?? (typeof p.expectedDelta === "number" ? p.expectedDelta : undefined);
      return { id: row.id, title: String(p.title ?? row.id), family: typeof p.formulationFamily === "string" ? p.formulationFamily : undefined, priorScore: hypothesisPriorScore(p), expectedDelta: delta, needsTraining: p.needsTraining === true || undefined };
    }).sort((a, b) => (b.priorScore ?? -1) - (a.priorScore ?? -1) || (b.expectedDelta ?? 0) - (a.expectedDelta ?? 0)).slice(0, 25);
  } finally { store.close(); }
  handoff.nextActions = nextActions(handoff);
  return handoff;
}

/** Five concrete actions for a successor session, derived from the state (not generic advice). */
export function nextActions(handoff: Handoff): string[] {
  const actions: string[] = [];
  if (handoff.jobs.suspended.length) actions.push(`Resume ${handoff.jobs.suspended.length} suspended training job(s) from their checkpoints: ${handoff.jobs.suspended.map((job) => job.resumeCommand).join("; ")} (or run \`${handoff.resume.fromHandoff}\`, which does it).`);
  if (handoff.jobs.inFlight.length) actions.push(`${handoff.jobs.inFlight.length} training job(s) still running (${handoff.jobs.inFlight.map((job) => job.experimentId).join(", ")}); let them finish, then run \`evidra training advance\` and evaluate the trained outputs.`);
  const champion = handoff.champion;
  if (champion && !champion.independentlyConfirmed) actions.push(`Independently replicate champion ${champion.experimentId}; it has no confirmed replication yet.`);
  if (champion && champion.gateNotes.length) actions.push(`Close the promotion gaps on ${champion.experimentId} before treating it as a submission candidate: ${champion.gateNotes.join("; ")}.`);
  if (champion?.submissionCandidate) actions.push(`Champion ${champion.experimentId} passed the promotion gates. Review ${handoff.stateDirectory}/final and submit it yourself; evidra never submits externally.`);
  const unheld = handoff.nearMisses.filter((row) => !row.holdout);
  if (unheld.length) actions.push(`Run the holdout on near-miss(es) ${unheld.map((row) => row.experimentId).join(", ")}; they improved the dev split but were not kept.`);
  const top = handoff.openHypotheses.slice(0, 3);
  if (top.length) actions.push(`Test the highest-ranked open hypotheses: ${top.map((row) => `${row.title}${row.priorScore === undefined ? "" : ` (prior ${row.priorScore.toFixed(2)})`}`).join("; ")}.`);
  const unevaluated = Object.entries(handoff.ledgerByClass).filter(([, value]) => value.unevaluated > 0).map(([name]) => name);
  if (unevaluated.length) actions.push(`Re-run the UNEVALUATED (not refuted) families: ${unevaluated.join(", ")}.`);
  if (handoff.campaign?.windDown?.reasons.some((reason) => reason.startsWith("Director idle"))) actions.push("The director went idle (no evaluated experiments) and stayed idle after the cooldown intervention; read the idle diagnosis in the final report and fix what blocks experiments (compliance, failure-driven allocation, tooling) before resuming.");
  if (handoff.budget?.assessment?.action === "early-finish") actions.push("The campaign ended early on stagnation; change the search direction (new family/representation) rather than continuing the same line.");
  if (!champion) actions.push("No champion yet: check the baseline and the evaluator (`evidra launch evaluator-preflight`) before spending more budget.");
  actions.push(`To continue: \`${handoff.resume.fromHandoff} --extend 2h\` (or \`evidra daemon start\` under systemd).`);
  const unique = [...new Set(actions)];
  while (unique.length < 5) unique.push("Review .sota/IMPROVEMENTS.md for the full ratchet history and re-rank the open hypotheses.");
  return unique.slice(0, 5);
}

export function renderFinalReport(handoff: Handoff): string {
  const lines: string[] = [];
  const fmt = (value: number | null | undefined): string => (value === null || value === undefined ? "n/a" : String(Math.round(value * 1e6) / 1e6));
  lines.push(`# Evidra campaign report`, "", `Written ${handoff.writtenAt} (${handoff.reason}). Project ${handoff.projectRoot}.`, "");
  lines.push("## Status", `- Campaign: ${handoff.campaign?.status ?? "none"}${handoff.campaign?.goal ? ` · goal: ${handoff.campaign.goal}` : ""}`);
  if (handoff.campaign?.windDown) lines.push(`- Wind-down started ${handoff.campaign.windDown.startedAt}: ${handoff.campaign.windDown.reasons.join("; ")}`);
  const idleDiagnosis = handoff.campaign?.idleIntervention;
  if (idleDiagnosis) lines.push(`- Director idle diagnosis (cycle ${idleDiagnosis.cycle}): ${idleDiagnosis.diagnosis}${idleDiagnosis.actions.length ? ` Interventions: ${idleDiagnosis.actions.join("; ")}.` : ""}`);
  if (handoff.budget) {
    const target = handoff.budget.target as Partial<SoftBudgetState>;
    lines.push(`- Budget (${handoff.budget.mode}): used ${handoff.budget.usedMinutes} min, ${handoff.budget.tokensUsed} tokens; target ${target.targetMinutes ?? "?"} min, ceiling ${target.ceilingMinutes ?? "?"} min`);
    for (const slide of handoff.budget.slides) lines.push(`  - slide at ${slide.elapsedMinutes} min to ${(slide.toFraction * 100).toFixed(0)}% of target: ${slide.reasons.join("; ")}`);
    if (handoff.budget.assessment) lines.push(`- Budget verdict: ${handoff.budget.assessment.action} · ${handoff.budget.assessment.reasons.join("; ") || "-"}`);
  }
  lines.push("", "## Champion");
  const champion = handoff.champion;
  if (!champion) lines.push("No champion was kept.");
  else {
    lines.push(`- ${champion.experimentId}${champion.idea ? ` · ${champion.idea}` : ""} · ${handoff.metric?.name ?? "metric"} = ${fmt(champion.metric)}`);
    if (champion.pairedCi) lines.push(`- Paired CI (${Math.round(champion.pairedCi.confidence * 100)}%, ${champion.pairedCi.matched} matched units): [${fmt(champion.pairedCi.lower)}, ${fmt(champion.pairedCi.upper)}]`);
    for (const row of champion.holdout) lines.push(`- Holdout${row.closing ? " (closing)" : ""}: ${fmt(row.metric)} vs reference ${fmt(row.reference)} -> ${row.kept === null ? "n/a" : row.kept ? "held" : "REGRESSED"}`);
    lines.push(`- Independently confirmed: ${champion.independentlyConfirmed ? "yes" : "NO"}`, `- Submission candidate: ${champion.submissionCandidate ? "YES (promotion gates passed; nothing was submitted)" : `no${champion.gateNotes.length ? ` (${champion.gateNotes.join("; ")})` : ""}`}`);
    if (champion.worktree) lines.push(`- Worktree: ${champion.worktree}`);
    if (champion.weights) lines.push(`- Weights: ${champion.weights}`);
  }
  if (handoff.finalize) lines.push(`- finalizeCommand: exit ${handoff.finalize.exitCode ?? "?"} (${handoff.finalize.finishedAt ?? "?"})`);
  lines.push("", "## Near misses (improved the dev split, not kept)");
  if (!handoff.nearMisses.length) lines.push("None.");
  for (const row of handoff.nearMisses) lines.push(`- ${row.experimentId} · ${row.title ?? "?"} · improvement ${fmt(row.improvement)} · ${row.verdict}${row.holdout ? ` · holdout ${fmt(row.holdout.metric)} (${row.holdout.kept === false ? "regressed" : "held"})` : " · holdout not run"}`);
  lines.push("", "## What worked, what failed, what is unproven (by technique class)");
  const classes = Object.entries(handoff.ledgerByClass);
  if (!classes.length) lines.push("No ledger entries.");
  for (const [name, row] of classes) {
    lines.push(`- **${name}**: ${row.kept} kept, ${row.refuted} refuted, ${row.inconclusive} inconclusive, ${row.unevaluated} UNEVALUATED (never finished; not evidence against the idea)`);
    for (const example of row.examples) lines.push(`  - ${example.experimentId} ${example.title ?? ""} · ${example.verdict}${example.improvement == null ? "" : ` (${fmt(example.improvement)})`} · ${example.reason}`);
  }
  lines.push("", "## Training jobs");
  const all = [...handoff.jobs.inFlight, ...handoff.jobs.suspended, ...handoff.jobs.completed, ...handoff.jobs.failed];
  if (!all.length) lines.push("None.");
  for (const job of all) lines.push(`- ${job.experimentId} · ${job.status} · ${job.elapsedMinutes}/${job.timeoutMinutes} min · checkpoints ${job.checkpointDir}${job.resumeCommand ? ` · resume: \`${job.resumeCommand}\` (token ${job.resumeToken})` : ""}${job.failure ? ` · ${job.failure}` : ""}`);
  lines.push("", "## Open hypotheses (ranked)");
  if (!handoff.openHypotheses.length) lines.push("None.");
  handoff.openHypotheses.slice(0, 12).forEach((row, index) => lines.push(`${index + 1}. ${row.title}${row.family ? ` [${row.family}]` : ""}${row.priorScore === undefined ? "" : ` · prior ${row.priorScore.toFixed(2)}`}${row.needsTraining ? " · needs training" : ""}`));
  lines.push("", "## Candidate artifacts");
  for (const artifact of handoff.candidateArtifacts) lines.push(`- ${artifact.kind}: ${artifact.path}${artifact.exists ? "" : " (missing)"}`);
  lines.push("", "## Next 5 actions for a successor session");
  handoff.nextActions.forEach((action, index) => lines.push(`${index + 1}. ${action}`));
  lines.push("", `Continue from the machine-readable handoff: \`${handoff.resume.fromHandoff}\` (reads ${handoffPath(handoff.stateDirectory)}). Equivalent start command: \`${handoff.resume.display}\`.`, "");
  return lines.join("\n");
}

/** Collect and write HANDOFF.json + FINAL_REPORT.md atomically. Never throws (a failed report must not break shutdown). */
export function writeHandoff(input: CollectInput): { handoff?: Handoff; error?: string } {
  try {
    const handoff = collectHandoff(input);
    writeAtomic(handoffPath(input.stateDirectory), `${JSON.stringify(handoff, null, 2)}\n`);
    writeAtomic(finalReportPath(input.stateDirectory), renderFinalReport(handoff));
    return { handoff };
  } catch (error) { return { error: error instanceof Error ? error.message : String(error) }; }
}

export function readHandoff(stateDirectory: string): Handoff | undefined {
  const value = readJson<Handoff>(handoffPath(stateDirectory));
  return value && value.schemaVersion === 1 ? value : undefined;
}

/** One-line status for `daemon status`. */
export function handoffStatusLine(stateDirectory: string): string {
  const handoff = readHandoff(stateDirectory);
  return handoff ? `yes · ${handoff.reason} · ${handoff.writtenAt} · ${handoffPath(stateDirectory)}` : "none yet";
}
