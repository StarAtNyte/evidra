import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assessBudget, detectStagnation, initSoftBudget, partitionJobs, resolveBudgetSettings, syncSoftBudget, formatBudgetLine } from "../dist/core/budget-policy.js";
import { ResearchStore } from "../dist/core/store.js";
import { appendImprovement } from "../dist/core/improvement-ledger.js";
import { collectHandoff, handoffStatusLine, readHandoff, renderFinalReport, writeHandoff } from "../dist/core/handoff.js";
import { resumeFromHandoff } from "../dist/core/handoff-resume.js";
import { championEnvironment, runNotify } from "../dist/core/hooks.js";
import { advanceTraining, cancelTraining, listTraining, readTraining, resumeSuspendedTraining, submitTraining, suspendTraining } from "../dist/core/training.js";
import { gracefulShutdown, resumeAllSuspendedTraining, suspendJobsThatDoNotFit } from "../dist/core/shutdown.js";
import { campaignElapsedMinutes } from "../dist/core/campaign.js";

process.env.EVIDRA_TRAIN_NO_SYSTEMD = "1";
const TRAINER = join(process.cwd(), "tests", "fixtures", "fake-train.mjs");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---- fake clock -----------------------------------------------------------
const T0 = Date.parse("2026-12-08T00:00:00Z");
class Clock { constructor() { this.t = T0; } minutes() { return (this.t - T0) / 60_000; } advance(min) { this.t += min * 60_000; } }
const settings = resolveBudgetSettings(undefined); // soft, 0.85, ceiling 1.5, stagnation 8, window 3
const state100 = () => initSoftBudget({ budgetMinutes: 100, agentTokenBudget: 1000 }, settings);
const snap = (cycle, kept, resolved) => ({ cycle, at: "x", keptTotal: kept, resolvedTotal: resolved });
const assess = (clock, over = {}) => assessBudget({ settings, state: over.state ?? state100(), elapsedMinutes: clock.minutes(), tokensUsed: over.tokens ?? 0, history: over.history ?? [], jobs: over.jobs ?? [], topPriorScore: over.prior, windDownActive: over.windDown ?? false });

test("soft budget defaults: target, wind-down at 85%, ceiling at 150% for time and tokens", () => {
  const state = state100();
  assert.equal(state.targetMinutes, 100); assert.equal(state.ceilingMinutes, 150); assert.equal(state.windDownFraction, 0.85);
  assert.equal(state.targetTokens, 1000); assert.equal(state.ceilingTokens, 1500);
  const hard = initSoftBudget({ budgetMinutes: 100 }, resolveBudgetSettings({ mode: "hard" }));
  assert.equal(hard.ceilingMinutes, 100);
});

test("wind-down starts at the target fraction when nothing justifies going on (fake clock)", () => {
  const clock = new Clock();
  clock.advance(50);
  assert.equal(assess(clock).action, "continue");
  clock.advance(34);
  assert.equal(assess(clock).action, "continue", "84 min is below 85%");
  clock.advance(1.5); // 85.5
  const result = assess(clock);
  assert.equal(result.action, "wind-down");
  assert.match(result.reasons[0], /85%/);
  assert.deepEqual(result.extendReasons, []);
});

test("wind-down slides later while progress continues, then lands, and the ceiling is the only hard stop", () => {
  const clock = new Clock();
  let state = state100();
  const history = [snap(1, 0, 1), snap(2, 0, 2), snap(3, 1, 4), snap(4, 1, 5)]; // a kept improvement inside the last 3 cycles
  clock.advance(86);
  let result = assess(clock, { state, history });
  assert.equal(result.action, "continue");
  assert.ok(result.slideToFraction > 0.85 && result.slideToFraction <= 1.5);
  assert.match(result.reasons[0], /slid/); assert.match(result.extendReasons[0], /kept improvement/);
  state = { ...state, windDownFraction: result.slideToFraction };
  clock.advance(10); // 96, past the slid start of 0.96
  result = assess(clock, { state, history });
  assert.equal(result.action, "continue", "still progressing: slides again");
  state = { ...state, windDownFraction: result.slideToFraction };
  // progress stops being recent: the next boundary after the slid start winds down
  clock.advance(15);
  result = assess(clock, { state, history: [...history, snap(5, 1, 6), snap(6, 1, 7), snap(7, 1, 8), snap(8, 1, 9)] });
  assert.equal(result.action, "wind-down");
  // the ceiling stops everything regardless of progress
  const late = new Clock(); late.advance(150);
  const stop = assess(late, { state, history, jobs: [{ etaMinutes: 5 }], prior: 0.99 });
  assert.equal(stop.action, "stop-at-ceiling");
});

