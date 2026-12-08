import { classifyLaunchFailure, resolveLaunchPolicy, type LaunchPolicy } from "./launch-guard.js";

/**
 * Evidence about an evaluator run that failed or produced no metric.
 *
 * An evaluator that never produced a metric says nothing about the idea it was
 * meant to score. The captured command, exit code and output tail travel with
 * the run, into the improvement ledger and into the director's next context so
 * the director can tell "could not evaluate" from "evaluated and worse".
 */
export type FailureKind = "infra" | "idea" | "resource" | "compliance_rejected" | "training";

export interface FailureEvidence {
  stage: string;
  kind: FailureKind;
  /** Short classification reason, for example "launch-path failure: No such file or directory". */
  reason: string;
  command: string[];
  exitCode: number | null;
  durationSeconds?: number;
  /** Last lines of stderr then stdout. */
  outputTail: string;
  capturedAt: string;
}

export const FAILURE_TAIL_LINES = 40;
const MAX_TAIL_CHARS = 6000;

/** Evaluator died before it could judge anything: missing files or interpreter, timeout, out of memory. */
export const EVALUATOR_INFRA_PATTERNS = [
  "ENOENT",
  "No such file or directory",
  "can't open file",
  "FileNotFoundError",
  "not found in PATH",
  "timed out",
  "timeout expired",
  "MemoryError",
  "out of memory",
  "Cannot allocate memory",
  "Killed",
  "\\bOOM\\b",
];

/** Exit codes meaning timeout (124), SIGKILL/OOM kill (137) or SIGTERM (143). */
export const EVALUATOR_INFRA_EXIT_CODES = [124, 137, 143];

export function tailLines(text: string, count = FAILURE_TAIL_LINES): string {
  const lines = text.split(/\r?\n/);
  while (lines.length && !lines[lines.length - 1]!.trim()) lines.pop();
  const tail = lines.slice(-count).join("\n");
  return tail.length > MAX_TAIL_CHARS ? tail.slice(-MAX_TAIL_CHARS) : tail;
}

/** systemd-run / kernel / cgroup out-of-memory markers. The wrapper prints its own result lines on stdout. */
const OOM_MARKERS = /Result:\s*oom-kill|\boom-kill\b|oom_kill|Out of memory: Kill|Memory cgroup out of memory|killed by the OOM killer|The kernel OOM/i;

/** Parse a size such as "6.0G", "512M", "6 GiB", "6G" into bytes. */
export function parseMemorySize(text: string | undefined): number | undefined {
  const match = /^\s*([\d.]+)\s*([KMGT]?)(?:i?B)?\s*$/i.exec(text ?? "");
  if (!match) return undefined;
  const value = Number(match[1]);
  if (!Number.isFinite(value)) return undefined;
  return value * 1024 ** ({ "": 0, K: 1, M: 2, G: 3, T: 4 } as Record<string, number>)[match[2]!.toUpperCase()]!;
}

function peakMemory(output: string): string | undefined {
  const matches = [...output.matchAll(/Memory peak:\s*([\d.]+\s*[KMGT]?i?B?)/gi)];
  return matches.at(-1)?.[1]?.trim();
}

/**
 * The evaluator was killed for using more memory than its cap (systemd-run MemoryMax, cgroup or kernel OOM
 * kill, or a peak within 90% of the configured cap on a failed run). The patch is at fault, not the
 * environment and not the idea.
 */
export function detectResourceExceeded(outcome: { exitCode: number | null; output: string; memoryHint?: string }): { reason: string; cap?: string } | undefined {
  if (outcome.exitCode === 0) return undefined;
  const peak = peakMemory(outcome.output);
  const capBytes = parseMemorySize(outcome.memoryHint);
  const peakBytes = parseMemorySize(peak);
  const maxMatch = /MemoryMax=([\d.]+\s*[KMGT]?i?B?)/i.exec(outcome.output)?.[1]?.trim();
  const nearCap = capBytes !== undefined && peakBytes !== undefined && peakBytes >= 0.9 * capBytes;
  const memoryError = capBytes !== undefined && /MemoryError|Cannot allocate memory|Unable to allocate|std::bad_alloc/i.test(outcome.output);
  if (!OOM_MARKERS.test(outcome.output) && !nearCap && !memoryError) return undefined;
  const cap = outcome.memoryHint?.trim() || maxMatch || peak;
  const capText = cap ? `the evaluator memory cap of ${cap}` : "the evaluator memory cap";
  return { cap, reason: `resource_exceeded: the patch exceeded ${capText}${peak ? ` (memory peak ${peak})` : ""}; reduce memory use or ask for a larger cap` };
}

