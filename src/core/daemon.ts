import { existsSync, mkdirSync, readFileSync, readdirSync, readlinkSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * Pure helpers for `evidra daemon`: unit generation, resume-mode selection,
 * heartbeat/takeover decisions, pause classification, backoff and worktree
 * pruning plans. Nothing here talks to systemd, so all of it is unit-testable.
 */

export interface DaemonConfig {
  /** Arguments forwarded to `evidra challenge start` (everything except --resume/--skip-baseline). */
  startArgs: string[];
  memoryMax: string;
  limitNoFile: number;
  /** Re-resume attempts for recoverable pauses before the daemon gives up (reset by a healthy run). */
  maxRecoveries: number;
  backoffBaseSeconds: number;
  backoffMaxSeconds: number;
  /** Finished experiment worktrees older than this many hours are pruned (champion lineage is kept). */
  worktreeMaxAgeHours: number;
  /** A run longer than this counts as healthy and resets the recovery counter. */
  healthyRunMinutes: number;
  unitName: string;
}

export const DEFAULT_DAEMON_CONFIG: Omit<DaemonConfig, "startArgs" | "unitName"> = {
  memoryMax: "24G",
  limitNoFile: 1048576,
  maxRecoveries: 8,
  backoffBaseSeconds: 60,
  backoffMaxSeconds: 1800,
  worktreeMaxAgeHours: 48,
  healthyRunMinutes: 30,
};

export const HEARTBEAT_INTERVAL_MS = 30_000;
export const HEARTBEAT_STALE_MS = 120_000;

export function daemonUnitName(projectRoot: string): string {
  const slug = projectRoot.split("/").filter(Boolean).slice(-1)[0]?.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "project";
  return `evidra-${slug}`;
}

function quoteUnitArg(value: string): string {
  return /^[A-Za-z0-9_@%+=:,./-]+$/.test(value) ? value : `"${value.replace(/(["\\])/g, "\\$1").replace(/%/g, "%%")}"`;
}

export interface UnitOptions {
  projectRoot: string;
  nodePath: string;
  cliScript: string;
  config: Pick<DaemonConfig, "memoryMax" | "limitNoFile" | "unitName">;
  /** Extra directories to put on PATH before the system path (the node in use is always first). */
  pathExtra?: string[];
  basePath?: string;
  environment?: Record<string, string>;
}

export function renderSystemdUnit(options: UnitOptions): string {
  const nodeDir = dirname(options.nodePath);
  const path = [...new Set([nodeDir, ...(options.pathExtra ?? []), ...(options.basePath ?? "/usr/local/bin:/usr/bin:/bin").split(":")].filter(Boolean))].join(":");
  const env = { PATH: path, ...(options.environment ?? {}) };
  return [
    "[Unit]",
    `Description=Evidra headless campaign daemon (${options.projectRoot})`,
    "After=network-online.target",
    "Wants=network-online.target",
    "StartLimitIntervalSec=0",
    "",
    "[Service]",
    "Type=simple",
    `WorkingDirectory=${options.projectRoot}`,
    ...Object.entries(env).map(([key, value]) => `Environment=${quoteUnitArg(`${key}=${value}`)}`),
    `ExecStart=${quoteUnitArg(options.nodePath)} ${quoteUnitArg(options.cliScript)} daemon run`,
    "Restart=on-failure",
    "RestartSec=30",
    `MemoryMax=${options.config.memoryMax}`,
    `LimitNOFILE=${options.config.limitNoFile}`,
    "KillMode=control-group",
    "TimeoutStopSec=120",
    "",
    "[Install]",
    "WantedBy=default.target",
    "",
  ].join("\n");
}

export interface ResumeInputs {
  campaignStatus?: "setup" | "running" | "paused" | "completed" | string;
  hasBaselineEvent: boolean;
}

/** Fresh start when there is no resumable campaign; resume otherwise. --skip-baseline only if a baseline event exists. */
export function chooseResumeMode(input: ResumeInputs): { mode: "fresh" | "resume"; resume: boolean; skipBaseline: boolean; reason: string } {
  const resumable = input.campaignStatus === "running" || input.campaignStatus === "paused";
  return {
    mode: resumable ? "resume" : "fresh",
    resume: resumable,
    skipBaseline: input.hasBaselineEvent,
    reason: resumable ? `campaign is ${input.campaignStatus}; resuming` : input.campaignStatus === "completed" ? "previous campaign completed; starting a new one" : "no campaign yet; starting fresh",
  };
}

export function buildStartArgv(config: Pick<DaemonConfig, "startArgs">, decision: { resume: boolean; skipBaseline: boolean }): string[] {
  const base = config.startArgs.filter((arg) => arg !== "--resume" && arg !== "--skip-baseline");
  return ["challenge", "start", ...base, ...(decision.resume ? ["--resume"] : []), ...(decision.skipBaseline ? ["--skip-baseline"] : [])];
}

// ---- heartbeat / takeover ------------------------------------------------

export interface HeartbeatRecord {
  pid: number;
  at: string;
  state: string;
  childPid?: number;
  recoveries?: number;
  note?: string;
}

export function heartbeatPath(stateDirectory: string): string { return join(stateDirectory, "daemon", "heartbeat.json"); }
export function daemonConfigPath(stateDirectory: string): string { return join(stateDirectory, "daemon", "config.json"); }

export function writeHeartbeat(stateDirectory: string, record: HeartbeatRecord): void {
  const path = heartbeatPath(stateDirectory);
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(record));
  renameSync(temp, path);
}

