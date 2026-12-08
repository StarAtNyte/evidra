import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { Workspace } from "../dist/store.js";
import { runLoop } from "../dist/loop.js";
import { listRuns } from "../dist/control.js";
import { render } from "../dist/tui.js";
import { diffHunks, fit, layout, lineDiff, parseKeys, stripAnsi, truncate, visibleWidth, windowList, wrap } from "../dist/tui-kit.js";
import { initialView, loadModel, reduce, renderFrame, syncView } from "../dist/tui-app.js";

const root = resolve(import.meta.dirname, "..");

test("visible width ignores ANSI and counts wide characters", () => {
  assert.equal(visibleWidth("\x1b[31mabc\x1b[39m"), 3);
  assert.equal(visibleWidth("★≈✗"), 3);
  assert.equal(visibleWidth("日本"), 4);
  assert.equal(visibleWidth("é"), 1);
});

test("truncate keeps escapes, adds an ellipsis and a reset", () => {
  assert.equal(truncate("hello", 10), "hello");
  assert.equal(truncate("hello world", 5), "hell…");
  const cut = truncate("\x1b[32mgreen text\x1b[39m", 6);
  assert.equal(stripAnsi(cut), "green…");
  assert.ok(cut.includes("\x1b[0m"));
  assert.equal(visibleWidth(truncate("日本語テキスト", 5)), 5);
  assert.equal(visibleWidth(fit("\x1b[1mab\x1b[22m", 6)), 6);
  assert.equal(visibleWidth(fit("abcdefgh", 4)), 4);
  assert.equal(truncate("abc", 0), "");
});

test("wrap breaks on words and hard-splits long ones", () => {
  assert.deepEqual(wrap("the quick brown fox", 9), ["the quick", "brown fox"]);
  assert.deepEqual(wrap("abcdefghij", 4), ["abcd", "efgh", "ij"]);
  for (const line of wrap("a\tb " + "x".repeat(50), 7)) assert.ok(visibleWidth(line) <= 7);
});

test("lineDiff finds a minimal edit with line numbers", () => {
  const diff = lineDiff("a\nb\nc\nd", "a\nB\nc\nd\ne");
  assert.deepEqual(diff.map((d) => d.op + d.text), [" a", "-b", "+B", " c", " d", "+e"]);
  assert.equal(diff.find((d) => d.text === "B").b, 2);
  assert.equal(diff.find((d) => d.text === "b").a, 2);
  assert.deepEqual(lineDiff("x", "x").map((d) => d.op), [" "]);
  // applying the diff reproduces the new text
  const a = "1\n2\n3\n4\n5\n6", b = "0\n1\n3\n4\nX\n6\n7";
  assert.equal(lineDiff(a, b).filter((d) => d.op !== "-").map((d) => d.text).join("\n"), b);
  assert.equal(lineDiff(a, b).filter((d) => d.op !== "+").map((d) => d.text).join("\n"), a);
});

test("diffHunks keeps context and marks gaps", () => {
  const old = Array.from({ length: 30 }, (_, i) => `l${i}`).join("\n");
  const neu = old.replace("l15", "L15");
  const hunks = diffHunks(lineDiff(old, neu), 2);
  assert.equal(hunks.length, 6);
  assert.equal(hunks[0].text, "l13");
  assert.equal(diffHunks(lineDiff("a\nb", "a\nb")).length, 0);
});

test("windowList keeps the selection in view with minimal scrolling", () => {
  assert.deepEqual(windowList(100, 0, 10), { start: 0, end: 10 });
  assert.deepEqual(windowList(100, 99, 10), { start: 90, end: 100 });
  assert.deepEqual(windowList(100, 50, 10, 45), { start: 45, end: 55 });
  assert.deepEqual(windowList(100, 56, 10, 45), { start: 47, end: 57 });
  assert.deepEqual(windowList(100, 40, 10, 45), { start: 40, end: 50 });
  assert.deepEqual(windowList(5, 2, 10, 3), { start: 0, end: 5 });
  assert.deepEqual(windowList(0, 0, 10), { start: 0, end: 0 });
});

