import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { workspace } from "./helpers/launch-workspace.mjs";
import { ResearchStore } from "../dist/core/store.js";
import { advanceTraining, cancelTraining, gpuLockOwner, listTraining, readTraining, submitTraining, trainingBriefs, trainingDir, trainingFailureEvidence } from "../dist/core/training.js";
import { directorFailureView, failureReason } from "../dist/core/failure-evidence.js";

process.env.EVIDRA_TRAIN_NO_SYSTEMD = "1";
const TRAINER = join(process.cwd(), "tests", "fixtures", "fake-train.mjs");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function sandbox(t) {
  const root = mkdtempSync(join(tmpdir(), "evidra-train-"));
  t.after(() => { for (const state of listTraining(root)) { try { cancelTraining(root, state.experimentId); } catch { /* done */ } } rmSync(root, { recursive: true, force: true }); });
  return root;
}
function spec(root, id, args = [], extra = {}) {
  return { experimentId: id, command: [process.execPath, TRAINER, ...args], cwd: root, env: { PATH: process.env.PATH ?? "" }, timeoutMinutes: 5, gpu: true, checkpointDir: join(root, "ckpt", id), outputFile: "final.pt", maxResumes: 3, ...extra };
}
async function pidOf(root, id) {
  const path = join(trainingDir(root, id), "pid");
  const deadline = Date.now() + 10_000;
  while (!existsSync(path) && Date.now() < deadline) await sleep(50);
  return Number(readFileSync(path, "utf8"));
}
async function until(root, predicate, what, ms = 20_000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    advanceTraining(root);
    if (predicate()) return;
    await sleep(150);
  }
  assert.fail(`timed out waiting for ${what}: ${JSON.stringify(listTraining(root).map((s) => [s.experimentId, s.status]))}`);
}

test("a training job runs detached, checkpoints, and completes with its output path", async (t) => {
  const root = sandbox(t);
  submitTraining(root, spec(root, "exp_a", ["3", "200"]));
  assert.equal(readTraining(root, "exp_a").status, "queued");
  advanceTraining(root);
  assert.equal(readTraining(root, "exp_a").status, "running");
  assert.equal(gpuLockOwner(root), "exp_a");
  await until(root, () => readTraining(root, "exp_a").status === "completed", "completion");
  const done = readTraining(root, "exp_a");
  assert.equal(done.outputPath, join(root, "ckpt", "exp_a", "final.pt"));
  assert.equal(readFileSync(done.outputPath, "utf8"), "weights-after-3");
  assert.equal(done.resumes, 0);
  assert.equal(gpuLockOwner(root), undefined);
  assert.match(readFileSync(join(trainingDir(root, "exp_a"), "train.log"), "utf8"), /step 3/);
  // idempotent: re-submitting returns the finished job
  assert.equal(submitTraining(root, spec(root, "exp_a", ["9", "1"])).status, "completed");
});

test("killing the job (reboot, kill -9) resumes the same command from its checkpoint", async (t) => {
  const root = sandbox(t);
  submitTraining(root, spec(root, "exp_k", ["8", "250"]));
  advanceTraining(root);
  const stepFile = join(root, "ckpt", "exp_k", "step.txt");
  const dir = trainingDir(root, "exp_k");
  const deadline = Date.now() + 15_000;
  while (!(existsSync(stepFile) && Number(readFileSync(stepFile, "utf8")) >= 3) && Date.now() < deadline) await sleep(100);
  const reached = Number(readFileSync(stepFile, "utf8"));
  assert.ok(reached >= 3 && reached < 8, `reached step ${reached}`);
  const pid = await pidOf(root, "exp_k");
  process.kill(-pid, "SIGKILL"); // the whole process group, as a reboot would
  await sleep(300);
  assert.equal(existsSync(join(dir, "exit.code")), false);
  // A fresh controller process only needs the files: advance sees the dead job and resumes it.
  const resumed = advanceTraining(root).find((s) => s.experimentId === "exp_k");
  assert.equal(resumed.status, "running");
  assert.equal(resumed.resumes, 1);
  assert.equal(resumed.attempts, 2);
  await until(root, () => readTraining(root, "exp_k").status === "completed", "resumed completion");
  const starts = readFileSync(join(root, "ckpt", "exp_k", "starts.log"), "utf8").trim().split("\n");
  assert.equal(starts.length, 2);
  assert.equal(starts[0], "0 0");
  assert.match(starts[1], /^1 [3-8]$/); // resumed from the checkpoint, not from zero
  assert.equal(readFileSync(join(root, "ckpt", "exp_k", "final.pt"), "utf8"), "weights-after-8");
});

