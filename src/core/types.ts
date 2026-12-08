import { ComplianceConfigSchema } from "./compliance.js";
import { z } from "zod";

/** Allow complete multi-module implementations while keeping provider payloads bounded. */
export const MAX_IMPLEMENTATION_ARTIFACTS = 64;

/** Bounded environment overrides for reproducible experiments; secrets use dedicated secret refs instead. */
export const ExperimentEnvironmentSchema = z.record(z.string(), z.string().max(4096)).default({}).superRefine((environment, context) => {
  const entries = Object.entries(environment);
  if (entries.length > 64) context.addIssue({ code: z.ZodIssueCode.custom, message: "experiment environment may contain at most 64 variables" });
  for (const [key] of entries) {
    if (!/^[A-Z_][A-Z0-9_]*$/.test(key)) context.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: "environment variable names must use uppercase letters, digits, and underscores" });
    if (/(TOKEN|KEY|SECRET|PASSWORD|COOKIE|AUTH|CREDENTIAL|PASS)/i.test(key)) context.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: "secrets must be supplied through the designated secret mechanism, not experiment environment" });
    if (/^(PATH|HOME|PWD|TMPDIR|TMP|TEMP|SHELL|EVIDRA_)/i.test(key) || key.startsWith("LD_")) context.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: "protected process environment variables cannot be overridden" });
  }
});
export const ExperimentEnvironmentOverridesSchema = z.array(z.object({ name: z.string().trim().min(1).max(120), value: z.string().max(4096) }).strict()).max(64).superRefine((entries, context) => {
  const environment = Object.fromEntries(entries.map(({ name, value }) => [name, value]));
  const seen = new Set<string>();
  for (const [index, { name }] of entries.entries()) {
    if (seen.has(name)) context.addIssue({ code: z.ZodIssueCode.custom, path: [index, "name"], message: "experiment environment override names must be unique" });
    seen.add(name);
  }
  const parsed = ExperimentEnvironmentSchema.safeParse(environment);
  if (!parsed.success) for (const issue of parsed.error.issues) context.addIssue({ ...issue, path: ["environment", ...issue.path] });
});

export const ImplementationArtifactSchema = z.object({
  /** Project-relative, checksum-pinned source artifact; may live under .sota/. */
  path: z.string().trim().min(1).max(1_000),
  sha256: z.string().regex(/^sha256:[a-f0-9]{64}$/i),
  /** Relative path inside the adapter workspace in the isolated worktree. */
  targetPath: z.string().trim().min(1).max(1_000),
}).strict();

