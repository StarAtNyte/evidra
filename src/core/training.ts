import { spawn, spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tailLines, type FailureEvidence } from "./failure-evidence.js";

/**
 * Long-running training jobs (a fine-tuned specialist, 60-150 minutes on one GPU).
 *
 * A job is a detached process (a systemd-run --user transient unit when available, otherwise a detached session) described
 * entirely by files under <root>/.sota/training/<experimentId>: state.json, run.sh, train.log, heartbeat, pid, exit.code.
 * Nothing lives in the controller process, so a daemon restart or a machine reboot loses nothing: the next advanceTraining()
 * sees a dead job without an exit code and starts the same command again with EVIDRA_TRAIN_RESUME=1 and the same
 * checkpoint directory. The train command itself is responsible for continuing from its checkpoint.
 */
export type TrainingStatus = "queued" | "running" | "completed" | "failed" | "suspended";

export interface TrainingSpec {
  experimentId: string;
  command: string[];
  /** Experiment worktree the command runs in. */
  cwd: string;
  /** Secret-free worker environment (see prepareExperimentEnvironment). */
  env: Record<string, string>;
  timeoutMinutes: number;
  gpu: boolean;
  memory?: string;
  /** Absolute; created if missing. */
  checkpointDir: string;
  /** File inside checkpointDir that a finished job must have written. */
  outputFile?: string;
  maxResumes: number;
}

export interface TrainingState extends TrainingSpec {
  status: TrainingStatus;
  submittedAt: string;
  /** Start of the first attempt. */
  startedAt?: string;
  /** Start of the current attempt. */
  attemptStartedAt?: string;
  finishedAt?: string;
  attempts: number;
  resumes: number;
  /** Wall-clock seconds spent by attempts that ended (the running attempt is added on read). */
  priorSeconds: number;
  mode?: "systemd" | "detached";
  unit?: string;
  exitCode?: number | null;
  /** Why the job failed, and which class: training (the command failed), resource (memory), timeout, lost, cancelled. */
  failure?: { cls: "training" | "resource" | "timeout" | "lost" | "cancelled"; reason: string; outputTail: string };
  /** Path handed to the evaluator through trainOutputEnv once completed. */
  outputPath: string;
  /** Set while status is "suspended": the job was checkpointed and stopped (ceiling, SIGTERM, takeover) and can be resumed exactly. */
  suspended?: { at: string; reason: string; resumeToken: string; checkpointDir: string; priorStatus: "queued" | "running"; resumeCommand: string };
}

export function trainingRoot(root: string): string { return join(root, ".sota", "training"); }
export function trainingDir(root: string, id: string): string { return join(trainingRoot(root), safeId(id)); }
function safeId(id: string): string { return id.replace(/[^a-zA-Z0-9_.-]/g, "_").slice(0, 120); }
const file = (root: string, id: string, name: string): string => join(trainingDir(root, id), name);
const GPU_LOCK = (root: string): string => join(trainingRoot(root), "gpu.lock");

function writeJson(path: string, value: unknown): void {
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(tmp, path);
}
function readJson<T>(path: string): T | undefined {
  try { return JSON.parse(readFileSync(path, "utf8")) as T; } catch { return undefined; }
}
function readText(path: string): string | undefined {
  try { return readFileSync(path, "utf8").trim(); } catch { return undefined; }
}

export function readTraining(root: string, id: string): TrainingState | undefined {
  return readJson<TrainingState>(file(root, id, "state.json"));
}
function save(root: string, state: TrainingState): void { writeJson(file(root, state.experimentId, "state.json"), state); }

export function listTraining(root: string): TrainingState[] {
  const base = trainingRoot(root);
  if (!existsSync(base)) return [];
  const states: TrainingState[] = [];
  for (const name of readdirSync(base)) {
    const state = readJson<TrainingState>(join(base, name, "state.json"));
    if (state?.experimentId) states.push(state);
  }
  return states.sort((a, b) => a.submittedAt.localeCompare(b.submittedAt));
}

/** Register a job. Idempotent: an existing job (any status) is returned untouched. */
export function submitTraining(root: string, spec: TrainingSpec, now = new Date()): TrainingState {
  const existing = readTraining(root, spec.experimentId);
  if (existing) return existing;
  mkdirSync(trainingDir(root, spec.experimentId), { recursive: true });
  mkdirSync(spec.checkpointDir, { recursive: true });
  const state: TrainingState = {
    ...spec,
    status: "queued",
    submittedAt: now.toISOString(),
    attempts: 0,
    resumes: 0,
    priorSeconds: 0,
    outputPath: spec.outputFile ? join(spec.checkpointDir, spec.outputFile) : spec.checkpointDir,
  };
  save(root, state);
  return state;
}

