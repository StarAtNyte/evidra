import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  renderSystemdUnit, chooseResumeMode, buildStartArgv, planTakeover, heartbeatIsStale, writeHeartbeat, readHeartbeat,
  classifyPause, backoffDelayMs, watchdogNext, planWorktreePrune, championLineage, formatStatus, daemonUnitName, DEFAULT_DAEMON_CONFIG,
} from "../dist/core/daemon.js";
import { ResearchStore } from "../dist/core/store.js";
import { workspace } from "./helpers/launch-workspace.mjs";

const now = Date.parse("2026-12-08T10:00:00Z");
const iso = (secondsAgo) => new Date(now - secondsAgo * 1000).toISOString();

test("daemon unit: limits, restart policy, working dir and node on PATH", () => {
  const unit = renderSystemdUnit({ projectRoot: "/work/my proj", nodePath: "/home/u/.nvm/versions/node/v22.19.0/bin/node", cliScript: "/opt/evidra/dist/cli.js", config: { memoryMax: "20G", limitNoFile: 524288, unitName: "evidra-x" } });
  assert.match(unit, /^MemoryMax=20G$/m);
  assert.match(unit, /^LimitNOFILE=524288$/m);
  assert.match(unit, /^Restart=on-failure$/m);
  assert.match(unit, /^WorkingDirectory=\/work\/my proj$/m);
  assert.match(unit, /^Environment=PATH=\/home\/u\/\.nvm\/versions\/node\/v22\.19\.0\/bin:/m);
  assert.match(unit, /^ExecStart=\/home\/u\/\.nvm\/versions\/node\/v22\.19\.0\/bin\/node \/opt\/evidra\/dist\/cli\.js daemon run$/m);
  assert.match(unit, /^WantedBy=default\.target$/m);
  assert.equal(daemonUnitName("/a/b/Rogii2 Curve_Tracing"), "evidra-rogii2-curve-tracing");
});

test("resume mode: fresh without campaign, resume when one exists, skip-baseline only with a baseline event", () => {
  assert.deepEqual(chooseResumeMode({ hasBaselineEvent: false }), { mode: "fresh", resume: false, skipBaseline: false, reason: "no campaign yet; starting fresh" });
  assert.equal(chooseResumeMode({ campaignStatus: "running", hasBaselineEvent: true }).resume, true);
  assert.equal(chooseResumeMode({ campaignStatus: "paused", hasBaselineEvent: false }).skipBaseline, false);
  assert.equal(chooseResumeMode({ campaignStatus: "completed", hasBaselineEvent: true }).mode, "fresh");
  assert.deepEqual(buildStartArgv({ startArgs: ["--budget", "8h", "--resume"] }, { resume: true, skipBaseline: false }), ["challenge", "start", "--budget", "8h", "--resume"]);
  assert.deepEqual(buildStartArgv({ startArgs: ["--skip-baseline"] }, { resume: false, skipBaseline: false }), ["challenge", "start"]);
  assert.ok(buildStartArgv({ startArgs: [] }, { resume: false, skipBaseline: true }).includes("--skip-baseline"));
});

test("takeover: dead pid and stale heartbeat are taken over, a live controller is left alone", () => {
  const alive = (set) => (pid) => set.includes(pid);
  assert.equal(planTakeover({ campaignStatus: "paused", pidAlive: alive([]), now }).action, "none");
  assert.equal(planTakeover({ campaignStatus: "running", pidAlive: alive([]), now }).action, "takeover");
  assert.equal(planTakeover({ campaignStatus: "running", lease: { pid: 5, heartbeatAt: iso(5), status: "running" }, pidAlive: alive([]), now }).action, "takeover");
  assert.equal(planTakeover({ campaignStatus: "running", lease: { pid: 5, heartbeatAt: iso(5), status: "running" }, pidAlive: alive([5]), now }).action, "attach");
  const hung = planTakeover({ campaignStatus: "running", lease: { pid: 5, heartbeatAt: iso(600), status: "running" }, pidAlive: alive([5]), now });
  assert.equal(hung.action, "kill-and-takeover");
  assert.equal(hung.killPid, 5);
});