test("token ceiling is a hard stop too, and tokens drive the wind-down independently of time", () => {
  const clock = new Clock(); clock.advance(10);
  assert.equal(assess(clock, { tokens: 900 }).action, "wind-down", "90% of the token target");
  assert.equal(assess(clock, { tokens: 1500 }).action, "stop-at-ceiling");
});

test("extension reasons: fitting in-flight job, high-prior idea; none without a signal; hard mode never slides", () => {
  const clock = new Clock(); clock.advance(90);
  const withJob = assess(clock, { jobs: [{ experimentId: "j", etaMinutes: 20 }] });
  assert.equal(withJob.action, "continue"); assert.match(withJob.extendReasons[0], /in flight/);
  const noFit = assess(clock, { jobs: [{ experimentId: "j", etaMinutes: 200 }] });
  assert.equal(noFit.action, "wind-down", "an ETA past the ceiling does not extend");
  assert.equal(assess(clock, { jobs: [{ experimentId: "j", etaMinutes: null }] }).action, "wind-down");
  assert.equal(assess(clock, { prior: 0.8 }).action, "continue");
  assert.equal(assess(clock, { prior: 0.2 }).action, "wind-down");
  const hard = assessBudget({ settings: resolveBudgetSettings({ mode: "hard" }), state: initSoftBudget({ budgetMinutes: 100 }, resolveBudgetSettings({ mode: "hard" })), elapsedMinutes: 90, tokensUsed: 0, history: [snap(1, 0, 0), snap(2, 1, 1)], jobs: [{ etaMinutes: 5 }], topPriorScore: 0.9, windDownActive: false });
  assert.equal(hard.action, "wind-down");
});

test("jobs whose ETA fits finish; the others are partitioned for suspension", () => {
  const { keep, suspend } = partitionJobs([{ experimentId: "a", etaMinutes: 10 }, { experimentId: "b", etaMinutes: 90 }, { experimentId: "c", etaMinutes: null }], 100, 150);
  assert.deepEqual(keep.map((job) => job.experimentId), ["a"]);
  assert.deepEqual(suspend.map((job) => job.experimentId), ["b", "c"]);
});

test("stagnation ends early with a diagnosis even though budget remains; a credible job or fresh evidence prevents it", () => {
  const flat = Array.from({ length: 9 }, (_, i) => snap(i, 2, 5));
  assert.equal(detectStagnation(flat, 8).stagnant, true);
  const clock = new Clock(); clock.advance(30);
  const result = assess(clock, { history: flat });
  assert.equal(result.action, "early-finish");
  assert.match(result.stagnation.diagnosis, /No kept result and no resolved evidence in the last 8 cycles/);
  assert.equal(assess(clock, { history: [...flat.slice(0, 8), snap(8, 2, 6)] }).action, "continue", "resolved evidence resets the window");
  assert.equal(assess(clock, { history: flat, jobs: [{ etaMinutes: 20 }] }).action, "continue", "a training job that can still finish is pending evidence");
  assert.equal(assess(clock, { history: flat.slice(0, 8) }).action, "continue", "fewer than N+1 snapshots is not stagnation");
});

test("operator budget add moves the ceiling and the target; the status line shows target, used, projected end and why it may extend", () => {
  const synced = syncSoftBudget(state100(), 225, settings);
  assert.equal(synced.ceilingMinutes, 225); assert.equal(synced.targetMinutes, 150);
  const clock = new Clock(); clock.advance(90);
  const assessment = assess(clock, { jobs: [{ etaMinutes: 20 }] });
  const line = formatBudgetLine({ state: state100(), elapsedMinutes: 90, tokensUsed: 100, assessment });
  assert.match(line, /target 100 min/); assert.match(line, /used 90 min/); assert.match(line, /ceiling 150 min/); assert.match(line, /projected end ~120 min/); assert.match(line, /may extend: .*in flight/);
});

