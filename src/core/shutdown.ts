import { ResearchStore } from "./store.js";
import { listTraining, suspendTraining, resumeSuspendedTraining } from "./training.js";
import { writeHandoff } from "./handoff.js";
import { runNotify, type NotifyConfig } from "./hooks.js";
import { partitionJobs, type JobEta } from "./budget-policy.js";

export interface ShutdownContext { root: string; stateDirectory: string; statePath: string }

/** Suspend (checkpoint + resume token, never kill-and-forget) every queued/running training job, or only those not in `keep`. */
export function suspendInFlightTraining(root: string, reason: string, options: { keep?: Set<string>; graceMs?: number } = {}): string[] {
  const suspended: string[] = [];
  for (const state of listTraining(root)) {
    if (state.status !== "queued" && state.status !== "running") continue;
    if (options.keep?.has(state.experimentId)) continue;
    if (suspendTraining(root, state.experimentId, reason, { graceMs: options.graceMs })?.status === "suspended") suspended.push(state.experimentId);
  }
  return suspended;
}

/** Wind-down helper: let jobs whose ETA fits before the ceiling finish, suspend the rest. */
export function suspendJobsThatDoNotFit(root: string, jobs: Array<JobEta & { experimentId: string }>, elapsedMinutes: number, ceilingMinutes: number): { kept: string[]; suspended: string[] } {
  const { keep, suspend } = partitionJobs(jobs, elapsedMinutes, ceilingMinutes);
  const suspended = suspendInFlightTraining(root, "wind-down: ETA does not fit before the budget ceiling", { keep: new Set(keep.map((job) => job.experimentId)) }).filter((id) => suspend.some((job) => job.experimentId === id));
  return { kept: keep.map((job) => job.experimentId), suspended };
}

export function resumeAllSuspendedTraining(root: string): string[] {
  return listTraining(root).filter((state) => state.status === "suspended").flatMap((state) => resumeSuspendedTraining(root, state.experimentId)?.status === "queued" ? [state.experimentId] : []);
}

/** The work done on SIGTERM / stop / takeover: suspend training, write the handoff, record the event. Synchronous and idempotent. */
export function gracefulShutdown(context: ShutdownContext, reason: string, notify?: NotifyConfig): { suspended: string[]; handoffWritten: boolean } {
  const suspended = suspendInFlightTraining(context.root, `${reason}: suspended with a resume token`);
  try {
    const store = new ResearchStore(context.statePath);
    try { store.appendEvent("campaign.shutdown.graceful", { reason, suspendedJobs: suspended }); } finally { store.close(); }
  } catch { /* the handoff below still carries the state */ }
  const written = writeHandoff({ ...context, reason });
  if (notify) runNotify(notify, "blocked-on-human", { reason, handoff: written.handoff?.stateDirectory }, context);
  return { suspended, handoffWritten: Boolean(written.handoff) };
}

/** Install SIGTERM/SIGINT handlers that run gracefulShutdown and exit. Returns an uninstall function. */
export function installTerminationHandlers(context: ShutdownContext, options: { notify?: NotifyConfig; exit?: (code: number) => void; reason?: string } = {}): () => void {
  let handled = false;
  const handler = (signal: NodeJS.Signals): void => {
    if (handled) return;
    handled = true;
    gracefulShutdown(context, options.reason ?? (signal === "SIGINT" ? "sigint" : "sigterm"), options.notify);
    (options.exit ?? ((code: number) => process.exit(code)))(signal === "SIGINT" ? 130 : 143);
  };
  process.on("SIGTERM", handler);
  process.on("SIGINT", handler);
  return () => { process.off("SIGTERM", handler); process.off("SIGINT", handler); };
}
