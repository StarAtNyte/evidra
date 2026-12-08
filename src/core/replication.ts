import type { CompetitionConfig } from "./types.js";

/**
 * A replication must add evidence. Re-running a deterministic evaluator on the same data reproduces the
 * identical score and interval, so a replication is only a confirmation when something independent changes:
 *  - seed_rerun: the experiment declares a seed environment variable; the rerun uses a different seed.
 *  - disjoint_holdout: no seed, but evaluator.holdoutCommand scores data the dev split never saw; the
 *    replication is judged on that holdout, with a different paired-bootstrap seed.
 *  - deterministic: neither exists. The rerun is recorded as adding no evidence.
 */
export type ReplicationMode = "seed_rerun" | "disjoint_holdout" | "deterministic";

export interface ReplicationPlan {
  mode: ReplicationMode;
  /** False when the rerun cannot be independent: it must not count as confirmation. */
  independent: boolean;
  seedEnv?: string;
  seedValue?: string;
  /** Paired-bootstrap seed for this replication; always differs from the original's. */
  bootstrapSeed: number;
  useHoldout: boolean;
  note: string;
}

export const DEFAULT_BOOTSTRAP_SEED = 20260917;
export const DETERMINISTIC_NOTE = "deterministic evaluator: replication adds no evidence";

/** The environment variable that seeds the evaluator, from competition config or an env entry named like *SEED. */
export function seedEnvName(config: Pick<CompetitionConfig, "evaluator" | "execution">, parentEnvironment: Record<string, string> | undefined): string | undefined {
  const declared = (config.evaluator as { seedEnv?: unknown }).seedEnv;
  if (typeof declared === "string" && declared.trim()) return declared.trim();
  return Object.keys(parentEnvironment ?? {}).find((name) => /(^|_)SEED$/i.test(name));
}

export function planReplication(config: Pick<CompetitionConfig, "evaluator" | "execution">, parent: { environment?: Record<string, string>; bootstrapSeed?: number }, now: number = Date.now()): ReplicationPlan {
  const original = parent.bootstrapSeed ?? DEFAULT_BOOTSTRAP_SEED;
  const bootstrapSeed = (original + 1 + (now % 1_000_003)) % 2_147_483_647;
  const seedEnv = seedEnvName(config, parent.environment);
  if (seedEnv) {
    const previous = Number(parent.environment?.[seedEnv]);
    const seedValue = String(((Number.isFinite(previous) ? Math.trunc(previous) : 0) + 1 + (now % 100_000)));
    return { mode: "seed_rerun", independent: true, seedEnv, seedValue, bootstrapSeed, useHoldout: false, note: `independent rerun with ${seedEnv}=${seedValue} (original ${parent.environment?.[seedEnv] ?? "unset"}) and a different paired-bootstrap seed` };
  }
  if (config.evaluator.holdoutCommand) {
    return { mode: "disjoint_holdout", independent: true, bootstrapSeed, useHoldout: true, note: "no seed variable declared: re-evaluated on the disjoint hidden holdout with a different paired-bootstrap seed" };
  }
  return { mode: "deterministic", independent: false, bootstrapSeed, useHoldout: false, note: DETERMINISTIC_NOTE };
}

export function replicationReason(plan: ReplicationPlan | undefined, reason: string): string {
  return plan ? `[replication ${plan.mode}${plan.independent ? "" : ", NOT independent"}: ${plan.note}] ${reason}` : reason;
}
