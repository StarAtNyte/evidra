import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { Workspace } from "../dist/store.js";
import { runLoop } from "../dist/loop.js";
import { renderReport } from "../dist/report.js";
import { render } from "../dist/tui.js";

const root = resolve(import.meta.dirname, "..");

function task(strategy = "evolve") {
  const dir = mkdtempSync(join(tmpdir(), "evidra-test-"));
  cpSync(join(root, "examples/binpack"), dir, { recursive: true });
  const config = JSON.parse(readFileSync(join(dir, "task.json"), "utf8"));
  config.agent = { kind: "command", command: `node ${join(root, "tests/fixtures-mutator.mjs")} ${join(mkdtempSync(join(tmpdir(), "evidra-ctr-")), "n")}` };
  config.strategy = strategy;
  config.search = { ...config.search, directorEvery: 3 };
  writeFileSync(join(dir, "task.json"), JSON.stringify(config));
  return dir;
}

test("loop records baseline, attempts, duplicates, invalid programs and gates the champion", async () => {
  const dir = task();
  const ws = new Workspace(dir);
  const state = await runLoop(ws, { iterations: 6 });
  assert.equal(state.programs.length, 7);
  const statuses = state.programs.map((p) => p.status);
  assert.ok(statuses.includes("duplicate"), "plain best fit duplicates the baseline");
  assert.ok(statuses.includes("invalid"), "wrong-shape heuristic is rejected by the evaluator");
  const base = state.programs[0];
  assert.equal(base.mode, "baseline");
  assert.ok(base.holdout !== undefined, "baseline holdout recorded");
  const champ = state.programs.find((p) => p.id === state.championId);
  assert.ok(champ.score <= base.score);
  // first fit and worst fit are worse than best fit, so they must never be champion
  for (const p of state.programs) if (/first fit|worst fit/.test(p.idea)) assert.equal(p.champion, false);
  // resume continues numbering
  // the director ran (default every 8 attempts would not trigger yet; the config below sets 3)
  assert.ok(state.hypotheses?.length >= 2, "director wrote hypotheses");
  assert.ok(state.hypotheses.every((h) => ["open", "supported", "refuted", "inconclusive"].includes(h.status)));
  const again = await runLoop(ws, { iterations: 2 });
  assert.equal(again.programs.length, 9);
  assert.match(render(again, ws.task, 100), /champion/);
  assert.match(renderReport(ws, again), /<svg/);
  // the holdout evaluator never leaks into prompts
  const prompt = readFileSync(join(ws.programDir("p0002"), "evidra-prompt.md"), "utf8");
  assert.doesNotMatch(prompt, /holdout/i);
  assert.doesNotMatch(prompt, /evaluate\.py/);
});

test("independent strategy always starts from the baseline", async () => {
  const dir = task("independent");
  const state = await runLoop(new Workspace(dir), { iterations: 3 });
  for (const p of state.programs.slice(1)) assert.equal(p.parent, "p0000");
});

test("cli: help, init, status", () => {
  const cli = join(root, "dist/cli.js");
  assert.match(execFileSync("node", [cli, "--help"], { encoding: "utf8" }), /evidra/);
  const dest = join(mkdtempSync(join(tmpdir(), "evidra-cli-")), "t");
  execFileSync("node", [cli, "init", dest, "--example", "binpack"]);
  assert.ok(existsSync(join(dest, "task.json")));
});
