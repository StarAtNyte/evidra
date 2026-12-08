import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { Command } from "commander";
import { ResearchStore } from "./core/store.js";
import { campaignElapsedMinutes } from "./core/campaign.js";
import { campaignAgentTokens } from "./core/usage.js";
import { readImprovementLedger } from "./core/improvement-ledger.js";
import { championExperimentIds, searchState } from "./core/ratchet.js";
import { runProcess } from "./core/process.js";
import { handoffStatusLine, readHandoff, readCycleHistory, topOpenPriorScore, writeHandoff } from "./core/handoff.js";
import { assessBudget, formatBudgetLine, resolveBudgetSettings, type SoftBudgetState } from "./core/budget-policy.js";
import { runNotify, type NotifyConfig } from "./core/hooks.js";
import { suspendInFlightTraining } from "./core/shutdown.js";
import { trainingBriefs } from "./core/training.js";
import { worktreeBasePath } from "./core/worktree.js";
import {
  DEFAULT_DAEMON_CONFIG, HEARTBEAT_INTERVAL_MS, buildStartArgv, championLineage, chooseResumeMode, classifyPause, daemonConfigPath, daemonUnitName,
  formatStatus, heartbeatIsStale, listWorktrees, planTakeover, planWorktreePrune, processesInside, readHeartbeat, renderSystemdUnit, watchdogNext, writeHeartbeat,
  type DaemonConfig, type PauseKind,
} from "./core/daemon.js";

export interface DaemonContext { root: string; stateDirectory: string; statePath: string; cliScript: string }

type Campaign = { status?: string; startedAt?: string; budgetMinutes?: number; currentCycle?: number; currentStep?: string; pausedAt?: string; pausedDurationMinutes?: number; runtime?: { agentTokenBudget?: number }; softBudget?: SoftBudgetState; windDown?: unknown };

const pidAlive = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch { return false; } };
const sleep = (ms: number): Promise<void> => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
const log = (message: string): void => console.log(`[daemon ${new Date().toISOString()}] ${message}`);

function loadConfig(ctx: DaemonContext): DaemonConfig {
  const path = daemonConfigPath(ctx.stateDirectory);
  if (!existsSync(path)) throw new Error(`No daemon config at ${path}; run 'evidra daemon install' first.`);
  return { ...DEFAULT_DAEMON_CONFIG, unitName: daemonUnitName(ctx.root), ...JSON.parse(readFileSync(path, "utf8")) } as DaemonConfig;
}

function unitDirectory(): string { return join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "systemd", "user"); }
function systemctl(...args: string[]): { status: number; out: string } {
  const result = spawnSync("systemctl", ["--user", ...args], { encoding: "utf8" });
  return { status: result.status ?? 1, out: `${result.stdout ?? ""}${result.stderr ?? ""}`.trim() };
}

function notifyConfigOf(ctx: DaemonContext): NotifyConfig | undefined {
  try { const value = (JSON.parse(readFileSync(join(ctx.root, "competition.json"), "utf8")) as { notify?: NotifyConfig }).notify; return value?.command?.length ? value : undefined; } catch { return undefined; }
}

function budgetSettingsOf(ctx: DaemonContext): ReturnType<typeof resolveBudgetSettings> {
  try { return resolveBudgetSettings((JSON.parse(readFileSync(join(ctx.root, "competition.json"), "utf8")) as { budget?: never }).budget); } catch { return resolveBudgetSettings(undefined); }
}

function metricOf(ctx: DaemonContext): { name: string; direction: "maximize" | "minimize" } | undefined {
  try {
    const metric = (JSON.parse(readFileSync(join(ctx.root, "competition.json"), "utf8")) as { metric?: { name?: string; direction?: string } }).metric;
    if (metric?.name) return { name: metric.name, direction: metric.direction === "minimize" ? "minimize" : "maximize" };
  } catch { /* no competition.json */ }
  return undefined;
}

function readState(ctx: DaemonContext): { campaign?: Campaign; hasBaseline: boolean; lease?: { pid: number; heartbeatAt: string; status: string }; step: string | null; events: Array<{ type: string; payload: unknown; createdAt: string }> } {
  if (!existsSync(ctx.statePath)) return { hasBaseline: false, step: null, events: [] };
  const store = new ResearchStore(ctx.statePath);
  try {
    return {
      campaign: store.campaign() as Campaign | undefined,
      hasBaseline: store.eventsByType("baseline.completed", 1).length > 0,
      lease: store.controllerLease(),
      step: store.schedulerState().currentStep,
      events: store.recentEvents(300),
    };
  } finally { store.close(); }
}

