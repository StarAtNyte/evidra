#!/usr/bin/env node
/** evidra: a small, honest autoresearch loop. */
import { cpSync, existsSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { startRun } from "./control.js";
import { champion, runLoop } from "./loop.js";
import { review } from "./literature.js";
import { killAll } from "./process.js";
import { codeBlock, fmt } from "./prompt.js";
import { writeReport } from "./report.js";
import { pairedBootstrap } from "./stats.js";
import { programById, Workspace } from "./store.js";
import { draw, render } from "./tui.js";
import { runApp } from "./tui-app.js";
import type { State, Strategy } from "./types.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
function examples(): string[] {
  const dir = join(root, "examples");
  return existsSync(dir) ? readdirSync(dir).filter((name) => existsSync(join(dir, name, "task.json"))) : [];
}

const HELP = `evidra — LLM-guided program evolution with a locked evaluator, paired statistics and a hidden holdout.

Usage: evidra <command> [dir] [options]          (dir defaults to .)

  init <dir> [--example NAME]   create a task from an example (${examples().join(", ")})
  research [dir]                literature review: arXiv + Hugging Face Papers + web → technique cards
      -q, --query TEXT            extra search query (repeatable)
      --depth N                   papers the agent must read in full (default 6)
      --gather-only               only fetch candidate papers, no agent
  run [dir]                     run the search loop (resumes if state exists)
      -n, --iterations N          attempts to make (default 10)
      --strategy S                evolve | greedy | independent (control arm)
      -j, --concurrency N         parallel attempts (default 1)
      --until SCORE               stop when the champion reaches SCORE
      --budget USD                stop when agent spend reaches USD
      --model ID                  agent model (overrides task.json)
      --agent KIND                claude | codex | command
      --tui                       live dashboard instead of log lines
      --fresh                     discard existing state first
      --detach                    run in the background, independent of this terminal (log: <state>/run.log)
  status [dir]                  dashboard snapshot
  tui [dir]                     interactive dashboard: browse attempts, diffs, prompts; start, stop, steer
  watch [dir]                   alias of tui
  gui [dir] [--port N]          local web workbench on 127.0.0.1 (default port 4173)
  report [dir]                  write a self-contained HTML report
  show <id> [dir]               print a program, its prompt and verdict
  apply [id] [dir]              copy a program (default: champion) into the task files
  compare <dirA> <dirB>         compare two runs' champions on the same task (paired)

Common: --state DIR  state directory inside the task (default .evidra), lets runs coexist.`;

interface Args { positional: string[]; flags: Record<string, string | boolean>; multi: Record<string, string[]> }

function parse(argv: string[]): Args {
  const out: Args = { positional: [], flags: {}, multi: {} };
  const alias: Record<string, string> = { n: "iterations", j: "concurrency", q: "query", h: "help" };
  const booleans = new Set(["tui", "fresh", "gather-only", "help", "version", "detach"]);
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("-") || arg === "-") { out.positional.push(arg); continue; }
    let key = arg.replace(/^-+/, "");
    let value: string | undefined;
    if (key.includes("=")) [key, value] = [key.slice(0, key.indexOf("=")), key.slice(key.indexOf("=") + 1)];
    key = alias[key] ?? key;
    if (booleans.has(key)) { out.flags[key] = true; continue; }
    value ??= argv[++i];
    if (value === undefined) throw new Error(`--${key} needs a value`);
    out.flags[key] = value;
    (out.multi[key] ??= []).push(value);
  }
  return out;
}


function num(value: string | boolean | undefined, name: string): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error(`--${name} must be a number`);
  return n;
}