export const CompetitionConfigSchema = z.object({
  id: z.string(),
  name: z.string(),
  taskType: z.string(),
  datasetRevision: z.string(),
  metric: z.object({
    name: z.string(),
    direction: z.enum(["minimize", "maximize"]),
    /** Value the campaign is trying to reach; drives goal-progress plateau detection. */
    target: z.number().finite().optional(),
    /** Recent completed runs that must fail to move the best result before the method family counts as plateaued. */
    plateauWindowRuns: z.number().int().min(3).max(50).optional(),
    /** Smallest improvement of the best result that counts as progress (defaults to 5% of the baseline-to-target distance). */
    minimumProgress: z.number().positive().optional(),
  }),
  /** Map proxy metric components to the real evaluator's scores so real feedback can calibrate the proxy. */
  proxyTransfer: z.object({
    /** JSONL of {at, label?, proxy: {metric: value}, external: {score: value}}, relative to the project root. */
    observationsPath: z.string().min(1),
    components: z.array(z.object({
      proxy: z.string().min(1),
      external: z.string().min(1),
      floor: z.number().finite(),
      weight: z.number().finite().positive(),
    })).min(1),
  }).optional(),
  /** Optional non-primary objectives; promotion can require they do not regress. */
  secondaryMetrics: z.array(z.object({
    name: z.string().min(1),
    direction: z.enum(["minimize", "maximize"]),
    minimumDelta: z.number().nonnegative().default(0),
    maximumRegression: z.number().nonnegative().default(0),
  })).default([]),
  evaluator: z.object({
    command: z.array(z.string()),
    estimatorPath: z.string(),
    /** Optional evaluator on data the agents never see. A run becomes the champion only if
     * it improves the primary metric and does not regress on this holdout. */
    holdoutCommand: z.array(z.string()).min(1).optional(),
    /** Environment variable the evaluator reads as its random seed. Replications rerun with a different value; without it (and without a holdout) a replication of a deterministic evaluator adds no evidence. */
    seedEnv: z.string().min(1).optional(),
    /** Optional per-unit score file the evaluator writes (relative to the evaluator cwd): one row per
     * evaluation unit with an id, a score, and optional segment columns. Enables the paired ratchet
     * and loss decomposition. CSV/TSV/JSONL/JSON, or Parquet/Feather when Python pandas is available. */
    unitScores: z.object({
      path: z.string().min(1),
      idColumn: z.string().min(1).optional(),
      scoreColumn: z.string().min(1).optional(),
      segmentColumns: z.array(z.string().min(1)).optional(),
      /** Whether higher unit scores are better; defaults to the primary metric direction. */
      direction: z.enum(["minimize", "maximize"]).optional(),
      /** Python interpreter used for Parquet/Feather; defaults to the evaluator's interpreter when it is Python. */
      python: z.string().min(1).optional(),
      /** Raw outcome log-prob, a fallback predictor's log-prob (e.g. the crowd marginal), and the scale
       * (score = logp / scale): enables cross-fitted shrink-toward-fallback calibration headroom. */
      logpColumn: z.string().min(1).optional(),
      fallbackColumn: z.string().min(1).optional(),
      scaleColumn: z.string().min(1).optional(),
      /** Cluster column for cross-fitting folds (e.g. respondent), so routing/calibration estimates are honest. */
      foldBy: z.string().min(1).optional(),
    }).optional(),
  }),
  /** How a completed run earns the champion slot. */
  ratchet: z.object({
    mode: z.enum(["auto", "scalar", "paired"]).default("auto"),
    confidence: z.number().min(0.5).max(0.999).default(0.95),
    minLowerBound: z.number().finite().default(0),
    iterations: z.number().int().min(100).max(20_000).default(2000),
    minUnits: z.number().int().min(2).default(30),
    /** Resample whole clusters (a segment column such as respondent id) instead of single units. */
    clusterBy: z.string().min(1).optional(),
    trim: z.number().min(0).max(0.45).default(0),
    /** Per-stratum gates: a unit-score segment column (e.g. dataset), the deciding segments, and guard segments. */
    segmentColumn: z.string().min(1).optional(),
    requireSegments: z.array(z.string().min(1)).optional(),
    guardSegments: z.array(z.string().min(1)).optional(),
    /** Gate full evaluation on a paired screen (CI lower bound above minLowerBound). Default: on in paired mode. */
    screenGate: z.boolean().optional(),
  }).optional(),
  /** Launch-path safety: preflight, infra-vs-experiment failures, readiness gating, env contract. */
  launch: z.object({
    /** No-op payload through the exact launch chain (same wrapper, env, cgroup, lock path). Exit 0 = healthy. */
    preflightCommand: z.array(z.string()).min(1).optional(),
    preflightTtlMinutes: z.number().min(0).max(24 * 60).optional(),
    infraExitCodes: z.array(z.number().int()).optional(),
    infraPatterns: z.array(z.string()).optional(),
    systemicFailures: z.number().int().min(2).max(50).optional(),
    systemicWindowMinutes: z.number().min(1).max(24 * 60).optional(),
    quickFailureSeconds: z.number().min(0).optional(),
    /** Self-repair: failures go to a repair agent instead of stopping the campaign. */
    repair: z.object({
      enabled: z.boolean().default(true),
      /** External repairer (reads the evidence pack at $EVIDRA_REPAIR_PACK, prints a JSON action). */
      agentCommand: z.array(z.string()).min(1).optional(),
      /** LLM repairer; defaults to the campaign's executor provider. */
      provider: z.enum(["codex", "claude", "local"]).optional(),
      model: z.string().optional(),
      maxAttempts: z.number().int().min(1).max(10).default(3),
      forbiddenEnv: z.array(z.string()).optional(),
      /** Extra writable roots besides the experiment worktree and the workspace. */
      writableRoots: z.array(z.string()).default([]),
    }).optional(),
    readiness: z.object({
      defaultMarker: z.string().min(1).default("READY"),
      envPaths: z.record(z.string(), z.string()).default({}),
      trusted: z.array(z.string()).default([]),
    }).optional(),
    contract: z.object({
      requiredEnv: z.array(z.string()).default([]),
      devices: z.array(z.string()).default([]),
      timeFile: z.string().optional(),
      localMemoryCapGb: z.number().positive().optional(),
      localCores: z.number().int().positive().optional(),
      hosted: z.object({ memoryGb: z.number().positive().optional(), cpus: z.number().int().positive().optional(), gpu: z.string().optional(), wallSeconds: z.number().positive().optional() }).optional(),
      memorySafetyFraction: z.number().gt(0).max(1).default(0.85),
      wallSafetyFraction: z.number().gt(0).max(1).default(0.85),
      wallScale: z.number().positive().default(1),
      /** Informational: a measured hosted/local wall ratio and where it came from. Recorded, never used to accept. */
      measuredWallRatio: z.object({ value: z.number().positive(), source: z.string().optional() }).optional(),
    }).optional(),
  }).optional(),
  /** Broad exploration: screen several technique classes per round, promote only the best screens. */
  scout: z.object({
    enabled: z.boolean().default(true),
    width: z.number().int().min(2).max(5).default(4),
    promoteTop: z.number().int().min(1).max(5).default(1),
    cooldown: z.number().int().min(0).max(20).default(4),
    minScreenDelta: z.number().finite().default(0),
    maxKnobsPerRound: z.number().int().min(0).max(5).default(1),
    referenceScreenMetric: z.number().finite().optional(),
  }).optional(),
  /** The project's own earlier results (markdown notes, logs): files or globs, imported with `evidra history import`. */
  priorResults: z.array(z.union([z.string(), z.object({ path: z.string().min(1), parser: z.enum(["auto", "table", "bullets", "llm"]).optional() })])).optional(),
  /** Hard rules every idea is reviewed against before it can be screened (see core/compliance.ts). */
  compliance: ComplianceConfigSchema.optional(),
  /** Theory-card ideation: every hypothesis carries its math; a reserved quota screens wild cards. */
  ideation: z.object({
    theoryCards: z.boolean().default(true),
    /** Screens per round (defaults to the scout width). */
    screens: z.number().int().min(1).max(8).optional(),
    /** Share of each round's screens reserved for wild cards. */
    wildQuota: z.number().min(0).max(1).default(0.2),
    /** A wild card must be a screen at most this costly (1 = one reduced screen). */
    wildMaxCost: z.number().positive().default(1),
  }).optional(),
  workspacePath: z.string().optional(),
  baselineCommand: z.array(z.string()).optional(),
  experimentCommand: z.array(z.string()).optional(),
  researchSources: z.array(z.string().url()).default([]),
  /** Named external channels that the research loop should observe and refresh. */
  researchChannels: z.array(z.object({
    kind: z.enum(["rules", "discussion", "leaderboard", "documentation", "paper", "repository", "other"]),
    url: z.string().url(),
    refreshMinutes: z.number().positive().finite().optional(),
  })).default([]),
  evaluatorTimeoutMinutes: z.number().positive().default(60),
  /** Soft, progress-aware campaign budget. The CLI budget is a target; see core/budget-policy.ts. All fields optional. */
  budget: z.object({
    mode: z.enum(["soft", "hard"]).default("soft"),
    windDownFraction: z.number().min(0.1).max(1).default(0.85),
    ceilingFraction: z.number().min(1).max(5).default(1.5),
    tokenCeilingFraction: z.number().min(1).max(5).default(1.5),
    stagnationCycles: z.number().int().min(2).default(8),
    minEvaluatedExperiments: z.number().int().min(1).default(6),
    idleGraceCycles: z.number().int().min(1).default(3),
    improvementWindow: z.number().int().min(1).default(3),
    slideStepFraction: z.number().min(0.01).max(1).default(0.1),
    highPriorScore: z.number().default(0.6),
    /** How many near-miss candidates besides the champion get a closing holdout run. Default 3. */
    closingNearMisses: z.number().int().min(0).max(10).default(3),
  }).optional(),
  /** Optional hook invoked on new champion, wind-down start, budget slide, campaign finished and blocked-on-human. */
  notify: z.object({
    command: z.array(z.string().min(1)).min(1),
    timeoutSeconds: z.number().positive().default(60),
  }).optional(),
  submission: z.object({
    platform: z.enum(["manual", "kaggle", "command", "http"]).default("manual"),
    source: z.enum(["prediction", "workspace"]).default("prediction"),
    competition: z.string().optional(),
    predictionFile: z.string().optional(),
    workingDirectory: z.string().optional(),
    /** Workspace-relative immutable files consumed by a submission command. */
    artifactPaths: z.array(z.string().min(1)).default([]),
    submitCommand: z.array(z.string()).optional(),
    scoreCommand: z.array(z.string()).optional(),
    submitUrl: z.string().url().optional(),
    scoreUrl: z.string().url().optional(),
    /** Name of an environment variable holding the bearer token; never store the token itself. */
    authEnv: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/).optional(),
    fileField: z.string().min(1).max(80).default("file").optional(),
    /** Run inside the best validated experiment's worktree when a campaign ends, so the
     * autonomous run itself writes the final submission files. */
    /** Runs in the champion's worktree at wind-down / campaign end with EVIDRA_CHAMPION_DIR, EVIDRA_CHAMPION_WEIGHTS,
     * EVIDRA_CHAMPION_EXPERIMENT and EVIDRA_FINAL_DIR in its environment. It must build artifacts only; it never submits. */
    finalizeCommand: z.array(z.string().min(1)).min(1).optional(),
    finalizeTimeoutMinutes: z.number().positive().finite().default(120).optional(),
    /** How many leading candidates to re-score with the current evaluator before choosing the final one. */
    finalizeRescoreTop: z.number().int().min(1).max(10).default(3).optional(),
  }).optional(),
  submissionPolicy: z.object({
    requireHumanApproval: z.boolean().default(true),
    minimumInformationValue: z.number().nonnegative().default(0),
    minimumLocalConfidence: z.number().min(0).max(1).default(0),
    rejectIfLeakageFlagged: z.boolean().default(true),
    reserveForFinalEnsemble: z.number().int().nonnegative().default(0),
    minimumHoursBetweenSubmissions: z.number().nonnegative().default(0),
    totalLimit: z.number().int().positive().optional(),
    dailyLimit: z.number().int().positive().optional(),
  }).optional(),
  execution: z.object({
    matrixRequired: z.boolean().default(false),
    /** Secret-free, reproducible environment passed to isolated experiment workers. */
    environment: ExperimentEnvironmentSchema,
    smokeCommand: z.array(z.string()).min(1).optional(),
    reducedValidationCommand: z.array(z.string()).min(1).optional(),
    reducedPromotion: z.object({
      enabled: z.boolean().default(false),
      minimumDelta: z.number().default(0),
      tolerance: z.number().nonnegative().default(0),
    }).optional(),
    verificationCommand: z.array(z.string()).min(1).optional(),
    verificationCommands: z.array(z.array(z.string()).min(1)).min(1).optional(),
    requiredArtifacts: z.array(z.string()).default([]),
    /** Experiments that may run at once; set when the evaluator offloads compute to a remote
     * backend, so a local executor is not the bottleneck. Defaults to the executor's ceiling. */
    maxParallelExperiments: z.number().int().min(1).max(8).optional(),
    /** Workspace-relative datasets staged into isolated experiment worktrees. */
    dataPaths: z.array(z.string().min(1)).default([]),
    /** Immutable workspace-local files needed by evaluators but absent from Git worktrees. */
    supportFiles: z.array(z.string().min(1)).default([]),
    /** Workspace-relative paths (for example ".venv", "runs", "data") that are git-ignored in the main checkout
     * but needed by the evaluator. Each is symlinked from the main checkout into every experiment worktree,
     * not copied, so large environments and datasets are shared. */
    worktreeLinks: z.array(z.string().min(1)).default([]),
    /** The evaluator's memory cap, for example "6G" (the systemd-run MemoryMax of the evaluator wrapper). Shown to the director
     * and used to classify out-of-memory kills as resource_exceeded rather than infrastructure or a refuted idea. */
    memoryHint: z.string().min(1).optional(),
    /** Long-training experiments. A hypothesis with needsTraining: true is trained first by this command (run in the experiment
     * worktree, detached, resumable from trainCheckpointDir), and only then screened and evaluated with the trained output passed
     * to the evaluator through the trainOutputEnv variable (default EV_WEIGHTS). "{checkpointDir}" and "{experimentId}" are substituted in the argv. */
    trainCommand: z.array(z.string()).min(1).optional(),
    /** Wall-clock budget across all resumes of one training job. Default 180. */
    trainTimeoutMinutes: z.number().positive().max(7 * 24 * 60).optional(),
    trainResources: z.object({
      /** A GPU job (default true) holds the single GPU lock: two such jobs never overlap. */
      gpu: z.boolean().optional(),
      /** Memory cap such as "24G" (systemd MemoryMax when systemd-run --user is available). */
      memory: z.string().min(1).optional(),
    }).optional(),
    /** Workspace-relative base for checkpoints; each experiment gets <base>/<experimentId> (kept outside the pruned worktrees). Default: inside .sota/training. */
    trainCheckpointDir: z.string().min(1).optional(),
    /** Environment variable that carries the trained output (checkpoint dir, or dir/trainOutputFile) to the reduced and full evaluators. */
    trainOutputEnv: z.string().regex(/^[A-Z_][A-Z0-9_]*$/).optional(),
    /** File inside the checkpoint dir that a finished training must have written (for example "final.pt"). Exit 0 without it is a training failure. */
    trainOutputFile: z.string().min(1).optional(),
    /** Automatic resumes after the job vanished (reboot, kill) before it is declared failed (default 6). */
    trainMaxResumes: z.number().int().min(0).max(50).optional(),
    /** Run the evaluator in a throwaway worktree before the first experiment and after any competition.json change. Default on. */
    evaluatorPreflight: z.boolean().optional(),
    /** Also run evaluator.command (a full evaluation, possibly slow) in the pre-flight when a reducedValidationCommand exists. Default off. */
    preflightFull: z.boolean().optional(),
  }).optional(),
  validation: z.object({
    primarySplit: z.string().min(1).default("mini"),
    folds: z.array(z.number().int().nonnegative()).min(1).default([0]),
    seeds: z.array(z.number().int()).min(1).default([0, 1, 2]),
    secondarySplits: z.array(z.string().min(1)).default([]),
  }).optional(),
}).superRefine((config, context) => {
  const names = new Set([config.metric.name]);
  for (const [index, objective] of config.secondaryMetrics.entries()) {
    if (names.has(objective.name)) context.addIssue({ code: z.ZodIssueCode.custom, path: ["secondaryMetrics", index, "name"], message: "metric objective names must be unique and cannot duplicate the primary metric" });
    names.add(objective.name);
  }
});

