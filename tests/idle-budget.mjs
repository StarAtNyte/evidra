import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assessBudget, durableControllerFields, extendSoftBudget, firstRecordedBudgetMinutes, initSoftBudget, reconcileSoftBudget, resolveBudgetSettings } from "../dist/core/budget-policy.js";
import { allocationFailureSignature, suppressStaleFailureAllocation } from "../dist/core/idle-policy.js";
import { planScoutRound, resolveScoutPolicy } from "../dist/core/scout.js";
import { resolveFinalizeCommand } from "../dist/core/finalize.js";
import { allocateNextResearch } from "../dist/core/allocation.js";

const settings = resolveBudgetSettings(undefined);

test("budget does not compound across 5 resumes; target and ceiling are separate persisted fields", () => {
  let campaign = { budgetMinutes: 480, softBudget: undefined };
  const seen = [];
  for (let resume = 0; resume < 6; resume += 1) {
    // What the controller does on every start: reconcile, then budgetMinutes follows the derived ceiling.
    const soft = reconcileSoftBudget({ saved: campaign.softBudget, budgetMinutes: campaign.budgetMinutes }, settings);
    campaign = { budgetMinutes: soft.ceilingMinutes, softBudget: soft };
    // A resume rebuilds the record from the saved one; the durable controller state must be carried.
    campaign = { budgetMinutes: campaign.budgetMinutes, ...durableControllerFields(campaign) };
    seen.push([soft.targetMinutes, soft.ceilingMinutes]);
  }
  for (const pair of seen) assert.deepEqual(pair, [480, 720]);
  assert.equal(campaign.budgetMinutes, 720);
});

test("migration restores the target of an already-compounded campaign from the first recorded budget", () => {
  const first = firstRecordedBudgetMinutes([{ payload: { budgetMinutes: 480, startedAt: "s" } }, { payload: { budgetMinutes: 720, softBudget: { targetMinutes: 480 } } }], "s");
  assert.equal(first, 480);
  const damaged = { targetMinutes: 1080, ceilingMinutes: 1620, windDownFraction: 0.85, slides: [] };
  const fixed = reconcileSoftBudget({ saved: damaged, budgetMinutes: 1620, firstRecordedBudgetMinutes: first }, settings);
  assert.equal(fixed.targetMinutes, 480); assert.equal(fixed.ceilingMinutes, 720);
  // Idempotent afterwards, even with the old damaged budgetMinutes still on the record.
  const again = reconcileSoftBudget({ saved: fixed, budgetMinutes: fixed.ceilingMinutes, firstRecordedBudgetMinutes: first }, settings);
  assert.deepEqual(again, fixed);
  // An extension that happens to land on 720 is not mistaken for compounding (its ceiling is target + extension, not 1.5 x target).
  const coincidence = extendSoftBudget(initSoftBudget({ budgetMinutes: 480 }, settings), 240, settings);
  assert.equal(reconcileSoftBudget({ saved: coincidence, budgetMinutes: coincidence.ceilingMinutes, firstRecordedBudgetMinutes: 480 }, settings).targetMinutes, 720);
  // A legitimate operator extension (not a geometric chain) is not "repaired".
  const extended = extendSoftBudget(initSoftBudget({ budgetMinutes: 480 }, settings), 100, settings);
  assert.equal(extended.targetMinutes, 580); assert.equal(extended.ceilingMinutes, 820);
  assert.equal(reconcileSoftBudget({ saved: extended, budgetMinutes: 820, firstRecordedBudgetMinutes: 480 }, settings).targetMinutes, 580);
});

const snap = (cycle, kept, resolved, evaluated) => ({ cycle, at: "x", keptTotal: kept, resolvedTotal: resolved, ...(evaluated === undefined ? {} : { evaluatedTotal: evaluated }) });
const base = (history, over = {}) => assessBudget({ settings, state: initSoftBudget({ budgetMinutes: 480 }, settings), elapsedMinutes: 100, tokensUsed: 0, history, jobs: [], windDownActive: false, ...over });
const cycles = (n, kept, resolved, evaluatedAt) => Array.from({ length: n }, (_, i) => snap(i + 1, kept, resolved, evaluatedAt(i + 1)));

test("early finish counts evaluated experiments, not cycles: needs >= 6 evaluated with no kept result", () => {
  // 10 cycles, nothing kept, 3 evaluated overall, evaluation still happening in the window: do NOT finish.
  const few = cycles(10, 0, 3, (c) => Math.min(3, Math.floor(c / 3)));
  const history = few.map((s, i) => ({ ...s, evaluatedTotal: i < 3 ? 1 : i < 6 ? 2 : 3 }));
  assert.equal(base(history).action, "continue");
  const many = cycles(10, 0, 6, (c) => (c <= 3 ? c * 2 : 6));
  const plenty = many.map((s, i) => ({ ...s, evaluatedTotal: i < 3 ? 1 : 7 }));
  // Window (last 8 cycles) still includes the jump from 1 to 7 evaluated, so it is not idle.
  assert.equal(base(plenty).action, "early-finish");
  assert.match(base(plenty).reasons[0], /7 experiments evaluated/);
});

