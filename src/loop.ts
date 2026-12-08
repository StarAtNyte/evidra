/** The research loop: plan → route → agent edits → novelty check → evaluate (→ repair) → gate → record. */
import { closeSync, existsSync, openSync, readFileSync, rmSync, writeSync } from "node:fs";
import { DEFAULT_AGENT, runAgent } from "./agent.js";
import { evaluate } from "./evaluate.js";
import { waitForLoad } from "./process.js";
import { direct, directorDue, nextHypothesis, recordTest } from "./director.js";
import { loadCards, nextCard } from "./literature.js";
import { buildPrompt, codeBlock, fmt } from "./prompt.js";
import { pickModel, recordOutcome } from "./router.js";
import { migrate, nearest, plan } from "./search.js";
import { better, pairedBootstrap, rng } from "./stats.js";
import { programById, readSteer, type Workspace } from "./store.js";
import type { EvalResult, Program, State, Strategy } from "./types.js";

export const STRATEGIES: Strategy[] = ["evolve", "greedy", "independent"];

export interface RunOptions {
  iterations: number;
  strategy?: Strategy;
  concurrency?: number;
  /** Stop once the champion reaches this score. */
  until?: number;
  /** Stop once recorded agent spend reaches this many USD. */
  budgetUsd?: number;
  /** Discard existing state (done under the lock). */
  fresh?: boolean;
  onChange?: (state: State, event: string) => void;
  signal?: AbortSignal;
}

