import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runShell, tail, threadEnv } from "./process.js";
import type { Workspace } from "./store.js";
import type { EvalResult } from "./types.js";

/** Evaluate program files with the task's evaluator (or its holdout) in a scratch copy. */
export async function evaluate(ws: Workspace, files: Record<string, string>, which: "evaluate" | "holdout" = "evaluate"): Promise<EvalResult> {
  const command = ws.task[which];
  if (!command) return { ok: false, error: `no ${which} command`, ms: 0 };
  const scratch = mkdtempSync(join(tmpdir(), "evidra-eval-"));
  try {
    ws.materialize(scratch, files);
    const limits = ws.task.limits ?? {};
    const memory = limits.memoryMb ?? 4096;
    const wrapped = memory > 0 ? `ulimit -v ${Math.floor(memory * 1024)} 2>/dev/null; ${command}` : command;
    const run = await runShell(wrapped, scratch, ws.task.timeoutSec ?? 120, { env: threadEnv(limits.threads ?? 2), nice: limits.nice ?? 10 });
    if (run.timedOut) return { ok: false, error: `evaluator timed out after ${ws.task.timeoutSec ?? 120}s`, ms: run.ms };
    const parsed = parseResult(run.stdout);
    if (run.code !== 0 || !parsed) {
      return { ok: false, error: `exit ${run.code}: ${tail(run.stderr || run.stdout, 15)}`, ms: run.ms };
    }
    return { ...parsed, ms: run.ms };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** The last stdout line that parses as JSON with a finite numeric `score`. */
export function parseResult(stdout: string): Omit<EvalResult, "ms"> | undefined {
  const lines = stdout.trim().split("\n").reverse();
  for (const line of lines) {
    const text = line.trim();
    if (!text.startsWith("{")) continue;
    try {
      const value = JSON.parse(text) as { score?: unknown; units?: unknown; info?: unknown };
      if (typeof value.score !== "number" || !Number.isFinite(value.score)) continue;
      const units = value.units && typeof value.units === "object" ? value.units as Record<string, number> : undefined;
      const info = value.info && typeof value.info === "object" ? value.info as Record<string, unknown> : undefined;
      return { ok: true, score: value.score, units, info };
    } catch { /* keep looking */ }
  }
  return undefined;
}
