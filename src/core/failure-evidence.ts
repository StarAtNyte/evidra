import { classifyLaunchFailure, resolveLaunchPolicy, type LaunchPolicy } from "./launch-guard.js";

/**
 * Evidence about an evaluator run that failed or produced no metric.
 *
 * An evaluator that never produced a metric says nothing about the idea it was
 * meant to score. The captured command, exit code and output tail travel with
 * the run, into the improvement ledger and into the director's next context so
 * the director can tell "could not evaluate" from "evaluated and worse".
 */
export type FailureKind = "infra" | "idea";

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

/** Executor failure classes that mean the evaluator could not run, not that the idea was worse. */
export const INFRA_FAILURE_CLASSES = ["cuda_oom", "memory_exhausted", "transient_cloud", "data_missing", "dependency", "timeout", "disk", "sandbox"];

export function classifyEvaluatorFailure(outcome: { exitCode: number | null; output: string; failureClass?: string }, policy: LaunchPolicy = resolveLaunchPolicy(undefined)): { kind: FailureKind; reason: string } {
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

export function captureFailureEvidence(input: { stage: string; command: string[]; exitCode: number | null; stdout?: string; stderr?: string; durationSeconds?: number; failureClass?: string; policy?: LaunchPolicy; now?: Date }): FailureEvidence {
  const outputTail = tailLines([input.stderr ?? "", input.stdout ?? ""].filter((part) => part.trim()).join("\n"));
  const classification = classifyEvaluatorFailure({ exitCode: input.exitCode, output: `${input.stderr ?? ""}\n${input.stdout ?? ""}`, ...(input.failureClass ? { failureClass: input.failureClass } : {}) }, input.policy);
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
  const label = evidence.kind === "infra" ? "INFRASTRUCTURE failure (idea UNEVALUATED)" : "evaluator failed without a metric (idea UNEVALUATED)";
  const tail = tailLines(evidence.outputTail, maxTailLines).replace(/\s*\n\s*/g, " / ");
  return `${evidence.stage} ${label}: ${evidence.reason}; exit ${evidence.exitCode ?? "n/a"}; command: ${evidence.command.join(" ")}${tail ? `; output tail: ${tail}` : ""}`;
}

export const UNEVALUATED_NOTICE = "UNEVALUATED, not refuted: the evaluator did not produce a metric for this idea, so nothing was learned about it. Do not treat it as a failed direction; infrastructure failures are retried by Evidra and say nothing about the method.";

/** What the director sees for one failed attempt in its recent-attempts log. */
export function directorFailureView(evidence: FailureEvidence): { unevaluated: true; failureKind: FailureKind; notice: string; command: string; exitCode: number | null; outputTail: string } {
  return {
    unevaluated: true,
    failureKind: evidence.kind,
    notice: UNEVALUATED_NOTICE,
    command: evidence.command.join(" "),
    exitCode: evidence.exitCode,
    outputTail: tailLines(evidence.outputTail, 20),
  };
}

export function failureEvidenceFromPayload(value: unknown): FailureEvidence | undefined {
  if (!value || typeof value !== "object") return undefined;
  const payload = value as Partial<FailureEvidence>;
  if ((payload.kind !== "infra" && payload.kind !== "idea") || !Array.isArray(payload.command) || typeof payload.outputTail !== "string") return undefined;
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
