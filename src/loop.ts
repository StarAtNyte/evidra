/** The research loop: plan → agent edits → novelty check → evaluate → gate → record. */
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_AGENT, runAgent } from "./agent.js";
import { evaluate } from "./evaluate.js";
import { loadCards, nextCard } from "./literature.js";
import { buildPrompt, fmt } from "./prompt.js";
import { migrate, nearest, plan } from "./search.js";
import { better, pairedBootstrap, ucb1 } from "./stats.js";
import { programById, type Workspace } from "./store.js";
import type { Program, State, Strategy } from "./types.js";

export interface RunOptions {
  iterations: number;
  strategy?: Strategy;
  concurrency?: number;
  /** Stop once the champion reaches this score. */
  until?: number;
  /** Stop once recorded agent spend reaches this many USD. */
  budgetUsd?: number;
  onChange?: (state: State, event: string) => void;
  signal?: AbortSignal;
}

export async function runLoop(ws: Workspace, options: RunOptions): Promise<State> {
  const release = acquireLock(ws);
  try {
    const strategy = options.strategy ?? ws.task.strategy ?? "evolve";
    let state = ws.hasState() ? ws.load() : ws.init(strategy);
    if (state.strategy !== strategy && options.strategy) {
      throw new Error(`This workspace already holds a "${state.strategy}" run. Use --fresh to start a "${strategy}" run, or --out to keep both.`);
    }
    const emit = (event: string) => { ws.save(state); options.onChange?.(state, event); };
    if (!state.baselineId) {
      state = await runBaseline(ws, state);
      emit(`baseline ${fmt(programById(state, state.baselineId)?.score)}`);
    }
    const baseline = programById(state, state.baselineId)!;
    if (baseline.status !== "ok") throw new Error(`Baseline does not evaluate: ${baseline.error}`);

    const maximize = ws.task.direction === "maximize";
    const target = state.iteration + options.iterations;
    const reached = (score: number) => options.until !== undefined && (score === options.until || better(score, options.until, maximize));
    const stop = () =>
      !!options.signal?.aborted ||
      reached(champion(state).score!) ||
      (options.budgetUsd !== undefined && state.costUsd >= options.budgetUsd);

    const worker = async () => {
      while (state.iteration < target && !stop()) {
        state.iteration++;
        const program = await attempt(ws, state, state.iteration);
        emit(describe(program));
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, options.concurrency ?? 1) }, worker));
    return state;
  } finally {
    release();
  }
}

export function champion(state: State): Program {
  return programById(state, state.championId) ?? programById(state, state.baselineId)!;
}

async function runBaseline(ws: Workspace, state: State): Promise<State> {
  const files = ws.readSeed();
  const result = await evaluate(ws, files);
  const holdout = result.ok && ws.task.holdout ? await evaluate(ws, files, "holdout") : undefined;
  const program: Program = {
    id: "p0000", iteration: 0, island: 0, mode: "baseline", family: "baseline", idea: "the starting program", delta: "",
    status: result.ok ? "ok" : "invalid", error: result.error, score: result.score, units: result.units, info: result.info,
    holdout: holdout?.ok ? holdout.score : undefined, verdict: "baseline", champion: result.ok, children: 0,
    evalMs: result.ms, createdAt: new Date().toISOString(),
  };
  ws.writeProgram(program.id, files);
  state.programs.push(program);
  state.baselineId = program.id;
  if (result.ok) state.championId = program.id;
  for (const island of state.islands) island.push(program.id);
  ws.log("baseline", { score: program.score, holdout: program.holdout, error: program.error });
  return state;
}

