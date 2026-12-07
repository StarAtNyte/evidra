import assert from "node:assert/strict";
import { test } from "node:test";
import { pairedBootstrap, ucb1 } from "../dist/stats.js";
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

test("ucb1 tries every arm first", () => {
  assert.equal(ucb1({ a: { pulls: 3, wins: 3 } }, ["a", "b"]), "b");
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