/** Kill leftovers of a dead controller, then fail its abandoned work in the store. */
async function takeOver(ctx: DaemonContext, killPid: number | undefined, child?: number): Promise<void> {
  if (killPid && killPid !== process.pid && pidAlive(killPid)) {
    log(`killing hung controller pid ${killPid}`);
    try { process.kill(killPid, "SIGTERM"); } catch { /* gone */ }
    for (let i = 0; i < 20 && pidAlive(killPid); i += 1) await sleep(500);
    if (pidAlive(killPid)) try { process.kill(killPid, "SIGKILL"); } catch { /* gone */ }
  }
  const orphans = processesInside(worktreeBasePath(ctx.root), [process.pid, ...(child ? [child] : [])]);
  if (orphans.length) {
    log(`terminating ${orphans.length} orphan experiment process(es): ${orphans.join(" ")}`);
    for (const pid of orphans) try { process.kill(pid, "SIGTERM"); } catch { /* gone */ }
    await sleep(3000);
    for (const pid of orphans) if (pidAlive(pid)) try { process.kill(pid, "SIGKILL"); } catch { /* gone */ }
  }
  // Before recovering anything, package the state the dead/hung controller left behind. Training jobs are detached units that
  // outlive the controller, so they keep running and the new controller simply picks them up.
  writeHandoff({ root: ctx.root, stateDirectory: ctx.stateDirectory, statePath: ctx.statePath, reason: "takeover" });
  const store = new ResearchStore(ctx.statePath);
  try {
    const campaign = store.campaign() as Campaign | undefined;
    const tickets = campaign?.startedAt ? store.recoverAbandonedCampaignCycles(campaign.startedAt) : [];
    const experiments = store.recoverStaleExperiments(0);
    store.appendEvent("daemon.takeover", { recoveredTickets: tickets.length, recoveredExperiments: experiments.length, killedOrphans: orphans.length, killedController: killPid ?? null });
    log(`takeover recovered ${tickets.length} cycle ticket(s), ${experiments.length} stale experiment(s)`);
  } finally { store.close(); }
}

/** Remove finished experiment worktrees older than the limit, keeping champion lineage. */
export async function pruneWorktrees(ctx: DaemonContext, maxAgeHours: number, dryRun = false): Promise<{ pruned: string[]; kept: number }> {
  const base = worktreeBasePath(ctx.root);
  const worktrees = listWorktrees(base);
  if (!worktrees.length || !existsSync(ctx.statePath)) return { pruned: [], kept: worktrees.length };
  const store = new ResearchStore(ctx.statePath);
  let plan: ReturnType<typeof planWorktreePrune>;
  try {
    const parentOf = new Map<string, string[]>();
    for (const event of store.eventsByType("experiment.implementation.inherited")) {
      const payload = event.payload as { experimentId?: unknown; parentExperimentId?: unknown };
      if (typeof payload.experimentId === "string" && typeof payload.parentExperimentId === "string") parentOf.set(payload.experimentId, [...(parentOf.get(payload.experimentId) ?? []), payload.parentExperimentId]);
    }
    const statusById = new Map(store.experiments().map((experiment) => [experiment.id, String((experiment.payload as { status?: unknown } | undefined)?.status ?? "unknown")]));
    plan = planWorktreePrune({ worktrees, statusById, keep: championLineage(championExperimentIds(store), parentOf), maxAgeHours });
  } finally { store.close(); }
  const pruned: string[] = [];
  for (const worktree of plan.prune) {
    if (!dryRun) {
      const result = await runProcess(["git", "worktree", "remove", "--force", worktree.path], ctx.root, 120_000);
      if (result.exitCode !== 0) { log(`could not remove worktree ${worktree.id}: ${(result.stderr || result.stdout).slice(0, 200)}`); continue; }
    }
    pruned.push(worktree.id);
  }
  if (!dryRun && pruned.length) await runProcess(["git", "worktree", "prune"], ctx.root, 60_000);
  return { pruned, kept: plan.kept.length };
}