export type CompetitionConfig = z.infer<typeof CompetitionConfigSchema>;

export const HypothesisSchema = z.object({
  id: z.string(),
  title: z.string(),
  mechanism: z.string(),
  falsificationTest: z.string().trim().min(1),
  expectedDelta: z.number(),
  status: z.enum(["proposed", "testing", "supported", "rejected", "inconclusive"]),
});

export type Hypothesis = z.infer<typeof HypothesisSchema>;

export const ResearchHypothesisSchema = z.object({
  title: z.string().min(1),
  formulationFamily: z.string().min(1).max(80).default("unspecified"),
  /** Theory card (see core/theory-cards.ts); validated before compute when ideation.theoryCards is on. */
  theoryCard: z.unknown().optional(),
  /** Self-declared design contrast, used for exploration scheduling, never proof. */
  architectureChange: z.object({
    baseline: z.object({ representation: z.string().trim().min(1).max(500), predictionMechanism: z.string().trim().min(1).max(500), learningObjective: z.string().trim().min(1).max(500), generalizationAssumption: z.string().trim().min(1).max(500) }),
    proposed: z.object({ representation: z.string().trim().min(1).max(500), predictionMechanism: z.string().trim().min(1).max(500), learningObjective: z.string().trim().min(1).max(500), generalizationAssumption: z.string().trim().min(1).max(500) }),
  }).optional(),
  outcomeType: z.enum(["metric", "artifact", "proof", "behavior", "system", "other"]).default("metric"),
  implementationMode: z.enum(["modify", "verify"]).default("modify"),
  /** Secret-free per-experiment parameter overrides passed to the isolated executor. */
  experimentEnvironment: ExperimentEnvironmentOverridesSchema.optional(),
  expectedOutcome: z.string().trim().min(1).optional(),
  mechanism: z.string().min(1),
  /** Conditions that must hold for the mechanism or transfer claim to be plausible. */
  assumptions: z.array(z.string().trim().min(1).max(1_000)).max(8).default([]),
  evidence: z.array(z.string()).default([]),
  /** Durable source IDs supporting the literature-derived evidence above. */
  evidenceSourceIds: z.array(z.string().min(1)).max(8).default([]),
  /** Exact durable hypothesis IDs used as parents for an evolutionary offspring. */
  parentHypothesisIds: z.array(z.string().min(1)).max(2).default([]),
  /** Context required when a hypothesis adapts a literature-derived method. */
  sourceAdaptation: z.object({
    sourceTitle: z.string().min(1).max(300),
    section: z.string().min(1).max(300).optional(),
    repository: z.string().url().optional(),
    originalSetting: z.string().min(1).max(1_000),
    competitionDifference: z.string().min(1).max(1_000),
    expectedFailureModes: z.array(z.string().min(1).max(300)).min(1).max(8),
  }).optional(),
  /** Optional checksum-pinned implementation seed copied into the isolated candidate worktree. */
  implementationSource: z.object({
    path: z.string().trim().min(1).max(1_000),
    sha256: z.string().regex(/^sha256:[a-f0-9]{64}$/i),
    /** Optional adapter-workspace-relative candidate destination. */
    targetPath: z.string().trim().min(1).max(1_000).nullable().optional(),
  }).nullable().optional(),
  /** Additional immutable inputs needed to implement a hypothesis, staged only by exact hash. */
  implementationArtifacts: z.array(ImplementationArtifactSchema).max(MAX_IMPLEMENTATION_ARTIFACTS).default([]).superRefine((artifacts, context) => {
    const targets = new Set<string>();
    for (const [index, artifact] of artifacts.entries()) {
      const normalized = artifact.targetPath.replaceAll("\\", "/").replace(/\/+$/, "");
      if (normalized.startsWith("/") || normalized.split("/").some((part) => part === ".." || part === ".")) {
        context.addIssue({ code: z.ZodIssueCode.custom, path: [index, "targetPath"], message: "implementation artifact target must stay inside the adapter workspace" });
      }
      if (targets.has(normalized)) context.addIssue({ code: z.ZodIssueCode.custom, path: [index, "targetPath"], message: "implementation artifact target paths must be unique" });
      targets.add(normalized);
    }
  }),
  /** Executable, bounded verification steps for non-metric outcomes in generic research. */
  verificationCommands: z.array(z.array(z.string().trim().min(1).max(2_000)).min(1).max(32)).max(4).default([]),
  proposedChange: z.string().min(1),
  falsificationTest: z.string().trim().min(1),
  expectedMetricDelta: z.object({ low: z.number(), median: z.number(), high: z.number() }).default({ low: 0, median: 0, high: 0 }).superRefine((forecast, context) => {
    if (forecast.low > forecast.median) context.addIssue({ code: z.ZodIssueCode.custom, path: ["low"], message: "must be less than or equal to median" });
    if (forecast.median > forecast.high) context.addIssue({ code: z.ZodIssueCode.custom, path: ["high"], message: "must be greater than or equal to median" });
  }),
  computeCostGpuHours: z.number().nonnegative().default(0),
  /** The idea is a trained model: Evidra runs execution.trainCommand (detached, resumable) before evaluating. */
  needsTraining: z.boolean().default(false),
  implementationRisk: z.enum(["low", "medium", "high"]).default("medium"),
  leakageRisk: z.enum(["low", "medium", "high"]).default("low"),
  dependencies: z.array(z.string()).default([]),
  ablationFactors: z.array(z.object({
    id: z.string().min(1).max(80),
    key: z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]{0,80}$/),
    label: z.string().min(1).max(160),
    disabledValue: z.unknown(),
  })).max(8).default([]),
}).superRefine((hypothesis, context) => {
  const verificationCommands = new Set<string>();
  for (const [index, command] of hypothesis.verificationCommands.entries()) {
    const key = JSON.stringify(command);
    if (verificationCommands.has(key)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["verificationCommands", index],
        message: "verification commands must be exact-unique; duplicate commands are not independent evidence",
      });
    }
    verificationCommands.add(key);
  }
  if (hypothesis.outcomeType !== "metric" && !hypothesis.expectedOutcome) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["expectedOutcome"],
      message: "non-metric outcomes require an explicit expectedOutcome",
    });
  }
  if (hypothesis.sourceAdaptation && hypothesis.evidenceSourceIds.length === 0) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["evidenceSourceIds"],
      message: "sourceAdaptation requires at least one durable evidenceSourceId",
    });
  }
});