// ---- training suspend / resume ---------------------------------------------
function sandbox(t) {
  const root = mkdtempSync(join(tmpdir(), "evidra-wind-"));
  t.after(() => { for (const state of listTraining(root)) { try { cancelTraining(root, state.experimentId); } catch { /* done */ } } rmSync(root, { recursive: true, force: true }); });
  return root;
}
const trainSpec = (root, id, args = [], extra = {}) => ({ experimentId: id, command: [process.execPath, TRAINER, ...args], cwd: root, env: { PATH: process.env.PATH ?? "" }, timeoutMinutes: 5, gpu: true, checkpointDir: join(root, "ckpt", id), outputFile: "final.pt", maxResumes: 3, ...extra });
async function untilTrain(root, predicate, what, ms = 20_000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) { advanceTraining(root); if (predicate()) return; await sleep(150); }
  assert.fail(`timed out waiting for ${what}`);
}

test("a running training job is suspended with a resume token (not failed) and resumes from its checkpoint", async (t) => {
  const root = sandbox(t);
  submitTraining(root, trainSpec(root, "exp_s", ["8", "250"]));
  advanceTraining(root);
  const stepFile = join(root, "ckpt", "exp_s", "step.txt");
  const deadline = Date.now() + 10_000;
  while (!(existsSync(stepFile) && Number(readFileSync(stepFile, "utf8")) >= 2) && Date.now() < deadline) await sleep(100);
  const suspended = suspendTraining(root, "exp_s", "test stop", { graceMs: 3000 });
  assert.equal(suspended.status, "suspended");
  assert.equal(suspended.suspended.resumeToken, "exp_s@attempt1");
  assert.match(suspended.suspended.resumeCommand, /training resume exp_s/);
  advanceTraining(root);
  assert.equal(readTraining(root, "exp_s").status, "suspended", "advance leaves a suspended job alone");
  const stopped = Number(readFileSync(stepFile, "utf8"));
  assert.ok(stopped < 8);
  assert.equal(resumeSuspendedTraining(root, "exp_s").status, "queued");
  await untilTrain(root, () => readTraining(root, "exp_s").status === "completed", "completion after resume");
  const starts = readFileSync(join(root, "ckpt", "exp_s", "starts.log"), "utf8").trim().split("\n");
  assert.equal(starts[1].split(" ")[0], "1", "second start is a resume");
  assert.ok(Number(starts[1].split(" ")[1]) >= stopped, "continued from the checkpoint, not from zero");
});

test("wind-down suspends only the jobs whose ETA does not fit", async (t) => {
  const root = sandbox(t);
  submitTraining(root, trainSpec(root, "fits", ["3", "100"], { gpu: false }));
  submitTraining(root, trainSpec(root, "late", ["50", "500"], { gpu: false }));
  advanceTraining(root);
  const result = suspendJobsThatDoNotFit(root, [{ experimentId: "fits", etaMinutes: 5 }, { experimentId: "late", etaMinutes: 300 }], 100, 150);
  assert.deepEqual(result.kept, ["fits"]); assert.deepEqual(result.suspended, ["late"]);
  assert.equal(readTraining(root, "late").status, "suspended");
  assert.equal(readTraining(root, "fits").status, "running");
});

