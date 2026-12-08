import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { workspace } from "./helpers/launch-workspace.mjs";
import { ResearchStore } from "../dist/core/store.js";
import { captureFailureEvidence, classifyEvaluatorFailure, directorFailureView, failureReason, latestFailureEvidence, recentOutcomesAllInfra, tailLines } from "../dist/core/failure-evidence.js";
import { experimentLog, familySummaries, isExplorationTurn } from "../dist/core/ratchet.js";
import { promoteScoutScreens, scoutLedgerFromEvents, summarizeScoutLedger } from "../dist/core/scout.js";
import { linkWorktreePaths } from "../dist/core/experiment-inputs.js";

const lines = (count) => Array.from({ length: count }, (_, index) => `line ${index + 1}`).join("\n");

test("failure evidence keeps the command, exit code and the last 40 lines", () => {
  const evidence = captureFailureEvidence({ stage: "reduced_validation", command: ["python", "eval.py"], exitCode: 1, stdout: lines(100), stderr: "Traceback\nValueError: bad shape" });
  assert.deepEqual(evidence.command, ["python", "eval.py"]);
  assert.equal(evidence.exitCode, 1);
  assert.ok(evidence.outputTail.split("\n").length <= 40);
  assert.match(evidence.outputTail, /line 100/);
  assert.doesNotMatch(evidence.outputTail, /line 10\b/);
  assert.equal(tailLines(lines(5), 2), "line 4\nline 5");
  const reason = failureReason(evidence);
  assert.match(reason, /UNEVALUATED/);
  assert.match(reason, /python eval\.py/);
  assert.match(reason, /exit 1/);
});

test("infrastructure failures are separated from idea failures", () => {
  const kind = (exitCode, output) => classifyEvaluatorFailure({ exitCode, output }).kind;
  assert.equal(kind(127, ""), "infra");
  assert.equal(kind(1, "bash: .venv/bin/python: No such file or directory"), "infra");
  assert.equal(kind(1, "FileNotFoundError: [Errno 2] data/train.csv"), "infra");
  assert.equal(kind(137, ""), "infra");
  assert.equal(kind(124, ""), "infra");
  assert.equal(kind(1, "RuntimeError: CUDA out of memory"), "infra");
  assert.equal(kind(1, "Traceback\nValueError: shapes (3,) and (4,) not aligned"), "idea");
  assert.equal(kind(0, "done, no metric line"), "idea");
});

test("director view marks a failed attempt unevaluated and keeps the stderr", () => {
  const view = directorFailureView(captureFailureEvidence({ stage: "reduced_validation", command: ["x"], exitCode: 1, stderr: "boom: No such file or directory" }));
  assert.equal(view.unevaluated, true);
  assert.equal(view.failureKind, "infra");
  assert.match(view.notice, /UNEVALUATED, not refuted/);
  assert.match(view.outputTail, /boom/);
});

function fakeStore({ experiments, failures = [], runs = [] }) {
  const events = { "experiment.evaluator.failure": failures.map((payload) => ({ payload })) };
  return {
    eventsByType: (type) => events[type] ?? [],
    experiments: () => experiments.map((entry, index) => ({ id: entry.id, payload: entry.payload, createdAt: `2026-01-01T00:00:0${index}Z` })),
    runs: () => runs,
    hypotheses: () => experiments.map((entry) => ({ id: entry.payload.hypothesisId, payload: { title: entry.id, formulationFamily: entry.family ?? "fam" } })),
  };
}

test("the recent-attempts log carries evidence and infra attempts do not count toward families", () => {
  const evidence = captureFailureEvidence({ stage: "reduced_validation", command: ["py"], exitCode: 1, stderr: "python: No such file or directory" });
  const experiments = [1, 2, 3, 4].map((n) => ({ id: `e${n}`, family: "graph", payload: { hypothesisId: `h${n}`, status: "failed", infraFailure: "x" } }));
  const store = fakeStore({ experiments, failures: experiments.map((entry) => ({ experimentId: entry.id, kind: "infra", evidence })) });
  const log = experimentLog(store, "score").recent;
  assert.equal(log.length, 4);
  assert.ok(log.every((entry) => entry.infra && entry.unevaluated && /UNEVALUATED/.test(entry.failure.notice)));
  assert.match(log[0].failure.outputTail, /No such file/);
  assert.deepEqual(familySummaries(log, "maximize"), []);
  assert.equal(isExplorationTurn(log), false);
});