test("a job that keeps vanishing is failed after maxResumes, as lost", async (t) => {
  const root = sandbox(t);
  submitTraining(root, spec(root, "exp_l", ["50", "300"], { maxResumes: 1 }));
  for (let round = 0; round < 3; round += 1) {
    advanceTraining(root);
    const state = readTraining(root, "exp_l");
    if (state.status === "failed") break;
    process.kill(-(await pidOf(root, "exp_l")), "SIGKILL");
    await sleep(200);
  }
  advanceTraining(root);
  const state = readTraining(root, "exp_l");
  assert.equal(state.status, "failed");
  assert.equal(state.failure.cls, "lost");
  assert.equal(gpuLockOwner(root), undefined);
});

test("two GPU jobs never overlap; a CPU job runs alongside", async (t) => {
  const root = sandbox(t);
  submitTraining(root, spec(root, "g1", ["4", "250"], { }), new Date(Date.now() - 3000));
  submitTraining(root, spec(root, "g2", ["2", "100"]), new Date(Date.now() - 2000));
  submitTraining(root, spec(root, "c1", ["2", "100"], { gpu: false }));
  advanceTraining(root);
  assert.equal(readTraining(root, "g1").status, "running");
  assert.equal(readTraining(root, "g2").status, "queued", "second GPU job waits for the lock");
  assert.equal(readTraining(root, "c1").status, "running", "a CPU job does not need the GPU lock");
  const brief = trainingBriefs(root).find((b) => b.experimentId === "g2");
  assert.equal(brief.waitingForGpu, true);
  let overlap = false;
  await until(root, () => {
    const running = listTraining(root).filter((s) => s.gpu && s.status === "running").length;
    if (running > 1) overlap = true;
    return listTraining(root).every((s) => s.status === "completed");
  }, "all jobs");
  assert.equal(overlap, false);
  const g1 = readTraining(root, "g1"), g2 = readTraining(root, "g2");
  assert.ok(Date.parse(g2.startedAt) >= Date.parse(g1.finishedAt), "g2 started only after g1 released the GPU");
});

test("a stale GPU lock (owner gone) is taken over", async (t) => {
  const root = sandbox(t);
  submitTraining(root, spec(root, "dead", ["2", "100"]));
  advanceTraining(root);
  process.kill(-(await pidOf(root, "dead")), "SIGKILL");
  await sleep(200);
  const state = readTraining(root, "dead");
  writeFileSync(join(trainingDir(root, "dead"), "state.json"), JSON.stringify({ ...state, maxResumes: 0 }));
  submitTraining(root, spec(root, "next", ["1", "50"]));
  advanceTraining(root); // dead is failed (lost), releases the lock, next starts
  assert.equal(readTraining(root, "dead").status, "failed");
  await until(root, () => readTraining(root, "next").status === "completed", "next job");
});

test("failures are captured with exit code and the last 40 lines, classified apart from idea failures", async (t) => {
  const root = sandbox(t);
  submitTraining(root, spec(root, "bad", ["2", "50", "fail"]));
  await until(root, () => readTraining(root, "bad").status === "failed", "failure");
  const bad = readTraining(root, "bad");
  assert.equal(bad.failure.cls, "training");
  assert.equal(bad.exitCode, 3);
  const evidence = trainingFailureEvidence(bad);
  assert.equal(evidence.kind, "training");
  assert.equal(evidence.stage, "train");
  assert.match(evidence.outputTail, /ValueError: bad shape/);
  assert.ok(evidence.outputTail.split("\n").length <= 40);
  assert.match(failureReason(evidence), /TRAINING failure/);
  assert.match(directorFailureView(evidence).notice, /not refuted/);

  submitTraining(root, spec(root, "oom", ["2", "50", "oom"]));
  await until(root, () => readTraining(root, "oom").status === "failed", "oom");
  assert.equal(trainingFailureEvidence(readTraining(root, "oom")).kind, "resource");
  assert.match(readTraining(root, "oom").failure.reason, /GPU memory/);

  submitTraining(root, spec(root, "noout", ["1", "50", "nooutput"]));
  await until(root, () => readTraining(root, "noout").status === "failed", "no output");
  assert.match(readTraining(root, "noout").failure.reason, /did not write final\.pt/);
});