async function runDaemon(ctx: DaemonContext): Promise<void> {
  const config = loadConfig(ctx);
  const existing = readHeartbeat(ctx.stateDirectory);
  if (existing && existing.pid !== process.pid && pidAlive(existing.pid) && !heartbeatIsStale(existing)) { log(`another daemon (pid ${existing.pid}) is already running; exiting`); return; }
  let state = "starting"; let note: string | undefined; let recoveries = 0; let child: ChildProcess | undefined; let stopping = false;
  const beat = (): void => { try { writeHeartbeat(ctx.stateDirectory, { pid: process.pid, at: new Date().toISOString(), state, childPid: child?.pid, recoveries, note }); } catch { /* best effort */ } };
  beat();
  const timer = setInterval(beat, HEARTBEAT_INTERVAL_MS);
  const shutdown = async (): Promise<void> => {
    if (stopping) return;
    stopping = true; state = "stopping"; beat();
    const stopRequestedAt = Date.now();
    if (child?.pid && pidAlive(child.pid)) {
      child.kill("SIGTERM");
      for (let i = 0; i < 120 && pidAlive(child.pid); i += 1) await sleep(500);
      if (pidAlive(child.pid)) child.kill("SIGKILL");
    }
    // The controller writes its own handoff on SIGTERM; make sure one newer than this stop exists even if it was killed.
    const existingHandoff = readHandoff(ctx.stateDirectory);
    if (!existingHandoff || Date.parse(existingHandoff.writtenAt) < stopRequestedAt) {
      suspendInFlightTraining(ctx.root, "daemon stop", { graceMs: 5000 });
      writeHandoff({ root: ctx.root, stateDirectory: ctx.stateDirectory, statePath: ctx.statePath, reason: "sigterm" });
    }
    state = "stopped"; beat(); clearInterval(timer); process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown());
  process.on("SIGINT", () => void shutdown());
  // Interruptible wait that keeps the state visible.
  const wait = async (ms: number): Promise<void> => { const end = Date.now() + ms; while (!stopping && Date.now() < end) await sleep(Math.min(5000, end - Date.now())); };
  let lastRunMinutes = Number.POSITIVE_INFINITY; let needBackoff = false; let lastPrune = 0; let gaveUp = false; let lastNotifiedBlock = "";
  while (!stopping) {
    if (Date.now() - lastPrune > 3_600_000) {
      lastPrune = Date.now();
      try { const result = await pruneWorktrees(ctx, config.worktreeMaxAgeHours); if (result.pruned.length) log(`pruned ${result.pruned.length} finished worktree(s)`); } catch (error) { log(`worktree prune failed: ${error instanceof Error ? error.message : String(error)}`); }
    }
    if (gaveUp) {
      const current = readState(ctx);
      if (current.campaign?.status === "completed") { state = "completed"; beat(); clearInterval(timer); return; }
      if (planTakeover({ campaignStatus: current.campaign?.status, lease: current.lease, pidAlive }).action === "attach") { gaveUp = false; recoveries = 0; }
      else { state = "gave-up"; note = `watchdog gave up after ${config.maxRecoveries} recoveries; resume manually`; beat(); await wait(60_000); continue; }
    }
    if (needBackoff) {
      const next = watchdogNext({ recoveries }, lastRunMinutes, config);
      recoveries = next.recoveries; needBackoff = false;
      if (next.giveUp) { gaveUp = true; recoveries = config.maxRecoveries; continue; }
      state = "recovering"; note = `backoff ${Math.round(next.delayMs / 1000)}s before recovery ${recoveries}/${config.maxRecoveries}`; log(note); beat();
      await wait(next.delayMs);
      if (stopping) break;
    }
    const snapshot = readState(ctx);
    const status = snapshot.campaign?.status;
    if (status === "completed") { state = "completed"; note = "campaign completed"; beat(); log(note); clearInterval(timer); return; }
    const takeover = planTakeover({ campaignStatus: status, lease: snapshot.lease, pidAlive });
    if (takeover.action === "attach") { state = "attached"; note = takeover.reason; beat(); await wait(30_000); continue; }
    if (takeover.action === "takeover" || takeover.action === "kill-and-takeover") { log(`takeover: ${takeover.reason}`); state = "takeover"; beat(); await takeOver(ctx, takeover.killPid); }
    if (status === "paused") {
      const pause = classifyPause({ campaignStatus: status, currentStep: snapshot.step, events: snapshot.events });
      if (pause.kind === "human") {
        if (lastNotifiedBlock !== pause.reason) { lastNotifiedBlock = pause.reason; runNotify(notifyConfigOf(ctx), "blocked-on-human", { reason: pause.reason }, ctx); }
        state = "blocked-on-human"; note = pause.reason; beat(); await wait(60_000); continue;
      }
      log(`recoverable pause: ${pause.reason}`);
    }
    const decision = chooseResumeMode({ campaignStatus: status, hasBaselineEvent: snapshot.hasBaseline });
    const argv = buildStartArgv(config, decision);
    log(`${decision.reason}: evidra ${argv.join(" ")}`);
    state = "running"; note = decision.reason;
    const startedAt = Date.now();
    child = spawn(process.execPath, [ctx.cliScript, ...argv], { cwd: ctx.root, stdio: "inherit", env: process.env });
    beat();
    const code = await new Promise<number | null>((done) => { child!.once("exit", (exitCode) => done(exitCode)); child!.once("error", () => done(1)); });
    child = undefined;
    lastRunMinutes = (Date.now() - startedAt) / 60_000;
    if (stopping) break;
    const after = readState(ctx);
    log(`controller exited with code ${code} after ${lastRunMinutes.toFixed(1)} min; campaign ${after.campaign?.status ?? "absent"}`);
    if (after.campaign?.status === "completed") { state = "completed"; beat(); clearInterval(timer); return; }
    if (after.campaign?.status === "paused" && classifyPause({ campaignStatus: "paused", currentStep: after.step, events: after.events }).kind === "human") continue;
    needBackoff = true;
  }
}

