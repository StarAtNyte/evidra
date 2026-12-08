import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { readTraining } from "./training.js";

/**
 * Autonomous hooks. Nothing here talks to a human session: a notify command receives the event in its
 * environment, and the finalize command receives the champion's location. Hooks never throw.
 */
export type NotifyEvent = "new-champion" | "wind-down-start" | "budget-extended" | "campaign-finished" | "blocked-on-human";

export interface NotifyConfig { command: string[]; timeoutSeconds?: number }

export interface HookResult { ran: boolean; exitCode: number | null; error?: string }

export function notifyEnvironment(event: NotifyEvent, payload: unknown, context: { root: string; stateDirectory: string }): Record<string, string> {
  return {
    EVIDRA_EVENT: event,
    EVIDRA_PAYLOAD: JSON.stringify(payload ?? {}).slice(0, 60_000),
    EVIDRA_PROJECT_ROOT: context.root,
    EVIDRA_STATE_DIR: context.stateDirectory,
    EVIDRA_HANDOFF: join(context.stateDirectory, "HANDOFF.json"),
    EVIDRA_FINAL_REPORT: join(context.stateDirectory, "FINAL_REPORT.md"),
  };
}

/** Invoke the optional notify command. Synchronous and bounded so it also works inside signal handlers. */
export function runNotify(config: NotifyConfig | undefined, event: NotifyEvent, payload: unknown, context: { root: string; stateDirectory: string }): HookResult {
  if (!config?.command?.length) return { ran: false, exitCode: null };
  const [file, ...args] = config.command;
  const result = spawnSync(file!, args, { cwd: context.root, env: { ...process.env, ...notifyEnvironment(event, payload, context) }, timeout: (config.timeoutSeconds ?? 60) * 1000, encoding: "utf8" });
  const outcome: HookResult = { ran: true, exitCode: result.status, ...(result.error ? { error: result.error.message } : {}) };
  try {
    mkdirSync(context.stateDirectory, { recursive: true });
    appendFileSync(join(context.stateDirectory, "notify.log"), `${JSON.stringify({ at: new Date().toISOString(), event, exitCode: result.status, error: result.error?.message ?? null })}\n`);
  } catch { /* logging is best effort */ }
  return outcome;
}

/** Environment given to submission.finalizeCommand: where the champion lives and its trained weights, if any. */
export function championEnvironment(input: { root: string; stateDirectory: string; experimentId: string; workspaceDir: string; trainOwnerId?: string }): Record<string, string> {
  const job = readTraining(input.root, input.trainOwnerId ?? input.experimentId);
  return {
    EVIDRA_CHAMPION_DIR: input.workspaceDir,
    EVIDRA_CHAMPION_WEIGHTS: job?.status === "completed" ? job.outputPath : "",
    EVIDRA_CHAMPION_EXPERIMENT: input.experimentId,
    EVIDRA_FINAL_DIR: join(input.stateDirectory, "final"),
  };
}