test("an idea that ran and failed still counts, and a retried success clears the evidence", () => {
  const evidence = captureFailureEvidence({ stage: "reduced_validation", command: ["py"], exitCode: 1, stderr: "ValueError" });
  const experiments = [
    { id: "a", payload: { hypothesisId: "ha", status: "failed" } },
    { id: "b", payload: { hypothesisId: "hb", status: "screened", infraFailure: "old" } },
  ];
  const store = fakeStore({ experiments, failures: [{ experimentId: "a", kind: "idea", evidence }, { experimentId: "b", kind: "infra", evidence }] });
  const [a, b] = experimentLog(store, "score").recent;
  assert.equal(a.infra, undefined);
  assert.equal(a.unevaluated, true);
  assert.equal(familySummaries([a], "maximize")[0].attempts, 1);
  assert.equal(b.infra, undefined);
  assert.equal(b.unevaluated, undefined);
});

test("infrastructure screens never cool a technique class down or count as tried", () => {
  const base = { stage: "screen", family: "f", title: "t", improvement: null };
  const ledger = [
    { ...base, experimentId: "1", techniqueClass: "graph", valid: false, infra: true },
    { ...base, experimentId: "2", techniqueClass: "graph", valid: false, infra: true },
    { ...base, experimentId: "3", techniqueClass: "tree", valid: true, improvement: -0.1 },
  ];
  const summaries = summarizeScoutLedger(ledger, { cooldown: 4 });
  assert.deepEqual(summaries.map((entry) => entry.techniqueClass), ["tree"]);
  const restored = scoutLedgerFromEvents([{ payload: { ...ledger[0] } }]);
  assert.equal(restored[0].infra, true);
});

test("scout promotion explains a failed screen with the captured evidence", () => {
  const result = promoteScoutScreens([{ experimentId: "x", valid: false, failureReason: "INFRASTRUCTURE failure: exit 127" }], { promoteTop: 1, minScreenDelta: 0 }, "maximize", 0);
  assert.match(result.decisions[0].reason, /INFRASTRUCTURE failure/);
  assert.equal(latestFailureEvidence([{ payload: { experimentId: "x", evidence: captureFailureEvidence({ stage: "s", command: ["c"], exitCode: 2 }) } }], "x").exitCode, 2);
});

test("only an all-infrastructure window suppresses the stagnation pause", () => {
  assert.equal(recentOutcomesAllInfra([]), false);
  assert.equal(recentOutcomesAllInfra([{ at: "1", infra: true }, { at: "2", infra: true }]), true);
  assert.equal(recentOutcomesAllInfra([{ at: "1", infra: false }, { at: "2", infra: true }, { at: "3", infra: true }, { at: "4", infra: true }]), true);
  assert.equal(recentOutcomesAllInfra([{ at: "1", infra: true }, { at: "2", infra: false }]), false);
});