async function attempt(ws: Workspace, state: State, iteration: number): Promise<Program> {
  const task = ws.task;
  const maximize = task.direction === "maximize";
  const config = task.search ?? {};
  const agentConfig = task.agent ?? DEFAULT_AGENT;
  const models = agentConfig.models?.length ? agentConfig.models : [undefined];
  const model = models.length > 1 ? ucb1(state.bandit, models as string[]) : models[0];

  const p = plan(state, state.strategy, config, maximize, iteration * 7919 + state.programs.length);
  const startFiles = ws.readProgram(p.parent.id);
  const cards = state.strategy === "independent" ? [] : loadCards(ws);
  const card = p.mode === "explore" ? nextCard(cards, state.cardUsage ?? {}) : undefined;
  if (card) (state.cardUsage ??= {})[card.name] = (state.cardUsage[card.name] ?? 0) + 1;
  const prompt = buildPrompt(task, state, p, (id) => ws.readProgram(id), cards, card);
  const programId = uniqueId(state, iteration);

  const agentStart = Date.now();
  const { outcome, files } = await runAgent(ws, agentConfig, model, prompt, startFiles);
  const agentMs = Date.now() - agentStart;

  const program: Program = {
    id: programId, iteration, parent: p.parent.id, second: p.second?.id, island: p.island, mode: p.mode, model,
    family: outcome.family, idea: outcome.idea, card: card?.name, delta: outcome.delta, lesson: outcome.lesson,
    status: "ok", verdict: "", champion: false, children: 0, costUsd: outcome.costUsd, agentMs,
    createdAt: new Date().toISOString(),
  };
  state.costUsd += outcome.costUsd ?? 0;
  p.parent.children++;
  if (p.second) p.second.children++;

  if (!outcome.ok) {
    program.status = "agent_error";
    program.error = outcome.error;
    program.verdict = "agent failed";
  } else {
    const code = Object.values(files).join("\n");
    const archive = state.programs.filter((q) => q.status === "ok").map((q) => ({ id: q.id, code: Object.values(ws.readProgram(q.id)).join("\n") }));
    const near = nearest(code, archive);
    const threshold = config.noveltyThreshold ?? 0.97;
    if (near.similarity >= threshold && state.strategy !== "independent") {
      program.status = "duplicate";
      program.verdict = `near-duplicate of ${near.id} (similarity ${near.similarity.toFixed(3)})`;
    } else {
      const result = await evaluate(ws, files);
      program.evalMs = result.ms;
      if (!result.ok) {
        program.status = "invalid";
        program.error = result.error;
        program.verdict = "evaluator rejected the program";
      } else {
        program.score = result.score;
        program.units = result.units;
        program.info = result.info;
        const twin = behavioralTwin(state, program);
        if (twin) {
          program.status = "duplicate";
          program.verdict = `behaviorally identical to ${twin.id}: same score on every unit, so the change altered no decision`;
        } else {
          await gate(ws, state, program, files);
        }
      }
    }
  }
  ws.writeProgram(program.id, files);
  ws.writeProgram(program.id, { "evidra-prompt.md": prompt });
  state.programs.push(program);

  if (program.status === "ok") {
    state.islands[p.island].push(program.id);
    if (program.lesson) addLesson(state, program.lesson);
  }
  if (model) {
    const arm = (state.bandit[model] ??= { pulls: 0, wins: 0 });
    arm.pulls++;
    if (program.score !== undefined && p.parent.score !== undefined && better(program.score, p.parent.score, maximize)) arm.wins++;
  }
  const every = config.migrateEvery ?? 10;
  if (state.strategy === "evolve" && iteration % every === 0) migrate(state, maximize);
  ws.log("attempt", { id: program.id, mode: program.mode, family: program.family, status: program.status, score: program.score, holdout: program.holdout, verdict: program.verdict, model, costUsd: program.costUsd });
  return program;
}

/** Champion gate: better aggregate, paired bootstrap lower bound > 0 when per-unit scores
 *  exist, and no regression on the hidden holdout. */
async function gate(ws: Workspace, state: State, program: Program, files: Record<string, string>): Promise<void> {
  const maximize = ws.task.direction === "maximize";
  const current = champion(state);
  if (!better(program.score!, current.score!, maximize)) {
    program.verdict = `not better than champion ${current.id} (${fmt(current.score)})`;
    return;
  }
  if (program.units && current.units) {
    const confidence = ws.task.search?.confidence ?? 0.9;
    const test = pairedBootstrap(program.units, current.units, maximize, confidence);
    if (test && test.lower <= 0) {
      program.verdict = `better on average but not significant: ${Math.round(confidence * 100)}% lower bound ${fmt(test.lower)} over ${test.n} units`;
      return;
    }
  }
  if (ws.task.holdout) {
    const holdout = await evaluate(ws, files, "holdout");
    if (!holdout.ok) {
      program.verdict = `holdout evaluation failed: ${holdout.error?.split("\n")[0]}`;
      return;
    }
    program.holdout = holdout.score;
    const tolerance = ws.task.search?.holdoutTolerance ?? 0;
    if (current.holdout !== undefined) {
      const regress = (maximize ? current.holdout - holdout.score! : holdout.score! - current.holdout) > tolerance;
      if (regress) {
        program.verdict = "overfit: improved the visible metric but regressed on the hidden holdout";
        return;
      }
    }
  }
  program.champion = true;
  program.verdict = `new champion (was ${current.id} at ${fmt(current.score)})`;
  state.championId = program.id;
}

/** A valid program whose per-unit scores (or score, without units) match exactly. */
function behavioralTwin(state: State, program: Program): Program | undefined {
  const same = (a: number | undefined, b: number | undefined) => a !== undefined && b !== undefined && Math.abs(a - b) <= 1e-12 * Math.max(1, Math.abs(a));
  return state.programs.find((other) => {
    if (other.status !== "ok" || !same(other.score, program.score)) return false;
    if (!program.units || !other.units) return !program.units && !other.units;
    const keys = Object.keys(program.units);
    return keys.length === Object.keys(other.units).length && keys.every((k) => same(program.units![k], other.units![k]));
  });
}

function addLesson(state: State, lesson: string): void {
  const text = lesson.trim();
  if (!text || state.lessons.some((l) => l.toLowerCase() === text.toLowerCase())) return;
  state.lessons.push(text);
  if (state.lessons.length > 8) state.lessons.shift();
}

function uniqueId(state: State, iteration: number): string {
  let id = `p${String(iteration).padStart(4, "0")}`;
  while (state.programs.some((p) => p.id === id)) id += "b";
  return id;
}

export function describe(program: Program): string {
  const score = program.score !== undefined ? fmt(program.score) : program.status;
  return `${program.id} ${program.mode.padEnd(9)} [${program.family}] ${score} — ${program.verdict}`;
}

function acquireLock(ws: Workspace): () => void {
  const path = join(ws.home, "lock");
  if (existsSync(path)) {
    const pid = Number(readFileSync(path, "utf8"));
    let alive = false;
    try { process.kill(pid, 0); alive = pid !== process.pid; } catch { alive = false; }
    if (alive) throw new Error(`Another evidra run (pid ${pid}) is using this workspace.`);
  }
  ws.log("lock", { pid: process.pid });
  writeFileSync(path, String(process.pid));
  return () => rmSync(path, { force: true });
}