export async function runLoop(ws: Workspace, options: RunOptions): Promise<State> {
  const strategy = options.strategy ?? ws.task.strategy ?? "evolve";
  if (!STRATEGIES.includes(strategy)) throw new Error(`unknown strategy "${strategy}" (use ${STRATEGIES.join(", ")})`);
  const release = acquireLock(ws);
  try {
    if (options.fresh) ws.reset();
    let state = ws.hasState() ? ws.load() : ws.init(strategy);
    if (state.strategy !== strategy && options.strategy) {
      throw new Error(`${ws.home} holds a "${state.strategy}" run. Use --fresh to replace it, or --state DIR to keep both.`);
    }
    const emit = (event: string) => { ws.save(state); options.onChange?.(state, event); };
    if (!state.baselineId) {
      state = await runBaseline(ws, state);
      emit(`baseline ${fmt(programById(state, state.baselineId)?.score)}${ws.task.holdout ? ` (holdout ${fmt(programById(state, state.baselineId)?.holdout)})` : ""}`);
    }

    const maximize = ws.task.direction === "maximize";
    const target = state.iteration + options.iterations;
    const reached = (score: number) => options.until !== undefined && (score === options.until || better(score, options.until, maximize));
    const stop = () =>
      !!options.signal?.aborted ||
      reached(champion(state).score!) ||
      (options.budgetUsd !== undefined && state.costUsd >= options.budgetUsd);

    let directing = false;
    const worker = async () => {
      while (state.iteration < target && !stop()) {
        const waited = await waitForLoad(ws.task.limits?.maxLoadPerCore ?? 1.25, 600, options.signal);
        if (waited > 5000) options.onChange?.(state, `waited ${Math.round(waited / 1000)}s for system load to drop`);
        if (state.iteration >= target || stop()) break;
        if (!directing && directorDue(state, ws.task.search?.directorEvery ?? 8)) {
          directing = true;
          try {
            const agent = ws.task.agent ?? DEFAULT_AGENT;
            const result = await direct(ws, state, agent, state.iteration);
            state.costUsd += result.costUsd ?? 0;
            emit(result.error ? `director failed: ${result.error.split("\n")[0]}` : `director proposed ${result.added} hypotheses`);
          } finally {
            directing = false;
          }
          if (state.iteration >= target || stop()) break;
        }
        const iteration = ++state.iteration;
        let program: Program;
        try {
          program = await attempt(ws, state, iteration);
        } catch (error) {
          program = recordFailure(ws, state, iteration, error);
        }
        emit(describe(program));
      }
    };
    await Promise.allSettled(Array.from({ length: Math.max(1, options.concurrency ?? 1) }, worker));
    ws.save(state);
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
  if (!result.ok) throw new Error(`The starting program does not evaluate. Fix it or the evaluator, then run again.\n${result.error}`);
  let holdout: EvalResult | undefined;
  if (ws.task.holdout) {
    holdout = await evaluate(ws, files, "holdout");
    if (!holdout.ok) throw new Error(`The holdout evaluator fails on the starting program. Fix it or remove "holdout" from task.json.\n${holdout.error}`);
  }
  const program: Program = {
    id: "p0000", iteration: 0, island: 0, mode: "baseline", family: "baseline", idea: "the starting program", delta: "",
    status: "ok", score: result.score, units: result.units, info: result.info, holdout: holdout?.score,
    verdict: "baseline", champion: true, children: 0, evalMs: result.ms, createdAt: new Date().toISOString(),
  };
  ws.writeProgram(program.id, files);
  ws.writeCarry(program.id, result.carry);
  state.programs.push(program);
  state.baselineId = program.id;
  state.championId = program.id;
  for (const island of state.islands) island.push(program.id);
  ws.log("baseline", { score: program.score, holdout: program.holdout });
  return state;
}

async function attempt(ws: Workspace, state: State, iteration: number): Promise<Program> {
  const task = ws.task;
  const maximize = task.direction === "maximize";
  const config = task.search ?? {};
  const agentConfig = task.agent ?? DEFAULT_AGENT;

  const p = plan(state, state.strategy, config, maximize, iteration * 7919 + state.programs.length);
  const role = p.mode === "baseline" ? "refine" : p.mode;
  const route = pickModel(state, agentConfig, role, iteration);
  const startFiles = ws.readProgram(p.parent.id);
  // Some explore attempts start without the carried state, so the search can leave the incumbent's basin.
  const fresh = !!task.carry?.length && p.mode === "explore" && rng(iteration * 104729 + 17)() < (config.freshExplore ?? 0.5);
  const carryIn = state.strategy === "independent" || fresh ? {} : ws.readCarry(p.parent.id);
  const cards = state.strategy === "independent" ? [] : loadCards(ws);
  // Explore attempts test the director's open hypotheses first, then literature cards.
  const hypothesis = p.mode === "explore" ? nextHypothesis(state) : undefined;
  const card = p.mode === "explore" && !hypothesis ? nextCard(cards, state.cardUsage ?? {}) : undefined;
  if (card) (state.cardUsage ??= {})[card.name] = (state.cardUsage[card.name] ?? 0) + 1;
  const steering = state.strategy === "independent" ? [] : readSteer(ws).map((note) => note.text);
  const prompt = buildPrompt(task, state, p, (id) => ws.readProgram(id), { cards, card, hypothesis, steering, fresh });
  const programId = uniqueId(state, iteration);
  p.parent.children++;
  if (p.second) p.second.children++;

  const agentStart = Date.now();
  const { outcome, files: agentFiles } = await runAgent(ws, agentConfig, route.model, prompt, startFiles, carryIn);
  let files = agentFiles;
  let lastCarry: Record<string, string> | undefined;
  const program: Program = {
    id: programId, iteration, parent: p.parent.id, second: p.second?.id, island: p.island, mode: p.mode,
    model: route.model, routed: route.reason,
    family: outcome.family, idea: outcome.idea, card: card?.name, hypothesis: hypothesis?.id, fresh: fresh || undefined, freshRoot: fresh ? programId : p.parent.freshRoot, delta: outcome.delta, lesson: outcome.lesson,
    status: "ok", verdict: "", champion: false, children: 0, costUsd: outcome.costUsd, agentMs: Date.now() - agentStart,
    createdAt: new Date().toISOString(),
  };
  state.costUsd += outcome.costUsd ?? 0;

  if (!outcome.ok) {
    program.status = "agent_error";
    program.error = outcome.error;
    program.verdict = "agent failed";
  } else if (state.strategy !== "independent" && !task.carry?.length && isNearDuplicate(ws, state, program, files)) {
    program.status = "duplicate";
  } else {
    let result = await evaluate(ws, files, "evaluate", carryIn);
    if (!result.ok && agentConfig.repair !== false) {
      const repair = pickModel(state, agentConfig, "repair", iteration);
      const fix = await runAgent(ws, agentConfig, repair.model, repairPrompt(task.name, files, result.error ?? ""), files);
      state.costUsd += fix.outcome.costUsd ?? 0;
      program.costUsd = (program.costUsd ?? 0) + (fix.outcome.costUsd ?? 0);
      let fixed = false;
      if (fix.outcome.ok) {
        const retry = await evaluate(ws, fix.files, "evaluate", carryIn);
        if (retry.ok) { files = fix.files; result = retry; program.repaired = true; fixed = true; }
      }
      recordOutcome(state, "repair", repair.model, fixed, fix.outcome.costUsd);
    }
    program.evalMs = result.ms;
    if (!result.ok) {
      program.status = "invalid";
      program.error = result.error;
      program.verdict = "evaluator rejected the program";
    } else {
      lastCarry = result.carry;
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
  ws.writeProgram(program.id, { ...files, "evidra-prompt.md": prompt });
  if (program.status === "ok") ws.writeCarry(program.id, lastCarry);
  state.programs.push(program);

  if (hypothesis) recordTest(state, hypothesis.id, program, p.parent, maximize);
  if (program.status === "ok") {
    state.islands[p.island].push(program.id);
    if (program.lesson) addLesson(state, program.lesson);
  }
  // Success: beat the parent; for explore, any valid novel program in a new family also counts,
  // since exploring is the job and immediate gains are rare.
  const minGain = agentConfig.routing?.minGain ?? 1e-6;
  const beatParent = program.score !== undefined && p.parent.score !== undefined && better(program.score, p.parent.score, maximize)
    && Math.abs(program.score - p.parent.score) >= minGain * Math.max(Math.abs(p.parent.score), 1e-12);
  const novelValid = p.mode === "explore" && program.status === "ok" && program.family !== p.parent.family;
  recordOutcome(state, role, route.model, beatParent || novelValid, outcome.costUsd);
  const every = config.migrateEvery ?? 10;
  if (state.strategy === "evolve" && iteration % every === 0) migrate(state, maximize);
  ws.log("attempt", { id: program.id, mode: program.mode, model: program.model, routed: program.routed, family: program.family, status: program.status, score: program.score, holdout: program.holdout, verdict: program.verdict, costUsd: program.costUsd, repaired: program.repaired });
  return program;
}

function isNearDuplicate(ws: Workspace, state: State, program: Program, files: Record<string, string>): boolean {
  const code = Object.values(files).join("\n");
  const archive = state.programs.filter((q) => q.status === "ok").map((q) => ({ id: q.id, code: Object.values(ws.readProgram(q.id)).join("\n") }));
  const near = nearest(code, archive);
  if (near.similarity < (ws.task.search?.noveltyThreshold ?? 0.97)) return false;
  program.verdict = `near-duplicate of ${near.id} (code similarity ${near.similarity.toFixed(3)})`;
  return true;
}

function repairPrompt(task: string, files: Record<string, string>, error: string): string {
  return [
    `# Fix a bug (task: ${task})`, "",
    "The program in this directory was rejected by the evaluator with this error:", "```", error.slice(0, 3000), "```", "",
    "Make the smallest change that fixes the error while keeping the program's idea intact. Do not redesign it.",
    "Current files:", codeBlock(files), "",
    'When done, write `evidra.json`: {"idea": "bug fix", "family": "repair", "delta": "what you fixed"}.',
  ].join("\n");
}

/** Champion gate: better aggregate, paired bootstrap lower bound > 0 when per-unit scores
 *  exist, and no regression on the hidden holdout. Re-checked after every await, because
 *  concurrent workers may have moved the champion meanwhile. */
async function gate(ws: Workspace, state: State, program: Program, files: Record<string, string>): Promise<void> {
  const reject = preCheck(ws, state, program);
  if (reject) { program.verdict = reject; return; }
  if (ws.task.holdout) {
    const holdout = await evaluate(ws, files, "holdout");
    if (!holdout.ok) {
      program.verdict = `holdout evaluation failed: ${holdout.error?.split("\n")[0]}`;
      return;
    }
    program.holdout = holdout.score;
    const again = preCheck(ws, state, program);
    if (again) { program.verdict = again; return; }
    const current = champion(state);
    const maximize = ws.task.direction === "maximize";
    const tolerance = ws.task.search?.holdoutTolerance ?? 0;
    if (current.holdout !== undefined && (maximize ? current.holdout - holdout.score! : holdout.score! - current.holdout) > tolerance) {
      program.verdict = "overfit: improved the visible metric but regressed on the hidden holdout";
      return;
    }
  }
  const current = champion(state);
  program.champion = true;
  if (current.score !== undefined) program.gain = Math.abs(program.score! - current.score) / Math.max(Math.abs(current.score), 1e-12);
  program.verdict = `new champion (was ${current.id} at ${fmt(current.score)})`;
  state.championId = program.id;
}

function preCheck(ws: Workspace, state: State, program: Program): string | undefined {
  const maximize = ws.task.direction === "maximize";
  const current = champion(state);
  if (!better(program.score!, current.score!, maximize)) return `not better than champion ${current.id} (${fmt(current.score)})`;
  if (program.units && current.units) {
    const a = Object.keys(program.units), b = Object.keys(current.units);
    if (a.length !== b.length || a.some((k) => !(k in current.units!))) return "per-unit scores do not cover the same units as the champion";
    const confidence = ws.task.search?.confidence ?? 0.9;
    const test = pairedBootstrap(program.units, current.units, maximize, confidence);
    if (test && test.lower <= 0) {
      return `better on average but not significant: ${Math.round(confidence * 100)}% lower bound ${fmt(test.lower)} over ${test.n} units`;
    }
  }
  return undefined;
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

function recordFailure(ws: Workspace, state: State, iteration: number, error: unknown): Program {
  const message = error instanceof Error ? error.message : String(error);
  const program: Program = {
    id: uniqueId(state, iteration), iteration, island: 0, mode: "refine", family: "unspecified", idea: "", delta: "",
    status: "agent_error", error: message, verdict: "internal error", champion: false, children: 0, createdAt: new Date().toISOString(),
  };
  state.programs.push(program);
  ws.log("error", { id: program.id, error: message });
  return program;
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
  const model = program.model ? ` ${program.model.replace(/^claude-/, "")}` : "";
  return `${program.id} ${program.mode.padEnd(9)}${model} [${program.family}] ${score}${program.repaired ? " (repaired)" : ""} — ${program.verdict}`;
}

/** Lock file beside the state dir (so --fresh cannot delete it), created atomically. */
function acquireLock(ws: Workspace): () => void {
  const path = `${ws.home}.lock`;
  for (let tries = 0; tries < 2; tries++) {
    try {
      const fd = openSync(path, "wx");
      writeSync(fd, String(process.pid));
      closeSync(fd);
      return () => rmSync(path, { force: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const pid = Number(existsSync(path) ? readFileSync(path, "utf8") : 0);
      let alive = false;
      try { process.kill(pid, 0); alive = pid > 0; } catch { alive = false; }
      if (alive) throw new Error(`Another evidra run (pid ${pid}) is using ${ws.home}.`);
      rmSync(path, { force: true }); // stale lock from a dead run
    }
  }
  throw new Error(`could not lock ${ws.home}`);
}
