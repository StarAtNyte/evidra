import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const example = join(dirname(fileURLToPath(import.meta.url)), "..", "examples", "autocorr");

function evaluate(program) {
  const dir = mkdtempSync(join(tmpdir(), "evidra-autocorr-"));
  try {
    cpSync(example, dir, { recursive: true });
    if (program !== undefined) writeFileSync(join(dir, "construct.py"), program);
    const run = spawnSync("python3", ["evaluate.py"], { cwd: dir, encoding: "utf8", timeout: 30_000 });
    return { ...run, carried: existsSync(join(dir, "heights.b64")) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("autocorr: the constant function scores exactly 2 and is carried", () => {
  const run = evaluate();
  assert.equal(run.status, 0, run.stderr);
  assert.equal(JSON.parse(run.stdout.trim().split("\n").at(-1)).score, 2);
  assert.ok(run.carried);
});

test("autocorr: a known 3-step function scores exactly, invalid heights are rejected", () => {
  // h = [1, 0.5, 1]: h*h = [1, 1, 2.25, 1, 1], max 2.25; 2*3*2.25 / 2.5^2 = 2.16
  const ok = evaluate("import numpy as np\ndef construct():\n    return np.array([1.0, 0.5, 1.0])\n");
  assert.ok(Math.abs(JSON.parse(ok.stdout.trim()).score - 2.16) < 1e-12, ok.stdout + ok.stderr);
  const bad = evaluate("import numpy as np\ndef construct():\n    return np.array([1.0, -0.5, 1.0])\n");
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /nonnegative/);
});