async function statusScreen(ctx: DaemonContext, json: boolean): Promise<void> {
  const config = existsSync(daemonConfigPath(ctx.stateDirectory)) ? loadConfig(ctx) : undefined;
  const unit = config?.unitName ?? daemonUnitName(ctx.root);
  const snapshot = readState(ctx);
  const beat = readHeartbeat(ctx.stateDirectory);
  const stale = heartbeatIsStale(beat) || !beat || !pidAlive(beat.pid);
  const service = systemctl("is-active", `${unit}.service`).out.split("\n")[0] || "unknown";
  const pause = classifyPause({ campaignStatus: snapshot.campaign?.status, currentStep: snapshot.step, events: snapshot.events });
  let champion: string | undefined; let budget: string | undefined;
  const campaign = snapshot.campaign;
  if (campaign?.startedAt && existsSync(ctx.statePath)) {
    const store = new ResearchStore(ctx.statePath);
    try {
      const metric = metricOf(ctx);
      const found = metric ? searchState(store, metric.name, metric.direction, campaign.startedAt).champion : null;
      if (found) champion = `${found.experimentId} · ${metric?.name}=${found.metric ?? "?"} · ${found.idea.slice(0, 60)}`;
      const elapsed = campaignElapsedMinutes(campaign as Parameters<typeof campaignElapsedMinutes>[0]);
      const tokenBudget = campaign.runtime?.agentTokenBudget ?? 0;
      const tokens = campaignAgentTokens(store.eventsByType("research.agent.usage"), campaign.startedAt);
      budget = `${Math.round(elapsed)}/${campaign.budgetMinutes ?? "?"} min${tokenBudget > 0 ? ` · ${tokens}/${tokenBudget} tokens` : ` · ${tokens} tokens`}`;
      if (campaign.softBudget) {
        const jobs = trainingBriefs(ctx.root).map((brief) => ({ experimentId: brief.experimentId, etaMinutes: brief.etaMinutes }));
        const assessment = assessBudget({ settings: budgetSettingsOf(ctx), state: campaign.softBudget, elapsedMinutes: elapsed, tokensUsed: tokens, history: readCycleHistory(store, campaign.startedAt), jobs, topPriorScore: topOpenPriorScore(store, campaign.startedAt), windDownActive: Boolean(campaign.windDown) });
        budget = formatBudgetLine({ state: campaign.softBudget, elapsedMinutes: elapsed, tokensUsed: tokens, assessment, windDownActive: Boolean(campaign.windDown) });
      }
    } finally { store.close(); }
  }
  const ledgerRows = readImprovementLedger(ctx.stateDirectory).slice(-5).map((entry) => `#${entry.seq} ${entry.stage.padEnd(7)} ${entry.experimentId} ${entry.accepted ? "ACCEPT" : "reject"} ${entry.improvement == null ? "" : `d=${entry.improvement.toFixed(5)} `}${(entry.title ?? entry.reason).slice(0, 50)}`);
  let state: string;
  let detail: string | undefined;
  if (campaign?.status === "completed") state = "completed";
  else if (campaign?.status === "paused" && pause.kind === "human") { state = "BLOCKED-ON-HUMAN"; detail = pause.reason; }
  else if (beat && !stale) { state = beat.state; detail = beat.note; }
  else if (campaign?.status === "running") { state = "DOWN (campaign marked running, no live daemon)"; detail = `service ${service}`; }
  else { state = campaign ? `stopped (${campaign.status})` : "no campaign"; detail = `service ${service}`; }
  const view = { unit, state, detail, phase: campaign?.currentStep ?? snapshot.step ?? undefined, cycle: campaign?.currentCycle, ledgerRows, champion, heartbeat: beat ? `${beat.at} (${Math.round((Date.now() - Date.parse(beat.at)) / 1000)}s ago)` : undefined, heartbeatStale: Boolean(beat) && stale, budget, handoff: handoffStatusLine(ctx.stateDirectory), tailCommand: `journalctl --user -u ${unit}.service -f`, pause: campaign?.status === "paused" ? pause : undefined, recoveries: beat?.recoveries };
  console.log(json ? JSON.stringify({ ...view, service }, null, 2) : formatStatus(view));
}