async function main(): Promise<void> {
  const args = parse(process.argv.slice(2));
  const [command, ...rest] = args.positional;
  if (args.flags.version) { console.log("0.2.0"); return; }
  if (!command || args.flags.help || command === "help") { console.log(HELP); return; }
  const stateDir = typeof args.flags.state === "string" ? args.flags.state : ".evidra";
  const open = (dir = ".") => new Workspace(dir, stateDir);
  const loaded = (dir = "."): [Workspace, State] => {
    const ws = open(dir);
    if (!ws.hasState()) throw new Error(`No run yet in ${ws.home}. Start one with \`evidra run ${dir}\`.`);
    return [ws, ws.load()];
  };

  switch (command) {
    case "init": {
      const dest = rest[0];
      if (!dest) throw new Error("usage: evidra init <dir> [--example NAME]");
      const name = String(args.flags.example ?? examples()[0] ?? "");
      const src = join(root, "examples", name);
      if (!existsSync(join(src, "task.json"))) throw new Error(`unknown example "${name}". Available: ${examples().join(", ")}`);
      if (existsSync(dest) && readdirSync(dest).length) throw new Error(`${dest} exists and is not empty`);
      cpSync(src, dest, { recursive: true, filter: (p) => !/[\\/](\.evidra[^\\/]*|__pycache__)([\\/]|$)/.test(p) });
      console.log(`Created ${dest} from example "${name}". Next:\n  evidra research ${dest}   # optional literature review\n  evidra run ${dest} -n 10 --tui`);
      return;
    }
    case "research": {
      const ws = open(rest[0]);
      console.log("Gathering papers from arXiv and Hugging Face Papers…");
      const result = await review(ws, {
        queries: args.multi.query, depth: num(args.flags.depth, "depth"), gatherOnly: !!args.flags["gather-only"],
        model: typeof args.flags.model === "string" ? args.flags.model : undefined,
      });
      console.log(`${result.papers} candidate papers; ${result.cards.length} technique cards${result.costUsd !== undefined ? `; cost $${result.costUsd.toFixed(2)}` : ""}.`);
      for (const card of result.cards) console.log(`  • ${card.name} [${card.family}] ${card.source}`);
      return;
    }
    case "run": {
      const ws = open(rest[0]);
      if (args.flags.detach) {
        const pid = startRun(ws, {
          iterations: num(args.flags.iterations, "iterations") ?? 10,
          strategy: args.flags.strategy as Strategy | undefined,
          concurrency: num(args.flags.concurrency, "concurrency"),
          fresh: !!args.flags.fresh,
          budgetUsd: num(args.flags.budget, "budget"),
          until: num(args.flags.until, "until"),
          model: typeof args.flags.model === "string" ? args.flags.model : undefined,
          agent: typeof args.flags.agent === "string" ? args.flags.agent : undefined,
        });
        console.log(`Started run (pid ${pid}), detached from this terminal. Log: ${join(ws.home, "run.log")}\nWatch: evidra tui ${rest[0] ?? "."}   or   evidra gui ${rest[0] ?? "."}   Stop: kill -INT ${pid}`);
        return;
      }
      if (typeof args.flags.agent === "string" || typeof args.flags.model === "string") {
        const agent = { ...(ws.task.agent ?? { kind: "claude" as const }) };
        if (typeof args.flags.agent === "string") agent.kind = args.flags.agent as "claude" | "codex" | "command";
        if (typeof args.flags.model === "string") agent.models = [args.flags.model];
        ws.task.agent = agent;
      }
      if (args.flags.budget !== undefined && (ws.task.agent?.kind ?? "claude") !== "claude") {
        console.error("note: only the claude agent reports spend; a command agent may write costUsd into evidra.json, otherwise --budget cannot stop the run.");
      }
      const tui = !!args.flags.tui && process.stdout.isTTY;
      const controller = new AbortController();
      const hardStop = (code: number) => { killAll(); process.exit(code); };
      process.on("SIGTERM", () => hardStop(143));
      process.on("SIGHUP", () => hardStop(129));
      process.on("SIGINT", () => {
        if (controller.signal.aborted) hardStop(130);
        controller.abort();
        console.error("\nStopping after the attempts in flight finish (Ctrl-C again to quit now)…");
      });
      const state = await runLoop(ws, {
        iterations: num(args.flags.iterations, "iterations") ?? 10,
        strategy: args.flags.strategy as Strategy | undefined,
        concurrency: num(args.flags.concurrency, "concurrency"),
        until: num(args.flags.until, "until"),
        budgetUsd: num(args.flags.budget, "budget"),
        fresh: !!args.flags.fresh,
        signal: controller.signal,
        onChange: (s, event) => (tui ? draw(render(s, ws.task, undefined, `last: ${event}   · Ctrl-C to stop`)) : console.log(event)),
      });
      const report = writeReport(ws, state);
      const champ = champion(state);
      console.log(`\nChampion ${champ.id}: ${fmt(champ.score)}${champ.holdout !== undefined ? ` (holdout ${fmt(champ.holdout)})` : ""}. Report: ${report}`);
      return;
    }
    case "status": {
      const [ws, state] = loaded(rest[0]);
      console.log(render(state, ws.task));
      return;
    }
    case "tui":
    case "watch": {
      await runApp(rest[0] ?? ".", stateDir);
      process.exit(0);
    }
    case "gui": {
      const { startGui } = await import("./gui/server.js");
      const port = num(args.flags.port, "port") ?? 4173;
      await startGui(rest[0] ?? ".", { port });
      console.log(`evidra gui: http://127.0.0.1:${port}/  (Ctrl-C to quit)`);
      return;
    }
    case "report": {
      const [ws, state] = loaded(rest[0]);
      console.log(writeReport(ws, state));
      return;
    }
    case "show": {
      const [id, dir] = rest;
      const [ws, state] = loaded(dir);
      const program = programById(state, id);
      if (!program) throw new Error(`no program ${id}`);
      const { units, ...meta } = program;
      void units;
      console.log(JSON.stringify(meta, null, 1));
      console.log(codeBlock(ws.readProgram(program.id), 10_000));
      return;
    }
    case "apply": {
      const explicit = /^p\d{4}/.test(rest[0] ?? "");
      const [ws, state] = loaded(explicit ? rest[1] : rest[0]);
      const id = explicit ? rest[0] : champion(state).id;
      const program = programById(state, id);
      if (!program) throw new Error(`no program ${id}`);
      if (program.status !== "ok") throw new Error(`${id} is ${program.status}; refusing to apply it`);
      console.log(`Applied ${id} to: ${ws.apply(id).join(", ")}`);
      return;
    }
    case "compare": {
      const [a, b] = rest;
      if (!a || !b) throw new Error("usage: evidra compare <dirA> <dirB> (or one task dir with --state A --against B)");
      const left = resolveRun(a, stateDir);
      const right = resolveRun(b, typeof args.flags.against === "string" ? args.flags.against : stateDir);
      const maximize = left.ws.task.direction === "maximize";
      const ca = champion(left.state), cb = champion(right.state);
      console.log(`${a}: ${left.state.strategy} champion ${ca.id} ${fmt(ca.score)} (holdout ${fmt(ca.holdout)}) after ${left.state.iteration} attempts, $${left.state.costUsd.toFixed(2)}`);
      console.log(`${b}: ${right.state.strategy} champion ${cb.id} ${fmt(cb.score)} (holdout ${fmt(cb.holdout)}) after ${right.state.iteration} attempts, $${right.state.costUsd.toFixed(2)}`);
      if (ca.units && cb.units) {
        const test = pairedBootstrap(ca.units, cb.units, maximize, 0.95);
        if (test) console.log(`paired over ${test.n} units: A better than B by ${fmt(test.meanDiff)} on average (positive = A better; 90% CI ${fmt(test.lower)} … ${fmt(test.upper)}), A wins ${test.wins}, B wins ${test.losses}`);
      }
      return;
    }
    default:
      throw new Error(`unknown command "${command}". Run \`evidra --help\`.`);
  }
}

function resolveRun(spec: string, stateDir: string): { ws: Workspace; state: State } {
  const ws = new Workspace(spec, stateDir);
  if (!ws.hasState()) throw new Error(`no run in ${ws.home}`);
  return { ws, state: ws.load() };
}

main().catch((error: unknown) => {
  console.error(`evidra: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
