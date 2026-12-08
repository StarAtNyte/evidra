import assert from "node:assert/strict";
import { test } from "node:test";
import { pairedBootstrap } from "../dist/stats.js";
import { jaccard, shingles, sampleParent } from "../dist/search.js";

test("paired bootstrap separates a consistent gain from noise", () => {
  const ref = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`u${i}`, 5 + (i % 3)]));
  const gain = Object.fromEntries(Object.entries(ref).map(([k, v]) => [k, v - 0.3]));
  const noise = Object.fromEntries(Object.entries(ref).map(([k, v], i) => [k, v + (i % 2 ? 0.5 : -0.52)]));
  assert.ok(pairedBootstrap(gain, ref, false).lower > 0);
  assert.ok(pairedBootstrap(noise, ref, false).lower <= 0);
  assert.equal(pairedBootstrap({ a: 1 }, { a: 2 }, true), undefined);
});

test("novelty: renamed comments do not hide a duplicate", () => {
  const a = "def f(x):\n    # best fit\n    return -(x - 1)\n";
  const b = "def f(x):\n    # totally new idea!!\n    return -(x - 1)\n";
  assert.equal(jaccard(shingles(a), shingles(b)), 1);
});

test("parent sampling favors good, unexplored programs", () => {
  const mk = (id, score, children) => ({ id, score, children });
  const pool = [mk("bad", 9, 0), mk("good", 1, 0), mk("mined", 1.1, 50)];
  let seed = 1;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const counts = { bad: 0, good: 0, mined: 0 };
  for (let i = 0; i < 2000; i++) counts[sampleParent(pool, false, rand).id]++;
  assert.ok(counts.good > counts.mined && counts.good > counts.bad);
});


test("router learns the cheaper model when both succeed, and pays up when the cheap one fails", async () => {
  const { pickModel, recordOutcome } = await import("../dist/router.js");
  const agent = { kind: "command", models: ["cheap", "dear"] };
  const run = (cheapWins) => {
    const state = { programs: [], routes: {} };
    const counts = { cheap: 0, dear: 0 };
    for (let i = 1; i <= 300; i++) {
      const { model } = pickModel(state, agent, "refine", i);
      counts[model]++;
      const success = model === "cheap" ? cheapWins(i) : i % 2 === 0;
      recordOutcome(state, "refine", model, success, model === "cheap" ? 0.01 : 0.1);
    }
    return counts;
  };
  const good = run((i) => i % 2 === 0);
  assert.ok(good.cheap > good.dear * 2, JSON.stringify(good));
  const bad = run(() => false);
  assert.ok(bad.dear > bad.cheap, JSON.stringify(bad));
});

test("director waits until its agenda is mostly tested", async () => {
  const { directorDue } = await import("../dist/director.js");
  const programs = [{ mode: "baseline", iteration: 0, status: "ok" }, ...Array.from({ length: 10 }, (_, i) => ({ mode: "refine", iteration: i + 1, status: "ok" }))];
  const h = (status, tests) => ({ status, tests });
  const state = (hypotheses) => ({ strategy: "evolve", programs, lastDirected: 0, hypotheses });
  assert.equal(directorDue(state([]), 8), true);
  assert.equal(directorDue(state([h("open", []), h("open", []), h("refuted", ["p1"])]), 8), false);
  assert.equal(directorDue(state([h("open", []), h("refuted", ["p1"]), h("promising", ["p2"])]), 8), true);
});

test("micro-gain champions do not hide a stall", async () => {
  const { stalled } = await import("../dist/router.js");
  const programs = (gain) => [{ mode: "baseline" }, ...Array.from({ length: 8 }, (_, i) => ({ mode: "refine", champion: i === 7, gain }))];
  assert.equal(stalled({ programs: programs(1e-9) }, 8), true);
  assert.equal(stalled({ programs: programs(1e-3) }, 8), false);
});

test("a new fresh-basin lineage gets its reserved refines, then competes", async () => {
  const { youngFreshLineage } = await import("../dist/search.js");
  const root = { id: "p5", fresh: true, freshRoot: "p5", status: "ok", score: 1.56, mode: "explore" };
  const kid = { id: "p6", freshRoot: "p5", status: "ok", score: 1.55, mode: "refine" };
  const state = { programs: [{ id: "p0", status: "ok", score: 1.51, mode: "baseline" }, root, kid] };
  assert.equal(youngFreshLineage(state, 3, false)?.id, "p6"); // best member of the young lineage
  state.programs.push({ id: "p7", freshRoot: "p5", status: "ok", score: 1.54, mode: "refine" }, { id: "p8", freshRoot: "p5", status: "error", mode: "refine" });
  assert.equal(youngFreshLineage(state, 3, false), undefined); // its 3 refines are used up
});

test("a cold fresh-basin test that loses to its warm parent does not refute a hypothesis", async () => {
  const { recordTest } = await import("../dist/director.js");
  const state = { programs: [], hypotheses: [{ id: "h01", text: "t", rationale: "", prediction: "", family: "f", status: "open", tests: [], createdAt: 0 }] };
  const parent = { id: "p1", status: "ok", score: 1.51 };
  recordTest(state, "h01", { id: "p2", status: "ok", score: 1.6, champion: false, fresh: true }, parent, false);
  assert.equal(state.hypotheses[0].status, "open");
  recordTest(state, "h01", { id: "p3", status: "ok", score: 1.6, champion: false }, parent, false);
  assert.equal(state.hypotheses[0].status, "refuted");
});
