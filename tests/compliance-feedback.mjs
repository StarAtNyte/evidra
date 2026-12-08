import test from "node:test";
import assert from "node:assert/strict";
import { captureFailureEvidence, classifyEvaluatorFailure, directorFailureView, failureReason } from "../dist/core/failure-evidence.js";
import { experimentLog, familySummaries } from "../dist/core/ratchet.js";
import { summarizeScoutLedger } from "../dist/core/scout.js";
import { ComplianceConfigSchema, complianceDeclarationGuidance, reviewCompliance } from "../dist/core/compliance.js";
import { hypothesesMissingCompliance, mergeDeclarations, parseDeclarationAnswers } from "../dist/agents/compliance-reask.js";
import { planReplication, replicationReason, DETERMINISTIC_NOTE } from "../dist/core/replication.js";
import { createExperimentManifest, createReplicationManifest } from "../dist/core/experiment-manifest.js";
import { pairedBootstrap } from "../dist/core/unit-scores.js";

const policy = ComplianceConfigSchema.parse({
  allowedData: ["given_columns", "visible_answers"],
  rules: [{ id: "no-hidden-labels", description: "Never use hidden labels", forbiddenData: ["hidden_labels"] }],
});
// The exact output of the live failure: the compliance gate refused the experiment.
const LIVE = "Experiment exp_1796719905206_19_04_rule-based-topology-repair not started: compliance rejected: compliance declaration missing: dataAccess: Required";

test("the live failing shape is a compliance rejection, not an evaluator failure", () => {
  const classified = classifyEvaluatorFailure({ exitCode: 1, output: LIVE });
  assert.equal(classified.kind, "compliance_rejected");
  const evidence = captureFailureEvidence({ stage: "run", command: ["node", "evidra", "experiment", "run", "x"], exitCode: 1, stdout: LIVE });
  assert.equal(evidence.kind, "compliance_rejected");
  assert.match(failureReason(evidence), /COMPLIANCE REJECTED/);
  assert.doesNotMatch(failureReason(evidence), /evaluator failed without a metric/);
  const view = directorFailureView(evidence);
  assert.match(view.notice, /compliance gate/);
  assert.match(view.notice, /dataAccess/);
  // a genuine evaluator failure is unchanged
  assert.equal(classifyEvaluatorFailure({ exitCode: 1, output: "Traceback\nValueError" }).kind, "idea");
});

test("a compliance rejection is not an attempt, not a cooldown and not infra", () => {
  const evidence = captureFailureEvidence({ stage: "run", command: ["x"], exitCode: 1, stdout: LIVE });
  const experiments = [{ id: "e1", payload: { hypothesisId: "h1", status: "rejected" } }];
  const store = {
    eventsByType: (type) => (type === "experiment.evaluator.failure" ? [{ payload: { experimentId: "e1", evidence } }] : []),
    experiments: () => experiments.map((entry) => ({ ...entry, createdAt: "2026-01-01T00:00:00Z" })),
    runs: () => [],
    hypotheses: () => [{ id: "h1", payload: { title: "rule-based", formulationFamily: "symbolic_rules" } }],
  };
  const [entry] = experimentLog(store, "score").recent;
  assert.equal(entry.complianceRejected, true);
  assert.equal(entry.infra, undefined);
  assert.equal(entry.unevaluated, true);
  assert.equal(entry.failure.failureKind, "compliance_rejected");
  assert.deepEqual(familySummaries([{ ...entry, status: "failed" }], "maximize"), []);
  const ledger = [{ stage: "screen", family: "f", title: "t", improvement: null, experimentId: "1", techniqueClass: "rules", valid: false, complianceRejected: true }, { stage: "screen", family: "f", title: "t", improvement: null, experimentId: "2", techniqueClass: "rules", valid: false, complianceRejected: true }];
  assert.deepEqual(summarizeScoutLedger(ledger, { cooldown: 1 }), []);
});

test("the director is told which fields are missing, the allowed values and an example", () => {
  const review = reviewCompliance({ id: "c", title: "rule-based topology repair", origin: "invention" }, policy);
  assert.equal(review.status, "rejected");
  assert.deepEqual(review.missingFields, ["dataAccess"]);
  const guidance = complianceDeclarationGuidance(policy, review.missingFields);
  assert.match(guidance.message, /dataAccess/);
  assert.match(guidance.message, /given_columns, visible_answers/);
  assert.match(guidance.message, /clear\|brushes\|violates/);
  assert.match(guidance.message, /no-hidden-labels/);
  assert.match(guidance.message, /"selfCritique"/);
});