test("worktreeLinks symlinks ignored paths from the main checkout into a worktree", (t) => {
  const root = mkdtempSync(join(tmpdir(), "evidra-links-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  git("init", "-q"); git("config", "user.email", "t@t"); git("config", "user.name", "t");
  writeFileSync(join(root, "a.py"), ""); writeFileSync(join(root, ".gitignore"), "data/\n.venv/\n");
  git("add", "-A"); git("commit", "-qm", "init");
  mkdirSync(join(root, "data")); writeFileSync(join(root, "data", "x.txt"), "1");
  const worktree = join(root, "wt");
  git("worktree", "add", "--detach", worktree, "HEAD");
  const result = linkWorktreePaths({ projectRoot: root, worktreeRoot: worktree, workspaceRoot: root, links: ["data", ".venv"] });
  assert.deepEqual(result.linked, ["data"]);
  assert.deepEqual(result.missing, [".venv"]);
  assert.ok(lstatSync(join(worktree, "data")).isSymbolicLink());
  assert.equal(readFileSync(join(worktree, "data", "x.txt"), "utf8"), "1");
  assert.equal(execFileSync("git", ["status", "--porcelain"], { cwd: worktree, encoding: "utf8" }).trim(), "");
  assert.deepEqual(linkWorktreePaths({ projectRoot: root, worktreeRoot: worktree, workspaceRoot: root, links: ["data"] }).skipped, ["data"]);
  assert.throws(() => linkWorktreePaths({ projectRoot: root, worktreeRoot: worktree, workspaceRoot: root, links: ["../outside"] }), /escapes/);
});

const EVALUATOR = `import json, sys
if "--reduced" in sys.argv:
    value = float(open("data/x.txt").read())
else:
    value = 1.0
print(json.dumps({"score": value}))
`;

function dataWorkspace(t) {
  const ws = workspace(t, {}, EVALUATOR);
  mkdirSync(join(ws.root, "data"));
  writeFileSync(join(ws.root, "data", "x.txt"), "2.5");
  writeFileSync(join(ws.root, ".gitignore"), "__pycache__/\ndata/\n");
  const configure = (execution) => {
    const config = JSON.parse(readFileSync(join(ws.root, "competition.json"), "utf8"));
    config.execution = { reducedValidationCommand: ["python3", "evaluate.py", "--reduced"], ...execution };
    for (const path of ["competition.json", join("competitions", "toy", "competition.json")]) writeFileSync(join(ws.root, path), JSON.stringify(config));
  };
  return { ...ws, configure };
}

test("pre-flight fails with the captured error until the ignored data is linked", (t) => {
  const { root, cli, configure } = dataWorkspace(t);
  configure({});
  const failed = cli("launch", "evaluator-preflight");
  assert.notEqual(failed.status, 0);
  assert.match(failed.stdout, /pre-flight failed/);
  assert.match(failed.stdout, /data\/x\.txt/);
  assert.match(failed.stdout, /worktreeLinks/);
  assert.match(failed.stdout, /python3 evaluate\.py --reduced/);
  const store = new ResearchStore(join(root, ".sota", "database.sqlite"));
  try {
    assert.equal(store.eventsByType("preflight.evaluator.failed").length, 1);
  } finally { store.close(); }
  configure({ worktreeLinks: ["data"] });
  const passed = cli("launch", "evaluator-preflight");
  assert.equal(passed.status, 0, passed.stdout + passed.stderr);
  assert.match(passed.stdout, /pre-flight passed/);
  assert.equal(existsSync(join(root, ".sota", "worktrees")) ? readFileSyncSafe(root) : "", "");
});

function readFileSyncSafe(root) {
  return execFileSync("git", ["worktree", "list"], { cwd: root, encoding: "utf8" }).split("\n").filter((line) => line.includes("preflight_")).join("\n");
}

test("a screen that cannot start is recorded as an infrastructure failure with its stderr, then runs once linked", (t) => {
  const { root, cli, propose, configure } = dataWorkspace(t);
  configure({});
  const id = propose("idea", "EV_SUBMISSION=base");
  const failed = cli("experiment", "run", id, "--reduced-only");
  assert.notEqual(failed.status, 0);
  assert.match(failed.stderr, /INFRASTRUCTURE failure/);
  const store = new ResearchStore(join(root, ".sota", "database.sqlite"));
  try {
    const event = store.eventsByType("experiment.evaluator.failure").at(-1).payload;
    assert.equal(event.experimentId, id);
    assert.equal(event.kind, "infra");
    assert.equal(event.evidence.exitCode, 1);
    assert.match(event.evidence.outputTail, /data\/x\.txt/);
    const payload = store.experiments().find((entry) => entry.id === id).payload;
    assert.equal(payload.status, "proposed");
    assert.ok(payload.infraFailure);
    assert.equal(experimentLog(store, "score").recent.find((entry) => entry.experimentId === id).infra, true);
  } finally { store.close(); }
  configure({ worktreeLinks: ["data"] });
  const retried = cli("experiment", "run", id, "--reduced-only");
  assert.equal(retried.status, 0, retried.stderr);
  const after = new ResearchStore(join(root, ".sota", "database.sqlite"));
  try {
    assert.equal(after.experiments().find((entry) => entry.id === id).payload.status, "screened");
    const entry = experimentLog(after, "score").recent.find((item) => item.experimentId === id);
    assert.equal(entry.infra, undefined);
    assert.equal(entry.unevaluated, undefined);
  } finally { after.close(); }
});

// ---- resource_exceeded: the exact shape of the ROGII failure (systemd-run wrapper, MemoryMax, oom-kill) ----

const SYSTEMD_OOM = [
  "Running as unit: run-p4242-i4243.service",
  "Finished with result: oom-kill",
  "Main processes terminated with: code=killed/status=9/KILL",
  "Service runtime: 14.012s",
  "CPU time consumed: 31.5s",
  "Memory peak: 6.0G",
].join("\n");

const OOM_EVALUATOR = `import json, sys
if "--reduced" in sys.argv:
    # What the systemd-run wrapper prints on ITS stdout when the cgroup kills the evaluator.
    print(${JSON.stringify(SYSTEMD_OOM)})
    sys.exit(1)
print(json.dumps({"score": 1.0}))
`;

test("systemd-run oom-kill output is resource_exceeded, naming the cap, and is neither infra nor an idea failure", () => {
  const evidence = captureFailureEvidence({ stage: "reduced_validation", command: ["bash", "evidra/run_eval.sh", "reduced"], exitCode: 1, stdout: SYSTEMD_OOM, stderr: "", memoryHint: "6G", failureClass: "memory_exhausted" });
  assert.equal(evidence.kind, "resource");
  assert.match(evidence.reason, /resource_exceeded/);
  assert.match(evidence.reason, /evaluator memory cap of 6G/);
  assert.match(evidence.reason, /reduce memory use or ask for a larger cap/);
  assert.match(evidence.outputTail, /Finished with result: oom-kill/);
  assert.match(evidence.outputTail, /Memory peak: 6\.0G/);
  const line = failureReason(evidence);
  assert.match(line, /UNEVALUATED, not refuted/);
  assert.match(line, /exit 1; command: bash evidra\/run_eval\.sh reduced/);
  const view = directorFailureView(evidence);
  assert.equal(view.failureKind, "resource");
  assert.match(view.notice, /memory cap/);
  assert.doesNotMatch(view.notice, /infrastructure failures are retried/);
  // Without a configured cap the cap is read from the wrapper's own output.
  assert.match(captureFailureEvidence({ stage: "s", command: ["x"], exitCode: 1, stdout: SYSTEMD_OOM }).reason, /memory cap of 6\.0G/);
});

test("a failed run with a memory peak at the cap is resource_exceeded even without an oom line; a passing run or a low peak is not", () => {
  const nearCap = classifyEvaluatorFailure({ exitCode: 1, output: "Traceback...\nMemory peak: 5.8G", memoryHint: "6G" });
  assert.equal(nearCap.kind, "resource");
  assert.notEqual(classifyEvaluatorFailure({ exitCode: 1, output: "boom\nMemory peak: 1.2G", memoryHint: "6G" }).kind, "resource");
  assert.notEqual(classifyEvaluatorFailure({ exitCode: 0, output: SYSTEMD_OOM, memoryHint: "6G" }).kind, "resource");
  assert.equal(classifyEvaluatorFailure({ exitCode: 1, output: "MemoryError", memoryHint: "6G" }).kind, "resource");
  assert.equal(classifyEvaluatorFailure({ exitCode: 1, output: "MemoryError" }).kind, "infra");
});

test("resource_exceeded attempts never count toward a family and are marked unevaluated for the director", () => {
  const evidence = captureFailureEvidence({ stage: "reduced_validation", command: ["bash", "evidra/run_eval.sh", "reduced"], exitCode: 1, stdout: SYSTEMD_OOM, memoryHint: "6G" });
  const store = fakeStore({
    experiments: [{ id: "e1", payload: { hypothesisId: "h1", status: "failed" }, createdAt: "2026-01-01T00:00:00Z" }],
    failures: [{ experimentId: "e1", evidence }],
  });
  const log = experimentLog(store, "score").recent;
  assert.equal(log[0].resource, true);
  assert.equal(log[0].infra, undefined);
  assert.equal(log[0].unevaluated, true);
  assert.equal(log[0].failure.failureKind, "resource");
  assert.deepEqual(familySummaries(log, "maximize"), []);
});

function oomWorkspace(t, execution = {}) {
  const ws = workspace(t, {}, OOM_EVALUATOR);
  const config = JSON.parse(readFileSync(join(ws.root, "competition.json"), "utf8"));
  config.execution = { reducedValidationCommand: ["python3", "evaluate.py", "--reduced"], memoryHint: "6G", evaluatorPreflight: false, ...execution };
  for (const path of ["competition.json", join("competitions", "toy", "competition.json")]) writeFileSync(join(ws.root, path), JSON.stringify(config));
  return ws;
}

test("the reduced screen the campaign runs records resource evidence, is not retried or parked, and the ledger reason carries the output", (t) => {
  const { root, cli, propose } = oomWorkspace(t);
  const id = propose("big idea", "EV_SUBMISSION=base");
  const failed = cli("experiment", "run", id, "--reduced-only");
  assert.notEqual(failed.status, 0);
  assert.match(failed.stderr, /RESOURCE LIMIT exceeded/);
  assert.match(failed.stderr, /evaluator memory cap of 6G/);
  const store = new ResearchStore(join(root, ".sota", "database.sqlite"));
  try {
    const events = store.eventsByType("experiment.evaluator.failure");
    assert.equal(events.length, 1);
    const event = events[0].payload;
    assert.equal(event.kind, "resource");
    assert.equal(event.evidence.exitCode, 1);
    assert.deepEqual(event.evidence.command, ["python3", "evaluate.py", "--reduced"]);
    assert.match(event.evidence.outputTail, /Finished with result: oom-kill/);
    assert.match(event.evidence.outputTail, /Memory peak: 6\.0G/);
    assert.equal(store.experiments().find((entry) => entry.id === id).payload.status, "failed");
    assert.equal(store.eventsByType("experiment.infra.retry").length, 0);
    assert.equal(store.eventsByType("experiment.launch.failure").length, 0);
    const entry = experimentLog(store, "score").recent.find((item) => item.experimentId === id);
    assert.equal(entry.resource, true);
    assert.equal(entry.infra, undefined);
    assert.equal(entry.failure.failureKind, "resource");
  } finally { store.close(); }
});

test("scout run: an oom-killed screen ends with resource_exceeded evidence in the scout ledger, the improvement ledger and no tried-class count", (t) => {
  const { root, cli } = oomWorkspace(t);
  const variants = join(root, "variants.json");
  writeFileSync(variants, JSON.stringify([{ title: "Embedding retrieval", family: "pretrained embedding retrieval", env: { EV_SUBMISSION: "base" } }]));
  const run = cli("scout", "run", variants, "--screen-only", "--width", "2", "--parallel", "1");
  const output = run.stdout + run.stderr;
  assert.match(output, /RESOURCE LIMIT exceeded/);
  assert.match(output, /evaluator memory cap of 6G/);
  assert.doesNotMatch(output, /screen failed or reported no metric/);
  const store = new ResearchStore(join(root, ".sota", "database.sqlite"));
  try {
    const failure = store.eventsByType("experiment.evaluator.failure");
    assert.ok(failure.length >= 1);
    assert.equal(failure.at(-1).payload.kind, "resource");
    const recorded = store.eventsByType("research.scout.recorded").find((event) => event.payload.stage === "screen").payload;
    assert.equal(recorded.valid, false);
    assert.equal(recorded.resource, true);
    assert.equal(recorded.unevaluated, true);
    assert.equal(recorded.infra, undefined);
    assert.match(recorded.reason, /resource_exceeded/);
    assert.match(recorded.reason, /Memory peak: 6\.0G/);
    assert.deepEqual(summarizeScoutLedger(scoutLedgerFromEvents(store.eventsByType("research.scout.recorded")), { cooldown: 1 }), []);
  } finally { store.close(); }
  const ledger = readFileSync(join(root, ".sota", "IMPROVEMENTS.md"), "utf8");
  assert.match(ledger, /resource_exceeded/);
  assert.match(ledger, /Memory peak/);
});

test("a failing smoke stage records evidence with the command and the output tail", (t) => {
  const { root, cli, propose } = oomWorkspace(t, { smokeCommand: ["python3", "-c", "import sys; sys.stderr.write('Traceback\\nModuleNotFoundError: No module named \"zarr\"\\n'); sys.exit(1)"] });
  const id = propose("smoke idea", "EV_SUBMISSION=base");
  const failed = cli("experiment", "run", id, "--reduced-only");
  assert.notEqual(failed.status, 0);
  const store = new ResearchStore(join(root, ".sota", "database.sqlite"));
  try {
    const events = store.eventsByType("experiment.evaluator.failure");
    assert.equal(events.length, 1);
    assert.equal(events[0].payload.stage, "smoke");
    assert.match(events[0].payload.evidence.outputTail, /No module named "zarr"/);
    assert.equal(events[0].payload.evidence.command[0], "python3");
  } finally { store.close(); }
});
