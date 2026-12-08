import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { workspace } from "./helpers/launch-workspace.mjs";
import { ResearchStore } from "../dist/core/store.js";
import { planPreflightCommands } from "../dist/core/preflight-plan.js";

// One script, behaviour chosen by argv: "--noscore" prints no metric line, "--module" imports a missing module.
const SCRIPT = `import json, sys
if "--module" in sys.argv:
    import evidra_missing_zarr_module
if "--noscore" in sys.argv:
    print("smoke ran fine but printed no metric")
else:
    print(json.dumps({"score": 0.5}))
`;

function setup(t, execution, evaluatorExtra = {}) {
  const ws = workspace(t, {}, SCRIPT);
  const config = JSON.parse(readFileSync(join(ws.root, "competition.json"), "utf8"));
  config.execution = execution;
  config.evaluator = { ...config.evaluator, ...evaluatorExtra };
  for (const path of ["competition.json", join("competitions", "toy", "competition.json")]) writeFileSync(join(ws.root, path), JSON.stringify(config));
  return ws;
}
const py = (...args) => ["python3", "evaluate.py", ...args];

test("plan: smoke, reduced and holdout always; evaluator only without a reduced command or with preflightFull", () => {
  const base = { id: "x", metric: { name: "score", direction: "maximize" }, evaluator: { command: py(), holdoutCommand: py("--h") } };
  const names = (execution) => planPreflightCommands({ ...base, execution }).map((entry) => entry.name);
  assert.deepEqual(names({ smokeCommand: py("--s"), reducedValidationCommand: py("--r") }), ["smoke", "reduced", "holdout"]);
  assert.deepEqual(names({ reducedValidationCommand: py("--r"), preflightFull: true }), ["reduced", "evaluator", "holdout"]);
  assert.deepEqual(names(undefined), ["evaluator", "holdout"]);
});

test("a smoke command with no score line fails pre-flight with the Missing finite declared metric evidence", (t) => {
  const { cli } = setup(t, { smokeCommand: py("--noscore"), reducedValidationCommand: py("--reduced") });
  const result = cli("launch", "evaluator-preflight");
  assert.notEqual(result.status, 0);
  assert.match(result.stdout, /pre-flight failed: 1 of 2/i);
  assert.match(result.stdout, /smoke FAILED/);
  assert.match(result.stdout, /Missing finite declared metric: score/);
  assert.match(result.stdout, /exit code: 65/);
  assert.match(result.stdout, /ok\s+reduced/);
});

test("a missing module in smoke fails pre-flight and shows the traceback", (t) => {
  const { cli } = setup(t, { smokeCommand: py("--module"), reducedValidationCommand: py("--reduced") });
  const result = cli("launch", "evaluator-preflight");
  assert.notEqual(result.status, 0);
  assert.match(result.stdout, /smoke FAILED/);
  assert.match(result.stdout, /ModuleNotFoundError/);
});

test("all-green passes, reports every command and records per-command cache events", (t) => {
  const { root, cli } = setup(t, { smokeCommand: py("--smoke"), reducedValidationCommand: py("--reduced") }, { holdoutCommand: py("--holdout") });
  const first = cli("launch", "evaluator-preflight");
  assert.equal(first.status, 0, first.stdout + first.stderr);
  assert.match(first.stdout, /pre-flight passed \(3 commands\)/);
  for (const name of ["smoke", "reduced", "holdout"]) assert.match(first.stdout, new RegExp(`ok\\s+${name}\\s+[\\d.]+s\\s+score=0.5`));
  assert.doesNotMatch(first.stdout, /ok\s+evaluator\s/);
  const store = new ResearchStore(join(root, ".sota", "database.sqlite"));
  try {
    assert.equal(store.eventsByType("preflight.command.completed").length, 3);
    assert.equal(store.eventsByType("preflight.evaluator.completed").length, 1);
  } finally { store.close(); }
});

test("a holdout command with no metric fails pre-flight", (t) => {
  const { cli } = setup(t, { smokeCommand: py("--smoke"), reducedValidationCommand: py("--reduced") }, { holdoutCommand: py("--noscore") });
  const result = cli("launch", "evaluator-preflight");
  assert.notEqual(result.status, 0);
  assert.match(result.stdout, /holdout FAILED/);
  assert.match(result.stdout, /Missing finite declared metric: score/);
});

test("every failing command is listed together; preflightFull adds the full evaluator", (t) => {
  const { cli } = setup(t, { smokeCommand: py("--noscore"), reducedValidationCommand: py("--module"), preflightFull: true }, { holdoutCommand: py("--noscore") });
  const result = cli("launch", "evaluator-preflight");
  assert.notEqual(result.status, 0);
  assert.match(result.stdout, /3 of 4 declared commands/);
  for (const name of ["smoke", "reduced", "holdout"]) assert.match(result.stdout, new RegExp(`${name} FAILED`));
  assert.match(result.stdout, /ok\s+evaluator/);
});