function pidAlive(pid: number | undefined, marker: string): boolean {
  if (!pid || !Number.isInteger(pid)) return false;
  try { process.kill(pid, 0); } catch { return false; }
  // Guard against pid reuse after a reboot: the process must be our wrapper script.
  try { return readFileSync(`/proc/${pid}/cmdline`, "utf8").includes(marker); } catch { return process.platform !== "linux"; }
}

function jobAlive(root: string, state: TrainingState): boolean {
  const pid = Number(readText(file(root, state.experimentId, "pid")));
  return pidAlive(pid, file(root, state.experimentId, "run.sh"));
}

/** Seconds of wall clock the job has used, including the running attempt. */
export function trainingElapsedSeconds(state: TrainingState, now = Date.now()): number {
  const running = state.status === "running" && state.attemptStartedAt ? Math.max(0, (now - Date.parse(state.attemptStartedAt)) / 1000) : 0;
  return state.priorSeconds + running;
}

export function trainingProgress(root: string, state: TrainingState): { fraction?: number; step?: string } | undefined {
  const progress = readJson<{ fraction?: unknown; step?: unknown }>(file(root, state.experimentId, "progress.json"));
  if (!progress) return undefined;
  return {
    ...(typeof progress.fraction === "number" && progress.fraction > 0 && progress.fraction <= 1 ? { fraction: progress.fraction } : {}),
    ...(typeof progress.step === "string" ? { step: progress.step } : {}),
  };
}

