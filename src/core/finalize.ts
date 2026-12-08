import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import type { ResearchStore } from "./store.js";
import type { ProcessResult } from "./types.js";

export interface FinalCandidate {
  experimentId: string;
  runId: string;
  metric: number;
  accepted: boolean;
  worktreePath: string;
}

/** Choose the campaign's own final output: the best validated experiment, or,
 * when nothing passed validation, the best completed run that still beats the
 * baseline. The choice is the controller's, so a locked run never needs a
 * person to pick among its intermediate outputs. */
export function selectFinalCandidate(store: ResearchStore, metricName: string, direction: "maximize" | "minimize", baselineMetric?: number): FinalCandidate | undefined {
  return rankFinalCandidates(store, metricName, direction, baselineMetric, 1)[0];
}

/** Candidates for the final output, best first: validated ones ahead of unvalidated, then by recorded
 * metric; unvalidated ones only if they beat the baseline. One entry per worktree (its best run). */
export function rankFinalCandidates(store: ResearchStore, metricName: string, direction: "maximize" | "minimize", baselineMetric: number | undefined, limit: number, score?: (metrics: Record<string, unknown>) => number | undefined): FinalCandidate[] {
  const accepted = new Set(store.eventsByType("experiment.validation.assessed")
    .filter((event) => Boolean((event.payload as { acceptance?: { accepted?: unknown } }).acceptance?.accepted))
    .map((event) => (event.payload as { experimentId?: unknown }).experimentId)
    .filter((id): id is string => typeof id === "string"));
  const runs = new Map(store.runs().map((run) => [run.id, run]));
  const better = (a: number, b: number): boolean => direction === "maximize" ? a > b : a < b;
  const candidates: FinalCandidate[] = [];
  for (const experiment of store.experiments()) {
    const payload = experiment.payload as { runId?: unknown; worktreePath?: unknown; parent?: unknown };
    if (typeof payload.runId !== "string" || typeof payload.worktreePath !== "string" || !existsSync(payload.worktreePath)) continue;
    const run = runs.get(payload.runId);
    const runPayload = run?.payload as { exitCode?: unknown; metrics?: Record<string, unknown> } | undefined;
    // An optional score (e.g. a transfer-adjusted expected real score) replaces the raw proxy for ranking.
    const metric = score ? Number(score(runPayload?.metrics ?? {})) : Number(runPayload?.metrics?.[metricName]);
    if (!run || runPayload?.exitCode !== 0 || !Number.isFinite(metric)) continue;
    const isAccepted = accepted.has(experiment.id) || (typeof payload.parent === "string" && accepted.has(payload.parent));
    candidates.push({ experimentId: experiment.id, runId: run.id, metric, accepted: isAccepted, worktreePath: payload.worktreePath });
  }
  const eligible = candidates.filter((item) => item.accepted || baselineMetric === undefined || better(item.metric, baselineMetric));
  eligible.sort((a, b) => Number(b.accepted) - Number(a.accepted) || (better(a.metric, b.metric) ? -1 : better(b.metric, a.metric) ? 1 : 0));
  const seen = new Set<string>();
  const ranked: FinalCandidate[] = [];
  for (const item of eligible) {
    if (seen.has(item.worktreePath)) continue;
    seen.add(item.worktreePath);
    ranked.push(item);
    if (ranked.length >= limit) break;
  }
  return ranked;
}

export interface FinalizeRecord extends FinalCandidate {
  command: string[];
  cwd: string;
  exitCode: number | null;
  durationMs: number;
  stdoutTail: string;
  stderrTail: string;
  finishedAt: string;
}

/**
 * The finalize command runs inside the experiment's worktree, which does not contain untracked project files, so a relative
 * script path (e.g. `bash evidra/finalize.sh`) must resolve from the PROJECT ROOT. Only the executable and its first
 * script-like argument are rewritten, and only when the file exists under the root.
 */
export function resolveFinalizeCommand(command: readonly string[], root: string): string[] {
  return command.map((token, index) => {
    if (index > 2 || isAbsolute(token) || token.startsWith("-")) return token;
    if (!(token.includes("/") || /\.(sh|bash|py|js|mjs|cjs|ts)$/.test(token))) return token;
    const absolute = resolve(root, token);
    return existsSync(absolute) ? absolute : token;
  });
}

/** Run the manifest's finalize command inside the chosen experiment's worktree
 * and persist the outcome as campaign evidence. */
export async function runCampaignFinalize(input: {
  store: ResearchStore;
  stateDirectory: string;
  root: string;
  workspaceRoot: string;
  candidate: FinalCandidate;
  command: string[];
  timeoutMs: number;
  environment: NodeJS.ProcessEnv;
  run: (command: string[], cwd: string, timeoutMs: number, environment: NodeJS.ProcessEnv) => Promise<ProcessResult>;
}): Promise<FinalizeRecord> {
  const cwd = join(input.candidate.worktreePath, relative(input.root, input.workspaceRoot));
  const command = resolveFinalizeCommand(input.command, input.root);
  input.store.appendEvent("campaign.finalize.started", { ...input.candidate, command, cwd });
  const started = Date.now();
  let result: ProcessResult | undefined;
  let failure: string | undefined;
  try { result = await input.run(command, cwd, input.timeoutMs, input.environment); }
  catch (error) { failure = error instanceof Error ? error.message : String(error); }
  const record: FinalizeRecord = {
    ...input.candidate,
    command,
    cwd,
    exitCode: result?.exitCode ?? null,
    durationMs: Date.now() - started,
    stdoutTail: (result?.stdout ?? "").slice(-8_000),
    stderrTail: (failure ?? result?.stderr ?? "").slice(-8_000),
    finishedAt: new Date().toISOString(),
  };
  const directory = join(input.stateDirectory, "final");
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, "final.json"), `${JSON.stringify(record, null, 2)}\n`);
  input.store.appendEvent(record.exitCode === 0 ? "campaign.finalize.completed" : "campaign.finalize.failed", record);
  return record;
}