test("a job past trainTimeoutMinutes is stopped and failed as timeout", async (t) => {
  const root = sandbox(t);
  submitTraining(root, spec(root, "slow", ["2", "50", "hang"], { timeoutMinutes: 0.03 }));
  await until(root, () => readTraining(root, "slow").status === "failed", "timeout", 30_000);
  assert.equal(readTraining(root, "slow").failure.cls, "timeout");
});

test("the director sees elapsed time and ETA from the job's progress", async (t) => {
  const root = sandbox(t);
  submitTraining(root, spec(root, "eta", ["10", "300"], { timeoutMinutes: 120 }));
  advanceTraining(root);
  const deadline = Date.now() + 10_000;
  while (!existsSync(join(trainingDir(root, "eta"), "progress.json")) && Date.now() < deadline) await sleep(100);
  const brief = trainingBriefs(root).find((b) => b.experimentId === "eta");
  assert.equal(brief.status, "running");
  assert.equal(brief.budgetMinutes, 120);
  assert.match(brief.progress, /\d+\/10/);
  assert.ok(brief.etaMinutes <= 1, "ETA comes from progress, not from the 120 minute budget");
});

// ---- end to end through the real CLI ----

const EVALUATOR = `import json, os
w = os.environ.get("EV_WEIGHTS")
print(json.dumps({"score": float(open(w).read().split("-")[-1]) if w else 0.0}))
`;

test("an experiment that needs training is deferred, then evaluated with the trained output after the job finishes", async (t) => {
  const ws = workspace(t, {}, EVALUATOR);
  const { root, cli } = ws;
  const config = JSON.parse(readFileSync(join(root, "competition.json"), "utf8"));
  config.execution = { reducedValidationCommand: ["python3", "evaluate.py"], trainCommand: [process.execPath, TRAINER, "3", "250"], trainTimeoutMinutes: 5, trainResources: { gpu: true }, trainOutputFile: "final.pt", trainOutputEnv: "EV_WEIGHTS", trainCheckpointDir: "ckpts" };
  for (const path of ["competition.json", join("competitions", "toy", "competition.json")]) writeFileSync(join(root, path), JSON.stringify(config));
  const hypothesis = cli("hypothesis", "--title", "trained", "--family", "trained", "--needs-training").stdout.match(/hyp_\S+/)[0];
  const proposed = cli("experiment", "propose", hypothesis);
  const id = proposed.stdout.match(/exp_\S+/)?.[0];
  assert.ok(id, proposed.stdout + proposed.stderr);
  t.after(() => cancelTraining(root, id));
  const first = cli("experiment", "run", id);
  assert.equal(first.status, 76, first.stdout + first.stderr);
  assert.match(first.stdout, /is training/);
  const store = () => new ResearchStore(join(root, ".sota", "database.sqlite"));
  let s = store();
  assert.equal(s.experiments().find((e) => e.id === id).payload.status, "training");
  assert.equal(s.eventsByType("experiment.training.submitted").length, 1);
  s.close();
  // Re-invoking while it trains is harmless and does not resubmit.
  assert.equal(cli("experiment", "run", id).status, 76);
  s = store(); assert.equal(s.eventsByType("experiment.training.submitted").length, 1); s.close();
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    cli("training", "advance");
    if (cli("training", "list", "--json").stdout.includes('"status": "completed"')) break;
    await sleep(200);
  }
  const second = cli("experiment", "run", id);
  assert.equal(second.status, 0, second.stdout + second.stderr);
  s = store();
  try {
    assert.equal(s.experiments().find((e) => e.id === id).payload.status, "completed");
    assert.equal(s.eventsByType("experiment.training.completed").length, 1);
    const reduced = s.eventsByType("experiment.stage.reduced_validation.completed").at(-1).payload;
    assert.equal(reduced.metric, 3, "the evaluator read EV_WEIGHTS from the trained checkpoint (weights-after-3)");
  } finally { s.close(); }
});