export const ResearchDecisionSchema = z.object({
  phase: z.enum(["orientation", "baseline", "data_audit", "validation", "hypothesis", "implementation", "evaluation", "replication", "promotion"]).default("hypothesis"),
  goalStatus: z.enum(["active", "blocked", "met"]).default("active"),
  decision: z.enum(["inspect", "propose", "run", "replicate", "stop"]),
  bottleneck: z.string().min(1),
  rationale: z.string().min(1),
  hypotheses: z.array(ResearchHypothesisSchema).max(5),
  searchOperator: z.enum(["greedy", "ucb_portfolio", "evolutionary", "mcts", "ablation", "combination", "replication", "audit"]).default("ucb_portfolio"),
  selectedHypothesis: z.string().nullable(),
  nextAction: z.string().min(1),
  toolCalls: z.array(z.object({
    name: z.string().min(1),
    arguments: z.record(z.unknown()).default({}),
  })).max(8).default([]),
});

export type ResearchDecision = z.infer<typeof ResearchDecisionSchema>;

export const ResearchPhaseSchema = z.enum(["orientation", "baseline", "data_audit", "validation", "hypothesis", "implementation", "evaluation", "replication", "promotion"]);
export type ResearchPhase = z.infer<typeof ResearchPhaseSchema>;