// ---- toy campaign: handoff round trip ----------------------------------------
function toyProject(t, { withJob = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), "evidra-handoff-"));
  const stateDirectory = join(root, ".sota"); mkdirSync(stateDirectory, { recursive: true });
  writeFileSync(join(root, "competition.json"), JSON.stringify({ metric: { name: "score", direction: "maximize" }, evaluator: { holdoutCommand: ["true"] }, budget: { stagnationCycles: 4 } }));
  const statePath = join(stateDirectory, "database.sqlite");
  const startedAt = new Date(Date.now() - 100 * 60_000).toISOString();
  const store = new ResearchStore(statePath);
  store.saveCampaign({ goal: "toy", startedAt, status: "completed", budgetMinutes: 150, finishedAt: new Date().toISOString(), windDown: { startedAt, reasons: ["reached 85%"] }, softBudget: { targetMinutes: 100, ceilingMinutes: 150, windDownFraction: 0.85, slides: [] }, runtime: {} });
  store.saveHypothesis({ id: "h_champ", payload: { id: "h_champ", title: "palette specialist", formulationFamily: "specialist", mechanism: "m" } });
  store.saveHypothesis({ id: "h_near", payload: { id: "h_near", title: "bigger head", formulationFamily: "head", mechanism: "m" } });
  store.saveHypothesis({ id: "h_open1", payload: { id: "h_open1", title: "open low", formulationFamily: "aug", mechanism: "m", priorScore: 0.2 } });
  store.saveHypothesis({ id: "h_open2", payload: { id: "h_open2", title: "open high", formulationFamily: "aug", mechanism: "m", priorScore: 0.9, needsTraining: true } });
  const wt = join(root, "wt"); mkdirSync(wt);
  store.saveExperiment({ id: "exp_champ", payload: { status: "completed", hypothesisId: "h_champ", worktreePath: wt } });
  store.saveExperiment({ id: "exp_near", payload: { status: "completed", hypothesisId: "h_near", worktreePath: wt } });
  store.appendEvent("experiment.champion.updated", { experimentId: "exp_champ", metric: 0.8454 });
  store.appendEvent("experiment.holdout.completed", { experimentId: "exp_champ", metric: 0.84, reference: 0.83, kept: true });
  store.appendEvent("experiment.autonomous.replication.completed", { parentId: "exp_champ", exitCode: 0, independent: true });
  store.close();
  const base = { campaignStartedAt: startedAt, metricName: "score", direction: "maximize", mode: "auto", reason: "r" };
  appendImprovement(stateDirectory, { ...base, experimentId: "exp_champ", runId: "r1", stage: "full", title: "palette specialist", techniqueClass: "specialist", improvement: 0.01, accepted: true, verdict: "keep", ci: { lower: 0.002, upper: 0.02, confidence: 0.95, matched: 200, probabilityImproved: 0.99 } });
  appendImprovement(stateDirectory, { ...base, experimentId: "exp_near", runId: "r2", stage: "full", title: "bigger head", techniqueClass: "head", improvement: 0.004, accepted: false, verdict: "noisy", reason: "CI spans zero" });
  appendImprovement(stateDirectory, { ...base, experimentId: "exp_x", runId: "r3", stage: "screen", title: "x", techniqueClass: "aug", improvement: -0.01, accepted: false, verdict: "no_gain" });
  if (withJob) { submitTraining(root, trainSpec(root, "exp_job", ["50", "500"], { gpu: false })); }
  t.after(() => { for (const state of listTraining(root)) { try { cancelTraining(root, state.experimentId); } catch { /* done */ } } rmSync(root, { recursive: true, force: true }); });
  return { root, stateDirectory, statePath, startedAt };
}

test("handoff: champion evidence, ledger by technique class, jobs, ranked open hypotheses, next 5 actions", (t) => {
  const { root, stateDirectory, statePath } = toyProject(t);
  const suspended = suspendTraining(root, "exp_job", "wind-down", { graceMs: 100 });
  assert.equal(suspended.status, "suspended");
  const { handoff, error } = writeHandoff({ root, stateDirectory, statePath, reason: "wind-down" });
  assert.equal(error, undefined);
  assert.equal(handoff.champion.experimentId, "exp_champ");
  assert.equal(handoff.champion.pairedCi.lower, 0.002);
  assert.equal(handoff.champion.independentlyConfirmed, true);
  assert.equal(handoff.champion.submissionCandidate, true, "ratchet kept + holdout held");
  assert.equal(handoff.ledgerByClass.specialist.kept, 1); assert.equal(handoff.ledgerByClass.aug.refuted, 1); assert.equal(handoff.ledgerByClass.head.inconclusive, 1);
  assert.equal(handoff.ledgerByClass["trained-model"].unevaluated, 1, "a suspended job is unevaluated, not refuted");
  assert.deepEqual(handoff.nearMisses.map((row) => row.experimentId), ["exp_near"]);
  assert.equal(handoff.jobs.suspended[0].resumeToken, "exp_job@attempt0");
  assert.deepEqual(handoff.openHypotheses.map((row) => row.title), ["open high", "open low"]);
  assert.equal(handoff.nextActions.length, 5);
  assert.match(handoff.nextActions[0], /training resume exp_job/);
  assert.ok(handoff.candidateArtifacts.some((a) => a.kind === "champion-worktree" && a.exists));
  const report = readFileSync(join(stateDirectory, "FINAL_REPORT.md"), "utf8");
  assert.match(report, /Submission candidate: YES/); assert.match(report, /UNEVALUATED/); assert.match(report, /Next 5 actions/);
  assert.match(handoffStatusLine(stateDirectory), /^yes · wind-down/);
});

