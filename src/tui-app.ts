/** Interactive full-screen TUI: `evidra tui [taskDir]`. Plain ANSI, raw-mode stdin and the
 *  alternate screen; no dependencies. `renderFrame` and `reduce` are pure (state in, lines or a
 *  new view out); `runApp` does the I/O: reading the run from disk, keys, and drawing. */
import { closeSync, existsSync, fstatSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { join } from "node:path";
import { listRuns, runLog, runningPid, startRun, stopRun, type RunInfo } from "./control.js";
import { champion } from "./loop.js";
import { fmt } from "./prompt.js";
import { routeTable } from "./router.js";
import { familyStats } from "./search.js";
import { better, sparkline } from "./stats.js";
import { programById, readSteer, steer, Workspace, type SteerNote } from "./store.js";
import { bestSoFar, render } from "./tui.js";
import {
  clean, diffHunks, rule, duration, fit, layout, lineDiff, padStart, parseKeys, shortModel, style as c, truncate,
  visibleWidth, windowList, wrap, type Layout,
} from "./tui-kit.js";
import type { Program, State, TaskConfig } from "./types.js";

/** Everything a frame shows. Built from disk by `loadModel`, or by hand in tests. */
export interface Model {
  task: TaskConfig;
  stateDir: string;
  runIndex: number;
  runCount: number;
  state?: State;
  pid?: number;
  steer: SteerNote[];
  log: string;
  /** Recent lines of log.jsonl, formatted; shown when there is no run.log. */
  events: string[];
  /** A program's editable files, or undefined if not on disk yet. */
  files: (id: string) => Record<string, string> | undefined;
  /** The exact prompt that produced a program. */
  prompt: (id: string) => string | undefined;
}

export type Tab = 1 | 2 | 3 | 4 | 5;
export interface Input { kind: "steer" | "iterations" | "stop"; text: string }

export interface View {
  tab: Tab;
  selected: number;
  /** Selection sticks to the newest attempt while true. */
  follow: boolean;
  listOffset: number;
  scroll: number;
  diff: boolean;
  prompt: boolean;
  input?: Input;
  message?: string;
}

export const initialView = (): View => ({ tab: 1, selected: 0, follow: true, listOffset: 0, scroll: 0, diff: false, prompt: false });

export type Effect =
  | { kind: "quit" }
  | { kind: "start"; iterations: number }
  | { kind: "stop" }
  | { kind: "steer"; text: string }
  | { kind: "nextRun"; step: number };

export interface Ctx { count: number; page: number; running: boolean; hasState: boolean }

/** Apply one key to the view. Side effects are returned, not performed. */
export function reduce(view: View, key: string, ctx: Ctx): { view: View; effect?: Effect } {
  const v: View = { ...view, message: undefined };
  if (v.input) {
    const input = { ...v.input };
    if (input.kind === "stop") {
      v.input = undefined;
      if (key === "y" || key === "Y") return { view: { ...v, message: "stopping after attempts in flight…" }, effect: { kind: "stop" } };
      return { view: { ...v, message: "stop cancelled" } };
    }
    if (key === "esc" || key === "ctrl-c") return { view: { ...v, input: undefined } };
    if (key === "enter") {
      v.input = undefined;
      if (input.kind === "steer") {
        const text = input.text.trim();
        return text ? { view: v, effect: { kind: "steer", text } } : { view: v };
      }
      const n = Number(input.text.trim());
      if (!Number.isInteger(n) || n <= 0) return { view: { ...v, message: `not a positive whole number: ${input.text}` } };
      return { view: v, effect: { kind: "start", iterations: n } };
    }
    if (key === "backspace") input.text = [...input.text].slice(0, -1).join("");
    else if (key === "ctrl-u") input.text = "";
    else if ([...key].length === 1 && (input.kind === "steer" || /[0-9]/.test(key))) input.text += key;
    return { view: { ...v, input } };
  }
  const last = Math.max(0, ctx.count - 1);
  const select = (i: number) => {
    v.selected = Math.max(0, Math.min(last, i));
    v.follow = v.selected === last;
    v.scroll = 0;
  };
  switch (key) {
    case "q": case "ctrl-c": return { view: v, effect: { kind: "quit" } };
    case "1": case "2": case "3": case "4": case "5": v.tab = Number(key) as Tab; v.scroll = 0; break;
    case "up": case "k": if (v.tab === 1) select(v.selected - 1); else v.scroll = Math.max(0, v.scroll - 1); break;
    case "down": case "j": if (v.tab === 1) select(v.selected + 1); else v.scroll++; break;
    case "g": case "home": if (v.tab === 1) select(0); else v.scroll = 0; break;
    case "G": case "end": if (v.tab === 1) select(last); else v.scroll = 1e9; break;
    case "pgup": v.scroll = Math.max(0, v.scroll - ctx.page); break;
    case "pgdn": v.scroll += ctx.page; break;
    case "d": v.diff = !v.diff; v.prompt = false; v.scroll = 0; break;
    case "p": v.prompt = !v.prompt; v.diff = false; v.scroll = 0; break;
    case "tab": return { view: v, effect: { kind: "nextRun", step: 1 } };
    case "shift-tab": return { view: v, effect: { kind: "nextRun", step: -1 } };
    case "r":
      if (ctx.running) v.message = "a run is already active here";
      else v.input = { kind: "iterations", text: "10" };
      break;
    case "s":
      if (!ctx.running) v.message = "no run is active here";
      else v.input = { kind: "stop", text: "" };
      break;
    case "/": v.input = { kind: "steer", text: "" }; break;
  }
  return { view: v };
}

/** Keep the selection valid when the number of attempts changes, following the newest. */
export function syncView(view: View, count: number, listHeight: number): View {
  const last = Math.max(0, count - 1);
  const selected = view.follow ? last : Math.min(view.selected, last);
  const listOffset = windowList(count, selected, listHeight, view.listOffset).start;
  return { ...view, selected, listOffset };
}

const MODE: Record<string, string> = { baseline: "base", refine: "refine", explore: "explore", crossover: "xover", independent: "indep" };

function glyph(p: Program): string {
  if (p.champion) return c.green("★");
  if (p.status === "duplicate") return c.yellow("≈");
  if (p.status === "invalid" || p.status === "agent_error") return c.red("✗");
  return " ";
}

/** Direction-aware change vs a reference score, coloured green when better. */
function change(score: number | undefined, ref: number | undefined, maximize: boolean): string {
  if (score === undefined || ref === undefined) return "";
  const d = score - ref;
  const text = `${d > 0 ? "+" : ""}${fmt(Number(d.toPrecision(3)))}`;
  if (d === 0) return c.dim(`±0`);
  return better(score, ref, maximize) ? c.green(`${text} better`) : c.red(`${text} worse`);
}

/** ISO timestamp → local "YYYY-MM-DD HH:MM:SS". */
export function localTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return clean(iso).slice(0, 19);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function header(model: Model, L: Layout): string[] {
  const { task, state } = model;
  const run = `${model.stateDir}${model.runCount > 1 ? ` (${model.runIndex + 1}/${model.runCount})` : ""}`;
  const status = model.pid ? c.green(`● running pid ${model.pid}`) : c.dim("○ idle");
  const line1 = `${c.bold("evidra")} ${c.dim("·")} ${clean(task.name)} ${c.dim("·")} run ${c.cyan(run)}  ${status}` +
    `${state ? c.dim(`  ${state.strategy} · ${task.direction}`) : ""}`;
  if (!state) return [line1, c.dim("no run yet in this state dir"), ""];
  const maximize = task.direction === "maximize";
  const champ = champion(state);
  const base = programById(state, state.baselineId);
  const refs = Object.entries(task.references ?? {}).map(([name, value]) => `${clean(name)} ${fmt(value)}`).join(", ");
  const line2 = `champion ${c.bold(c.green(fmt(champ?.score)))} ${c.dim(champ?.id ?? "")}  vs baseline ${fmt(base?.score)} ${change(champ?.score, base?.score, maximize)}` +
    `  ${c.dim("spend")} ${c.yellow(`$${state.costUsd.toFixed(2)}`)}${refs ? c.dim(`  · reference ${refs}`) : ""}`;
  const attempts = state.programs.filter((p) => p.mode !== "baseline");
  const inflight = Math.max(0, state.iteration - attempts.length);
  const curve = bestSoFar(state, maximize).map((v) => (maximize ? v : -v));
  const tail = `  ${attempts.length} attempts${inflight ? ` · ${inflight} in flight` : ""} · taller is better`;
  const spark = sparkline(curve, Math.max(8, Math.min(60, L.cols - 10 - tail.length)));
  const line3 = `progress ${c.cyan(spark)}${c.dim(tail)}`;
  return [line1, line2, line3];
}

function tabBar(view: View, cols: number): string {
  const names = ["Attempts", "Families", "Routing", "Hypotheses", "Log"];
  const cells = names.map((name, i) => (i + 1 === view.tab ? c.inverse(c.bold(` ${i + 1} ${name} `)) : c.dim(` ${i + 1} ${name} `)));
  const used = visibleWidth(cells.join(" "));
  return `${cells.join(" ")} ${c.dim("─".repeat(Math.max(0, cols - used - 1)))}`;
}

function listRow(p: Program, width: number, maximize: boolean, parent: Program | undefined): string {
  const score = p.score !== undefined ? fmt(p.score) : p.status === "agent_error" ? "agent-err" : p.status;
  const colour = p.score === undefined ? c.red : parent?.score !== undefined && better(p.score, parent.score, maximize) ? c.green : (s: string) => s;
  const tags = `${p.fresh ? "fresh " : ""}${p.hypothesis ? `${clean(p.hypothesis)} ` : ""}`;
  const text = tags + clean(p.family && p.family !== "unknown" ? p.family : p.idea);
  return `${glyph(p)} ${p.id.padEnd(5)} ${(MODE[p.mode] ?? p.mode).padEnd(7)} ${shortModel(p.model).padEnd(6).slice(0, 6)} ${colour(padStart(score, 9))} ${c.dim(truncate(text, Math.max(0, width - 33)))}`;
}

function labelled(label: string, text: string, width: number, colour = (s: string) => s): string[] {
  const lines = wrap(text, Math.max(10, width - 8));
  return lines.map((line, i) => `${c.dim((i === 0 ? label : "").padEnd(7))} ${colour(line)}`);
}

function codeLines(files: Record<string, string>): string[] {
  const out: string[] = [];
  const many = Object.keys(files).length > 1;
  for (const [file, text] of Object.entries(files)) {
    if (many) out.push(c.dim(`── ${clean(file)}`));
    const lines = text.replace(/\n$/, "").split("\n");
    const w = String(lines.length).length;
    lines.forEach((line, i) => out.push(`${c.dim(String(i + 1).padStart(w))} ${clean(line)}`));
  }
  return out;
}

function diffLines(before: Record<string, string>, after: Record<string, string>): string[] {
  const out: string[] = [];
  for (const file of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const diff = lineDiff((before[file] ?? "").replace(/\n$/, ""), (after[file] ?? "").replace(/\n$/, ""));
    const changed = diff.filter((d) => d.op !== " ").length;
    out.push(c.dim(`── ${clean(file)} ── ${changed ? `${diff.filter((d) => d.op === "+").length} added, ${diff.filter((d) => d.op === "-").length} removed` : "unchanged"}`));
    const w = String(diff.length).length;
    for (const d of diffHunks(diff)) {
      if (!d) { out.push(c.dim("⋯")); continue; }
      const num = c.dim(String((d.op === "-" ? d.a : d.b) ?? "").padStart(w));
      const text = `${d.op} ${clean(d.text)}`;
      out.push(`${num} ${d.op === "+" ? c.green(text) : d.op === "-" ? c.red(text) : c.dim(text)}`);
    }
  }
  return out;
}

/** Everything in the detail pane for one program, unscrolled. */
export function detailLines(model: Model, p: Program, view: View, width: number): string[] {
  const state = model.state!;
  const maximize = model.task.direction === "maximize";
  const parent = programById(state, p.parent);
  const out: string[] = [];
  out.push(`${glyph(p)} ${c.bold(p.id)} ${c.dim("·")} ${p.mode} ${c.dim("·")} island ${p.island}` +
    `${p.parent ? c.dim(` · parent ${p.parent}`) : ""}${p.second ? c.dim(` + ${p.second}`) : ""}${p.repaired ? c.yellow(" · repaired") : ""}`);
  const score = p.score !== undefined ? c.bold(fmt(p.score)) : c.red(p.status);
  out.push(`${c.dim("score  ")} ${score}${parent ? `  vs parent ${fmt(parent.score)} ${change(p.score, parent.score, maximize)}` : ""}` +
    `${p.holdout !== undefined ? c.dim(`  holdout ${fmt(p.holdout)}`) : ""}`);
  out.push(...labelled("verdict", p.verdict || "—", width, p.champion ? c.green : p.status === "ok" ? (s) => s : c.red));
  out.push(`${c.dim("model  ")} ${clean(p.model ?? "agent default")}${p.routed && p.routed !== "agent default" ? c.dim(` (${clean(p.routed)})`) : ""}`);
  out.push(`${c.dim("cost   ")} ${p.costUsd !== undefined ? `$${p.costUsd.toFixed(3)}` : "—"}  ${c.dim("agent")} ${duration(p.agentMs)}  ${c.dim("eval")} ${duration(p.evalMs)}  ${c.dim(localTime(p.createdAt))}`);
  out.push(...labelled("family", p.family, width));
  if (p.fresh) out.push(`${c.dim("fresh  ")} ${c.cyan("explore started without carried state")}`);
  else if (p.freshRoot) out.push(`${c.dim("fresh  ")} lineage of fresh basin ${clean(p.freshRoot)}`);
  if (p.hypothesis) out.push(`${c.dim("tests  ")} hypothesis ${clean(p.hypothesis)}`);
  if (p.card) out.push(...labelled("card", p.card, width));
  out.push(...labelled("idea", p.idea || "—", width));
  if (p.delta) out.push(...labelled("delta", p.delta, width));
  if (p.lesson) out.push(...labelled("lesson", p.lesson, width, c.dim));
  if (p.error) out.push(...labelled("error", p.error.split("\n").slice(-6).join("\n"), width, c.red));

  const files = model.files(p.id);
  if (view.prompt) {
    const prompt = model.prompt(p.id);
    out.push(c.dim(rule(`prompt programs/${p.id}/evidra-prompt.md`, width)));
    if (!prompt) out.push(c.dim("no prompt recorded for this program"));
    else for (const line of prompt.replace(/\n$/, "").split("\n")) out.push(...wrap(line, width));
  } else if (view.diff) {
    const before = parent ? model.files(parent.id) : undefined;
    out.push(c.dim(rule(`diff vs ${parent?.id ?? "no parent"}`, width)));
    if (!parent) out.push(c.dim("baseline has no parent"));
    else if (!before || !files) out.push(c.dim("program files not on disk"));
    else out.push(...diffLines(before, files));
  } else {
    out.push(c.dim(rule("code", width)));
    if (files) out.push(...codeLines(files));
    else out.push(c.dim("program files not on disk"));
  }
  return out;
}

function scrolled(lines: string[], scroll: number, height: number): string[] {
  const start = Math.max(0, Math.min(scroll, lines.length - height));
  return lines.slice(start, start + height);
}

function attemptsBody(model: Model, view: View, L: Layout): string[] {
  const state = model.state!;
  const maximize = model.task.direction === "maximize";
  const programs = state.programs;
  const listHeight = L.body - 1;
  const win = windowList(programs.length, view.selected, listHeight, view.listOffset);
  const left: string[] = [c.dim(fit(`  ${"id".padEnd(5)} ${"mode".padEnd(7)} ${"model".padEnd(6)} ${"score".padStart(9)} family`, L.listWidth))];
  for (let i = win.start; i < win.end; i++) {
    const p = programs[i];
    const row = fit(listRow(p, L.listWidth, maximize, programById(state, p.parent)), L.listWidth);
    left.push(i === view.selected ? c.inverse(stripStyles(row)) : row);
  }
  const p = programs[view.selected];
  const right = p ? scrolled(detailLines(model, p, view, L.detailWidth), view.scroll, L.body) : [c.dim("no programs yet")];
  const sep = c.dim("│");
  const out: string[] = [];
  for (let i = 0; i < L.body; i++) out.push(`${fit(left[i] ?? "", L.listWidth)}${sep}${fit(right[i] ?? "", L.detailWidth)}`);
  return out;
}

/** The selected row is drawn in inverse; drop inner colours so it reads as one bar. */
function stripStyles(s: string): string {
  return s.replace(/\x1b\[[0-9;]*m/g, "");
}

function familiesBody(model: Model, view: View, L: Layout): string[] {
  const state = model.state!;
  const maximize = model.task.direction === "maximize";
  const fams = familyStats(state, maximize);
  const champ = champion(state);
  const nameW = Math.max(12, Math.min(48, L.cols - 50));
  const lines = [c.dim(`${"family".padEnd(nameW)} ${"tried".padStart(6)} ${"valid".padStart(6)} ${"improved".padStart(9)} ${"best".padStart(12)}  share`)];
  const total = Math.max(1, fams.reduce((s, f) => s + f.attempts, 0));
  for (const f of fams) {
    const isChamp = f.family === champ.family && champ.mode !== "baseline";
    const bar = "█".repeat(Math.max(1, Math.round((f.attempts / total) * 12)));
    lines.push(`${fit(clean(f.family), nameW)} ${String(f.attempts).padStart(6)} ${String(f.valid).padStart(6)} ${String(f.improvements).padStart(9)} ` +
      `${(isChamp ? c.green : (s: string) => s)(padStart(fmt(f.best), 12))}  ${c.cyan(bar)}`);
  }
  if (fams.length === 0) lines.push(c.dim("no attempts yet"));
  return scrolled(lines, view.scroll, L.body);
}

function routingBody(model: Model, view: View, L: Layout): string[] {
  const routes = routeTable(model.state!).sort((a, b) => a.role.localeCompare(b.role) || b.pulls - a.pulls);
  const lines = [
    c.dim("Learned routing: per role, a cost-aware Thompson-sampling bandit over the listed models."),
    c.dim(`${"role".padEnd(12)} ${"model".padEnd(22)} ${"wins/pulls".padStart(10)} ${"rate".padStart(6)} ${"avg $".padStart(8)} ${"total $".padStart(9)}`),
  ];
  let prev = "";
  for (const r of routes) {
    const rate = r.pulls ? r.wins / r.pulls : 0;
    const rateText = r.pulls ? `${Math.round(rate * 100)}%` : "—";
    lines.push(`${(r.role === prev ? "" : r.role).padEnd(12)} ${fit(clean(r.model), 22)} ${`${r.wins}/${r.pulls}`.padStart(10)} ` +
      `${(rate >= 0.5 ? c.green : rate > 0 ? (s: string) => s : c.dim)(rateText.padStart(6))} ${`$${(r.costUsd / Math.max(1, r.pulls)).toFixed(3)}`.padStart(8)} ${`$${r.costUsd.toFixed(2)}`.padStart(9)}`);
    prev = r.role;
  }
  if (!routes.length) lines.push(c.dim("no routing data yet (single model, or no attempts)"));
  const recent = model.state!.programs.filter((p) => p.routed).slice(-8);
  if (recent.length) {
    lines.push("", c.dim("recent picks"));
    for (const p of recent) lines.push(`${p.id} ${(MODE[p.mode] ?? p.mode).padEnd(7)} ${shortModel(p.model).padEnd(7)} ${c.dim(clean(p.routed ?? ""))}`);
  }
  return scrolled(lines, view.scroll, L.body);
}

function hypothesesBody(model: Model, view: View, L: Layout): string[] {
  const hyps = model.state!.hypotheses ?? [];
  const textW = Math.max(10, L.cols - 28);
  const lines = [c.dim(`${"id".padEnd(6)} ${"status".padEnd(10)} ${"tests".padStart(5)}  hypothesis`)];
  for (const h of hyps) {
    const colour = h.status === "supported" ? c.green : h.status === "refuted" ? c.red : h.status === "promising" ? c.cyan : (s: string) => s;
    lines.push(`${fit(clean(h.id), 6)} ${colour(h.status.padEnd(10))} ${String(h.tests?.length ?? 0).padStart(5)}  ${truncate(clean(h.text), textW)}`);
  }
  if (!hyps.length) lines.push(c.dim("no hypotheses yet (the research director has not written an agenda)"));
  return scrolled(lines, view.scroll, L.body);
}

function logBody(model: Model, view: View, L: Layout): string[] {
  const top: string[] = [c.bold("steering notes") + c.dim("  (press / to add; the agent sees the latest in every prompt)")];
  if (!model.steer.length) top.push(c.dim("none"));
  for (const note of model.steer) {
    const lines = wrap(note.text, Math.max(10, L.cols - 22));
    lines.forEach((line, i) => top.push(`${c.dim((i ? "" : localTime(note.t)).padEnd(20))} ${line}`));
  }
  const hasLog = model.log.trim().length > 0;
  top.push(hasLog ? c.bold("run.log") + c.dim(" (tail)") : c.bold("events") + c.dim(" (log.jsonl; runs started from this TUI also write run.log)"));
  const logLines = hasLog ? model.log.replace(/\n+$/, "").split("\n").map((l) => clean(l)) : model.events;
  if (!logLines.length) logLines.push(c.dim("empty"));
  const room = Math.max(1, L.body - top.length);
  // scroll counts back from the newest line
  const maxBack = Math.max(0, logLines.length - room);
  const back = Math.min(view.scroll === 1e9 ? 0 : view.scroll, maxBack);
  const end = logLines.length - back;
  return [...top, ...logLines.slice(Math.max(0, end - room), end)].slice(0, L.body);
}

function footer(view: View, model: Model, cols: number): string {
  if (view.input?.kind === "stop") return c.yellow(`Stop run pid ${model.pid ?? "?"} after attempts in flight? y/N`);
  if (view.input?.kind === "iterations") return `${c.cyan("start run")} iterations: ${view.input.text}${c.inverse(" ")}  ${c.dim("Enter start · Esc cancel")}`;
  if (view.input?.kind === "steer") return `${c.cyan("steer>")} ${view.input.text}${c.inverse(" ")}`;
  if (view.message) return c.yellow(view.message);
  const on = (flag: boolean, key: string, name: string) => (flag ? c.cyan(`${key} ${name}●`) : `${key} ${name}`);
  const full = view.tab === 1
    ? `↑↓/jk move  g/G top/end  PgUp/PgDn scroll  ${on(view.diff, "d", "diff")}  ${on(view.prompt, "p", "prompt")}  1-5 views  Tab run  r start  s stop  / steer  q quit`
    : "↑↓/jk PgUp/PgDn scroll  1-5 views  Tab run  r start  s stop  / steer  q quit";
  const short = view.tab === 1
    ? `jk move  ${on(view.diff, "d", "diff")}  ${on(view.prompt, "p", "prompt")}  1-5 view  Tab run  r start  s stop  / steer  q quit`
    : "jk/PgUp/Dn scroll  1-5 view  Tab run  r start  s stop  / steer  q quit";
  return c.dim(visibleWidth(full) <= cols ? full : short);
}

/** One full frame: exactly `rows` lines, each exactly `cols` columns wide. */
export function renderFrame(model: Model, view: View, cols: number, rows: number): string[] {
  if (cols < 40 || rows < 10) return Array.from({ length: Math.max(1, rows) }, (_, i) => fit(i === 0 ? "evidra: terminal too small (need 40x10)" : "", Math.max(1, cols)));
  const L = layout(cols, rows);
  const head = header(model, L);
  let body: string[];
  if (!model.state) {
    body = [c.dim(`No run yet in ${model.stateDir}. Press r to start one, or Tab for another state dir.`)];
    if (model.log) body.push("", ...logBody(model, { ...view, scroll: 0 }, { ...L, body: L.body - 2 }));
  } else if (view.tab === 2) body = familiesBody(model, view, L);
  else if (view.tab === 3) body = routingBody(model, view, L);
  else if (view.tab === 4) body = hypothesesBody(model, view, L);
  else if (view.tab === 5) body = logBody(model, view, L);
  else body = attemptsBody(model, view, L);
  const lines = [...head, tabBar(view, cols)];
  for (let i = 0; i < L.body; i++) lines.push(body[i] ?? "");
  lines.push(footer(view, model, cols));
  return lines.map((line) => fit(line, cols));
}

// ---------------------------------------------------------------------------------------------
// I/O: loading from disk and the event loop.

function mtime(path: string): number {
  try { return statSync(path).mtimeMs; } catch { return 0; }
}

/** Snapshot of a run from disk. Program files are immutable once written, so they are cached. */
export function loadModel(ws: Workspace, runs: RunInfo[], runIndex: number, cache = new Map<string, unknown>()): Model {
  const files = (id: string) => {
    const key = `${ws.home}:f:${id}`;
    if (cache.has(key)) return cache.get(key) as Record<string, string>;
    try { const f = ws.readProgram(id); cache.set(key, f); return f; } catch { return undefined; }
  };
  const prompt = (id: string) => {
    const key = `${ws.home}:p:${id}`;
    if (cache.has(key)) return cache.get(key) as string;
    const path = join(ws.programDir(id), "evidra-prompt.md");
    if (!existsSync(path)) return undefined;
    const text = readFileSync(path, "utf8");
    cache.set(key, text);
    return text;
  };
  let state: State | undefined;
  try { state = ws.hasState() ? ws.load() : undefined; } catch { state = undefined; } // mid-write: retry next tick
  return {
    task: ws.task, stateDir: runs[runIndex]?.stateDir ?? ".evidra", runIndex, runCount: runs.length,
    state, pid: runningPid(ws), steer: readSteer(ws, 10), log: runLog(ws, 400), events: readEvents(join(ws.home, "log.jsonl")), files, prompt,
  };
}

/** The last events of log.jsonl as one line each. Reads only the file's tail. */
export function readEvents(path: string, maxBytes = 65536): string[] {
  if (!existsSync(path)) return [];
  const fd = openSync(path, "r");
  try {
    const size = fstatSync(fd).size;
    const start = Math.max(0, size - maxBytes);
    const buf = Buffer.alloc(size - start);
    readSync(fd, buf, 0, buf.length, start);
    const lines = buf.toString("utf8").split("\n").filter(Boolean);
    if (start > 0) lines.shift(); // partial first line
    return lines.flatMap((line) => {
      try {
        const e = JSON.parse(line) as Record<string, unknown>;
        const t = typeof e.t === "string" ? localTime(e.t).slice(11) : "";
        const parts = Object.entries(e).filter(([k]) => k !== "t" && k !== "type")
          .map(([k, v]) => `${k}=${typeof v === "number" ? fmt(v) : typeof v === "string" ? v : JSON.stringify(v)}`);
        return [`${c.dim(t)} ${c.cyan(String(e.type ?? "?"))} ${clean(parts.join(" "))}`];
      } catch { return []; }
    });
  } finally { closeSync(fd); }
}

const ENTER = "\x1b[?1049h\x1b[?25l\x1b[?7l\x1b[H\x1b[2J";
const LEAVE = "\x1b[0m\x1b[?7h\x1b[?25h\x1b[?1049l";

export async function runApp(taskDir: string, stateDir = ".evidra"): Promise<void> {
  const out = process.stdout;
  const stdin = process.stdin;
  if (!stdin.isTTY || !out.isTTY) {
    const ws = new Workspace(taskDir, stateDir);
    if (!ws.hasState()) throw new Error(`No run yet in ${ws.home}.`);
    console.log(render(ws.load(), ws.task));
    return;
  }

  let runs = listRuns(taskDir);
  let runIndex = Math.max(0, runs.findIndex((r) => new Workspace(taskDir, r.stateDir).home === new Workspace(taskDir, stateDir).home));
  if (!runs[runIndex] || runs[runIndex].stateDir !== stateDir) {
    if (!runs.some((r) => r.stateDir === stateDir)) { runs = [...runs, { stateDir, iteration: 0, costUsd: 0, running: false }]; runIndex = runs.length - 1; }
  }
  let ws = new Workspace(taskDir, runs[runIndex].stateDir);
  const cache = new Map<string, unknown>();
  let model = loadModel(ws, runs, runIndex, cache);
  let view = initialView();
  let lastFrame = "";
  let signature = "";
  let restored = false;

  const sig = () => [ws.statePath, join(ws.home, "steer.jsonl"), join(ws.home, "run.log"), `${ws.home}.lock`].map(mtime).join(":") + `:${runningPid(ws) ?? 0}`;
  const size = () => ({ cols: out.columns || 80, rows: out.rows || 24 });
  const count = () => model.state?.programs.length ?? 0;

  const draw = () => {
    const { cols, rows } = size();
    view = syncView(view, count(), layout(cols, rows).body - 1);
    const frame = "\x1b[H" + renderFrame(model, view, cols, rows).join("\r\n");
    if (frame !== lastFrame) { out.write(frame); lastFrame = frame; }
  };
  const reload = () => { model = loadModel(ws, runs, runIndex, cache); signature = sig(); };

  const restore = () => {
    if (restored) return;
    restored = true;
    try { stdin.setRawMode(false); } catch { /* not a tty any more */ }
    stdin.pause();
    out.write(LEAVE);
  };

  return new Promise<void>((resolveApp, rejectApp) => {
    const finish = (error?: unknown) => {
      clearInterval(timer);
      process.off("SIGWINCH", onResize);
      out.off("resize", onResize);
      process.off("SIGINT", onSignal);
      process.off("SIGTERM", onSignal);
      process.off("SIGHUP", onSignal);
      process.off("uncaughtException", finish);
      stdin.off("data", onData);
      restore();
      if (error) rejectApp(error instanceof Error ? error : new Error(String(error))); else resolveApp();
    };
    const guard = (fn: () => void) => () => { try { fn(); } catch (error) { finish(error); } };

    const perform = (effect: NonNullable<ReturnType<typeof reduce>["effect"]>) => {
      switch (effect.kind) {
        case "quit": finish(); return;
        case "nextRun": {
          runs = listRuns(taskDir);
          if (runs.length < 2) { view = { ...view, message: "only one state dir in this task" }; break; }
          runIndex = (runIndex + effect.step + runs.length) % runs.length;
          ws = new Workspace(taskDir, runs[runIndex].stateDir);
          view = { ...initialView(), tab: view.tab };
          reload();
          break;
        }
        case "start":
          try { const pid = startRun(ws, { iterations: effect.iterations }); view = { ...view, message: `started ${effect.iterations} attempts, pid ${pid}; output in ${model.stateDir}/run.log` }; }
          catch (error) { view = { ...view, message: `could not start: ${error instanceof Error ? error.message : String(error)}` }; }
          reload();
          break;
        case "stop":
          view = { ...view, message: stopRun(ws) ? "stop requested; the run finishes attempts in flight" : "no run is active here" };
          reload();
          break;
        case "steer":
          steer(ws, effect.text);
          view = { ...view, message: "steering note saved; the next prompts will include it" };
          reload();
          break;
      }
    };

    const onData = (data: Buffer | string) => guard(() => {
      const { cols, rows } = size();
      for (const key of parseKeys(data.toString())) {
        if (restored) return;
        const result = reduce(view, key, { count: count(), page: Math.max(1, layout(cols, rows).body - 2), running: !!model.pid, hasState: !!model.state });
        view = result.view;
        if (result.effect) perform(result.effect);
      }
      if (!restored) draw();
    })();
    const onResize = () => setImmediate(guard(() => { if (restored) return; lastFrame = ""; out.write("\x1b[2J"); draw(); }));
    const onSignal = () => finish();
    const tick = guard(() => { if (sig() !== signature) reload(); draw(); });

    process.on("SIGWINCH", onResize);
    process.on("SIGINT", onSignal);
    process.on("SIGTERM", onSignal);
    process.on("SIGHUP", onSignal);
    process.on("uncaughtException", finish);
    out.on("resize", onResize);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on("data", onData);
    out.write(ENTER);
    signature = sig();
    const timer = setInterval(tick, 1000);
    guard(draw)();
  });
}