export const PhaseGoalSchema = z.object({
  id: z.string().min(1),
  /** Stable objective identity so separate campaigns cannot share phase evidence. */
  goalSetId: z.string().min(1).optional(),
  phase: ResearchPhaseSchema,
  title: z.string().min(1),
  objective: z.string().min(1),
  completionCriteria: z.array(z.string().min(1)).min(1),
  status: z.enum(["pending", "active", "blocked", "met"]).default("pending"),
  evidenceIds: z.array(z.string()).default([]),
  attempts: z.number().int().nonnegative().default(0),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type PhaseGoal = z.infer<typeof PhaseGoalSchema>;

export const ResearchEdgeSchema = z.object({
  id: z.string().min(1),
  fromId: z.string().min(1),
  toId: z.string().min(1),
  relation: z.enum(["supports", "contradicts", "depends_on", "replicates", "supersedes", "derived_from", "invalidated_by", "diverse_from"]),
  confidence: z.number().min(0).max(1).default(0.5),
  evidenceIds: z.array(z.string()).default([]),
});

export type ResearchEdge = z.infer<typeof ResearchEdgeSchema>;

export const EvidenceClaimSchema = z.object({
  id: z.string().min(1),
  statement: z.string().min(1),
  scope: z.string().min(1),
  confidence: z.number().min(0).max(1),
  sourceType: z.enum(["observation", "run", "review", "literature", "external_source", "external_score"]),
  sourceId: z.string().min(1),
  status: z.enum(["active", "superseded", "invalidated"]).default("active"),
});

export type EvidenceClaim = z.infer<typeof EvidenceClaimSchema>;

export const ResearchSourceSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  url: z.string().url(),
  retrievedAt: z.string().datetime(),
  contentHash: z.string().min(1),
  status: z.enum(["active", "superseded", "invalidated"]).default("active"),
  license: z.string().optional(),
  evidenceClass: z.enum(["scholarly", "official", "implementation", "discovery"]).optional(),
  qualityScore: z.number().min(0).max(1).optional(),
  claims: z.array(z.string()).default([]),
});