test("submissionCandidate is false when the holdout regressed or was never run", (t) => {
  const { root, stateDirectory, statePath } = toyProject(t, { withJob: false });
  const store = new ResearchStore(statePath);
  store.appendEvent("experiment.holdout.completed", { experimentId: "exp_champ", metric: 0.7, reference: 0.83, kept: false });
  store.close();
  const handoff = collectHandoff({ root, stateDirectory, statePath, reason: "x" });
  assert.equal(handoff.champion.submissionCandidate, false);
  assert.match(handoff.champion.gateNotes.join(" "), /holdout regressed/);
  assert.match(renderFinalReport(handoff), /Submission candidate: no/);
});

test("handoff round trip: write, restart (fresh process state), resume from the handoff alone", (t) => {
  const { root, stateDirectory, statePath } = toyProject(t);
  suspendTraining(root, "exp_job", "ceiling", { graceMs: 100 });
  writeHandoff({ root, stateDirectory, statePath, reason: "ceiling" });
  // "Restart": nothing but the files remain; a new session reads the handoff.
  const handoff = readHandoff(stateDirectory);
  assert.equal(handoff.schemaVersion, 1);
  const dry = resumeFromHandoff({ stateDirectory, statePath, dryRun: true });
  assert.deepEqual(dry.resumedJobs, ["exp_job"]);
  assert.equal(readTraining(root, "exp_job").status, "suspended", "dry run changes nothing");
  const plan = resumeFromHandoff({ stateDirectory, statePath, extendMinutes: 60 });
  assert.deepEqual(plan.resumedJobs, ["exp_job"]);
  assert.equal(readTraining(root, "exp_job").status, "queued");
  assert.match(plan.campaignActions.join(" "), /reopened/); assert.match(plan.campaignActions.join(" "), /extended by 60/);
  assert.deepEqual(plan.command.slice(0, 2), ["challenge", "start"]); assert.ok(plan.command.includes("--resume") && plan.command.includes("--skip-baseline"));
  const store = new ResearchStore(statePath);
  const campaign = store.campaign();
  store.close();
  assert.equal(campaign.status, "running"); assert.equal(campaign.windDown, undefined); assert.equal(campaign.budgetMinutes, 210);
  assert.ok(campaignElapsedMinutes(campaign) < 110, "idle time since the campaign ended is not charged to the budget");
  assert.throws(() => resumeFromHandoff({ stateDirectory: join(root, "nowhere"), statePath }), /No HANDOFF.json/);
});

test("SIGTERM: the controller suspends training with resume tokens and writes the handoff, then exits", async (t) => {
  const { root, stateDirectory, statePath } = toyProject(t, { withJob: false });
  submitTraining(root, trainSpec(root, "exp_run", ["200", "300"], { gpu: false }));
  advanceTraining(root);
  const script = join(root, "controller.mjs");
  writeFileSync(script, `import { installTerminationHandlers } from ${JSON.stringify(join(process.cwd(), "dist/core/shutdown.js"))};
installTerminationHandlers({ root: ${JSON.stringify(root)}, stateDirectory: ${JSON.stringify(stateDirectory)}, statePath: ${JSON.stringify(statePath)} });
console.log("ready"); setInterval(() => {}, 1000);`);
  const child = spawn(process.execPath, [script], { stdio: ["ignore", "pipe", "inherit"] });
  await new Promise((resolve) => child.stdout.once("data", resolve));
  child.kill("SIGTERM");
  const code = await new Promise((resolve) => child.once("exit", resolve));
  assert.equal(code, 143);
  const handoff = readHandoff(stateDirectory);
  assert.equal(handoff.reason, "sigterm");
  assert.equal(readTraining(root, "exp_run").status, "suspended");
  assert.equal(handoff.jobs.suspended[0].experimentId, "exp_run");
  assert.deepEqual(resumeAllSuspendedTraining(root), ["exp_run"], "the next controller start resumes it");
  const store = new ResearchStore(statePath);
  assert.equal(store.eventsByType("campaign.shutdown.graceful").length, 1);
  store.close();
});