test("idle cycles trigger a director-idle intervention first, and finish only if idle persists afterwards", () => {
  const idleHistory = cycles(12, 0, 2, () => 2);
  const first = base(idleHistory);
  assert.equal(first.action, "idle-intervene");
  assert.match(first.idle.diagnosis, /Director idle: no experiment was evaluated in the last 8 cycles/);
  const intervention = { cycle: 12, evaluatedTotal: 2 };
  const grace = base([...idleHistory, snap(13, 0, 2, 2)], { idleIntervention: intervention });
  assert.equal(grace.action, "continue");
  const persisted = base([...idleHistory, snap(13, 0, 2, 2), snap(14, 0, 2, 2), snap(15, 0, 2, 2)], { idleIntervention: intervention });
  assert.equal(persisted.action, "early-finish");
  assert.match(persisted.reasons[0], /Director idle/); assert.match(persisted.reasons[0], /intervention at cycle 12/);
  // Idle that recovers (an evaluated experiment lands after the intervention) is not finished early.
  const recovered = base([...idleHistory, snap(13, 0, 2, 2), snap(14, 0, 2, 3), snap(15, 0, 2, 3)], { idleIntervention: intervention });
  assert.notEqual(recovered.action, "early-finish");
});

test("legacy snapshots without an evaluated count keep the old cycle-based rule", () => {
  const history = Array.from({ length: 10 }, (_, i) => snap(i + 1, 0, 2));
  assert.equal(base(history).action, "early-finish");
});

test("scout never ends with zero eligible classes: the oldest cooldown is lifted and said so", () => {
  const policy = resolveScoutPolicy({ enabled: true, width: 2, cooldown: 4 });
  const candidates = [{ id: "a", title: "Row transformer from scratch", family: "transformer" }, { id: "b", title: "Gradient boosting on curve windows", family: "gradient boosting" }];
  const prior = ["a", "b"].map((id) => ({ techniqueClass: planScoutRound([candidates.find((c) => c.id === id)], [], policy).classes[id], cooldown: true, prioritised: false, negative: 3 }));
  const round = planScoutRound(candidates, [], policy, prior);
  assert.equal(round.selected.length, 1);
  assert.ok(round.liftedCooldown); assert.match(round.liftedCooldown.note, /lifted the oldest/);
  // Without a cooldown problem nothing is lifted.
  assert.equal(planScoutRound(candidates, [], policy, []).liftedCooldown, undefined);
});

test("a stale failure-driven allocation stops steering after repeated cycles with no new run (the inspect-only deadlock)", () => {
  const classes = ["invalid_metric"];
  assert.equal(allocateNextResearch({ trajectories: [], failureClasses: classes }).focus, "evidence-validation");
  const signature = allocationFailureSignature("run-7", classes);
  assert.equal(suppressStaleFailureAllocation({ failureClasses: classes, signature, priorSignatures: [signature] }).suppressed, false);
  const stale = suppressStaleFailureAllocation({ failureClasses: classes, signature, priorSignatures: [signature, signature] });
  assert.equal(stale.suppressed, true); assert.deepEqual(stale.failureClasses, []);
  assert.notEqual(allocateNextResearch({ trajectories: [], failureClasses: stale.failureClasses }).focus, "evidence-validation");
  // A new run changes the signature, so the failure steers again.
  const fresh = allocationFailureSignature("run-8", classes);
  assert.equal(suppressStaleFailureAllocation({ failureClasses: classes, signature: fresh, priorSignatures: [signature, signature] }).suppressed, false);
});

test("finalize command: a relative script resolves from the project root", () => {
  const root = mkdtempSync(join(tmpdir(), "evidra-finalize-"));
  try {
    mkdirSync(join(root, "evidra"), { recursive: true });
    writeFileSync(join(root, "evidra", "finalize.sh"), "#!/bin/bash\n");
    assert.deepEqual(resolveFinalizeCommand(["bash", "evidra/finalize.sh", "--x"], root), ["bash", join(root, "evidra", "finalize.sh"), "--x"]);
    assert.deepEqual(resolveFinalizeCommand(["bash", "evidra/missing.sh"], root), ["bash", "evidra/missing.sh"]);
    assert.deepEqual(resolveFinalizeCommand(["/usr/bin/env", "true"], root), ["/usr/bin/env", "true"]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