export type ResearchSource = z.infer<typeof ResearchSourceSchema>;

export const PriorityInputSchema = z.object({
  probabilityOfSuccess: z.number().min(0).max(1),
  expectedDelta: z.number(),
  informationValue: z.number().nonnegative(),
  diversityValue: z.number().nonnegative(),
  gpuCost: z.number().nonnegative(),
  llmCost: z.number().nonnegative(),
  engineeringCost: z.number().nonnegative(),
  risk: z.number().nonnegative(),
});

export type PriorityInput = z.infer<typeof PriorityInputSchema>;

export const ExperimentSchema = z.object({
  id: z.string(),
  hypothesisId: z.string(),
  parentCommit: z.string(),
  worktreePath: z.string(),
  command: z.array(z.string()),
  status: z.enum(["proposed", "scheduled", "running", "completed", "failed", "invalid"]),
});

export type Experiment = z.infer<typeof ExperimentSchema>;

export const ExperimentExecutorKindSchema = z.enum(["local", "container", "modal", "slurm"]);
export type ExperimentExecutorKind = z.infer<typeof ExperimentExecutorKindSchema>;

export const ExperimentManifestSchema = z.object({
  schemaVersion: z.number().int().positive().default(1),
  id: z.string().min(1),
  parent: z.string().nullable().default(null),
  parentHypothesisIds: z.array(z.string().min(1)).max(2).default([]),
  hypothesisId: z.string().min(1),
  outcomeType: z.enum(["metric", "artifact", "proof", "behavior", "system", "other"]).default("metric"),
  implementationMode: z.enum(["modify", "verify"]).default("modify"),
  gitCommit: z.string().min(1),
  datasetVersion: z.string().min(1),
  splitVersion: z.string().min(1),
  change: z.object({ configPatch: z.record(z.string(), z.unknown()) }),
  resources: z.object({ executor: ExperimentExecutorKindSchema, image: z.string().min(1).optional(), gpu: z.string().optional(), timeoutMinutes: z.number().positive(), environment: ExperimentEnvironmentSchema, earlyStopping: z.object({ enabled: z.boolean(), metric: z.string().min(1), direction: z.enum(["minimize", "maximize"]), warmupSteps: z.number().int().nonnegative(), patience: z.number().int().positive(), minimumImprovement: z.number().nonnegative(), reference: z.array(z.object({ step: z.number().finite(), metric: z.number().finite() })).default([]) }).optional() }),
  evaluation: z.object({ folds: z.array(z.number().int().nonnegative()), seeds: z.array(z.number().int()), requiredArtifacts: z.array(z.string()), matrixRequired: z.boolean().default(false), metrics: z.array(z.object({ name: z.string().min(1), direction: z.enum(["minimize", "maximize"]), minimumDelta: z.number().nonnegative().default(0), maximumRegression: z.number().nonnegative().default(0) })).default([]), verificationCommand: z.array(z.string()).min(1).optional(), verificationCommands: z.array(z.array(z.string()).min(1)).min(1).optional() }).superRefine((evaluation, context) => {
    const metricNames = new Set<string>();
    for (const [index, metric] of evaluation.metrics.entries()) {
      if (metricNames.has(metric.name)) context.addIssue({ code: z.ZodIssueCode.custom, path: ["metrics", index, "name"], message: "metric objective names must be unique" });
      metricNames.add(metric.name);
    }
    const commands = [
      ...(evaluation.verificationCommand ? [evaluation.verificationCommand] : []),
      ...(evaluation.verificationCommands ?? []),
    ];
    const seen = new Set<string>();
    for (const command of commands) {
      const key = JSON.stringify(command);
      if (seen.has(key)) {
        context.addIssue({ code: z.ZodIssueCode.custom, path: ["verificationCommands"], message: "verification commands must be exact-unique; duplicate commands are not independent evidence" });
      }
      seen.add(key);
    }
  }),
  acceptance: z.object({ minimumPrimaryDelta: z.number(), maximumRegressionShift: z.number(), requireReplication: z.boolean(), requireExternalScore: z.boolean().default(false), largeGainThreshold: z.number().positive().optional() }),
  searchOperator: z.string().min(1).default("ucb_portfolio"),
  createdAt: z.string().datetime(),
});

