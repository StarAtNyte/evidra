/**
 * Director-idle handling.
 *
 * Observed on a real campaign: one invalid_metric run stayed inside the "recent runs" window, so every cycle's allocation was
 * "evidence-validation: repair the output contract and run the independent verifier first". No verifier existed, no new run
 * was possible, so the director answered "inspect" with no hypotheses for 15 cycles while the failure never aged out. The
 * pieces here break that deadlock (stale-failure suppression) and make the idle state explicit and recoverable (diagnosis,
 * intervention text, cooldown lift) before any early finish is allowed.
 */
import { createHash } from "node:crypto";

/** Persisted on the campaign once the controller has run the director-idle intervention. */
export interface IdleIntervention { cycle: number; at: string; evaluatedTotal: number; diagnosis: string; actions: string[] }

/** Identity of the failure picture an allocation was based on: the latest run plus the (unique, sorted) failure classes. */
export function allocationFailureSignature(latestRunId: string | undefined, failureClasses: readonly string[]): string {
  const classes = [...new Set(failureClasses)].sort().join(",");
  return createHash("sha256").update(`${latestRunId ?? "no-run"}|${classes}`).digest("hex").slice(0, 16);
}

export interface StaleFailureResult { failureClasses: string[]; suppressed: boolean; repeats: number; note?: string }

/**
 * A failure-driven allocation may steer the director at most `maxRepeats` consecutive cycles while NOTHING new happened (same
 * latest run, same classes). After that the failure is stale: it has been shown to the director and no run followed, so
 * pinning the allocation on it only produces inspect-only cycles. "verification" is a separate pressure and is kept.
 */
export function suppressStaleFailureAllocation(input: { failureClasses: readonly string[]; signature: string; priorSignatures: readonly string[]; maxRepeats?: number }): StaleFailureResult {
  const maxRepeats = input.maxRepeats ?? 2;
  const real = input.failureClasses.filter((entry) => entry !== "verification");
  let repeats = 0;
  for (let index = input.priorSignatures.length - 1; index >= 0 && input.priorSignatures[index] === input.signature; index -= 1) repeats += 1;
  if (!real.length || repeats < maxRepeats) return { failureClasses: [...input.failureClasses], suppressed: false, repeats };
  return {
    failureClasses: input.failureClasses.filter((entry) => entry === "verification"),
    suppressed: true,
    repeats,
    note: `Failure-driven allocation (${[...new Set(real)].join(", ")}) was shown to the director for ${repeats} consecutive cycle(s) with no new run; treating it as stale so the director proposes runnable work instead of inspecting again.`,
  };
}

/** What the director is told when the controller declares it idle. */
export function idleGuidance(input: { diagnosis: string; lifted?: string; staleFailure?: string }): string {
  return `\n\nDIRECTOR IDLE: ${input.diagnosis}${input.staleFailure ? ` ${input.staleFailure}` : ""}${input.lifted ? ` ${input.lifted}` : ""}\nDo NOT answer "inspect" again. Propose at least one concrete, runnable hypothesis this cycle (include the complete compliance declaration, including dataAccess), or state the exact blocker that makes any experiment impossible. Observations are already in context; further read-only requests will be discarded.`;
}
