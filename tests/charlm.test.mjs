import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const src = new URL("../examples/charlm/", import.meta.url).pathname;
const env = { ...process.env, CHARLM_BUDGET_S: "3", OMP_NUM_THREADS: "1", OPENBLAS_NUM_THREADS: "1", MKL_NUM_THREADS: "1" };

function evaluate(model) {
  const dir = mkdtempSync(join(tmpdir(), "charlm-"));
  try {
    cpSync(src, dir, { recursive: true, filter: (p) => !p.includes("__pycache__") });
    if (model) writeFileSync(join(dir, "model.py"), model);
    return spawnSync("nice", ["-n", "10", "python3", "evaluate.py", "--split", "train"], { cwd: dir, env, encoding: "utf8", timeout: 120_000 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const hasNumpy = spawnSync("python3", ["-c", "import numpy"]).status === 0;

test("charlm: the baseline satisfies the evaluator contract", { skip: !hasNumpy && "numpy not available" }, () => {
  const run = evaluate();
  assert.equal(run.status, 0, run.stderr);
  const out = JSON.parse(run.stdout.trim().split("\n").at(-1));
  assert.ok(Number.isFinite(out.score) && out.score > 1 && out.score < 4, `score ${out.score}`);
  const units = Object.values(out.units);
  assert.equal(units.length, 12);
  assert.ok(units.every((v) => Number.isFinite(v) && v > 0));
  assert.ok(Math.abs(units.reduce((a, b) => a + b, 0) / units.length - out.score) < 1e-9);
});

test("charlm: unnormalised and non-causal models are rejected", { skip: !hasNumpy && "numpy not available" }, () => {
  const unnormalised = `import numpy as np
def train(text, budget_s, seed):
    return None
def predict(model, text):
    return np.full((len(text), 256), 0.5)
`;
  let run = evaluate(unnormalised);
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /sum to 1/);

  const peeking = `import numpy as np
def train(text, budget_s, seed):
    return None
def predict(model, text):
    p = np.full((len(text), 256), 0.01 / 255)
    p[np.arange(len(text)), [ord(c) for c in text]] = 0.99
    return p
`;
  run = evaluate(peeking);
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /not causal/);

  run = evaluate(`import numpy as np\nimport os\n${peeking.split("\n").slice(1).join("\n")}`);
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /not allowed/);
});