test("heartbeat file round-trips and goes stale", () => {
  const dir = mkdtempSync(join(tmpdir(), "evidra-hb-"));
  try {
    assert.equal(readHeartbeat(dir), undefined);
    writeHeartbeat(dir, { pid: 42, at: iso(10), state: "running" });
    assert.equal(readHeartbeat(dir).pid, 42);
    assert.equal(heartbeatIsStale(readHeartbeat(dir), now), false);
    assert.equal(heartbeatIsStale({ at: iso(300) }, now), true);
    assert.equal(heartbeatIsStale(undefined, now), true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("takeover recovers an abandoned cycle ticket and stale experiments in a real store", () => {
  const dir = mkdtempSync(join(tmpdir(), "evidra-store-"));
  try {
    const store = new ResearchStore(join(dir, "database.sqlite"));
    store.saveCampaign({ status: "running", startedAt: "2026-12-08T00:00:00.000Z" });
    store.acquireControllerLease("cli-dead", 999999999, "challenge", "cycle");
    store.saveExperiment({ id: "exp_1", payload: { status: "running" } });
    assert.equal(store.liveControllerLease(), undefined, "a dead pid is not a live lease");
    assert.equal(planTakeover({ campaignStatus: "running", lease: store.controllerLease(), pidAlive: () => false }).action, "takeover");
    assert.deepEqual(store.recoverStaleExperiments(0), ["exp_1"]);
    assert.equal(store.experiments().find((e) => e.id === "exp_1").payload.status, "failed");
    store.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("pause classification: recoverable vs blocked on a human", () => {
  const ev = (type, payload = {}, at = iso(10)) => ({ type, payload, createdAt: at });
  assert.equal(classifyPause({ campaignStatus: "running", events: [] }).kind, "not-paused");
  assert.equal(classifyPause({ campaignStatus: "paused", events: [ev("research.stagnation.detected", { unmetCriteria: [] })] }).kind, "recoverable");
  assert.equal(classifyPause({ campaignStatus: "paused", events: [ev("research.stagnation.detected", { unmetCriteria: [{ resolvedBy: "operator", criterion: "sign off" }] })] }).kind, "human");
  assert.equal(classifyPause({ campaignStatus: "paused", currentStep: "agent-failed", events: [ev("research.campaign.paused", { reason: "agent route exhausted" })] }).kind, "recoverable");
  assert.equal(classifyPause({ campaignStatus: "paused", events: [ev("research.provider.waiting")] }).kind, "recoverable");
  assert.equal(classifyPause({ campaignStatus: "paused", currentStep: "budget-exhausted", events: [] }).kind, "human");
  assert.equal(classifyPause({ campaignStatus: "paused", currentStep: "agent-token-budget", events: [] }).kind, "human");
  assert.equal(classifyPause({ campaignStatus: "paused", events: [ev("research.stagnation.detected", {}, iso(100)), ev("controller.action.requested", { action: "pause" }, iso(5))] }).kind, "human");
  assert.equal(classifyPause({ campaignStatus: "paused", events: [] }).kind, "human", "unknown reasons never get auto-resumed");
});

test("backoff doubles, caps, and a healthy run resets the watchdog", () => {
  assert.deepEqual([0, 1, 2, 3, 10].map((n) => backoffDelayMs(n, 60, 1800)), [60_000, 120_000, 240_000, 480_000, 1_800_000]);
  const cfg = { maxRecoveries: 3, backoffBaseSeconds: 60, backoffMaxSeconds: 1800, healthyRunMinutes: 30 };
  let state = { recoveries: 0 };
  const steps = [];
  for (let i = 0; i < 4; i += 1) { const next = watchdogNext(state, 1, cfg); steps.push(next); state = { recoveries: next.recoveries }; }
  assert.deepEqual(steps.map((s) => s.giveUp), [false, false, false, true]);
  assert.deepEqual(steps.slice(0, 3).map((s) => s.delayMs), [60_000, 120_000, 240_000]);
  const reset = watchdogNext({ recoveries: 3 }, 45, cfg);
  assert.equal(reset.recoveries, 1);
  assert.equal(reset.giveUp, false);
});

test("worktree pruning keeps running, recent and champion-lineage worktrees", () => {
  const hour = 3_600_000;
  const wt = (id, ageHours) => ({ id, path: `/w/${id}`, mtimeMs: now - ageHours * hour });
  const lineage = championLineage(["champ"], new Map([["champ", ["parent"]], ["parent", ["root"]]]));
  assert.deepEqual([...lineage].sort(), ["champ", "parent", "root"]);
  const plan = planWorktreePrune({
    worktrees: [wt("champ", 500), wt("parent", 500), wt("old_done", 100), wt("new_done", 1), wt("old_running", 100), wt("mystery", 100)],
    statusById: new Map([["champ", "completed"], ["parent", "completed"], ["old_done", "failed"], ["new_done", "completed"], ["old_running", "running"]]),
    keep: lineage, maxAgeHours: 48, now,
  });
  assert.deepEqual(plan.prune.map((w) => w.id), ["old_done"]);
  assert.equal(plan.kept.length, 5);
  assert.equal(DEFAULT_DAEMON_CONFIG.worktreeMaxAgeHours, 48);
});

test("status screen is compact and shows the tail command and human block", () => {
  const text = formatStatus({ unit: "evidra-x", state: "BLOCKED-ON-HUMAN", phase: "cycle-complete", cycle: 7, ledgerRows: ["#1 full e1 ACCEPT"], champion: "e1 · score=0.9", heartbeat: "now", budget: "10/480 min", tailCommand: "journalctl --user -u evidra-x.service -f", pause: { kind: "human", reason: "sign off" } });
  assert.ok(text.split("\n").length <= 14);
  assert.match(text, /BLOCKED ON HUMAN/);
  assert.match(text, /journalctl --user -u evidra-x\.service -f/);
});

test("CLI: daemon install --out writes a unit and config; status works on a fresh project", (t) => {
  const { root, cli } = workspace(t, {}, "print('{\"score\": 1}')");
  const out = join(root, "units");
  const installed = cli("daemon", "install", "--out", out, "--budget", "2h", "--lanes", "2", "--unit-name", "evidra-test", "--memory-max", "8G");
  assert.equal(installed.status, 0, installed.stderr);
  const unit = readFileSync(join(out, "evidra-test.service"), "utf8");
  assert.match(unit, /MemoryMax=8G/);
  assert.match(unit, new RegExp(`WorkingDirectory=${root.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  const config = JSON.parse(readFileSync(join(root, ".sota", "daemon", "config.json"), "utf8"));
  assert.deepEqual(config.startArgs, ["--budget", "2h", "--lanes", "2"]);
  assert.ok(existsSync(join(root, ".sota")));
  const status = cli("daemon", "status");
  assert.equal(status.status, 0, status.stderr);
  assert.match(status.stdout, /evidra daemon · evidra-test/);
  assert.match(status.stdout, /journalctl --user -u evidra-test\.service -f/);
  const prune = cli("daemon", "prune", "--dry-run");
  assert.equal(prune.status, 0, prune.stderr);
});