export type ExperimentManifest = z.infer<typeof ExperimentManifestSchema>;

export const RunResultSchema = z.object({
  runId: z.string(),
  status: z.enum(["completed", "failed", "orphaned", "cancelled"]),
  exitCode: z.number().int(),
  durationSeconds: z.number().nonnegative(),
  metrics: z.record(z.string(), z.number().finite()).default({}),
  metricsByFold: z.record(z.string(), z.array(z.number().finite())).default({}),
  learningCurve: z.array(z.object({ step: z.number().finite(), metric: z.number().finite() })).optional(),
  /** Distinct values emitted for one metric; completed runs with unresolved primary conflicts are invalid. */
  metricConflicts: z.array(z.object({ name: z.string().min(1), values: z.array(z.number().finite()).min(2) })).optional(),
  subgroupDeltas: z.array(z.number().finite()).default([]),
  matrix: z.array(z.object({ fold: z.number().int().nonnegative(), seed: z.number().int(), metrics: z.record(z.string(), z.number().finite()) })).optional(),
  artifacts: z.record(z.string(), z.string()).default({}),
  verification: z.object({ declared: z.number().int().nonnegative(), executed: z.number().int().nonnegative(), passed: z.number().int().nonnegative(), failed: z.number().int().nonnegative(), independent: z.boolean(), formalDeclared: z.number().int().nonnegative().optional(), formalPassed: z.number().int().nonnegative().optional(), details: z.array(z.object({ kind: z.string(), evidence: z.string(), summary: z.string(), semanticMarker: z.string().optional() })).optional() }).superRefine((verification, context) => {
    if (verification.executed > verification.declared) context.addIssue({ code: z.ZodIssueCode.custom, path: ["executed"], message: "executed verifiers cannot exceed declared verifiers" });
    if (verification.passed + verification.failed !== verification.executed) context.addIssue({ code: z.ZodIssueCode.custom, path: ["passed"], message: "passed plus failed verifiers must equal executed verifiers" });
    if (verification.declared < 2 && verification.independent) context.addIssue({ code: z.ZodIssueCode.custom, path: ["independent"], message: "independent verification requires at least two declared verifiers" });
  }).optional(),
  stdout: z.string().optional(),
  stderr: z.string().optional(),
  command: z.array(z.string()).optional(),
  cwd: z.string().optional(),
  failureClass: z.enum(["cuda_oom", "memory_exhausted", "transient_cloud", "data_missing", "nan_loss", "dependency", "timeout", "early_stopped", "corrupt_artifact", "invalid_metric", "code_regression", "auth", "rate_limit", "disk", "sandbox", "unknown"]).optional(),
});

