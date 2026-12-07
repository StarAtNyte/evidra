/** Task loading and durable state under <task>/.evidra/.
 *
 *  .evidra/state.json         archive, islands, champion, lessons (rewritten atomically)
 *  .evidra/log.jsonl          append-only event log
 *  .evidra/programs/<id>/     the program's files */
import { appendFileSync, copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import type { Program, State, Strategy, TaskConfig } from "./types.js";

export class Workspace {
  readonly dir: string;
  readonly task: TaskConfig;
  readonly home: string;

  constructor(dir: string, stateDir = ".evidra") {
    this.dir = resolve(dir);
    this.task = loadTask(this.dir);
    this.home = resolve(this.dir, stateDir);
  }

  get statePath(): string { return join(this.home, "state.json"); }

  hasState(): boolean { return existsSync(this.statePath); }

  load(): State {
    return JSON.parse(readFileSync(this.statePath, "utf8")) as State;
  }

  init(strategy: Strategy): State {
    mkdirSync(join(this.home, "programs"), { recursive: true });
    const now = new Date().toISOString();
    const islands = strategy === "evolve" ? Math.max(1, this.task.search?.islands ?? 3) : 1;
    const state: State = {
      version: 2, task: this.task.name, strategy, iteration: 0, programs: [],
      islands: Array.from({ length: islands }, () => []), lessons: [], routes: {},
      costUsd: 0, startedAt: now, updatedAt: now,
    };
    this.save(state);
    return state;
  }

  save(state: State): void {
    state.updatedAt = new Date().toISOString();
    const tmp = `${this.statePath}.tmp`;
    writeFileSync(tmp, JSON.stringify(state, null, 1));
    renameSync(tmp, this.statePath);
  }

  log(type: string, payload: Record<string, unknown>): void {
    mkdirSync(this.home, { recursive: true });
    appendFileSync(join(this.home, "log.jsonl"), `${JSON.stringify({ t: new Date().toISOString(), type, ...payload })}\n`);
  }

  programDir(id: string): string { return join(this.home, "programs", id); }

  /** Read a program's editable files. */
  readProgram(id: string): Record<string, string> {
    const out: Record<string, string> = {};
    for (const file of this.task.files) {
      const path = join(this.programDir(id), file);
      if (!existsSync(path)) throw new Error(`program ${id} has no file ${file}`);
      out[file] = readFileSync(path, "utf8");
    }
    return out;
  }

  /** Read the editable files from the task dir itself (the starting program). */
  readSeed(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const file of this.task.files) out[file] = readFileSync(join(this.dir, file), "utf8");
    return out;
  }

  readCarry(id: string): Record<string, string> {
    const out: Record<string, string> = {};
    for (const file of this.task.carry ?? []) {
      const path = join(this.programDir(id), "carry", file);
      if (existsSync(path)) out[file] = readFileSync(path, "utf8");
    }
    return out;
  }

  writeCarry(id: string, files: Record<string, string> | undefined): void {
    for (const [file, text] of Object.entries(files ?? {})) {
      const path = join(this.programDir(id), "carry", file);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, text);
    }
  }

  writeProgram(id: string, files: Record<string, string>): void {
    for (const [file, text] of Object.entries(files)) {
      const path = join(this.programDir(id), file);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, text);
    }
  }

  /** Copy the task dir (minus .evidra) to `dest`, then overlay the program files. */
  materialize(dest: string, files: Record<string, string>): void {
    cpSync(this.dir, dest, {
      recursive: true,
      filter: (src) => {
        const abs = resolve(src);
        if (abs === this.home || abs.startsWith(this.home + sep)) return false;
        return !/[\\/](\.evidra[^\\/]*|\.git|node_modules|__pycache__)([\\/]|$)/.test(abs.slice(this.dir.length));
      },
    });
    for (const [file, text] of Object.entries(files)) {
      const path = join(dest, file);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, text);
    }
  }

  /** Agent work dir: only editable files and context files. Evaluators and holdout data stay out. */
  agentWorkdir(dest: string, files: Record<string, string>): void {
    mkdirSync(dest, { recursive: true });
    for (const file of this.task.context ?? []) {
      const src = join(this.dir, file);
      if (!existsSync(src)) continue;
      mkdirSync(dirname(join(dest, file)), { recursive: true });
      copyFileSync(src, join(dest, file));
    }
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dest, file)), { recursive: true });
      writeFileSync(join(dest, file), text);
    }
  }

  /** Write the champion's files back into the task dir. */
  apply(id: string): string[] {
    const files = this.readProgram(id);
    for (const [file, text] of Object.entries(files)) writeFileSync(join(this.dir, file), text);
    return Object.keys(files);
  }

  /** Discard the run but keep the literature review, which does not depend on it. */
  reset(): void {
    if (!existsSync(this.home)) return;
    for (const entry of readdirSync(this.home)) {
      // literature is reusable; run.log is held open by a detached run that may be doing this reset
      if (entry !== "literature" && entry !== "run.log") rmSync(join(this.home, entry), { recursive: true, force: true });
    }
  }
}

export function loadTask(dir: string): TaskConfig {
  const path = join(dir, "task.json");
  if (!existsSync(path)) throw new Error(`No task.json in ${dir}. Run \`evidra init\` or see examples/.`);
  const task = JSON.parse(readFileSync(path, "utf8")) as TaskConfig;
  const missing = (["name", "goal", "files", "evaluate", "direction"] as const).filter((key) => task[key] === undefined);
  if (missing.length) throw new Error(`task.json is missing: ${missing.join(", ")}`);
  if (!Array.isArray(task.files) || !task.files.length) throw new Error("task.json: files must list at least one editable file");
  if (task.direction !== "maximize" && task.direction !== "minimize") throw new Error("task.json: direction must be maximize or minimize");
  for (const file of task.files) if (!existsSync(join(dir, file))) throw new Error(`task.json: editable file not found: ${file}`);
  return task;
}

export function programById(state: State, id: string | undefined): Program | undefined {
  return id ? state.programs.find((program) => program.id === id) : undefined;
}

export interface SteerNote { t: string; text: string }

/** Operator guidance for the search; every prompt shows the latest notes. */
export function steer(ws: Workspace, text: string): void {
  const clean = text.trim().slice(0, 2000);
  if (!clean) return;
  mkdirSync(ws.home, { recursive: true });
  appendFileSync(join(ws.home, "steer.jsonl"), `${JSON.stringify({ t: new Date().toISOString(), text: clean })}\n`);
}

export function readSteer(ws: Workspace, last = 6): SteerNote[] {
  const path = join(ws.home, "steer.jsonl");
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8").trim().split("\n").filter(Boolean).flatMap((line) => {
    try { return [JSON.parse(line) as SteerNote]; } catch { return []; }
  }).slice(-last);
}