export function readHeartbeat(stateDirectory: string): HeartbeatRecord | undefined {
  try {
    const value = JSON.parse(readFileSync(heartbeatPath(stateDirectory), "utf8")) as HeartbeatRecord;
    return typeof value.pid === "number" && typeof value.at === "string" ? value : undefined;
  } catch { return undefined; }
}

export function heartbeatIsStale(record: Pick<HeartbeatRecord, "at"> | undefined, now = Date.now(), staleMs = HEARTBEAT_STALE_MS): boolean {
  if (!record) return true;
  const age = now - Date.parse(record.at);
  return !Number.isFinite(age) || age > staleMs;
}

export interface TakeoverInputs {
  campaignStatus?: string;
  lease?: { pid: number; heartbeatAt: string; status: string };
  pidAlive: (pid: number) => boolean;
  now?: number;
  staleMs?: number;
}

/**
 * Decide what to do about a campaign marked 'running'.
 *  - none: nothing marked running.
 *  - attach: a live controller with a fresh heartbeat owns it; do not start a second one.
 *  - takeover: dead PID or no lease; recover cleanly and restart.
 *  - kill-and-takeover: PID alive but heartbeat stale (hung); kill it first.
 */
export function planTakeover(input: TakeoverInputs): { action: "none" | "attach" | "takeover" | "kill-and-takeover"; reason: string; killPid?: number } {
  if (input.campaignStatus !== "running") return { action: "none", reason: `campaign is ${input.campaignStatus ?? "absent"}` };
  const lease = input.lease;
  if (!lease || lease.status !== "running") return { action: "takeover", reason: "campaign is running but no controller lease is held" };
  const alive = input.pidAlive(lease.pid);
  if (!alive) return { action: "takeover", reason: `controller pid ${lease.pid} is dead` };
  const stale = heartbeatIsStale({ at: lease.heartbeatAt }, input.now, input.staleMs);
  if (stale) return { action: "kill-and-takeover", reason: `controller pid ${lease.pid} is alive but its heartbeat is stale`, killPid: lease.pid };
  return { action: "attach", reason: `controller pid ${lease.pid} is live` };
}

// ---- pause classification / backoff ---------------------------------------

export type PauseKind = "not-paused" | "recoverable" | "human";
export interface PauseEvent { type: string; payload?: unknown; createdAt?: string }

const HUMAN_STEPS = new Set(["agent-token-budget", "queue-budget-exhausted", "budget-exhausted", "goal-alignment"]);
const RECOVERABLE_STEPS = new Set(["provider-wait", "agent-failed", "controller-error-paused"]);

