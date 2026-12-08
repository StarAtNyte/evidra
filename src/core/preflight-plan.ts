import type { CompetitionConfig } from "./types.js";

export type PreflightCommandName = "smoke" | "reduced" | "evaluator" | "holdout";

export interface PreflightCommand { name: PreflightCommandName; command: string[] }

export interface PreflightCommandResult {
  name: PreflightCommandName;
  command: string[];
  ok: boolean;
  cached?: boolean;
  seconds: number;
  metric?: number;
  /** Captured failure evidence (see captureFailureEvidence) when the command failed. */
  evidence?: { exitCode: number | null; kind: string; reason: string; outputTail: string };
}

/**
 * Every declared command a campaign cycle can run: the smoke stage, the reduced screen, the full evaluator
 * (only when there is no reduced command, or execution.preflightFull is true, because it can be slow) and the holdout.
 */
export function planPreflightCommands(config: CompetitionConfig): PreflightCommand[] {
  const plan: PreflightCommand[] = [];
  const execution = config.execution;
  if (execution?.smokeCommand) plan.push({ name: "smoke", command: execution.smokeCommand });
  if (execution?.reducedValidationCommand) plan.push({ name: "reduced", command: execution.reducedValidationCommand });
  if (!execution?.reducedValidationCommand || execution.preflightFull === true) plan.push({ name: "evaluator", command: config.evaluator.command });
  if (config.evaluator.holdoutCommand) plan.push({ name: "holdout", command: config.evaluator.holdoutCommand });
  return plan;
}

/** One line per command: ok/fail, seconds, metric. */
export function formatPreflightReport(results: readonly PreflightCommandResult[], metricName: string): string {
  return results.map((entry) => `  ${entry.ok ? "ok  " : "FAIL"} ${entry.name.padEnd(9)} ${entry.cached ? "cached" : `${entry.seconds.toFixed(1)}s`}${entry.ok && entry.metric !== undefined ? `  ${metricName}=${entry.metric}` : ""}  ${entry.command.join(" ")}`).join("\n");
}
