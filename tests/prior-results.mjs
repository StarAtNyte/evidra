import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { citesDifferingMechanism, parseLlmPriorRecords, parsePriorMarkdown, priorBrief, priorRecordsFromEvents, resolvePriorSources, summarizePrior } from "../dist/core/prior-results.js";
import { planScoutRound, resolveScoutPolicy } from "../dist/core/scout.js";
import { ResearchStore } from "../dist/core/store.js";

const NOTES = `# Results
- Negative this session (ARCH sec 17): gradient boosted selector, oblique tree router, bucket calibration
- sub_ens.zip (curve ensemble; dev60 +0.0016): public **0.8434**, -0.0020 vs the palette candidate
- Palette specialist for 184 wells scored 0.8454 public, +0.0037 over 0.8417, transfers
- The stacking blend did not carry to the public set (+0.0061 dev)
- Public history: 0.8 -> 0.81 -> 0.82 -> 0.83
- Plan: try knn retrieval next week

| method | dev score | delta |
|---|---|---|
| random forest | 0.80 | -0.0100 |
| lightgbm | 0.82 | +0.0200 |
`;

test("heuristic parser extracts outcomes, metrics, transfer and provenance", () => {
  const records = parsePriorMarkdown(NOTES, { file: "notes.md" });
  const negatives = records.filter((r) => r.outcome === "negative");
  assert.ok(["tree_ensemble", "routing_gating", "calibration_scoring"].every((c) => negatives.some((r) => r.techniqueClass === c)), "list of dead ends under a Negative label");
  const ens = records.find((r) => r.idea.startsWith("sub_ens.zip"));
  assert.equal(ens.outcome, "negative", "public delta, not the dev gain, decides");
  assert.equal(ens.transferred, false);
  assert.equal(ens.delta, -0.002);
  assert.equal(ens.source.file, "notes.md");
  assert.equal(ens.source.startLine, 3);
  const pal = records.find((r) => r.idea.startsWith("Palette specialist"));
  assert.equal(pal.outcome, "positive");
  assert.equal(pal.transferred, true);
  assert.equal(pal.metricAfter, 0.8454);
  assert.equal(records.find((r) => r.idea.includes("stacking blend")).outcome, "negative");
  assert.ok(!records.some((r) => /Public history/.test(r.idea)), "score histories are not attempts");
  assert.ok(!records.some((r) => /knn retrieval/.test(r.idea)), "plans are not results");
  const rf = records.find((r) => r.idea === "random forest");
  assert.equal(rf.outcome, "negative");
  assert.equal(records.find((r) => r.idea === "lightgbm").outcome, "positive");
  assert.equal(records.find((r) => r.idea === "lightgbm").source.startLine, 12);
});

test("minimize direction flips table deltas", () => {
  const records = parsePriorMarkdown("| method | loss delta |\n|---|---|\n| ridge | -0.02 |\n", { file: "x.md", direction: "minimize" });
  assert.equal(records[0].outcome, "positive");
});

test("LLM output parsing is tolerant and validated", () => {
  const records = parseLlmPriorRecords("```json\n[{\"idea\":\"oblique trees\",\"method\":\"decision tree\",\"outcome\":\"negative\",\"delta\":-0.01,\"startLine\":4},{\"idea\":\"x\",\"outcome\":\"maybe\"}]\n```", "n.md");
  assert.equal(records.length, 1);
  assert.equal(records[0].techniqueClass, "tree_ensemble");
  assert.equal(records[0].parser, "llm");
  assert.deepEqual(parseLlmPriorRecords("no json", "n.md"), []);
});

test("sources resolve files and globs", () => {
  const dir = mkdtempSync(join(tmpdir(), "prior-"));
  writeFileSync(join(dir, "a.md"), "x");
  writeFileSync(join(dir, "b.md"), "x");
  writeFileSync(join(dir, "c.txt"), "x");
  assert.deepEqual(resolvePriorSources(["*.md", { path: "c.txt" }, "missing.md"], dir).map((s) => s.label), ["a.md", "b.md", "c.txt"]);
});