function shellQuote(value: string): string { return `'${value.replaceAll("'", `'\\''`)}'`; }

function substitute(command: string[], state: TrainingState): string[] {
  return command.map((part) => part.replaceAll("{checkpointDir}", state.checkpointDir).replaceAll("{experimentId}", state.experimentId));
}

let systemdCache: boolean | undefined;
export function systemdUserAvailable(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.EVIDRA_TRAIN_NO_SYSTEMD === "1") return false;
  if (systemdCache !== undefined) return systemdCache;
  const probe = spawnSync("systemd-run", ["--user", "--version"], { encoding: "utf8", timeout: 5000 });
  const bus = Boolean(env.XDG_RUNTIME_DIR ?? (process.getuid ? `/run/user/${process.getuid()}` : "")) && existsSync(`${env.XDG_RUNTIME_DIR ?? `/run/user/${process.getuid?.()}`}/bus`);
  systemdCache = probe.status === 0 && bus;
  return systemdCache;
}

function unitName(id: string): string { return `evidra-train-${safeId(id)}`.slice(0, 200); }

function writeRunScript(root: string, state: TrainingState, remainingSeconds: number, resume: boolean): string {
  const dir = trainingDir(root, state.experimentId);
  const script = join(dir, "run.sh");
  const lines = [
    "#!/bin/bash",
    `D=${shellQuote(dir)}`,
    'echo $$ > "$D/pid"',
    ...Object.entries(state.env).filter(([key, value]) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(key) && value !== undefined).map(([key, value]) => `export ${key}=${shellQuote(String(value))}`),
    `export EVIDRA_TRAIN_EXPERIMENT_ID=${shellQuote(state.experimentId)}`,
    `export EVIDRA_TRAIN_CHECKPOINT_DIR=${shellQuote(state.checkpointDir)}`,
    `export EVIDRA_TRAIN_RESUME=${resume ? 1 : 0}`,
    `export EVIDRA_TRAIN_ATTEMPT=${state.attempts}`,
    'export EVIDRA_TRAIN_PROGRESS="$D/progress.json"',
    `cd ${shellQuote(state.cwd)} || { echo "cannot cd to worktree" >> "$D/train.log"; echo 127 > "$D/exit.code"; exit 127; }`,
    'rm -f "$D/exit.code"',
    '( while kill -0 $$ 2>/dev/null; do date +%s > "$D/heartbeat"; sleep 15; done ) >/dev/null 2>&1 &',
    `echo "=== evidra train attempt ${state.attempts} (resume=${resume ? 1 : 0}) $(date -Is) ===" >> "$D/train.log"`,
    `timeout -k 30 ${Math.max(1, Math.floor(remainingSeconds))} ${substitute(state.command, state).map(shellQuote).join(" ")} >> "$D/train.log" 2>&1`,
    "code=$?",
    'echo "$code" > "$D/exit.code.tmp" && mv "$D/exit.code.tmp" "$D/exit.code"',
    "exit 0",
    "",
  ];
  writeFileSync(script, lines.join("\n"), { mode: 0o700 });
  return script;
}

function startAttempt(root: string, state: TrainingState, now: Date): TrainingState {
  const resume = state.attempts > 0;
  const remaining = state.timeoutMinutes * 60 - state.priorSeconds;
  const attempt: TrainingState = { ...state, attempts: state.attempts + 1, ...(resume ? { resumes: state.resumes + 1 } : {}) };
  const dir = trainingDir(root, state.experimentId);
  for (const name of ["exit.code", "pid", "heartbeat"]) rmSync(join(dir, name), { force: true });
  const script = writeRunScript(root, attempt, remaining, resume);
  const logFd = openSync(join(dir, "launcher.log"), "a");
  const useSystemd = systemdUserAvailable();
  let mode: "systemd" | "detached" = useSystemd ? "systemd" : "detached";
  const unit = unitName(state.experimentId);
  try {
    if (useSystemd) {
      spawnSync("systemctl", ["--user", "reset-failed", `${unit}.service`], { timeout: 5000 });
      const args = ["--user", "--collect", "--quiet", `--unit=${unit}`, `--description=evidra training ${state.experimentId}`, "-p", "KillMode=control-group"];
      if (state.memory) args.push("-p", `MemoryMax=${state.memory}`, "-p", "MemorySwapMax=0");
      args.push("bash", script);
      const started = spawnSync("systemd-run", args, { encoding: "utf8", timeout: 15_000 });
      if (started.status !== 0) {
        writeFileSync(join(dir, "launcher.log"), `systemd-run failed (${started.status}): ${started.stderr}\nfalling back to a detached process\n`, { flag: "a" });
        mode = "detached";
      }
    }
    if (mode === "detached") {
      const child = spawn("bash", [script], { detached: true, stdio: ["ignore", logFd, logFd], cwd: state.cwd });
      child.unref();
    }
  } finally { closeSync(logFd); }
  const next: TrainingState = { ...attempt, status: "running", mode, ...(mode === "systemd" ? { unit } : {}), startedAt: state.startedAt ?? now.toISOString(), attemptStartedAt: now.toISOString() };
  save(root, next);
  return next;
}

/** Gpu lock: owned by one experiment while its job is running. A lock whose owner is not running (or is dead) is stale and taken over. */
function tryAcquireGpu(root: string, id: string, now: number): boolean {
  mkdirSync(trainingRoot(root), { recursive: true });
  const lock = GPU_LOCK(root);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      writeFileSync(lock, JSON.stringify({ experimentId: id, at: new Date(now).toISOString() }), { flag: "wx" });
      return true;
    } catch {
      const owner = readJson<{ experimentId?: string; at?: string }>(lock);
      if (owner?.experimentId === id) return true;
      const ownerState = owner?.experimentId ? readTraining(root, owner.experimentId) : undefined;
      const fresh = owner?.at ? now - Date.parse(owner.at) < 60_000 : false;
      // Owner still training (live process) keeps the lock; a just-written lock is given a minute to show its job.
      if (ownerState && ownerState.status === "running" && (jobAlive(root, ownerState) || fresh)) return false;
      if (ownerState && ownerState.status === "queued" && fresh) return false;
      rmSync(lock, { force: true });
    }
  }
  return false;
}
function releaseGpu(root: string, id: string): void {
  const owner = readJson<{ experimentId?: string }>(GPU_LOCK(root));
  if (owner?.experimentId === id) rmSync(GPU_LOCK(root), { force: true });
}
export function gpuLockOwner(root: string): string | undefined {
  return readJson<{ experimentId?: string }>(GPU_LOCK(root))?.experimentId;
}

function systemdResult(unit: string | undefined): string | undefined {
  if (!unit) return undefined;
  const shown = spawnSync("systemctl", ["--user", "show", `${unit}.service`, "-p", "Result"], { encoding: "utf8", timeout: 5000 });
  return /Result=(\S+)/.exec(shown.stdout ?? "")?.[1];
}

const OOM_TEXT = /out of memory|Cannot allocate memory|MemoryError|oom-kill|Killed\b/i;

/** Classify a finished-badly job. Resource kills (memory) are UNEVALUATED, not refuted; everything else here is a training failure. */
export function classifyTrainingFailure(input: { exitCode: number | null; output: string; timedOut?: boolean; memory?: string; unitResult?: string }): { cls: "training" | "resource" | "timeout"; reason: string } {
  if (input.timedOut || input.exitCode === 124) return { cls: "timeout", reason: "training exceeded trainTimeoutMinutes" };
  if (input.unitResult === "oom-kill" || input.exitCode === 137 || OOM_TEXT.test(input.output)) {
    const cuda = /CUDA out of memory/i.test(input.output);
    return { cls: "resource", reason: `training out of ${cuda ? "GPU" : "host"} memory${input.memory && !cuda ? ` (cap ${input.memory})` : ""}${input.exitCode !== null ? `, exit ${input.exitCode}` : ""}` };
  }
  return { cls: "training", reason: `train command exited ${input.exitCode ?? "by signal"}` };
}

function fail(root: string, state: TrainingState, cls: NonNullable<TrainingState["failure"]>["cls"], reason: string, exitCode: number | null, now: Date): TrainingState {
  const tail = tailLines(readText(file(root, state.experimentId, "train.log")) ?? "");
  const failed: TrainingState = {
    ...state, status: "failed", finishedAt: now.toISOString(), exitCode,
    priorSeconds: trainingElapsedSeconds(state, now.getTime()),
    failure: { cls, reason, outputTail: tail },
  };
  save(root, failed);
  if (state.gpu) releaseGpu(root, state.experimentId);
  return failed;
}

/**
 * Move every job one step: start queued jobs when resources allow (one GPU job at a time), detect finished jobs, resume jobs that
 * vanished (reboot, kill), fail jobs past their budget. Safe to call from any process at any time, repeatedly.
 */
export function advanceTraining(root: string, options: { now?: Date } = {}): TrainingState[] {
  mkdirSync(trainingRoot(root), { recursive: true });
  const tickLock = join(trainingRoot(root), "advance.lock");
  try { if (Date.now() - statSync(tickLock).mtimeMs > 120_000) rmSync(tickLock, { recursive: true, force: true }); } catch { /* none */ }
  try { mkdirSync(tickLock); } catch { return listTraining(root); } // another process is advancing right now
  try { return advanceLocked(root, options.now ?? new Date()); } finally { rmSync(tickLock, { recursive: true, force: true }); }
}

function advanceLocked(root: string, now: Date): TrainingState[] {
  const states = listTraining(root);
  const out: TrainingState[] = [];
  for (let state of states) {
    if (state.status === "running") {
      const dir = trainingDir(root, state.experimentId);
      const codeText = readText(join(dir, "exit.code"));
      const alive = jobAlive(root, state);
      if (codeText !== undefined && /^\d+$/.test(codeText)) {
        const exitCode = Number(codeText);
        const cancelled = existsSync(join(dir, "cancelled"));
        if (cancelled) state = fail(root, state, "cancelled", "training cancelled", exitCode, now);
        else if (exitCode === 0) {
          if (state.outputFile && !existsSync(state.outputPath)) state = fail(root, state, "training", `train command exited 0 but did not write ${state.outputFile} in the checkpoint directory`, 0, now);
          else {
            state = { ...state, status: "completed", exitCode: 0, finishedAt: now.toISOString(), priorSeconds: trainingElapsedSeconds(state, now.getTime()) };
            save(root, state);
            if (state.gpu) releaseGpu(root, state.experimentId);
          }
        } else if (exitCode === 143 && state.resumes < state.maxResumes) {
          // SIGTERM: the machine or its service manager stopped the job (shutdown), not the training code. Treat as a vanished job.
          state = resumeOrFail(root, state, now, `terminated (exit 143)`);
        } else {
          const output = tailLines(readText(join(dir, "train.log")) ?? "", 200);
          const classified = classifyTrainingFailure({ exitCode, output, memory: state.memory, unitResult: undefined });
          state = fail(root, state, classified.cls, classified.reason, exitCode, now);
        }
      } else if (!alive && !existsSync(join(dir, "pid")) && state.attemptStartedAt && now.getTime() - Date.parse(state.attemptStartedAt) < 30_000) {
        // Just launched: the wrapper has not written its pid yet (systemd-run and process start take a moment).
      } else if (!alive) {
        // Vanished without an exit code: reboot, kill -9, OOM kill of the whole unit.
        const result = state.mode === "systemd" ? systemdResult(state.unit) : undefined;
        if (result === "oom-kill") state = fail(root, state, "resource", `training unit killed for exceeding memory${state.memory ? ` (cap ${state.memory})` : ""}`, null, now);
        else state = resumeOrFail(root, state, now, "job vanished without an exit code");
      } else if (trainingElapsedSeconds(state, now.getTime()) > state.timeoutMinutes * 60 + 90) {
        stopJob(root, state);
        state = fail(root, state, "timeout", "training exceeded trainTimeoutMinutes", 124, now);
      }
    }
    out.push(state);
  }
  // Start queued jobs, oldest first; a GPU job needs the lock.
  for (let index = 0; index < out.length; index += 1) {
    const state = out[index]!;
    if (state.status !== "queued") continue;
    if (state.gpu && !tryAcquireGpu(root, state.experimentId, now.getTime())) continue;
    out[index] = startAttempt(root, state, now);
  }
  return out;
}

function resumeOrFail(root: string, state: TrainingState, now: Date, why: string): TrainingState {
  const lastBeat = Number(readText(file(root, state.experimentId, "heartbeat")));
  const attemptEnd = Number.isFinite(lastBeat) && lastBeat > 0 && state.attemptStartedAt ? Math.min(now.getTime(), lastBeat * 1000) : now.getTime();
  const attemptSeconds = state.attemptStartedAt ? Math.max(0, (attemptEnd - Date.parse(state.attemptStartedAt)) / 1000) : 0;
  const prior = state.priorSeconds + attemptSeconds;
  if (state.resumes >= state.maxResumes) return fail(root, { ...state, priorSeconds: prior }, "lost", `${why}; gave up after ${state.resumes} resumes`, null, now);
  if (prior >= state.timeoutMinutes * 60) return fail(root, { ...state, priorSeconds: prior }, "timeout", `${why}; trainTimeoutMinutes budget used up`, null, now);
  // Back to queued with the time already spent recorded: the GPU lock is re-acquired and the command is started again with resume=1.
  const queued: TrainingState = { ...state, status: "queued", priorSeconds: prior };
  delete queued.attemptStartedAt;
  save(root, queued);
  return queued;
}

function stopJob(root: string, state: TrainingState): void {
  if (state.mode === "systemd" && state.unit) spawnSync("systemctl", ["--user", "stop", `${state.unit}.service`], { timeout: 15_000 });
  const pid = Number(readText(file(root, state.experimentId, "pid")));
  if (pid && pidAlive(pid, file(root, state.experimentId, "run.sh"))) {
    try { process.kill(-pid, "SIGTERM"); } catch { try { process.kill(pid, "SIGTERM"); } catch { /* gone */ } }
  }
}

/** Stop a job and mark it cancelled (kept for evidence). */
export function cancelTraining(root: string, id: string, now = new Date()): TrainingState | undefined {
  const state = readTraining(root, id);
  if (!state || state.status === "completed" || state.status === "failed") return state;
  writeFileSync(file(root, id, "cancelled"), "1");
  stopJob(root, state);
  return fail(root, state, "cancelled", "training cancelled by the operator", null, now);
}

/**
 * Suspend a queued/running job cleanly: SIGTERM the process group so the train command can write a checkpoint, wait a short
 * grace period, release the GPU lock and record a resume token. Never marks the job failed; resumeSuspendedTraining() continues it.
 */
export function suspendTraining(root: string, id: string, reason: string, options: { now?: Date; graceMs?: number } = {}): TrainingState | undefined {
  const state = readTraining(root, id);
  if (!state || (state.status !== "queued" && state.status !== "running")) return state;
  const now = options.now ?? new Date();
  const wasRunning = state.status === "running";
  let spent = state.priorSeconds;
  if (wasRunning) {
    spent = trainingElapsedSeconds(state, now.getTime());
    stopJob(root, state);
    const deadline = Date.now() + (options.graceMs ?? 20_000);
    while (Date.now() < deadline && jobAlive(root, state)) spawnSync("sleep", ["0.25"]);
  }
  const suspended: TrainingState = {
    ...state, status: "suspended", priorSeconds: spent,
    suspended: { at: now.toISOString(), reason, resumeToken: `${state.experimentId}@attempt${state.attempts}`, checkpointDir: state.checkpointDir, priorStatus: wasRunning ? "running" : "queued", resumeCommand: `evidra training resume ${state.experimentId}` },
  };
  delete suspended.attemptStartedAt;
  save(root, suspended);
  if (state.gpu) releaseGpu(root, state.experimentId);
  return suspended;
}

/** Put a suspended job back in the queue; the next advanceTraining() restarts it with EVIDRA_TRAIN_RESUME=1 from its checkpoint. */
export function resumeSuspendedTraining(root: string, id: string): TrainingState | undefined {
  const state = readTraining(root, id);
  if (!state || state.status !== "suspended") return state;
  const { suspended: _suspended, ...rest } = state;
  void _suspended;
  const queued: TrainingState = { ...rest, status: "queued", maxResumes: state.maxResumes + 1 };
  save(root, queued);
  return queued;
}

/** Failure evidence for a failed job, in the shape the ledger and the director already use (kind "training", or "resource" for memory kills). */
export function trainingFailureEvidence(state: TrainingState, now = new Date()): FailureEvidence {
  const failure = state.failure ?? { cls: "training" as const, reason: "training failed", outputTail: "" };
  return {
    stage: "train",
    kind: failure.cls === "resource" ? "resource" : "training",
    reason: `training ${failure.cls}: ${failure.reason}`,
    command: state.command,
    exitCode: state.exitCode ?? null,
    durationSeconds: Math.round(state.priorSeconds),
    outputTail: tailLines(failure.outputTail),
    capturedAt: now.toISOString(),
  };
}

export interface TrainingBrief { experimentId: string; status: TrainingStatus; gpu: boolean; elapsedMinutes: number; etaMinutes: number | null; budgetMinutes: number; resumes: number; progress?: string; waitingForGpu?: boolean }

/** In-flight jobs for the director: elapsed time and ETA (from progress.json when the job reports it, else the remaining budget as an upper bound). */
export function trainingBriefs(root: string, now = Date.now()): TrainingBrief[] {
  const inFlight = listTraining(root).filter((state) => state.status === "queued" || state.status === "running");
  const owner = gpuLockOwner(root);
  return inFlight.map((state) => {
    const elapsed = trainingElapsedSeconds(state, now);
    const progress = trainingProgress(root, state);
    const budget = state.timeoutMinutes * 60;
    const eta = state.status === "queued" ? null : progress?.fraction ? Math.max(0, elapsed / progress.fraction - elapsed) : Math.max(0, budget - elapsed);
    return {
      experimentId: state.experimentId,
      status: state.status,
      gpu: state.gpu,
      elapsedMinutes: Math.round(elapsed / 60),
      etaMinutes: eta === null ? null : Math.round(eta / 60),
      budgetMinutes: state.timeoutMinutes,
      resumes: state.resumes,
      ...(progress?.step ? { progress: progress.step } : progress?.fraction ? { progress: `${Math.round(progress.fraction * 100)}%` } : {}),
      ...(state.status === "queued" && state.gpu && owner && owner !== state.experimentId ? { waitingForGpu: true } : {}),
    };
  });
}

export function trainingLogTail(root: string, id: string, lines = 40): string {
  return tailLines(readText(file(root, id, "train.log")) ?? "", lines);
}

export function resolveCheckpointDir(root: string, workspace: string, base: string | undefined, id: string): string {
  return base ? resolve(workspace, base, safeId(id)) : join(trainingDir(root, id), "checkpoint");
}

export function trainingLogPath(root: string, id: string): string { return file(root, id, "train.log"); }
export function trainingDirExists(root: string, id: string): boolean { try { return statSync(trainingDir(root, id)).isDirectory(); } catch { return false; } }

/** The training spec for an experiment from the competition's execution block, or undefined when no trainCommand is configured. */
export function buildTrainingSpec(input: {
  execution: { trainCommand?: string[]; trainTimeoutMinutes?: number; trainResources?: { gpu?: boolean; memory?: string }; trainCheckpointDir?: string; trainOutputFile?: string; trainMaxResumes?: number } | undefined;
  root: string; workspace: string; experimentId: string; cwd: string; env: NodeJS.ProcessEnv;
}): TrainingSpec | undefined {
  const execution = input.execution;
  if (!execution?.trainCommand) return undefined;
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(input.env)) if (typeof value === "string") env[key] = value;
  return {
    experimentId: input.experimentId,
    command: execution.trainCommand,
    cwd: input.cwd,
    env,
    timeoutMinutes: execution.trainTimeoutMinutes ?? 180,
    gpu: execution.trainResources?.gpu ?? true,
    ...(execution.trainResources?.memory ? { memory: execution.trainResources.memory } : {}),
    checkpointDir: resolveCheckpointDir(input.root, input.workspace, execution.trainCheckpointDir, input.experimentId),
    ...(execution.trainOutputFile ? { outputFile: execution.trainOutputFile } : {}),
    maxResumes: execution.trainMaxResumes ?? 6,
  };
}