test("gracefulShutdown also fires the blocked-on-human notify hook with the event env", (t) => {
  const { root, stateDirectory, statePath } = toyProject(t, { withJob: false });
  const out = join(root, "notify.out");
  const notify = { command: [process.execPath, "-e", `require("fs").writeFileSync(${JSON.stringify(out)}, process.env.EVIDRA_EVENT + "|" + process.env.EVIDRA_PAYLOAD + "|" + process.env.EVIDRA_HANDOFF)`] };
  const result = gracefulShutdown({ root, stateDirectory, statePath }, "sigterm", notify);
  assert.equal(result.handoffWritten, true);
  const [event, payload, handoff] = readFileSync(out, "utf8").split("|");
  assert.equal(event, "blocked-on-human"); assert.match(payload, /sigterm/); assert.equal(handoff, join(stateDirectory, "HANDOFF.json"));
});

// ---- hooks -----------------------------------------------------------------------
test("notify hook receives the event name, payload and paths in its environment; absent hook is a no-op; failures never throw", (t) => {
  const root = mkdtempSync(join(tmpdir(), "evidra-notify-")); t.after(() => rmSync(root, { recursive: true, force: true }));
  const out = join(root, "out.json");
  const config = { command: [process.execPath, "-e", `require("fs").writeFileSync(${JSON.stringify(out)}, JSON.stringify({e: process.env.EVIDRA_EVENT, p: JSON.parse(process.env.EVIDRA_PAYLOAD), root: process.env.EVIDRA_PROJECT_ROOT, report: process.env.EVIDRA_FINAL_REPORT}))`] };
  for (const event of ["new-champion", "wind-down-start", "budget-extended", "campaign-finished", "blocked-on-human"]) {
    runNotify(config, event, { n: 1 }, { root, stateDirectory: join(root, ".sota") });
    const seen = JSON.parse(readFileSync(out, "utf8"));
    assert.equal(seen.e, event); assert.deepEqual(seen.p, { n: 1 }); assert.equal(seen.root, root); assert.equal(seen.report, join(root, ".sota", "FINAL_REPORT.md"));
  }
  assert.equal(runNotify(undefined, "new-champion", {}, { root, stateDirectory: root }).ran, false);
  assert.equal(runNotify({ command: ["/nonexistent/binary"] }, "new-champion", {}, { root, stateDirectory: root }).ran, true);
  assert.match(readFileSync(join(root, ".sota", "notify.log"), "utf8"), /campaign-finished/);
});

test("finalize command environment names the champion directory, weights and experiment", async (t) => {
  const root = sandbox(t);
  submitTraining(root, trainSpec(root, "exp_f", ["2", "50"], { gpu: false }));
  await untilTrain(root, () => readTraining(root, "exp_f").status === "completed", "training");
  const env = championEnvironment({ root, stateDirectory: join(root, ".sota"), experimentId: "exp_child", workspaceDir: "/w/exp_child/ws", trainOwnerId: "exp_f" });
  assert.equal(env.EVIDRA_CHAMPION_DIR, "/w/exp_child/ws");
  assert.equal(env.EVIDRA_CHAMPION_WEIGHTS, join(root, "ckpt", "exp_f", "final.pt"));
  assert.equal(env.EVIDRA_CHAMPION_EXPERIMENT, "exp_child");
  assert.equal(env.EVIDRA_FINAL_DIR, join(root, ".sota", "final"));
  assert.equal(championEnvironment({ root, stateDirectory: root, experimentId: "none", workspaceDir: "/x" }).EVIDRA_CHAMPION_WEIGHTS, "");
});