export function registerDaemon(program: Command, ctx: DaemonContext): void {
  const daemon = program.command("daemon").description("Run the campaign headless under a systemd --user service that survives reboots and recovers by itself");
  daemon.command("install")
    .description("Write the systemd --user unit and daemon config for this project, enable it (linger-aware)")
    .option("--goal <goal>").option("--budget <duration>").option("--gpu-budget <hours>").option("--stop <condition>").option("--provider <provider>").option("--model <model>").option("--fallback-model <model>").option("--thinking <effort>").option("--lanes <count>").option("--lane-budget <duration>").option("--agent-token-budget <tokens>").option("--limit-policy <policy>").option("--executor <executor>").option("--autonomy <level>").option("--scout <width>")
    .option("--unit-name <name>", "service name (default evidra-<project>)")
    .option("--memory-max <size>", "MemoryMax for the whole service cgroup", DEFAULT_DAEMON_CONFIG.memoryMax)
    .option("--limit-nofile <n>", "LimitNOFILE", String(DEFAULT_DAEMON_CONFIG.limitNoFile))
    .option("--max-recoveries <n>", "watchdog re-resumes before giving up", String(DEFAULT_DAEMON_CONFIG.maxRecoveries))
    .option("--backoff-base <seconds>", "first watchdog wait", String(DEFAULT_DAEMON_CONFIG.backoffBaseSeconds))
    .option("--backoff-max <seconds>", "watchdog wait cap", String(DEFAULT_DAEMON_CONFIG.backoffMaxSeconds))
    .option("--worktree-max-age-hours <hours>", "prune finished experiment worktrees older than this", String(DEFAULT_DAEMON_CONFIG.worktreeMaxAgeHours))
    .option("--out <dir>", "only write the unit file into this directory (no systemctl, no enable)")
    .option("--no-enable", "install but do not enable")
    .action((options: Record<string, string | boolean | undefined> & { out?: string; enable?: boolean }) => {
      const passthrough = ["goal", "budget", "gpuBudget", "stop", "provider", "model", "fallbackModel", "thinking", "lanes", "laneBudget", "agentTokenBudget", "limitPolicy", "executor", "autonomy", "scout"] as const;
      const startArgs = passthrough.flatMap((key) => options[key] === undefined ? [] : [`--${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`, String(options[key])]);
      const config: DaemonConfig = { startArgs, memoryMax: String(options.memoryMax), limitNoFile: Number(options.limitNofile), maxRecoveries: Number(options.maxRecoveries), backoffBaseSeconds: Number(options.backoffBase), backoffMaxSeconds: Number(options.backoffMax), worktreeMaxAgeHours: Number(options.worktreeMaxAgeHours), healthyRunMinutes: DEFAULT_DAEMON_CONFIG.healthyRunMinutes, unitName: String(options.unitName ?? daemonUnitName(ctx.root)) };
      mkdirSync(join(ctx.stateDirectory, "daemon"), { recursive: true });
      writeFileSync(daemonConfigPath(ctx.stateDirectory), `${JSON.stringify(config, null, 2)}\n`);
      const unit = renderSystemdUnit({ projectRoot: ctx.root, nodePath: process.execPath, cliScript: ctx.cliScript, config, environment: ctx.stateDirectory !== join(ctx.root, ".sota") ? { EVIDRA_STATE_DIR: ctx.stateDirectory } : undefined });
      const directory = options.out ? resolve(String(options.out)) : unitDirectory();
      mkdirSync(directory, { recursive: true });
      const file = join(directory, `${config.unitName}.service`);
      writeFileSync(file, unit);
      console.log(`Wrote ${file}`);
      if (options.out) {
        const verify = spawnSync("systemd-analyze", ["--user", "verify", file], { encoding: "utf8" });
        console.log(verify.error ? "systemd-analyze not available; skipped verification." : verify.status === 0 && !verify.stderr.trim() ? "systemd-analyze verify: ok" : `systemd-analyze verify:\n${verify.stderr || verify.stdout}`);
        return;
      }
      console.log(systemctl("daemon-reload").out || "daemon-reload ok");
      if (options.enable !== false) console.log(systemctl("enable", `${config.unitName}.service`).out);
      const user = process.env.USER ?? "";
      const linger = spawnSync("loginctl", ["show-user", user, "-p", "Linger", "--value"], { encoding: "utf8" }).stdout?.trim();
      if (linger !== "yes") {
        const enabled = spawnSync("loginctl", ["enable-linger", user], { encoding: "utf8" });
        console.log(enabled.status === 0 ? "Enabled linger so the service starts at boot without a login." : `Linger is off: the service will only start after you log in. Run: sudo loginctl enable-linger ${user}`);
      } else console.log("Linger already enabled: the service starts at boot.");
      console.log(`Start it with: evidra daemon start`);
    });
  for (const action of ["start", "stop"] as const) {
    daemon.command(action).description(`${action[0].toUpperCase()}${action.slice(1)} the daemon service`).action(() => {
      const unit = loadConfig(ctx).unitName;
      const result = systemctl(action, `${unit}.service`);
      console.log(result.out || `${action} ${unit}: ok`);
      if (result.status !== 0) process.exitCode = result.status;
    });
  }
  daemon.command("status").description("One compact screen: state, phase, ledger, champion, heartbeat, budget, tail command").option("--json", "machine-readable").action((options: { json?: boolean }) => statusScreen(ctx, Boolean(options.json)));
  daemon.command("logs").description("Show daemon logs from the journal").option("-f, --follow", "follow").option("-n, --lines <n>", "lines", "100").action((options: { follow?: boolean; lines: string }) => {
    const unit = loadConfig(ctx).unitName;
    spawnSync("journalctl", ["--user", "-u", `${unit}.service`, "-n", options.lines, "--no-pager", ...(options.follow ? ["-f"] : [])], { stdio: "inherit" });
  });
  daemon.command("run").description("Supervisor loop used by the service: recover, run the campaign, watchdog").action(() => runDaemon(ctx));
  daemon.command("prune").description("Remove finished experiment worktrees older than the configured age (champion lineage kept)").option("--hours <n>", "age limit in hours").option("--dry-run", "list only").action(async (options: { hours?: string; dryRun?: boolean }) => {
    const hours = options.hours ? Number(options.hours) : existsSync(daemonConfigPath(ctx.stateDirectory)) ? loadConfig(ctx).worktreeMaxAgeHours : DEFAULT_DAEMON_CONFIG.worktreeMaxAgeHours;
    const result = await pruneWorktrees(ctx, hours, options.dryRun);
    console.log(`${options.dryRun ? "Would prune" : "Pruned"} ${result.pruned.length} worktree(s) older than ${hours}h; kept ${result.kept}.${result.pruned.length ? `\n${result.pruned.join("\n")}` : ""}`);
  });
}

export type { PauseKind };
