import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Workspace } from "../dist/store.js";
import { runLoop } from "../dist/loop.js";

test("carry: each generation starts from its parent's state", async () => {
  const dir = mkdtempSync(join(tmpdir(), "evidra-carry-"));
  // The program reads state.txt (default 0), writes n+1, and scores n+1.
  writeFileSync(join(dir, "prog.py"), "import os\nn = int(open('state.txt').read()) if os.path.exists('state.txt') else 0\nopen('state.txt', 'w').write(str(n + 1))\nprint('{\"score\": %d}' % (n + 1))\n");
  // The mock agent changes the program trivially (a comment), so each attempt is a new program.
  const agent = join(mkdtempSync(join(tmpdir(), "evidra-carry-agent-")), "agent.sh"); // outside the task dir, which agents cannot see
  writeFileSync(agent, "echo \"# $RANDOM$RANDOM\" >> prog.py\n");
  writeFileSync(join(dir, "task.json"), JSON.stringify({
    name: "counter", goal: "count", files: ["prog.py"], carry: ["state.txt"], evaluate: "python3 prog.py",
    direction: "maximize", strategy: "greedy", agent: { kind: "command", command: `sh ${agent}`, repair: false },
    search: { noveltyThreshold: 1.1 },
  }));
  const state = await runLoop(new Workspace(dir), { iterations: 3 });
  assert.deepEqual(state.programs.map((p) => p.score), [1, 2, 3, 4]);
  assert.equal(state.championId, "p0003");
});

test("reset keeps the literature and the log a detached run holds open", async () => {
  const { existsSync, mkdirSync } = await import("node:fs");
  const dir = mkdtempSync(join(tmpdir(), "evidra-reset-"));
  writeFileSync(join(dir, "p.py"), "print(1)\n");
  writeFileSync(join(dir, "task.json"), JSON.stringify({ name: "r", goal: "g", files: ["p.py"], evaluate: "true", direction: "maximize" }));
  const ws = new Workspace(dir);
  mkdirSync(join(ws.home, "literature"), { recursive: true });
  for (const f of ["run.log", "state.json", "literature/cards.json"]) writeFileSync(join(ws.home, f), "x");
  ws.reset();
  assert.ok(existsSync(join(ws.home, "run.log")) && existsSync(join(ws.home, "literature/cards.json")));
  assert.ok(!existsSync(join(ws.home, "state.json")));
});

test("fresh-basin explore attempts start without the carried state", async () => {
  const dir = mkdtempSync(join(tmpdir(), "evidra-fresh-"));
  writeFileSync(join(dir, "prog.py"), "import os\nn = int(open('state.txt').read()) if os.path.exists('state.txt') else 0\nopen('state.txt', 'w').write(str(n + 1))\nprint('{\"score\": %d}' % (n + 1))\n");
  const agent = join(mkdtempSync(join(tmpdir(), "evidra-fresh-agent-")), "agent.sh");
  writeFileSync(agent, "echo \"# $RANDOM$RANDOM\" >> prog.py\n");
  writeFileSync(join(dir, "task.json"), JSON.stringify({
    name: "counter", goal: "count", files: ["prog.py"], carry: ["state.txt"], evaluate: "python3 prog.py",
    direction: "maximize", strategy: "evolve", agent: { kind: "command", command: `sh ${agent}`, repair: false },
    search: { noveltyThreshold: 1.1, islands: 1, mix: { refine: 0, explore: 1, crossover: 0 }, freshExplore: 1, directorEvery: 0 },
  }));
  const ws = new Workspace(dir);
  const state = await runLoop(ws, { iterations: 3, concurrency: 1 });
  const attempts = state.programs.filter((p) => p.mode === "explore");
  assert.equal(attempts.length, 3);
  assert.ok(attempts.every((p) => p.fresh && p.score === 1), JSON.stringify(attempts.map((p) => [p.fresh, p.score])));
});