/**
 * Why is the campaign paused? Recoverable: unchanged decisions, infrastructure
 * failure, provider limit. Human: budgets, an unmet operator gate, goal
 * alignment, an explicit operator pause. Unknown reasons are treated as human
 * so the daemon never fights an operator.
 */
export function classifyPause(input: { campaignStatus?: string; currentStep?: string | null; events: PauseEvent[] }): { kind: PauseKind; reason: string } {
  if (input.campaignStatus !== "paused") return { kind: "not-paused", reason: `campaign is ${input.campaignStatus ?? "absent"}` };
  const step = input.currentStep ?? "";
  if (HUMAN_STEPS.has(step)) return { kind: "human", reason: `paused on ${step}` };
  const operatorPause = [...input.events].reverse().find((event) => event.type === "controller.action.requested" && ["pause", "stop"].includes(String((event.payload as { action?: unknown } | undefined)?.action)));
  const latestRelevant = [...input.events].reverse().find((event) => ["research.stagnation.detected", "research.campaign.paused", "research.provider.waiting", "research.agent_budget.exhausted", "research.campaign.budget_exhausted", "research.queue_budget.exhausted", "research.goal_alignment.blocked"].includes(event.type));
  if (operatorPause && (!latestRelevant || Date.parse(operatorPause.createdAt ?? "") >= Date.parse(latestRelevant.createdAt ?? ""))) return { kind: "human", reason: "operator requested the pause" };
  if (latestRelevant) {
    switch (latestRelevant.type) {
      case "research.stagnation.detected": {
        const unmet = ((latestRelevant.payload as { unmetCriteria?: Array<{ resolvedBy?: string; criterion?: string }> } | undefined)?.unmetCriteria) ?? [];
        const operatorGate = unmet.filter((item) => item.resolvedBy === "operator");
        return operatorGate.length ? { kind: "human", reason: `blocked on operator gate: ${operatorGate.map((item) => item.criterion ?? "?").join(", ")}` } : { kind: "recoverable", reason: "unchanged active decisions" };
      }
      case "research.campaign.paused": return { kind: "recoverable", reason: "infrastructure/agent route failure" };
      case "research.provider.waiting": return { kind: "recoverable", reason: "provider usage limit" };
      default: return { kind: "human", reason: latestRelevant.type.replace(/^research\./, "").replace(/[._]/g, " ") };
    }
  }
  if (RECOVERABLE_STEPS.has(step)) return { kind: "recoverable", reason: step };
  return { kind: "human", reason: step ? `paused at ${step}` : "paused for an unknown reason" };
}

/** Exponential backoff (base * 2^attempt) capped at max; attempt is 0-based. */
export function backoffDelayMs(attempt: number, baseSeconds: number, maxSeconds: number): number {
  const exponent = Math.max(0, Math.min(30, Math.floor(attempt)));
  return Math.min(maxSeconds, baseSeconds * 2 ** exponent) * 1000;
}

export interface WatchdogState { recoveries: number }

/** After a child exit with a recoverable pause or crash: wait and retry, or give up. */
export function watchdogNext(state: WatchdogState, ranMinutes: number, config: Pick<DaemonConfig, "maxRecoveries" | "backoffBaseSeconds" | "backoffMaxSeconds" | "healthyRunMinutes">): { giveUp: boolean; recoveries: number; delayMs: number } {
  const recoveries = (ranMinutes >= config.healthyRunMinutes ? 0 : state.recoveries) + 1;
  return { giveUp: recoveries > config.maxRecoveries, recoveries, delayMs: backoffDelayMs(recoveries - 1, config.backoffBaseSeconds, config.backoffMaxSeconds) };
}

// ---- housekeeping ----------------------------------------------------------

export interface WorktreeInfo { id: string; path: string; mtimeMs: number }

/** Transitive closure of champions through their `inherited from` parents. */
export function championLineage(championIds: string[], parentOf: Map<string, string[]>): Set<string> {
  const keep = new Set<string>();
  const stack = [...championIds];
  while (stack.length) {
    const id = stack.pop()!;
    if (keep.has(id)) continue;
    keep.add(id);
    stack.push(...(parentOf.get(id) ?? []));
  }
  return keep;
}