/** Executor failure classes that mean the evaluator could not run, not that the idea was worse. */
export const INFRA_FAILURE_CLASSES = ["cuda_oom", "memory_exhausted", "transient_cloud", "data_missing", "dependency", "timeout", "disk", "sandbox"];

export function classifyEvaluatorFailure(outcome: { exitCode: number | null; output: string; failureClass?: string; memoryHint?: string }, policy: LaunchPolicy = resolveLaunchPolicy(undefined)): { kind: FailureKind; reason: string } {
  // The compliance gate refuses before any evaluator runs: not infrastructure, not the evaluator, not a refuted idea.
  const complianceMatch = /not started: compliance (?:rejected|needs)|compliance declaration missing/.exec(outcome.output);
  if (complianceMatch && outcome.exitCode !== 0) return { kind: "compliance_rejected", reason: `compliance gate refused the experiment before any evaluator ran: ${/compliance declaration missing[^\n]*/.exec(outcome.output)?.[0] ?? complianceMatch[0]}` };
  const resource = detectResourceExceeded(outcome);
  if (resource) return { kind: "resource", reason: resource.reason };
  if (outcome.exitCode !== 0 && outcome.failureClass && INFRA_FAILURE_CLASSES.includes(outcome.failureClass)) return { kind: "infra", reason: `evaluator could not run to completion: ${outcome.failureClass}` };
  const launch = classifyLaunchFailure(outcome, policy);
  if (launch.kind === "infra") return { kind: "infra", reason: launch.reason };
  if (outcome.exitCode !== null && EVALUATOR_INFRA_EXIT_CODES.includes(outcome.exitCode)) return { kind: "infra", reason: `exit code ${outcome.exitCode} (timeout, OOM kill or termination)` };
  for (const pattern of EVALUATOR_INFRA_PATTERNS) {
    if (new RegExp(pattern).test(outcome.output)) return { kind: "infra", reason: `evaluator could not run to completion: ${pattern}` };
  }
  if (outcome.exitCode === 0) return { kind: "idea", reason: "evaluator exited 0 but reported no parsable metric" };
  return { kind: "idea", reason: `evaluator ran and exited ${outcome.exitCode ?? "by signal"}` };
}

export function captureFailureEvidence(input: { stage: string; command: string[]; exitCode: number | null; stdout?: string; stderr?: string; durationSeconds?: number; failureClass?: string; memoryHint?: string; policy?: LaunchPolicy; now?: Date }): FailureEvidence {
  const outputTail = tailLines([input.stderr ?? "", input.stdout ?? ""].filter((part) => part.trim()).join("\n"));
  const classification = classifyEvaluatorFailure({ exitCode: input.exitCode, output: `${input.stderr ?? ""}\n${input.stdout ?? ""}`, ...(input.failureClass ? { failureClass: input.failureClass } : {}), ...(input.memoryHint ? { memoryHint: input.memoryHint } : {}) }, input.policy);
  return {
    stage: input.stage,
    kind: classification.kind,
    reason: classification.reason,
    command: input.command,
    exitCode: input.exitCode,
    ...(input.durationSeconds !== undefined ? { durationSeconds: input.durationSeconds } : {}),
    outputTail,
    capturedAt: (input.now ?? new Date()).toISOString(),
  };
}

/** One-line text for the ledger `reason`: classification, exit code, command and the last output lines. */
export function failureReason(evidence: FailureEvidence, maxTailLines = 8): string {
  if (evidence.kind === "compliance_rejected") return `${evidence.stage} COMPLIANCE REJECTED (idea UNEVALUATED, not an evaluator failure): ${evidence.reason}`;
  const label = evidence.kind === "infra" ? "INFRASTRUCTURE failure (idea UNEVALUATED)" : evidence.kind === "resource" ? "RESOURCE LIMIT exceeded (idea UNEVALUATED, not refuted)" : evidence.kind === "training" ? "TRAINING failure (the model never finished training: idea UNEVALUATED, not refuted)" : "evaluator failed without a metric (idea UNEVALUATED)";
  const tail = tailLines(evidence.outputTail, maxTailLines).replace(/\s*\n\s*/g, " / ");
  return `${evidence.stage} ${label}: ${evidence.reason}; exit ${evidence.exitCode ?? "n/a"}; command: ${evidence.command.join(" ")}${tail ? `; output tail: ${tail}` : ""}`;
}

