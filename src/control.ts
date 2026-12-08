/** Shared run control for CLI, TUI and GUI. A run is a detached `evidra run` process; its lock
 *  file (<state>.lock) holds the pid, so any interface can see whether it is running and stop it.
 *  Steering notes are appended to <state>/steer.jsonl and shown to the agent in every prompt. */
import { spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { champion } from "./loop.js";
import { Workspace } from "./store.js";
import type { Strategy } from "./types.js";

const CLI = join(dirname(fileURLToPath(import.meta.url)), "cli.js");

export interface RunInfo {
  stateDir: string;
  strategy?: string;
  iteration: number;
  champion?: number;
  costUsd: number;
  running: boolean;
  pid?: number;
}

/** State directories inside a task: .evidra plus any --state dir holding a state.json. */
export function listRuns(taskDir: string): RunInfo[] {
  const dir = resolve(taskDir);
  const names = new Set([".evidra"]);
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory() && existsSync(join(dir, entry.name, "state.json"))) names.add(entry.name);
  }
  return [...names].map((stateDir) => {
    const ws = new Workspace(dir, stateDir);
    const pid = runningPid(ws);
    if (!ws.hasState()) return { stateDir, iteration: 0, costUsd: 0, running: !!pid, pid };
    const state = ws.load();
    return { stateDir, strategy: state.strategy, iteration: state.iteration, champion: champion(state).score, costUsd: state.costUsd, running: !!pid, pid };
  });
}

export function runningPid(ws: Workspace): number | undefined {
  const lock = `${ws.home}.lock`;
  if (!existsSync(lock)) return undefined;
  const pid = Number(readFileSync(lock, "utf8"));
  try { process.kill(pid, 0); return pid; } catch { return undefined; }
}

export interface StartOptions {
  iterations: number;
  strategy?: Strategy;
  concurrency?: number;
  fresh?: boolean;
  budgetUsd?: number;
  until?: number;
  model?: string;
  agent?: string;
}

/** Start a detached run whose output goes to <state>/run.log. Returns the child pid. */
export function startRun(ws: Workspace, options: StartOptions): number {
  if (runningPid(ws)) throw new Error("a run is already active for this state");
  mkdirSync(ws.home, { recursive: true });
  const stateDir = ws.home.startsWith(ws.dir) ? ws.home.slice(ws.dir.length + 1) : ws.home;
  const args = [CLI, "run", ws.dir, "--state", stateDir, "-n", String(options.iterations)];
  if (options.strategy) args.push("--strategy", options.strategy);
  if (options.concurrency) args.push("-j", String(options.concurrency));
  if (options.fresh) args.push("--fresh");
  if (options.budgetUsd !== undefined) args.push("--budget", String(options.budgetUsd));
  if (options.until !== undefined) args.push("--until", String(options.until));
  if (options.model) args.push("--model", options.model);
  if (options.agent) args.push("--agent", options.agent);
  const log = openSync(join(ws.home, "run.log"), "a");
  const child = spawn(process.execPath, args, { detached: true, stdio: ["ignore", log, log] });
  closeSync(log); // the child holds its own copy
  child.unref();
  return child.pid!;
}

/** Graceful stop: the run finishes attempts in flight, then exits. `hard` kills at once. */
export function stopRun(ws: Workspace, hard = false): boolean {
  const pid = runningPid(ws);
  if (!pid) return false;
  process.kill(pid, hard ? "SIGTERM" : "SIGINT");
  return true;
}

export { readSteer, steer, type SteerNote } from "./store.js";

export function runLog(ws: Workspace, lines = 200): string {
  const path = join(ws.home, "run.log");
  return existsSync(path) ? readFileSync(path, "utf8").split("\n").slice(-lines).join("\n") : "";
}