/** Worktrees to prune: finished, older than the age limit, and outside the champion lineage. */
export function planWorktreePrune(input: { worktrees: WorktreeInfo[]; statusById: Map<string, string>; keep: Set<string>; maxAgeHours: number; now?: number }): { prune: WorktreeInfo[]; kept: Array<{ id: string; why: string }> } {
  const now = input.now ?? Date.now();
  const prune: WorktreeInfo[] = [];
  const kept: Array<{ id: string; why: string }> = [];
  for (const worktree of input.worktrees) {
    const status = input.statusById.get(worktree.id);
    if (input.keep.has(worktree.id)) { kept.push({ id: worktree.id, why: "champion lineage" }); continue; }
    if (status === undefined) { kept.push({ id: worktree.id, why: "unknown experiment" }); continue; }
    if (status === "running" || status === "training" || status === "queued" || status === "pending") { kept.push({ id: worktree.id, why: `status ${status}` }); continue; }
    if (now - worktree.mtimeMs < input.maxAgeHours * 3_600_000) { kept.push({ id: worktree.id, why: "recent" }); continue; }
    prune.push(worktree);
  }
  return { prune, kept };
}

export function listWorktrees(base: string): WorktreeInfo[] {
  if (!existsSync(base)) return [];
  return readdirSync(base, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => {
    const path = join(base, entry.name);
    return { id: entry.name, path, mtimeMs: statSync(path).mtimeMs };
  });
}

/** PIDs (other than `exclude`) whose cwd is inside `base`, found through /proc. Linux only; empty elsewhere. */
export function processesInside(base: string, exclude: number[] = []): number[] {
  const found: number[] = [];
  let entries: string[] = [];
  try { entries = readdirSync("/proc"); } catch { return found; }
  for (const entry of entries) {
    if (!/^\d+$/.test(entry)) continue;
    const pid = Number(entry);
    if (exclude.includes(pid)) continue;
    try {
      const cwd = readlinkSyncSafe(`/proc/${entry}/cwd`);
      if (cwd && (cwd === base || cwd.startsWith(`${base}/`))) found.push(pid);
    } catch { /* process vanished */ }
  }
  return found;
}

function readlinkSyncSafe(path: string): string | undefined { try { return readlinkSync(path); } catch { return undefined; } }

// ---- status screen -----------------------------------------------------------

export interface StatusView {
  unit: string;
  state: string;
  detail?: string;
  phase?: string;
  cycle?: number | string;
  ledgerRows: string[];
  champion?: string;
  heartbeat?: string;
  heartbeatStale?: boolean;
  budget?: string;
  handoff?: string;
  tailCommand: string;
  pause?: { kind: PauseKind; reason: string };
  recoveries?: number;
}

export function formatStatus(view: StatusView): string {
  const lines = [
    `evidra daemon · ${view.unit}`,
    `state      ${view.state}${view.detail ? ` · ${view.detail}` : ""}`,
    `phase      ${view.phase ?? "-"} · cycle ${view.cycle ?? "-"}${view.recoveries ? ` · watchdog recoveries ${view.recoveries}` : ""}`,
    ...(view.pause && view.pause.kind !== "not-paused" ? [`pause      ${view.pause.kind === "human" ? "BLOCKED ON HUMAN" : "recoverable"} · ${view.pause.reason}`] : []),
    `champion   ${view.champion ?? "none yet"}`,
    `heartbeat  ${view.heartbeat ?? "never"}${view.heartbeatStale ? " (STALE)" : ""}`,
    `budget     ${view.budget ?? "-"}`,
    `handoff    ${view.handoff ?? "none yet"}`,
    "last ledger rows",
    ...(view.ledgerRows.length ? view.ledgerRows.map((row) => `  ${row}`) : ["  (none)"]),
    `tail       ${view.tailCommand}`,
  ];
  return lines.join("\n");
}