test("layout fills the width", () => {
  for (const cols of [80, 120, 160]) {
    const L = layout(cols, 30);
    assert.equal(L.listWidth + 1 + L.detailWidth, cols);
    assert.equal(L.header + L.body + 1, 30);
  }
});

test("parseKeys decodes arrows, paging and text", () => {
  assert.deepEqual(parseKeys("\x1b[A\x1b[Bjk\x1b[5~\x1b[6~\t\r\x7f\x1b"), ["up", "down", "j", "k", "pgup", "pgdn", "tab", "enter", "backspace", "esc"]);
  assert.deepEqual(parseKeys("\x03"), ["ctrl-c"]);
  assert.deepEqual(parseKeys("é★"), ["é", "★"]);
});

test("reduce: movement, toggles, inputs and effects", () => {
  const ctx = { count: 10, page: 5, running: false, hasState: true };
  let v = { ...initialView(), selected: 9 };
  v = reduce(v, "k", ctx).view;
  assert.equal(v.selected, 8);
  assert.equal(v.follow, false);
  v = reduce(v, "G", ctx).view;
  assert.equal(v.selected, 9);
  assert.equal(v.follow, true);
  v = reduce(v, "g", ctx).view;
  assert.equal(v.selected, 0);
  assert.equal(reduce(v, "d", ctx).view.diff, true);
  assert.equal(reduce(reduce(v, "d", ctx).view, "p", ctx).view.diff, false);
  assert.equal(reduce(v, "3", ctx).view.tab, 3);
  assert.deepEqual(reduce(v, "q", ctx).effect, { kind: "quit" });
  // r → iterations prompt → start effect
  v = reduce(v, "r", ctx).view;
  assert.equal(v.input.kind, "iterations");
  for (const key of ["backspace", "backspace", "2", "5", "x"]) v = reduce(v, key, ctx).view;
  const started = reduce(v, "enter", ctx);
  assert.deepEqual(started.effect, { kind: "start", iterations: 25 });
  assert.equal(started.view.input, undefined);
  // s needs a running run and confirmation
  assert.equal(reduce(initialView(), "s", ctx).view.input, undefined);
  const running = { ...ctx, running: true };
  v = reduce(initialView(), "s", running).view;
  assert.equal(reduce(v, "n", running).effect, undefined);
  assert.deepEqual(reduce(v, "y", running).effect, { kind: "stop" });
  // steering input
  v = reduce(initialView(), "/", ctx).view;
  for (const key of [..."try 2-opt"]) v = reduce(v, key, ctx).view;
  assert.deepEqual(reduce(v, "enter", ctx).effect, { kind: "steer", text: "try 2-opt" });
  assert.equal(reduce(v, "esc", ctx).view.input, undefined);
  assert.deepEqual(reduce(initialView(), "tab", ctx).effect, { kind: "nextRun", step: 1 });
});

test("syncView follows the newest attempt and clamps", () => {
  assert.equal(syncView(initialView(), 12, 5).selected, 11);
  assert.equal(syncView(initialView(), 12, 5).listOffset, 7);
  assert.equal(syncView({ ...initialView(), follow: false, selected: 30 }, 12, 5).selected, 11);
});