test("store keeps prior records apart from campaign events and supersedes re-imports", () => {
  const dir = mkdtempSync(join(tmpdir(), "prior-store-"));
  const store = new ResearchStore(join(dir, "db.sqlite"));
  const rec = (id, idea) => ({ id, idea, techniqueClass: "tree_ensemble", outcome: "negative", source: { file: "n.md", startLine: 1, endLine: 1 }, parser: "heuristic" });
  store.appendEvent("research.prior.import", { importId: "i1", file: "n.md" });
  store.appendEvent("research.prior.recorded", { ...rec("a", "old idea"), importId: "i1" });
  store.appendEvent("research.prior.import", { importId: "i2", file: "n.md" });
  store.appendEvent("research.prior.recorded", { ...rec("b", "new idea"), importId: "i2" });
  const records = priorRecordsFromEvents(store.eventsByType("research.prior.import"), store.eventsByType("research.prior.recorded"));
  assert.deepEqual(records.map((r) => r.id), ["b"]);
  assert.equal(store.eventsByType("research.scout.recorded").length, 0, "campaign scout ledger is untouched");
  store.close();
});

const neg = (n, cls = "tree_ensemble") => Array.from({ length: n }, (_, i) => ({ id: `${cls}${i}`, idea: `idea ${i}`, techniqueClass: cls, outcome: "negative", source: { file: "n.md", startLine: i + 1, endLine: i + 1 }, parser: "heuristic" }));

test("summaries: negatives cool a class down, transferred positives prioritise", () => {
  const records = [...neg(3), ...neg(2, "calibration_scoring"), { ...neg(1, "routing_gating")[0], outcome: "positive", transferred: true }, ...neg(4, "routing_gating")];
  const byClass = Object.fromEntries(summarizePrior(records).map((s) => [s.techniqueClass, s]));
  assert.equal(byClass.tree_ensemble.cooldown, true);
  assert.equal(byClass.calibration_scoring.cooldown, false);
  assert.equal(byClass.routing_gating.cooldown, false);
  const mixed = summarizePrior([...neg(4), { ...neg(1)[0], id: "p", outcome: "positive" }]).find((s) => s.techniqueClass === "tree_ensemble");
  assert.equal(mixed.cooldown, true, "an untransferred dev gain does not lift the cooldown");
  assert.equal(byClass.routing_gating.prioritised, true);
  const brief = priorBrief(records);
  assert.equal(brief.kind, "prior_results");
  assert.ok(brief.records.every((r) => /n\.md:\d+/.test(r.source)));
  assert.equal(priorBrief([]), null);
});

test("scout starts prior-cooled classes on cooldown unless a differing mechanism is cited; prioritised classes go first", () => {
  const policy = resolveScoutPolicy({ enabled: true, width: 3, cooldown: 2 });
  const prior = summarizePrior([...neg(3), { ...neg(1, "routing_gating")[0], outcome: "positive", transferred: true }]);
  const trees = { id: "t", title: "oblique trees", family: "decision tree selector" };
  const knn = { id: "k", title: "metric kNN", family: "nearest neighbours" };
  const router = { id: "r", title: "per-segment specialist", family: "routing specialist" };
  let plan = planScoutRound([trees, knn, router], [], policy, prior);
  assert.deepEqual(plan.selected.map((e) => e.id), ["r", "k"], "prioritised first, cooled class rejected");
  assert.match(plan.rejected.find((e) => e.id === "t").reason, /prior negative results/);
  const cited = { ...trees, mechanism: "differs from prior: splits on the learned embedding instead of raw features, which removes the failure seen before" };
  assert.ok(citesDifferingMechanism(cited));
  plan = planScoutRound([cited, knn], [], policy, prior);
  assert.ok(plan.selected.some((e) => e.id === "t"));
  assert.ok(!citesDifferingMechanism({ mechanism: "differs from prior" }));
  plan = planScoutRound([trees, knn], [], policy, []);
  assert.ok(plan.selected.some((e) => e.id === "t"), "no prior, no cooldown");
});