export const UNEVALUATED_NOTICE = "UNEVALUATED, not refuted: the evaluator did not produce a metric for this idea, so nothing was learned about it. Do not treat it as a failed direction; infrastructure failures are retried by Evidra and say nothing about the method.";

export const RESOURCE_NOTICE = "UNEVALUATED, not refuted: the patch exceeded the evaluator memory cap (resource_exceeded). The idea was never scored. This is not an infrastructure fault and not a dependency failure: reduce the patch's memory use (smaller batches, streaming, float32, fewer workers) or ask for a larger cap; do not abandon the method.";

export const COMPLIANCE_NOTICE = "UNEVALUATED, not refuted: the compliance gate refused this experiment before any evaluator ran because the hypothesis lacked a required declaration (or declared forbidden data). It is not an evaluator or infrastructure failure and does not count as an attempt. Re-propose the same idea with the compliance declarations in theoryCard (dataAccess, ruleRisks, selfCritique, scope.datasets); see complianceDeclaration in evaluatorFailures for the exact fields, allowed values and an example.";

export const TRAINING_NOTICE = "UNEVALUATED, not refuted: the training stage failed (train command error, out of memory, timeout or lost job), so the model was never evaluated. This is not an infrastructure fault of the evaluator and says nothing about the idea itself. Read failure.outputTail and reason, fix the training code or lower its cost, and you may re-propose the idea.";

/** What the director sees for one failed attempt in its recent-attempts log. */
export function directorFailureView(evidence: FailureEvidence): { unevaluated: true; failureKind: FailureKind; notice: string; reason?: string; command: string; exitCode: number | null; outputTail: string } {
  return {
    unevaluated: true,
    failureKind: evidence.kind,
    notice: evidence.kind === "resource" ? RESOURCE_NOTICE : evidence.kind === "compliance_rejected" ? COMPLIANCE_NOTICE : evidence.kind === "training" ? TRAINING_NOTICE : UNEVALUATED_NOTICE,
    ...(evidence.kind === "resource" || evidence.kind === "compliance_rejected" || evidence.kind === "training" ? { reason: evidence.reason } : {}),
    command: evidence.command.join(" "),
    exitCode: evidence.exitCode,
    outputTail: tailLines(evidence.outputTail, 20),
  };
}

export function failureEvidenceFromPayload(value: unknown): FailureEvidence | undefined {
  if (!value || typeof value !== "object") return undefined;
  const payload = value as Partial<FailureEvidence>;
  if ((payload.kind !== "infra" && payload.kind !== "idea" && payload.kind !== "resource" && payload.kind !== "compliance_rejected" && payload.kind !== "training") || !Array.isArray(payload.command) || typeof payload.outputTail !== "string") return undefined;
  return {
    stage: typeof payload.stage === "string" ? payload.stage : "evaluation",
    kind: payload.kind,
    reason: typeof payload.reason === "string" ? payload.reason : "",
    command: payload.command.map(String),
    exitCode: typeof payload.exitCode === "number" ? payload.exitCode : null,
    ...(typeof payload.durationSeconds === "number" ? { durationSeconds: payload.durationSeconds } : {}),
    outputTail: payload.outputTail,
    capturedAt: typeof payload.capturedAt === "string" ? payload.capturedAt : "",
  };
}

/** Latest failure evidence recorded for one experiment, from `experiment.evaluator.failure` events (oldest first). */
export function latestFailureEvidence(events: ReadonlyArray<{ payload: unknown }>, experimentId: string): FailureEvidence | undefined {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const payload = events[index]!.payload as { experimentId?: unknown; evidence?: unknown } | undefined;
    if (payload?.experimentId === experimentId) return failureEvidenceFromPayload(payload.evidence);
  }
  return undefined;
}

export interface EvaluationOutcome { at: string; infra: boolean }

/**
 * True when the most recent evaluation outcomes of the campaign were all
 * infrastructure failures (at least one). A campaign in that state has learned
 * nothing about its ideas, so repeated inspect decisions are not a stall.
 */
export function recentOutcomesAllInfra(outcomes: readonly EvaluationOutcome[], window = 3): boolean {
  const recent = [...outcomes].sort((left, right) => left.at.localeCompare(right.at)).slice(-window);
  return recent.length > 0 && recent.every((outcome) => outcome.infra);
}