test("frames from a mock-agent run fit 80 and 160 columns in every view", async () => {
  const dir = mkdtempSync(join(tmpdir(), "evidra-tui-"));
  cpSync(join(root, "examples/binpack"), dir, { recursive: true });
  const config = JSON.parse(readFileSync(join(dir, "task.json"), "utf8"));
  config.agent = { kind: "command", command: `node ${join(root, "tests/fixtures-mutator.mjs")} ${join(mkdtempSync(join(tmpdir(), "evidra-ctr-")), "n")}` };
  config.references = { "best known": 4.1 };
  writeFileSync(join(dir, "task.json"), JSON.stringify(config));
  const ws = new Workspace(dir);
  const state = await runLoop(ws, { iterations: 6 });
  const model = loadModel(ws, listRuns(dir), 0);
  assert.equal(model.state.programs.length, 7);
  assert.ok(model.events.length >= 7, "events read from log.jsonl");

  for (const cols of [80, 160]) {
    for (const rows of [24, 40]) {
      for (const [tab, extra] of [[1, {}], [1, { diff: true }], [1, { prompt: true }], [1, { selected: 0, follow: false }], [2, {}], [3, {}], [4, {}], [5, {}],
        [1, { input: { kind: "steer", text: "x".repeat(300) } }]]) {
        const view = syncView({ ...initialView(), tab, ...extra }, state.programs.length, layout(cols, rows).body - 1);
        const lines = renderFrame(model, view, cols, rows);
        assert.equal(lines.length, rows);
        for (const line of lines) assert.equal(visibleWidth(line), cols, `tab ${tab} ${JSON.stringify(extra).slice(0, 40)} at ${cols}: ${stripAnsi(line)}`);
      }
    }
  }
  const text = renderFrame(model, { ...initialView(), selected: 1, follow: false }, 160, 30).map(stripAnsi).join("\n");
  assert.match(text, /champion/);
  assert.match(text, /reference best known 4\.1/);
  assert.match(text, /p0001/);
  assert.match(text, /── code/);
  assert.match(text, /def priority/);
  const diff = renderFrame(model, { ...initialView(), selected: 1, follow: false, diff: true }, 160, 30).map(stripAnsi).join("\n");
  assert.match(diff, /diff vs p0/);
  assert.match(diff, /[+-] /);
  const champ = state.programs.findIndex((p) => p.champion && p.mode !== "baseline");
  if (champ >= 0) assert.match(renderFrame(model, { ...initialView(), selected: champ, follow: false }, 80, 24).map(stripAnsi).join("\n"), /★/);
  // the snapshot dashboard still works and fits too
  for (const line of render(state, ws.task, 80).split("\n")) assert.ok(visibleWidth(line) <= 80, stripAnsi(line));
});

test("hypotheses view and fresh/hypothesis tags in attempts", async () => {
  const dir = mkdtempSync(join(tmpdir(), "evidra-tui-"));
  cpSync(join(root, "examples/binpack"), dir, { recursive: true });
  const config = JSON.parse(readFileSync(join(dir, "task.json"), "utf8"));
  config.agent = { kind: "command", command: `node ${join(root, "tests/fixtures-mutator.mjs")} ${join(mkdtempSync(join(tmpdir(), "evidra-ctr-")), "n")}` };
  writeFileSync(join(dir, "task.json"), JSON.stringify(config));
  const ws = new Workspace(dir);
  await runLoop(ws, { iterations: 2 });
  const model = loadModel(ws, listRuns(dir), 0);
  model.state.programs[1].fresh = true;
  model.state.programs[1].hypothesis = "h7";
  model.state.hypotheses = [
    { id: "h7", text: "Penalise fragmentation of the remaining capacity " + "x".repeat(200), rationale: "r", prediction: "p", family: "f", status: "promising", tests: ["p0001", "p0002"], createdAt: 1 },
    { id: "h8", text: "Second idea", rationale: "r", prediction: "p", family: "f", status: "refuted", tests: [], createdAt: 2 },
  ];
  for (const cols of [60, 80, 160]) {
    const hyp = renderFrame(model, { ...initialView(), tab: 4 }, cols, 24).map(stripAnsi);
    for (const line of hyp) assert.equal(visibleWidth(line), cols);
    const text = hyp.join("\n");
    assert.match(text, /Hypotheses/);
    assert.match(text, /h7 +promising +2 +Penalise/);
    assert.match(text, /h8 +refuted +0 +Second idea/);
    const att = renderFrame(model, { ...initialView(), selected: 1, follow: false }, cols, 24).map(stripAnsi).join("\n");
    for (const line of att.split("\n")) assert.equal(visibleWidth(line), cols);
    if (cols >= 160) { assert.match(att, /fresh h7/); assert.match(att, /hypothesis h7/); }
  }
  assert.equal(reduce(initialView(), "5", { count: 3, page: 5, running: false, hasState: true }).view.tab, 5);
  delete model.state.hypotheses;
  assert.match(renderFrame(model, { ...initialView(), tab: 4 }, 80, 24).map(stripAnsi).join("\n"), /no hypotheses yet/);
});