test("missing declarations are detected, merged from the re-ask and then pass the gate", () => {
  const hypotheses = [{ title: "A", theoryCard: { origin: "invention" } }, { title: "B", theoryCard: JSON.stringify({ dataAccess: ["given_columns"], selfCritique: [{ rule: "no-hidden-labels", verdict: "clear", argument: "uses given columns only" }] }) }, { title: "C" }];
  const missing = hypothesesMissingCompliance(policy, hypotheses);
  assert.deepEqual(missing.map((item) => item.title), ["A", "C"]);
  assert.deepEqual(hypothesesMissingCompliance(undefined, hypotheses), []);
  const answers = parseDeclarationAnswers("```json\n" + JSON.stringify({ declarations: [
    { title: "A", dataAccess: ["given_columns"], ruleRisks: [], selfCritique: [{ rule: "no-hidden-labels", verdict: "clear", argument: "Only uses the given columns." }], scope: { datasets: ["train"] } },
    { title: "C", dataAccess: [] },
  ] }) + "\n```");
  assert.deepEqual([...answers.keys()], ["A"]);
  const merged = mergeDeclarations(hypotheses, answers);
  assert.equal(merged[0].theoryCard.origin, "invention");
  assert.equal(reviewCompliance({ ...merged[0].theoryCard, title: "A" }, policy).status !== "rejected", true);
  assert.deepEqual(hypothesesMissingCompliance(policy, merged).map((item) => item.title), ["C"]);
});

const competition = (extra = {}) => ({ id: "c", name: "C", taskType: "general", datasetRevision: "d", metric: { name: "score", direction: "maximize" }, evaluator: { command: ["true"], estimatorPath: "e.py", ...extra }, researchSources: [], evaluatorTimeoutMinutes: 1 });

test("a replication reruns with a different seed when the experiment declares a seed env", () => {
  const config = competition();
  const parent = createExperimentManifest({ id: "p", hypothesisId: "h", gitCommit: "abc", datasetVersion: "d", environment: { MODEL_SEED: "7" } }, config);
  const plan = planReplication(config, { environment: parent.resources.environment }, 1000);
  assert.equal(plan.mode, "seed_rerun");
  assert.equal(plan.independent, true);
  assert.equal(plan.seedEnv, "MODEL_SEED");
  assert.notEqual(plan.seedValue, "7");
  const child = createReplicationManifest(parent, config, plan);
  assert.equal(child.resources.environment.MODEL_SEED, plan.seedValue);
  assert.notEqual(plan.bootstrapSeed, 20260917);
  const declared = planReplication(competition({ seedEnv: "EVAL_SEED" }), { environment: {} }, 5);
  assert.equal(declared.seedEnv, "EVAL_SEED");
});

test("without a seed a replication uses the disjoint holdout, else it is recorded as adding no evidence", () => {
  const holdout = planReplication(competition({ holdoutCommand: ["py", "holdout.py"] }), { environment: {} }, 1);
  assert.equal(holdout.mode, "disjoint_holdout");
  assert.equal(holdout.useHoldout, true);
  assert.equal(holdout.independent, true);
  const none = planReplication(competition(), { environment: {} }, 1);
  assert.equal(none.mode, "deterministic");
  assert.equal(none.independent, false);
  assert.equal(none.note, DETERMINISTIC_NOTE);
  assert.match(replicationReason(none, "90% CI straddles 0"), /NOT independent.*replication adds no evidence/);
  assert.equal(replicationReason(undefined, "plain"), "plain");
  const parent = createExperimentManifest({ id: "p", hypothesisId: "h", gitCommit: "abc", datasetVersion: "d" }, competition());
  assert.equal(createReplicationManifest(parent, competition()).resources.environment?.MODEL_SEED, undefined);
});

test("a different paired-bootstrap seed draws a different interval from identical unit scores", () => {
  const reference = Array.from({ length: 200 }, (_, index) => ({ unit: `u${index}`, score: 0.8, segments: {} }));
  const candidate = reference.map((unit, index) => ({ ...unit, score: 0.8 + ((index * 37) % 11 - 5) * 0.002 }));
  const original = pairedBootstrap(reference, candidate, { direction: "maximize" });
  const again = pairedBootstrap(reference, candidate, { direction: "maximize" });
  const other = pairedBootstrap(reference, candidate, { direction: "maximize", seed: 12345 });
  assert.equal(original.lower, again.lower);
  assert.notEqual(original.lower, other.lower);
});
