import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const example = join(dirname(fileURLToPath(import.meta.url)), "..", "examples", "matmul");

function evaluate(kernel, split = "train") {
  const dir = mkdtempSync(join(tmpdir(), "evidra-matmul-"));
  try {
    cpSync(example, dir, { recursive: true });
    if (kernel !== undefined) writeFileSync(join(dir, "kernel.c"), kernel);
    const run = spawnSync("nice", ["-n", "10", "python3", "evaluate.py", "--split", split], {
      cwd: dir, encoding: "utf8", timeout: 30_000, env: { ...process.env, OPENBLAS_NUM_THREADS: "1", OMP_NUM_THREADS: "1" },
    });
    return run;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("matmul: baseline evaluates and prints the JSON contract", () => {
  const run = evaluate();
  assert.equal(run.status, 0, run.stderr);
  const out = JSON.parse(run.stdout.trim().split("\n").pop());
  assert.ok(Number.isFinite(out.score) && out.score > 0);
  assert.equal(Object.keys(out.units).length, 7);
  for (const v of Object.values(out.units)) assert.ok(Number.isFinite(v) && v > 0);
  assert.ok(out.info.seconds < 20);
});

test("matmul: a kernel that writes zeros is rejected", () => {
  const run = evaluate(`#include <string.h>
void sgemm(int M, int N, int K, const float *A, const float *B, float *C) {
  (void)K; (void)A; (void)B; memset(C, 0, sizeof(float) * (size_t)M * N);
}
`);
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /wrong result/);
});

test("matmul: OpenMP pragmas are rejected", () => {
  const run = evaluate(`void sgemm(int M, int N, int K, const float *A, const float *B, float *C) {
  #pragma omp parallel for
  for (int i = 0; i < M; i++) for (int j = 0; j < N; j++) {
    float s = 0; for (int k = 0; k < K; k++) s += A[i * K + k] * B[k * N + j]; C[i * N + j] = s;
  }
}
`);
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /OpenMP/);
});