export type RunResult = z.infer<typeof RunResultSchema>;

export const EvidenceGateSchema = z.object({
  validCommit: z.boolean(),
  datasetMatch: z.boolean(),
  splitMatch: z.boolean(),
  outputsComplete: z.boolean(),
  predictionsValid: z.boolean(),
  metricsRecomputed: z.boolean(),
  leakageAuditPassed: z.boolean(),
  reviewerApproved: z.boolean(),
  verifiersPassed: z.boolean().default(true),
  evaluationCoverage: z.boolean().default(true),
});

export type EvidenceGate = z.infer<typeof EvidenceGateSchema>;

export interface AgentTask {
  role: string;
  objective: string;
  context: Record<string, unknown>;
  outputSchema?: string;
}

export interface AgentResult {
  provider: string;
  model?: string;
  threadId?: string;
  output: unknown;
  usage?: { inputTokens?: number; outputTokens?: number; cachedInputTokens?: number; cacheWriteInputTokens?: number; reasoningOutputTokens?: number };
}

export interface ResearchAgent {
  run(task: AgentTask): Promise<AgentResult>;
}

export interface ExperimentExecutor {
  run(experiment: Experiment): Promise<{
    status: "completed" | "failed";
    exitCode: number;
    durationMs: number;
    artifacts: string[];
  }>;
}

export interface ProcessResult {
  command: string[];
  cwd: string;
  exitCode: number;
  durationMs: number;
  stdout: string;
  stderr: string;
}
