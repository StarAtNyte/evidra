#!/usr/bin/env node
import { discoveryCadence, verificationRuntimeGuidance, incompleteVerificationProposal } from "./core/discovery-cadence.js";
import { architectureNovelty } from "./core/architecture-search.js";
import { formatHarnessFeedback, parseHarnessFeedbackRole, projectHarnessFailureFeedback } from "./core/harness-feedback.js";
import { workspaceBackupDestination } from "./core/backup-path.js";
import { reconcileRemoteExperiment } from "./core/remote-reconciliation.js";
import { Command } from "commander";
import { appendFileSync, copyFileSync, rmSync, mkdirSync, writeFileSync, existsSync, readFileSync, readdirSync, statSync, realpathSync, openSync, closeSync } from "node:fs";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { spawn, spawnSync } from "node:child_process";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { externalActionNeedsReconciliation, ResearchStore, queueEffectivePriority, routineRetryDelaySeconds } from "./core/store.js";
import { externalScoreEvidenceContext, hashExternalArtifact } from "./core/submission-feedback.js";
import { campaignEvidenceConflictCounts, mergeCampaignToolFailures, recordsForCampaign } from "./core/campaign-scope.js";
import { materializeExternalScoreSources, materializeResearchDecision } from "./core/research-graph.js";
import { formatResearchStarterBriefs, RESEARCH_STARTER_BRIEFS } from "./core/research-starters.js";
import { createExperimentManifest, createReplicationManifest, manifestSummary } from "./core/experiment-manifest.js";
import { activePhaseGoal, auditPhaseGoalGate, definePhaseGoals, evaluatePhaseGoalEvidence, formatPhaseGateGuidance, formatResearchStagePlan, formatStagnationPause, phaseGateDeferral, type PhaseGoalGate, phaseCompletionCriteriaForAudit, phaseGoalCanAdvance, phaseGoalCycleAudit, phaseGoalEventsSince, phaseGoalRecordsSince, phaseGoalSetId, phaseGoalsForCurrentSet, phaseGoalsForMode, researchStageProgress, RESEARCH_STAGE_PLAN } from "./core/phase-goals.js";
import { ExperimentManifestSchema, PhaseGoalSchema, RunResultSchema, type ExperimentExecutorKind } from "./core/types.js";
import { competitionIdForMode, competitionManifestForInitialization, declaredEvaluatorCommand, hasPlaceholderEvaluator, loadCompetitionAdapter, PLACEHOLDER_EVALUATOR_GUIDANCE } from "./competitions/adapters.js";
import { auditData, DATA_AUDIT_VERSION, dataAuditFingerprint, dataAuditManifestFingerprint } from "./core/data-audit.js";
import { createValidationPolicy, validationPolicyContract, ValidationPolicySchema, writeValidationPolicy } from "./core/validation-policy.js";
import { reconcileValidationPolicyLock, STALE_VALIDATION_LOCK_COMMANDS } from "./core/validation-reconcile.js";
import { distributionObservationsFromFeedback, estimateDistributionBeliefs, type ExternalValidationObservation } from "./core/distribution-beliefs.js";
import { advanceExecutionStage, createExecutionPlan, validateExecutionContract, verificationOnlyHasEvidence, verificationSourcePinError, type ExecutionStage } from "./core/execution-stages.js";
import { missingVerificationScripts, planVerificationExecution } from "./core/verification-execution.js";
import { canonicalSourceUrl, retrieveSource, searchResearchSources, sourceClaimRecords, sourceClaims, sourceFrontier, sourceSearchText, sourceIsFresh, SOURCE_SEARCH_RANKING_VERSION } from "./core/sources.js";
import { competitionChangeGuidance, competitionResearchClaimType, competitionResearchSources, competitionSourceChange, competitionSourceRefreshMs, type CompetitionChangeEvent } from "./core/competition-sources.js";
import { extractCompetitionInsights } from "./core/competition-insights.js";
import { dashboardHtml, dashboardSnapshot, paintingJobsSnapshot } from "./core/dashboard.js";
import { workbenchHtml } from "./core/dashboard-web.js";
import { pauseForGoalAlignment } from "./core/goal-alignment.js";
import { parseLiteratureBenchmarkInput, scoreLiteratureBenchmark } from "./core/literature-bench.js";
import { parseAutoResearchBenchEvaluation } from "./core/autoresearch-bench.js";
import { prepareSubmission, submissionValidationScores, validateSubmissionBundle } from "./core/submissions.js";
import { externalSubmissionId, parseSubmissionScore, pollSubmissionScore, submissionConfigForWorktree, submitApprovedBundle } from "./core/submission-adapters.js";
import { evaluateSubmissionPolicy } from "./core/submission-policy.js";
import { renderTimeline } from "./core/timeline.js";
import { activeContradictionEdges, latestSourcePayloads, researchMemoryContext } from "./core/research-context.js";
import { detectStagnation } from "./core/stagnation.js";
import { assessGoalProgress, stalledPivotCycles } from "./core/progress.js";
import { appendTransferObservation, calibrateProxyTransfer, expectedExternalScore, proxyTransferGuidance, readTransferObservations, type ProxyTransferCalibration } from "./core/proxy-transfer.js";
import { assessStopPolicy } from "./core/stop-policy.js";
import { classifyVerifier } from "./core/formal-verification.js";
import { detectRouteDrift } from "./core/drift-detection.js";
import { experimentReplayDecision, recoveryDelay, recoveryPlan, recoveryRouteDirective } from "./core/recovery.js";
import { activeCampaignTaskIds, campaignElapsedMinutes, campaignRemainingMs, campaignRuntimeFingerprint, campaignRuntimeMatchesExceptAutonomy, extendCampaignBudget, nextCampaignCycle, parseRoleTokenBudgets, pauseCampaign, pauseCampaignForBudget, readCampaignCheckpoint, readDurableCampaignRuntime, recoverCompletedBudgetPause, recoverFalseBudgetExhaustion, researchTurnTimeoutMs, resolveCampaignMode, resumeCampaign, serializeRoleTokenBudgets, withCampaignCheckpoint, type CampaignCheckpoint, type CampaignCheckpointStep, type CampaignRuntimeConfig } from "./core/campaign.js";
import { runReducedValidation } from "./core/stage-executor.js";
import { auditExperiment, auditExperimentSubtask, externalScoreObservedForExperiment, independentReplicationObserved, refreshAuditWithExternalScore, refreshExperimentAudit, validateEvaluationMatrix } from "./core/validation.js";
import { alignResearchDecisionPhase, auditResearchDecision, downgradeUnauditedDecision } from "./core/decision-auditor.js";
import { applyIndependentReplicationEvidence, comparisonFamilySize, evaluateValidationAcceptance } from "./core/validation-engine.js";
import { renderReport, writeReport, type ReportKind } from "./core/reports.js";
import { processFailureResult, runProcess } from "./core/process.js";
import { persistExecutionStageResult } from "./core/stage-executor.js";
import { availableResearchTools, executeResearchTool } from "./core/tools.js";
import { externalToolStatus, loadExternalResearchTools, recordExternalToolHealth, setExternalToolStatus } from "./core/external-tools.js";
import { projectVerifiedSubtaskState } from "./core/subtask-state.js";
import { advanceTraining, buildTrainingSpec, cancelTraining, listTraining, readTraining, resumeSuspendedTraining, submitTraining, trainingBriefs, trainingElapsedSeconds, trainingFailureEvidence, trainingLogTail } from "./core/training.js";
import { classifyProcessFailure, executorFor, mergeEvaluatorResult, parseMetricOutput, prepareExperimentEnvironment, prepareWorkerHome, safeWorkerEnvironment, sessionBusEnvironment, validateRunMetrics } from "./core/executors.js";
import { rankFinalCandidates, runCampaignFinalize, type FinalCandidate } from "./core/finalize.js";
import { packEvidence } from "./core/evidence-pack.js";
import { sha256File } from "./core/evidence.js";
import { preserveInterruptedImplementation, captureImplementationSnapshot, captureVerificationSourcePin, implementationChanged, implementationEditRetryPrompt, implementationRetryPrompt, resolveImplementationPaths, seedImplementationArtifacts, seedImplementationSource, seedVerificationImplementation, verifyImplementationSnapshot, type ImplementationSnapshot, type PinnedImplementationArtifact } from "./core/implementation-guard.js";
import { captureEnvironment } from "./core/environment.js";
import { planPreflightCommands, formatPreflightReport, type PreflightCommand, type PreflightCommandResult } from "./core/preflight-plan.js";
import { ensureWorktree, worktreeBasePath } from "./core/worktree.js";
import { assessBudget, durableControllerFields, firstRecordedBudgetMinutes, reconcileSoftBudget, resolveBudgetSettings, type SoftBudgetState } from "./core/budget-policy.js";
import { allocationFailureSignature, idleGuidance, suppressStaleFailureAllocation, type IdleIntervention } from "./core/idle-policy.js";
import { collectHandoff, countEvaluatedExperiments, handoffPath, finalReportPath, progressCounters, readCycleHistory, readHandoff, topOpenPriorScore, writeHandoff } from "./core/handoff.js";
import { resumeFromHandoff } from "./core/handoff-resume.js";
import { championEnvironment, runNotify, type NotifyEvent } from "./core/hooks.js";
import { gracefulShutdown, installTerminationHandlers, resumeAllSuspendedTraining, suspendInFlightTraining, suspendJobsThatDoNotFit } from "./core/shutdown.js";
import { registerDaemon } from "./daemon-cli.js";
import { compareRuns } from "./core/statistics.js";
import { createToolTraceRecorder, evaluateTrajectory, providerActivityFailureClass, researchToolFailureClass, semanticAuditTraceEvidence, type TrajectoryEvent } from "./core/trajectories.js";
import { recoverUncommittedTraceFiles } from "./core/trajectory-recovery.js";
import { applyUnifiedDiff, extractUnifiedDiff } from "./core/experiment-patches.js";
import { applyCriticGate, formatOpenCriticConstraintGuidance, latestOpenCriticConstraint } from "./core/critic-gate.js";
import { recordBaselineEvidence, recordBaselineReuse } from "./core/baseline.js";
import { redactSecrets, redactStructured } from "./core/redaction.js";
import { observedGpuHours } from "./core/compute-budget.js";
import { workspaceObservationEvidence } from "./core/observation-evidence.js";
import { failedAutonomousExperimentPayload } from "./core/experiment-finalization.js";
import { enforceClaimTermination, enforceGoalTermination } from "./core/termination.js";
import { auditClaims, selfDescribingClaimEvidenceIds, type ClaimAuditReport } from "./core/claim-audit.js";
import { analyzePredictionRows, comparePredictionRows, parsePredictionRows } from "./core/error-analysis.js";
import { agentBudgetLedger, campaignAgentTokens, roleBudgetLedger, summarizeAgentUsage, summarizeAgentUsageBy, summarizeUsage, summarizeAgentUsageByScope, type AgentUsageAttribution } from "./core/usage.js";
import { createBlendCandidate, diversityReport, loadPredictionVector, safePredictionPath, validateBlendCandidate, type PredictionVector } from "./core/ensemble.js";
import { formatResearchDecision, runResearchDirector } from "./agents/research-director.js";
import { boundedPeerBoard, laneToolObservationContext, runResearchLanes } from "./agents/research-lanes.js";
import { runResearchCritic, runResearchSemanticAuditor, type ResearchSemanticAudit } from "./agents/research-lanes.js";
import { createPaintingJob, runPaintingJob } from "./agents/painting.js";
import { claudeLoginStatus, DEFAULT_CLAUDE_MODEL, effectiveClaudeModel, resolveClaudeBinary, runClaudeHeadless } from "./agents/claude-exec.js";
import { checkProvider, isAgentProvider, codexLoginStatus, isToolCapableProvider, codexResearchModelPool, CodexExecAgent, DEFAULT_CODEX_MODEL, isProviderFallbackEligible, isProviderUsageLimit, isRetryableAgentError, listCodexModels, listLocalModels, providerRetryAfterMs, resolveCodexBinary, resolveCodexModel, resolveLocalFallbackModel, resolveStartupProvider, runWithLocalFallback } from "./agents/codex-exec.js";
import { startInteractive } from "./session/interactive.js";
import { render } from "ink";
import React from "react";
import { App } from "./ui/app.js";
import { findWorkspaceRoot } from "./core/workspace.js";
import { evidraVersion } from "./version.js";
import { autonomyPolicy, type AutonomyLevel } from "./core/permissions.js";
import { capabilityOutcome, qualityFeedback, routeCapability } from "./core/capability-router.js";
import { allocateNextResearch } from "./core/allocation.js";
import { distilCampaignLessons } from "./core/campaign-lessons.js";
import { buildExperienceRecord, capabilityProfile, curriculumReplay, experienceJsonl, experienceReplayWorld, selectCurriculum } from "./core/experience.js";
import { executionPlaybookFromExperience } from "./core/execution-playbooks.js";
import { evaluateReducedPromotion, retryRouteIsNew, type ExperimentRetryRoute } from "./core/scheduler.js";
import { validateCompetitionContract } from "./core/competition-contract.js";
import { assessForecast, summarizeForecastAssessments } from "./core/forecast-calibration.js";
import { candidateChangePath } from "./core/hypothesis-path.js";
import { recordRemoteExecution, withExecutionHeartbeat } from "./core/execution-heartbeat.js";
import { researchFailureRecord } from "./core/research-failure.js";
import { DEFAULT_SEARCH_OPERATORS, DEFAULT_SEARCH_OPERATOR_COSTS, DEFAULT_SEARCH_OPERATOR_NOVELTY, rankSearchArms, searchReward, summarizeSearchPolicyEvidence } from "./core/search-policy.js";
import { planPortfolio } from "./core/portfolio.js";
import { promoteHalvingStage, reducedValidationApplicable } from "./core/successive-halving.js";
import { estimateCost, type CostObservation } from "./core/cost-model.js";
import { shouldRunPeerReview, synthesizeLaneReports } from "./core/cross-pollination.js";
import { discoverAutoLabTasks } from "./core/autolab.js";
import { learnPromotionPolicy, promotionObservations } from "./core/promotion-learning.js";
import { compareHarnesses, compareProviderRoutes, compareSearchPolicies, evaluateHarnessComponentAblations, evaluateHarnessGeneralization, evaluateHarnessRetention, evaluateProviderGeneralization, harnessParetoFrontier, parseHarnessTrial, scoreHarnessTrials, scoreSearchPolicies, validateBenchmarkProtocol, type HarnessTrial } from "./core/harness-scorecard.js";
import { captureProtectedFiles, changedProtectedFiles } from "./core/integrity.js";
import { linkWorktreePaths, stageExperimentInputs } from "./core/experiment-inputs.js";
import { captureFailureEvidence, detectResourceExceeded, UNEVALUATED_NOTICE, failureReason, latestFailureEvidence, recentOutcomesAllInfra, type EvaluationOutcome, type FailureEvidence } from "./core/failure-evidence.js";
import { assessHypothesisQuality } from "./core/hypothesis-quality.js";
import { assessResearchDecisionRubric } from "./core/research-rubric.js";
import { assertValidationPolicy, lockValidationPolicy, readValidationPolicyLock, unlockValidationPolicy } from "./core/validation-lock.js";
import { benchmarkProtocolFingerprint, parseBenchmarkArm, runBenchmarkArms, type BenchmarkArmSpec } from "./core/benchmark-runner.js";
import { analyzeHarnessComponentFailures, assessHarnessChangePresence, evaluateHarnessChange, parseHarnessChangeContract, type HarnessChangeContract } from "./core/harness-evolution.js";
import { createAirsBenchmarkProtocol, discoverAirsBenchTasks, parseAirsBenchDiscovery, type AirsBenchFamily, type AirsHarnessTemplate } from "./core/airs-bench.js";
import { parseAirsAgentCommand, runAirsTaskLifecycle } from "./core/airs-adapter.js";
import { inventoryHarnessComponents, planHarnessInterventions } from "./core/harness-evolution.js";
import { advanceEvolutionaryGeneration } from "./core/evolution.js";
import { materializeHarnessRetestTask, planHarnessAdaptation, validateHarnessRetestProtocol, type HarnessAdaptationPlan } from "./core/harness-adaptation.js";
import { collaborationUtility, deriveAdaptiveHarnessPolicy } from "./core/adaptive-harness.js";
import { createTransferableMethod } from "./core/method-transfer.js";
import { createAblationPlan, evaluateAblationEvidence } from "./core/ablation.js";
import { deriveReferenceCurve, type LearningPoint } from "./core/early-stopping.js";
import { buildMlflowRunExports } from "./core/mlflow.js";
import { evaluateScientificTaskRun, runScientificTask, ScientificTaskRunSchema } from "./core/scientific-tasks.js";
import { loadScientificTaskDirectory, runScientificTaskSuite, writeScientificTaskCheckpoint } from "./core/scientific-suite.js";
import { runSafetyBenchmark } from "./core/safety-bench.js";
import { runOrchestrationBenchmark } from "./core/orchestration-bench.js";
import { runGovernanceBenchmark } from "./core/governance-bench.js";
import { championExperimentIds, explorationHypothesis, holdoutAllows, holdoutReference, implementationOf, isAgentVisibleEvent, normalizeFamily, parentExperimentId, searchState, selectRatchetReference, decideRatchet, resolveRatchetPolicy, applySegmentGates, judgeSegments }  from "./core/ratchet.js";
import { campaignLossAnalysis, loadRunUnitScores, pairedRatchetEvidence, unitScoreDirection, unitScoreFiles, unitScoresArtifactPath } from "./core/campaign-analysis.js";
import type { CompetitionConfig, ExperimentManifest } from "./core/types.js";
import type { AgentProvider } from "./agents/codex-exec.js";
import { DEFAULT_FORBIDDEN_ENV, environmentSnapshot, extractTraceback, knownRepair, parseRepairAction, rememberRepair, rememberedEnvironment, REPAIR_INSTRUCTIONS, repairPolicyViolations, runRepairCommand, tail, writeEscalation, type EvidencePack, type RepairAction } from "./core/self-repair.js";
import { planSupervisorTick, type LiveWorker, type QueuedExperiment, type SupervisorPolicy } from "./core/supervisor.js";
import { failureSignature, candidateDependencies, checkResources, classifyLaunchFailure, dependencyStatus, detectSystemicFailure, missingEnvironment, parseTimeVerbose, resolveEnvContract, resolveLaunchPolicy, resourcesFromOutput, type Dependency, type DependencyStatus, type LaunchClassification, type RecordedFailure, type ResourceVerdict } from "./core/launch-guard.js";
import { planReplication, replicationReason, type ReplicationPlan } from "./core/replication.js";
import { hypothesesMissingCompliance, mergeDeclarations, reaskComplianceDeclarations } from "./agents/compliance-reask.js";
import { escalateCompliance, reviewCompliance, complianceDeclarationGuidance, missingDeclarationFields, ComplianceConfigSchema, type ComplianceConfig } from "./core/compliance.js";
import { loadCardFile, rankTheoryCards, cardStatus, analysisNumbersFromBrief, ideationBrief, isWild, planIdeationRound, readTheoryLedger, recordTheoryVerdict, completeTheoryWriteup, validateTheoryCard, type AnalysisNumbers, type AnyCard } from "./core/theory-cards.js";
import { appendImprovement, effectiveImprovements, ledgerPaths, readImprovementLedger, renderImprovementLedger, verifyImprovementLedger } from "./core/improvement-ledger.js";
import { DEFAULT_PRIOR_POLICY, fileSha256, parseLlmPriorRecords, parsePriorMarkdown, priorBrief, priorExtractionPrompt, priorRecordsFromEvents, resolvePriorSources, summarizePrior, type PriorImportBatch, type PriorRecord } from "./core/prior-results.js";
import { classifyTechnique, planScoutRound, promoteScoutScreens, resolveScoutPolicy, scoutBrief, scoutLedgerFromEvents, summarizeScoutLedger, techniqueLabel, TECHNIQUE_CLASSES, type ScoutPolicy } from "./core/scout.js";
import { analyzeUnitLoss, renderLossAnalysis } from "./core/loss-analysis.js";
import { unitScoresFromPredictionRows } from "./core/error-analysis.js";
import { loadUnitScores, pairedBootstrap } from "./core/unit-scores.js";
import { rankReplayPolicies, type ReplayPolicy } from "./core/replay-simulator.js";
import { approvalInbox } from "./core/approvals.js";
import { loadProjectGuidance } from "./core/project-guidance.js";
import { formatGoalAlignment, goalAlignment } from "./core/goal-alignment.js";
import { attentionFingerprint, operatorAttention } from "./core/attention.js";
import { agentCoachingDirective, agentRoleInterventions, applyAgentCoaching, evaluateAgentCoachingProgress, evaluateAgentRoles } from "./core/agent-evals.js";
import { agentOrganization } from "./core/agent-organization.js";
import { externalEventPayload, parseExternalAgentHeartbeat, parseExternalEventPayload, validateExternalEventType } from "./core/external-events.js";
import { createPortableBundle, portableAgentContracts, validatePortableBundle } from "./core/portable-bundle.js";
import { campaignOrganization, formatCampaignOrganization } from "./core/campaign-organization.js";

const PHASE_GATE_EVENT_TYPES = [
  "research.observation", "project.created", "baseline.completed", "baseline.reused", "data.audit.completed", "data.audit.accepted",
  "validation.policy.created", "validation.policy.reused", "validation.policy.locked", "validation.policy.unlocked", "hypothesis.created", "experiment.created", "experiment.stage.smoke.completed",
  "experiment.stage.full_validation.completed", "run.completed", "experiment.comparison.completed",
  "replication.manifest.created", "experiment.autonomous.replication.completed", "experiment.gates.updated",
  "experiment.validation.assessed", "research.ablation.plan", "research.ablation.evidence",
] as const;
/** Evaluate the active phase gate from durable evidence recorded since the phase began. */
function phaseGateSnapshot(store: ResearchStore, phaseGoal: ReturnType<typeof PhaseGoalSchema.parse>, mode: "research" | "challenge"): PhaseGoalGate {
  const phaseEvents = phaseGoalEventsSince(phaseGoal, store.eventsByTypes([...PHASE_GATE_EVENT_TYPES]));
  return evaluatePhaseGoalEvidence(phaseGoal, {
    mode,
    eventTypes: phaseEvents.map((event) => event.type),
    eventPayloads: phaseEvents.map((event) => ({ type: event.type, payload: event.payload })),
    hypotheses: phaseGoalRecordsSince(phaseGoal, store.hypotheses()),
    experiments: phaseGoalRecordsSince(phaseGoal, store.experiments()),
    runs: phaseGoalRecordsSince(phaseGoal, store.runs()),
    artifacts: phaseGoalRecordsSince(phaseGoal, store.artifacts()),
  });
}
const SOURCE_FRONTIER_EVENT_TYPES = [
  "research.source.search.completed",
  "research.web.search.completed",
  "research.source.retrieved",
] as const;
const PROMOTION_LEARNING_EVENT_TYPES = [
  "experiment.stage.reduced_validation.promoted",
  "experiment.comparison.completed",
] as const;
const CRITIC_EVENT_TYPES = [
  "research.critic.completed",
  "research.critic.gate",
] as const;
import { assessCodeHealth, assessScopedCodeHealthTrend, snapshotCodeHealth, type CodeHealthAssessment, type CodeHealthFile, type ScopedCodeHealthAssessment } from "./core/code-health.js";

const root = findWorkspaceRoot();
const stateDirectory = resolve(process.env.EVIDRA_STATE_DIR ?? join(root, ".sota"));
const statePath = join(stateDirectory, "database.sqlite");
// Full provider transcripts (prompts, raw events, outcomes) for audit evidence.
process.env.EVIDRA_TRANSCRIPT_DIR ??= join(stateDirectory, "transcripts");
class CampaignAgentTokenBudgetExceeded extends Error {
  constructor(readonly usedTokens: number, readonly budgetTokens: number) {
    super(`Aggregate agent-token budget exhausted (${usedTokens}/${budgetTokens}).`);
    this.name = "CampaignAgentTokenBudgetExceeded";
  }
}

const program = new Command();
const activeCompetition = (mode?: "research" | "challenge") => {
  const store = new ResearchStore(statePath);
  const project = store.project();
  const campaign = store.campaign() as { startedAt?: unknown; runtime?: { agentTokenBudget?: unknown; roleTokenBudgets?: Record<string, number> } } | undefined;
  store.close();
  return loadCompetitionAdapter(root, mode ? competitionIdForMode(mode, project?.competitionId) : project?.competitionId ?? "local-research");
};

/** Persist an execution observation as usable, content-addressed evidence. */
function recordWorkspaceObservation(store: ResearchStore, observation: Record<string, unknown>): string {
  const evidence = workspaceObservationEvidence(observation);
  store.saveSource({ id: evidence.sourceId, payload: evidence.sourcePayload });
  store.saveClaim({ id: `claim_${evidence.sourceId}`, payload: evidence.claimPayload });
  store.appendEvent("research.observation.indexed", { sourceId: evidence.sourceId, contentHash: evidence.contentHash, claimId: `claim_${evidence.sourceId}` });
  return evidence.sourceId;
}

function auditCurrentClaims(store: ResearchStore): ClaimAuditReport {
  const claims = store.claims();
  const sources = store.sources();
  const decisions = store.decisions();
  const runs = store.runs();
  const artifacts = store.artifacts();
  const contradictionEdges = activeContradictionEdges(store);
  const selfDescribingEvidenceIds = selfDescribingClaimEvidenceIds(claims);
  return auditClaims({
    claims: claims.map((claim) => ({ id: claim.id, payload: claim.payload })),
    knownEvidenceIds: new Set([
      ...sources.map((source) => source.id),
      ...decisions.map((decision) => `decision_${decision.id}`),
      ...decisions.map((decision) => String(decision.id)),
      ...runs.map((run) => run.id),
      ...artifacts.map((artifact) => artifact.id),
      ...claims.map((claim) => claim.id),
      ...selfDescribingEvidenceIds,
    ]),
    conflictedClaimIds: new Set(contradictionEdges.flatMap((edge) => [edge.fromId, edge.toId])),
  });
}

/**
 * Reuse only curves from completed, same-dataset, same-executor runs. The
 * exact-step reference builder is deliberately conservative; two comparable
 * historical curves are required before autonomous stopping is enabled.
 */
function automaticEarlyStoppingPolicy(
  store: ResearchStore,
  datasetRevision: string,
  executor: ExperimentExecutorKind,
  metric: string,
  direction: "maximize" | "minimize",
): { enabled: boolean; metric: string; direction: "maximize" | "minimize"; warmupSteps: number; patience: number; minimumImprovement: number; reference: LearningPoint[] } | undefined {
  const curves: LearningPoint[][] = [];
  for (const run of store.runs()) {
    if (run.status !== "completed") continue;
    const experiment = store.experiments().find((entry) => entry.id === run.experimentId);
    const experimentPayload = experiment?.payload as { datasetVersion?: unknown; resources?: { executor?: unknown } } | undefined;
    const payload = run.payload as { learningCurve?: unknown };
    if (experimentPayload?.datasetVersion !== datasetRevision || experimentPayload.resources?.executor !== executor || !Array.isArray(payload.learningCurve)) continue;
    const curve = payload.learningCurve.filter((point): point is LearningPoint => Boolean(point && typeof point === "object" && typeof (point as LearningPoint).step === "number" && Number.isFinite((point as LearningPoint).step) && typeof (point as LearningPoint).metric === "number" && Number.isFinite((point as LearningPoint).metric)));
    if (curve.length >= 2) curves.push(curve);
  }
  const reference = deriveReferenceCurve(curves, 2);
  if (reference.length < 2) return undefined;
  return { enabled: true, metric, direction, warmupSteps: Math.max(0, reference[0].step), patience: 2, minimumImprovement: 0, reference };
}

function requireCompetitionContract(adapter: ReturnType<typeof activeCompetition>): void {
  const report = validateCompetitionContract(adapter.config, adapter.workspacePath(root));
  if (!report.valid) {
    throw new Error(`Invalid ${adapter.config.name} contract. Run 'evidra validate' for details.\n${report.checks.filter((check) => !check.passed).map((check) => `- ${check.name}: ${check.detail}`).join("\n")}`);
  }
}

/** Stage explicitly declared datasets into an isolated experiment worktree.
 * Untracked data is intentionally not copied implicitly; manifests must declare
 * it so provenance, cost, and reproducibility remain visible to the harness.
 */
function stageDeclaredExperimentData(worktree: string, paths: string[], sourceRoot = root, supportFiles: string[] = []): void {
  stageExperimentInputs({ projectRoot: root, worktreeRoot: worktree, worktreeBase: worktreeBasePath(root), workspaceRoot: sourceRoot, dataPaths: paths, supportFiles });
  const links = activeCompetition().config.execution?.worktreeLinks ?? [];
  if (links.length) {
    const linked = linkWorktreePaths({ projectRoot: root, worktreeRoot: worktree, workspaceRoot: sourceRoot, links });
    if (linked.missing.length) console.warn(`execution.worktreeLinks: not found in the main checkout, not linked: ${linked.missing.join(", ")}`);
  }
}

function streamProcessOutput(stream: "stdout" | "stderr", chunk: string): void {
  (stream === "stderr" ? process.stderr : process.stdout).write(chunk);
}

const researchToolExecutor = (competition: ReturnType<typeof activeCompetition>, autonomy: AutonomyLevel = "safe") => (call: Parameters<typeof executeResearchTool>[0], role?: string) => executeResearchTool(call, {
  root,
  storePath: statePath,
  autonomy,
  role,
  competition: competition.config,
  onProgress: (message) => console.log(`· ${message}`),
});

function durationMinutes(value: string): number {
  const match = value.trim().match(/^(\d+(?:\.\d+)?)\s*(m|min|minutes?|h|hours?|d|days?)?$/i);
  if (!match) throw new Error(`Invalid duration '${value}'. Use 90m, 4h, or 2d.`);
  const multiplier = (match[2] ?? "m").toLowerCase().startsWith("h") ? 60 : (match[2] ?? "m").toLowerCase().startsWith("d") ? 1440 : 1;
  const minutes = Number(match[1]) * multiplier;
  if (!Number.isFinite(minutes) || minutes <= 0) throw new Error(`Invalid duration '${value}'. Use 90m, 4h, or 2d.`);
  return Math.max(1, Math.round(minutes));
}

function setPausedCampaignTokenBudget(mode: "research" | "challenge", raw: string): void {
  const budget = /^(?:0|unlimited)$/i.test(raw) ? 0 : Number(raw);
  if (!Number.isSafeInteger(budget) || budget < 0 || budget > 100_000_000_000) {
    throw new Error("Use a positive whole token count up to 100,000,000,000, or 0/unlimited to remove the ceiling.");
  }
  const store = new ResearchStore(statePath);
  try {
    const campaign = store.campaign() as (Record<string, unknown> & {
      startedAt?: string;
      status?: string;
      runtime?: (Record<string, unknown> & { mode?: unknown; agentTokenBudget?: number; roleTokenBudgets?: Record<string, number>; fingerprint?: string }) | undefined;
    }) | undefined;
    if (!campaign) throw new Error(`No ${mode} campaign exists.`);
    if (resolveCampaignMode(campaign.runtime?.mode, store.schedulerState().mode) !== mode) {
      throw new Error(`The saved campaign uses ${resolveCampaignMode(campaign.runtime?.mode, store.schedulerState().mode)} mode. Use that mode's budget command.`);
    }
    if (store.liveControllerLease()) throw new Error("A controller is still live. Pause and stop it before changing the campaign token ceiling.");
    if (campaign.status !== "paused") throw new Error("Only a paused campaign can have its token ceiling changed; completed/stopped campaigns remain unchanged.");
    if (!campaign.runtime || typeof campaign.startedAt !== "string") throw new Error("This campaign has no durable runtime/token-usage boundary.");
    const usedTokens = campaignAgentTokens(store.eventsByType("research.agent.usage"), campaign.startedAt);
    if (budget > 0 && budget < usedTokens) throw new Error(`The requested ceiling (${budget}) is below already-attributed usage (${usedTokens}); choose at least ${usedTokens}.`);
    const { fingerprint: _fingerprint, ...runtime } = campaign.runtime;
    const { agentTokenBudget: _priorBudget, ...runtimeWithoutBudget } = runtime;
    const nextRuntime = { ...runtimeWithoutBudget, ...(budget > 0 ? { agentTokenBudget: budget } : {}) } as CampaignRuntimeConfig;
    const runtimeFingerprint = campaignRuntimeFingerprint(nextRuntime);
    const updated = { ...campaign, runtime: nextRuntime, runtimeFingerprint };
    store.saveCampaign(updated);
    store.setSchedulerState({ status: "paused", mode, currentStep: "token-budget-updated" });
    store.appendEvent("research.campaign.token_budget.updated", { mode, priorBudget: campaign.runtime.agentTokenBudget ?? null, tokenBudget: budget || null, usedTokens, source: "operator" });
    console.log(`${mode === "challenge" ? "Challenge" : "Research"} agent-token ceiling ${budget > 0 ? `set to ${budget} (${Math.max(0, budget - usedTokens)} remaining)` : "removed (unlimited)"}. Campaign remains paused; resume with evidra ${mode} resume.`);
  } finally {
    store.close();
  }
}

function candidateEstimatorPath(payload: unknown): string | undefined {
  const value = payload as { proposedChange?: unknown; implementationSource?: { targetPath?: unknown } | null };
  if (typeof value.implementationSource?.targetPath === "string" && value.implementationSource.targetPath.trim()) {
    return value.implementationSource.targetPath.trim();
  }
  return candidateChangePath(value.proposedChange);
}

function implementationSourceForHypothesis(rootPath: string, adapter: ReturnType<typeof activeCompetition>, payload: unknown): { path: string; sha256: string; targetPath: string } | undefined {
  const value = payload as { implementationMode?: unknown; implementationSource?: { path?: unknown; sha256?: unknown; targetPath?: unknown } | null } | undefined;
  if (value?.implementationSource && typeof value.implementationSource.path === "string" && typeof value.implementationSource.sha256 === "string") {
    return {
      path: value.implementationSource.path,
      sha256: value.implementationSource.sha256,
      targetPath: typeof value.implementationSource.targetPath === "string" ? value.implementationSource.targetPath : candidateEstimatorPath(payload) ?? adapter.config.evaluator.estimatorPath,
    };
  }
  if (value?.implementationMode !== "verify") return undefined;
  const targetPath = candidateEstimatorPath(payload) ?? adapter.config.evaluator.estimatorPath;
  return captureVerificationSourcePin(rootPath, relative(rootPath, adapter.workspacePath(rootPath)), targetPath);
}

function commandForCandidate(command: string[], hypothesisPayload?: unknown): string[] {
  const result = [...command];
  const estimator = candidateEstimatorPath(hypothesisPayload);
  const index = result.indexOf("--estimator");
  if (estimator && index >= 0 && result[index + 1]) result[index + 1] = estimator;
  return result;
}

function experimentCommandFor(adapter: ReturnType<typeof activeCompetition>, hypothesisPayload?: unknown): string[] {
  const hypothesis = hypothesisPayload as { outcomeType?: string; verificationCommands?: string[][] } | undefined;
  if (adapter.id === "local-research" && hypothesis?.outcomeType !== "metric" && hypothesis?.verificationCommands?.length) return hypothesis.verificationCommands[0];
  return commandForCandidate(adapter.experimentCommand(), hypothesisPayload);
}

/** Exit code of `experiment run` when the experiment is waiting for its training job. Not a failure. */
const TRAINING_DEFERRED_EXIT = 76;

function noteTrainingDeferred(experimentId: string, cycle: number): void {
  const deferredStore = new ResearchStore(statePath);
  deferredStore.appendEvent("experiment.autonomous.training_deferred", { experimentId, cycle, note: "waiting for its training job; the campaign continues and a later cycle evaluates it" });
  deferredStore.close();
  console.log(`Autonomous experiment ${experimentId} is training in the background; the cycle continues without it.`);
}

/** In-flight training jobs for the director's context (elapsed time, ETA), or undefined when there are none. */
function trainingContext(): Record<string, unknown> | undefined {
  advanceTraining(root);
  const jobs = trainingBriefs(root);
  if (!jobs.length) return undefined;
  const store = new ResearchStore(statePath);
  try {
    const experiments = store.experiments();
    const withIdea = jobs.map((job) => {
      const payload = experiments.find((entry) => entry.id === job.experimentId)?.payload as { hypothesisId?: string } | undefined;
      const hypothesis = payload?.hypothesisId ? store.hypotheses().find((entry) => entry.id === payload.hypothesisId)?.payload as { title?: string } | undefined : undefined;
      return { ...job, ...(hypothesis?.title ? { idea: hypothesis.title } : {}) };
    });
    return {
      instruction: "These trained-model experiments are running in the background (one GPU job at a time; the rest wait). Do not re-propose them. Evidra evaluates each on the reduced and full evaluator when its training finishes, in a later cycle. Keep proposing other ideas, including CPU-only ones, in the meantime. etaMinutes is an upper bound (remaining budget) unless the job reports progress.",
      jobs: withIdea,
    };
  } finally { store.close(); }
}

async function runCampaignExperiment(rootPath: string, experimentId: string, stage: "all" | "reduced" | "full-after-screen" = "all", timeoutMs = 7 * 24 * 60 * 60_000): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  const script = process.argv[1];
  if (!script) throw new Error("Unable to locate the Evidra CLI entrypoint for autonomous experiment execution.");
  return runProcess([process.execPath, script, "experiment", "run", experimentId, ...(stage === "reduced" ? ["--reduced-only"] : stage === "full-after-screen" ? ["--skip-reduced"] : [])], rootPath, Math.max(1, timeoutMs), (stream, chunk) => {
    (stream === "stderr" ? process.stderr : process.stdout).write(chunk);
  });
}

/** The current campaign's start, used to keep champions from leaking across campaigns. */
function activeCampaignStart(store: ResearchStore): string | undefined {
  const startedAt = (store.campaign() as { startedAt?: unknown } | undefined)?.startedAt;
  return typeof startedAt === "string" ? startedAt : undefined;
}

/** Run a holdout evaluator and parse the primary metric from its stdout. */
async function holdoutRun(cwd: string, command: string[], environment: NodeJS.ProcessEnv, metricName: string, timeoutMinutes: number): Promise<{ result: Awaited<ReturnType<typeof runProcess>>; metric: number | undefined }> {
  const result = await runProcess(command, cwd, timeoutMinutes * 60_000, undefined, undefined, environment);
  if (result.exitCode !== 0) return { result, metric: undefined };
  const metric = parseMetricOutput(result.stdout, metricName).metrics[metricName];
  return { result, metric: typeof metric === "number" && Number.isFinite(metric) ? metric : undefined };
}

/** Holdout metric; undefined when the command fails or reports none. */
async function holdoutMetricFor(cwd: string, command: string[], environment: NodeJS.ProcessEnv, metricName: string, timeoutMinutes: number): Promise<number | undefined> {
  return (await holdoutRun(cwd, command, environment, metricName, timeoutMinutes)).metric;
}

/**
 * Scout policy for the active campaign: the competition manifest's scout block,
 * overridden by --scout. The flag is recorded once per campaign so a resume
 * keeps scout mode without repeating it.
 */
/**
 * Compliance review of a hypothesis's card. needs_human_ruling is escalated (once) and never screened
 * automatically; rejected cards are closed. Returns undefined when compliant or no rules are set.
 */
function complianceHold(stateDirectory: string, store: ResearchStore, config: ReturnType<typeof activeCompetition>["config"], card: unknown, title: string | undefined, context: string): { status: "needs_human_ruling" | "rejected"; reason: string; missingFields?: string[]; guidance?: string } | undefined {
  if (!config.compliance || card === undefined || card === null || typeof card !== "object") return undefined;
  const review = reviewCompliance(card as Record<string, unknown>, config.compliance);
  store.appendEvent("research.compliance.reviewed", { context, ...review });
  if (review.status === "compliant") return undefined;
  if (review.status === "needs_human_ruling") escalateCompliance(stateDirectory, review, { title });
  const guidance = review.missingFields?.length ? complianceDeclarationGuidance(config.compliance, review.missingFields).message : undefined;
  return { status: review.status, reason: `compliance ${review.status === "rejected" ? "rejected" : "needs a human ruling (escalated; not screened)"}: ${review.reasons.join("; ")}`, ...(review.missingFields?.length ? { missingFields: review.missingFields } : {}), ...(guidance ? { guidance } : {}) };
}

/** Latest loss-analysis numbers per state directory, used to check theory-card arithmetic. */
const ideationAnalysis = new Map<string, AnalysisNumbers>();

/**
 * Write a ratchet or screen verdict back onto the hypothesis's theory card (confirmed/falsified),
 * flag predicted-vs-observed disagreements, and refresh the loss decomposition.
 */
function recordCardVerdict(stateDirectory: string, store: ResearchStore, config: ReturnType<typeof activeCompetition>["config"], hypothesis: unknown, experimentId: string, outcome: { ratchetVerdict: string; observedGain: number | null; ci?: { lower: number; upper: number }; segments?: Array<{ segment: string; paired?: { meanImprovement: number; lower: number; upper: number } }> }): void {
  const raw = (hypothesis as { theoryCard?: unknown } | undefined)?.theoryCard;
  if (raw === undefined || raw === null) return;
  try {
    const { card } = validateTheoryCard(raw);
    if (!card) return;
    const target = card.prediction?.segment ?? (!isWild(card) ? card.expectedGain.inputs.segment : undefined);
    const matched = target ? outcome.segments?.find((entry) => entry.paired && (entry.segment === target || target.endsWith(`=${entry.segment}`))) : undefined;
    const verdict = recordTheoryVerdict(stateDirectory, card, { experimentId, ratchetVerdict: outcome.ratchetVerdict, observedGain: outcome.observedGain, ...(outcome.ci ? { ci: { lower: outcome.ci.lower, upper: outcome.ci.upper } } : {}), ...(matched?.paired ? { segmentObserved: { segment: matched.segment, meanImprovement: matched.paired.meanImprovement, lower: matched.paired.lower, upper: matched.paired.upper } } : {}) });
    store.appendEvent("research.theory.verdict", { ...verdict });
    if (verdict.mechanismMismatch) store.appendEvent("research.theory.mismatch", { cardId: verdict.cardId, experimentId, mismatch: verdict.mechanismMismatch, predictedGain: verdict.predictedGain, observedGain: verdict.observedGain });
    const refreshed = campaignLossAnalysis(store, config, campaignSearchState(store, config.metric).champion?.experimentId);
    if (refreshed && "brief" in refreshed) {
      ideationAnalysis.set(stateDirectory, analysisNumbersFromBrief(refreshed.brief));
      store.appendEvent("research.loss_analysis.refreshed", { afterExperimentId: experimentId, cardId: verdict.cardId, gapTable: (refreshed.brief as { gapTable?: unknown[] }).gapTable?.slice(0, 5) ?? [] });
    }
  } catch (error) {
    store.appendEvent("research.theory.verdict_failed", { experimentId, error: error instanceof Error ? error.message : String(error) });
  }
}

/**
 * Theory-card gate for one director round: cards without their math are sent back (deferred) before
 * any compute; the valid ones are planned with a wild-card quota, gain x probability / cost ranking,
 * and one technique class per round. Returns a deferral reason per hypothesis (undefined = proceed).
 */
function ideationGate(stateDirectory: string, store: ResearchStore, config: ReturnType<typeof activeCompetition>["config"], cycle: number, hypotheses: ReadonlyArray<{ title: string; theoryCard?: unknown }>, already: ReadonlyArray<string | undefined>, defaultScreens: number): Array<string | undefined> {
  const settings = config.ideation;
  if (!settings || settings.theoryCards === false) return hypotheses.map(() => undefined);
  const analysis = ideationAnalysis.get(stateDirectory) ?? {};
  const reasons: Array<string | undefined> = hypotheses.map(() => undefined);
  const valid: Array<{ index: number; card: AnyCard }> = [];
  const sentBack: Array<{ title: string; issues: string[] }> = [];
  for (const [index, hypothesis] of hypotheses.entries()) {
    if (already[index]) continue;
    if (hypothesis.theoryCard === undefined || hypothesis.theoryCard === null) { reasons[index] = "theory card missing: sent back to the director"; sentBack.push({ title: hypothesis.title, issues: ["no theoryCard"] }); continue; }
    const checked = validateTheoryCard(hypothesis.theoryCard, analysis, { wildMaxCost: settings.wildMaxCost });
    if (!checked.card || checked.issues.length) {
      const issues = checked.issues.map((issue) => `${issue.field}: ${issue.message}`);
      reasons[index] = `theory card sent back: ${issues.join("; ")}`;
      sentBack.push({ title: hypothesis.title, issues });
      continue;
    }
    const hold = complianceHold(stateDirectory, store, config, hypothesis.theoryCard, hypothesis.title, `cycle ${cycle}`);
    if (hold) { reasons[index] = hold.reason; sentBack.push({ title: hypothesis.title, issues: [hold.reason] }); continue; }
    if (!isWild(checked.card)) for (const pending of readTheoryLedger(stateDirectory).filter((entry) => entry.theoryPending && entry.cardId === (checked.card!.id ?? checked.card!.title))) completeTheoryWriteup(stateDirectory, pending.cardId, checked.card);
    valid.push({ index, card: { ...checked.card, id: checked.card.id ?? hypothesis.title } });
  }
  if (sentBack.length) store.appendEvent("research.ideation.sent_back", { cycle, cards: sentBack });
  const tried: Record<string, number> = {};
  for (const entry of readImprovementLedger(stateDirectory)) if (entry.techniqueClass) tried[entry.techniqueClass] = (tried[entry.techniqueClass] ?? 0) + 1;
  const plan = planIdeationRound(valid.map((entry) => entry.card), readTheoryLedger(stateDirectory), { screens: settings.screens ?? defaultScreens, wildQuota: settings.wildQuota, triedClasses: tried, ...(analysis.noiseFloor !== undefined ? { defaultSpread: analysis.noiseFloor } : {}) });
  for (const { card, reason } of plan.deferred) {
    const entry = valid.find((candidate) => candidate.card === card);
    if (entry) reasons[entry.index] = `ideation: not selected this round (${reason})`;
  }
  const citations = valid.flatMap(({ card }) => (!isWild(card) ? card.citations : []).map((citation) => ({ card: card.title, ...citation })));
  store.appendEvent("research.ideation.planned", { cycle, wildSlots: plan.wildSlots, breadthIssues: plan.breadthIssues, citations, selected: plan.selected.map((entry) => ({ title: entry.card.title, origin: entry.card.origin, techniqueClass: entry.techniqueClass, slot: entry.slot, score: entry.score, reason: entry.reason, ...(entry.card.origin === "new_theory" ? { status: "new/unproven" } : {}) })) });
  if (plan.breadthIssues.length) store.appendEvent("research.ideation.sent_back", { cycle, round: plan.breadthIssues });
  return reasons;
}

function campaignIdeationContext(stateDirectory: string, store: ResearchStore, config: ReturnType<typeof activeCompetition>["config"]): Record<string, unknown> | null {
  const settings = config.ideation;
  if (!settings || settings.theoryCards === false) return null;
  const sentBack = store.eventsByType("research.ideation.sent_back").slice(-2).flatMap((event) => {
    const payload = event.payload as { cards?: Array<{ title: string; issues: string[] }>; round?: string[] };
    return [...(payload.cards ?? []), ...(payload.round ? [{ title: "round", issues: payload.round }] : [])];
  });
  return ideationBrief(readTheoryLedger(stateDirectory), { wildQuota: settings.wildQuota, wildMaxCost: settings.wildMaxCost, sentBack, rules: config.compliance?.rules.map((rule) => ({ id: rule.id, description: rule.description })), allowedData: config.compliance?.allowedData });
}

function campaignScoutPolicy(store: ResearchStore, config: ReturnType<typeof activeCompetition>["config"], cliWidth?: string): ScoutPolicy {
  const since = activeCampaignStart(store);
  const requested = cliWidth !== undefined ? Number(cliWidth) : undefined;
  if (requested !== undefined && (!Number.isInteger(requested) || requested < 2 || requested > 5)) throw new Error("--scout expects a width between 2 and 5.");
  const recorded = store.eventsByType("research.scout.enabled").filter((event) => !since || !event.createdAt || Date.parse(event.createdAt) >= Date.parse(since)).at(-1)?.payload as { width?: unknown } | undefined;
  if (requested !== undefined && recorded?.width !== requested) store.appendEvent("research.scout.enabled", { width: requested, campaignStartedAt: since ?? null });
  const width = requested ?? (typeof recorded?.width === "number" ? recorded.width : undefined);
  return resolveScoutPolicy(config.scout, width);
}

/** The reduced-evaluator metric a scout screen must beat: configured, else the champion's own screen. */
function scoutReferenceScreen(store: ResearchStore, policy: ScoutPolicy): number | undefined {
  if (policy.referenceScreenMetric !== undefined) return policy.referenceScreenMetric;
  const championId = championExperimentIds(store, activeCampaignStart(store)).at(-1);
  if (!championId) return undefined;
  const screen = store.eventsByType("experiment.stage.reduced_validation.completed").reverse().find((event) => (event.payload as { experimentId?: unknown }).experimentId === championId)?.payload as { metric?: unknown } | undefined;
  return typeof screen?.metric === "number" && Number.isFinite(screen.metric) ? screen.metric : undefined;
}

/**
 * Screen evidence for scout promotion. With unit scores on both sides, a
 * screen is paired against the champion (or baseline) on the units the screen
 * covered, so a one-split screen is compared with the same split of the
 * reference rather than with a differently-scoped aggregate.
 */
function scoutScreenEvidence(store: ResearchStore, config: ReturnType<typeof activeCompetition>["config"], experimentIds: string[]): Array<{ experimentId: string; runId?: string; valid: boolean; metric?: number; improvement: number | null; mode: string; referenceId?: string; ci?: { lower: number; upper: number; confidence: number; matched: number; probabilityImproved: number }; note?: string; failure?: FailureEvidence }> {
  const championId = championExperimentIds(store, activeCampaignStart(store)).at(-1);
  const championRunId = championId ? (store.experiments().find((entry) => entry.id === championId)?.payload as { runId?: unknown } | undefined)?.runId : undefined;
  const championPath = typeof championRunId === "string" ? unitScoresArtifactPath((store.runs().find((run) => run.id === championRunId)?.payload as { artifacts?: unknown } | undefined)?.artifacts) : undefined;
  const baseline = store.eventsByType("baseline.completed").at(-1)?.payload as { runId?: unknown; artifactPaths?: unknown } | undefined;
  const referencePath = championPath ?? unitScoresArtifactPath(baseline?.artifactPaths);
  const referenceId = championPath ? championId : typeof baseline?.runId === "string" ? baseline.runId : undefined;
  const referenceScreen = scoutReferenceScreen(store, resolveScoutPolicy(config.scout, undefined));
  const policy = resolveRatchetPolicy(config.ratchet);
  return experimentIds.map((experimentId) => {
    const screen = store.eventsByType("experiment.screening.completed").reverse().find((event) => (event.payload as { experimentId?: unknown }).experimentId === experimentId)?.payload as { runId?: unknown; metric?: unknown; unitScoresPath?: unknown } | undefined;
    const metric = typeof screen?.metric === "number" && Number.isFinite(screen.metric) ? screen.metric : undefined;
    const runId = typeof screen?.runId === "string" ? screen.runId : undefined;
    if (!screen || metric === undefined) {
      const failure = experimentFailureEvidence(store, experimentId);
      return { experimentId, runId, valid: false, improvement: null, mode: "reduced_screen", note: failure ? failureReason(failure) : "screen produced no metric and no failure evidence was captured (UNEVALUATED)", ...(failure ? { failure } : {}) };
    }
    const candidatePath = typeof screen.unitScoresPath === "string" ? screen.unitScoresPath : undefined;
    const evidence = pairedRatchetEvidence(config, referencePath, candidatePath, policy);
    if (evidence.paired && evidence.paired.matched >= policy.minUnits) {
      const paired = evidence.paired;
      return { experimentId, runId, valid: true, metric, improvement: paired.meanImprovement, mode: "paired_screen", referenceId, ci: { lower: paired.lower, upper: paired.upper, confidence: paired.confidence, matched: paired.matched, probabilityImproved: paired.probabilityImproved } };
    }
    const sign = config.metric.direction === "maximize" ? 1 : -1;
    return { experimentId, runId, valid: true, metric, improvement: referenceScreen === undefined ? null : sign * (metric - referenceScreen), mode: "reduced_screen", note: evidence.note ?? (referenceScreen === undefined ? "no reference screen" : undefined) };
  });
}

/** Pair each screen against the champion, promote the best, and record both ledgers. Safe to re-run (crash recovery). */
function judgeScoutScreens(resultStore: ResearchStore, config: ReturnType<typeof activeCompetition>["config"], policy: ScoutPolicy, experimentIds: string[], describe: (experimentId: string) => { techniqueClass: string; family: string; title: string }): { promoted: string[] } {
  const adapter = { config };
      const screens = scoutScreenEvidence(resultStore, adapter.config, experimentIds);
      const promotion = promoteScoutScreens(screens.map((screen) => ({ experimentId: screen.experimentId, metric: screen.improvement ?? undefined, valid: screen.valid && screen.improvement !== null, ...(screen.ci ? { rank: screen.ci.lower } : {}), ...(!screen.valid && screen.note ? { failureReason: screen.note } : {}) })), policy, "maximize", 0);
      for (const decision of promotion.decisions) {
        const screen = screens.find((entry) => entry.experimentId === decision.experimentId)!;
        const described = describe(decision.experimentId);
        resultStore.appendEvent("research.scout.recorded", { experimentId: decision.experimentId, stage: "screen", improvement: screen.improvement, valid: screen.valid, promoted: decision.promoted, reason: decision.reason, mode: screen.mode, metric: screen.metric ?? null, ...(screen.failure?.kind === "infra" ? { infra: true } : {}), ...(screen.failure?.kind === "resource" ? { resource: true } : {}), ...(screen.failure?.kind === "compliance_rejected" ? { complianceRejected: true } : {}), ...(screen.failure ? { unevaluated: true } : {}), ...described });
        appendImprovement(stateDirectory, { campaignStartedAt: activeCampaignStart(resultStore), experimentId: decision.experimentId, runId: screen.runId, stage: "screen", title: described.title, family: described.family, techniqueClass: described.techniqueClass, metricName: adapter.config.metric.name, direction: adapter.config.metric.direction, referenceId: screen.referenceId, candidateMetric: screen.metric ?? null, improvement: screen.improvement, accepted: decision.promoted, verdict: decision.promoted ? "promoted" : screen.valid ? "screened_out" : screen.failure?.kind === "infra" ? "infra_failed" : screen.failure?.kind === "resource" ? "resource_exceeded" : screen.failure?.kind === "compliance_rejected" ? "compliance_rejected" : "screen_failed", mode: screen.mode, reason: `${decision.reason}${screen.note && screen.valid ? `; ${screen.note}` : ""}`, ...(screen.ci ? { ci: screen.ci } : {}) });
        console.log(`${decision.promoted ? "PROMOTE" : "drop   "} ${described.title} [${described.techniqueClass}] improvement ${screen.improvement ?? "n/a"} (${screen.mode}${screen.ci ? ` CI [${screen.ci.lower.toPrecision(3)}, ${screen.ci.upper.toPrecision(3)}]` : ""}) - ${decision.reason}`);
      }
  return promotion;
}

/** Tried technique classes this campaign: scout screens plus every other attempt, oldest first. */
function campaignScoutLedger(store: ResearchStore, metric: { name: string; direction: "maximize" | "minimize" }): ReturnType<typeof scoutLedgerFromEvents> {
  const since = activeCampaignStart(store);
  const scoutEntriesAll = scoutLedgerFromEvents(store.eventsByType("research.scout.recorded").filter((event) => !since || !event.createdAt || Date.parse(event.createdAt) >= Date.parse(since)));
  const abandoned = new Set(store.experiments().filter((entry) => (entry.payload as { status?: unknown }).status === "abandoned").map((entry) => entry.id));
  const scoutEntries = scoutEntriesAll.filter((entry) => !abandoned.has(entry.experimentId));
  const covered = new Set(scoutEntriesAll.map((entry) => entry.experimentId));
  const attempts = campaignSearchState(store, metric).experimentLog
    .filter((entry) => !covered.has(entry.experimentId) && (entry.status === "completed" || entry.status === "failed" || entry.status === "rejected" || entry.status === "screened"))
    .map((entry) => ({ experimentId: entry.experimentId, techniqueClass: classifyTechnique({ family: entry.family, title: entry.idea }), family: entry.family, title: entry.idea, stage: "full" as const, improvement: null, valid: entry.status === "completed", accepted: entry.kept, ...(entry.infra ? { infra: true } : {}) }));
  return [...attempts, ...scoutEntries];
}

/** The project's imported prior results (kept apart from this campaign's own runs). */
function priorResultRecords(store: ResearchStore): PriorRecord[] {
  return priorRecordsFromEvents(store.eventsByType("research.prior.import"), store.eventsByType("research.prior.recorded"));
}

/** The champion, the per-family archive, recent attempts, and whether this cycle must explore. */
function campaignSearchState(store: ResearchStore, metric: { name: string; direction: "maximize" | "minimize" }): ReturnType<typeof searchState> {
  return searchState(store, metric.name, metric.direction, activeCampaignStart(store));
}

/**
 * Start a fresh experiment worktree from its parent: the best attempt in the
 * hypothesis's own method family, or the champion for a new family.
 */
async function seedFromParent(worktree: string, experimentId: string, family: string): Promise<void> {
  const status = await runProcess(["git", "status", "--porcelain=v1", "--untracked-files=no"], worktree, 60_000);
  // A resumed worktree already holds this experiment's own edits; never overwrite them.
  if (status.exitCode !== 0 || status.stdout.trim()) return;
  const store = new ResearchStore(statePath);
  try {
    const metric = activeCompetition().config.metric;
    const parentId = parentExperimentId(store, metric.name, metric.direction, family, activeCampaignStart(store));
    const parent = parentId && parentId !== experimentId ? implementationOf(store, parentId) : undefined;
    if (!parent || !existsSync(parent.worktree)) return;
    const copied: string[] = [];
    for (const path of parent.files) {
      const source = join(parent.worktree, path);
      if (!existsSync(source)) continue;
      mkdirSync(dirname(join(worktree, path)), { recursive: true });
      copyFileSync(source, join(worktree, path));
      copied.push(path);
    }
    if (copied.length) store.appendEvent("experiment.implementation.inherited", { experimentId, parentExperimentId: parent.experimentId, family: normalizeFamily(family), files: copied });
  } finally {
    store.close();
  }
}

async function implementCampaignHypothesis(
  rootPath: string,
  experimentId: string,
  hypothesis: unknown,
  manifest: unknown,
  options: { provider: "codex" | "claude" | "local"; model: string; thinking: string; fallbackLocalModel?: string; limitPolicy?: "auto" | "wait" | "fallback" | "stop"; protectedCommands?: string[][]; workspaceRelativePath?: string; autonomy?: AutonomyLevel },
): Promise<void> {
  const worktree = await ensureWorktree(rootPath, rootPath, experimentId);
  const manifestMode = (manifest as { implementationMode?: unknown }).implementationMode;
  const manifestValue = manifest as { outcomeType?: "metric" | "artifact" | "proof" | "behavior" | "system" | "other"; evaluation?: { requiredArtifacts?: string[]; verificationCommand?: string[]; verificationCommands?: string[][]; metrics?: unknown[] }; change?: { configPatch?: { estimatorPath?: unknown; implementationSource?: { path?: unknown; sha256?: unknown; targetPath?: unknown }; implementationArtifacts?: PinnedImplementationArtifact[] } } };
  const implementationArtifacts = manifestValue.change?.configPatch?.implementationArtifacts ?? [];
  if (manifestMode === "verify") {
    const sourcePinFailure = verificationSourcePinError(manifestValue as { outcomeType?: unknown; implementationMode?: unknown; change?: { configPatch?: unknown } });
    if (sourcePinFailure) throw new Error(sourcePinFailure);
    const adapter = activeCompetition();
    const evidenceManifest = manifest as Parameters<typeof verificationOnlyHasEvidence>[0];
    const verificationCommand = declaredEvaluatorCommand(adapter, candidateEstimatorPath(hypothesis));
    if (!verificationOnlyHasEvidence(evidenceManifest, verificationCommand)) {
      throw new Error("Verification-only experiment requires declared artifacts, verification commands, or a valid metric evaluator.");
    }
    const store = new ResearchStore(statePath);
    store.appendEvent("experiment.worktree.created", { experimentId, worktree, implementationMode: "verify" });
    let stagedArtifactPaths: string[] = [];
    try {
      const staged = seedImplementationArtifacts(rootPath, worktree, options.workspaceRelativePath ?? ".", implementationArtifacts, { replaceExisting: true });
      stagedArtifactPaths = staged.map((artifact) => relative(worktree, artifact.targetPath));
      for (const artifact of staged) store.appendEvent("experiment.implementation.artifact_staged", { experimentId, sourcePath: relative(rootPath, artifact.sourcePath), sha256: artifact.sourceSha256, targetPath: relative(worktree, artifact.targetPath), implementationMode: "verify" });
    } catch (error) {
      store.close();
      throw error;
    }
    const seed = manifestValue.change?.configPatch?.implementationSource;
    if (seed) {
      if (typeof seed.path !== "string" || typeof seed.sha256 !== "string") {
        store.close();
        throw new Error("Verification implementation seed requires a source path and checksum.");
      }
      const configuredTarget = typeof seed.targetPath === "string" && seed.targetPath.trim()
        ? seed.targetPath.trim()
        : typeof manifestValue.change?.configPatch?.estimatorPath === "string" ? manifestValue.change.configPatch.estimatorPath.trim() : "";
      if (!configuredTarget) {
        store.close();
        throw new Error("Verification implementation seed requires a declared adapter-workspace targetPath.");
      }
      try {
        const seeded = seedVerificationImplementation(rootPath, worktree, options.workspaceRelativePath ?? ".", seed.path, configuredTarget, seed.sha256);
        store.appendEvent("experiment.implementation.seeded", { experimentId, sourcePath: relative(rootPath, seeded.sourcePath), sha256: seeded.sourceSha256, targetPath: relative(worktree, seeded.targetPath), implementationMode: "verify" });
        const snapshot = captureImplementationSnapshot(worktree, [...Object.keys(seeded.snapshot.files), ...stagedArtifactPaths]);
        store.appendEvent("experiment.implementation.completed", { experimentId, ...snapshot, implementationMode: "verify", seeded: true });
        console.log(`Experiment ${experimentId} · verification-only · seeded pinned source ${relative(worktree, seeded.targetPath)} · ${seeded.sourceSha256}`);
      } catch (error) {
        store.close();
        throw error;
      }
    } else {
      if (stagedArtifactPaths.length) {
        const snapshot = captureImplementationSnapshot(worktree, stagedArtifactPaths);
        store.appendEvent("experiment.implementation.completed", { experimentId, ...snapshot, implementationMode: "verify", seeded: false });
      }
      store.appendEvent("experiment.implementation.skipped", { experimentId, reason: "verification-only experiment; existing implementation is the subject of the test", implementationMode: "verify" });
    }
    store.close();
    if (!seed) console.log(`Experiment ${experimentId} · verification-only; preserving source and running declared evidence checks`);
    return;
  }
  await seedFromParent(worktree, experimentId, normalizeFamily((hypothesis as { formulationFamily?: unknown } | undefined)?.formulationFamily));
  const captureCodeHealth = async (): Promise<ReturnType<typeof snapshotCodeHealth>> => {
    const inventory = await runProcess(["rg", "--files", "-g", "!.git/**", "-g", "!.sota/**", "-g", "!node_modules/**"], worktree, 60_000);
    const files: CodeHealthFile[] = [];
    for (const path of inventory.stdout.split("\n").filter((entry) => /\.(?:ts|tsx|js|jsx|mjs|cjs|py|rs|go|java|kt|cpp|cc|cxx|c|h|hpp|rb|php|swift|sh)$/i.test(entry)).slice(0, 2_000)) {
      try {
        const absolute = join(worktree, path);
        if (statSync(absolute).size > 1_000_000) continue;
        files.push({ path, content: readFileSync(absolute, "utf8") });
      } catch { /* binary or concurrently removed */ }
    }
    return snapshotCodeHealth(files);
  };
  const healthBefore = await captureCodeHealth();
  const configuredTarget = typeof manifestValue.change?.configPatch?.estimatorPath === "string" ? manifestValue.change.configPatch.estimatorPath.trim() : "";
  const seedTarget = typeof manifestValue.change?.configPatch?.implementationSource?.targetPath === "string" ? manifestValue.change.configPatch.implementationSource.targetPath.trim() : "";
  const target = configuredTarget || seedTarget || undefined;
  const implementationPaths = resolveImplementationPaths(worktree, options.workspaceRelativePath ?? ".", target);
  const integrity = captureProtectedFiles(implementationPaths.workspaceRoot, options.protectedCommands ?? [], [], target ? [target] : []);
  const targetPath = implementationPaths.targetPath;
  let safeTarget = targetPath && existsSync(targetPath) ? targetPath : undefined;
  const targetRelativeToWorktree = implementationPaths.targetRelativeToWorktree;
  const seed = manifestValue.change?.configPatch?.implementationSource;
  let seededImplementation: { sourcePath: string; sourceSha256: string; targetPath: string } | undefined;
  if (seed) {
    if (typeof seed.path !== "string" || typeof seed.sha256 !== "string") throw new Error("Implementation seed requires a source path and checksum.");
    const seedDestination = seedTarget ? implementationPaths.targetPath : safeTarget ?? resolveImplementationPaths(worktree, options.workspaceRelativePath ?? ".", seed.path).targetPath;
    if (!seedDestination) throw new Error("Implementation seed requires a safe candidate destination.");
    seededImplementation = seedImplementationSource(rootPath, seedDestination, seed.path, seed.sha256);
    const seedStore = new ResearchStore(statePath);
    seedStore.appendEvent("experiment.implementation.seeded", { experimentId, sourcePath: relative(rootPath, seededImplementation.sourcePath), sha256: seededImplementation.sourceSha256, targetPath: relative(worktree, seededImplementation.targetPath) });
    seedStore.close();
  }
  // An explicit verified seed defines the candidate baseline, including its helpers.
  // Allow that baseline to replace older tracked copies only in the isolated worktree.
  const stagedArtifacts = seedImplementationArtifacts(rootPath, worktree, options.workspaceRelativePath ?? ".", implementationArtifacts, { replaceExisting: Boolean(seededImplementation) });
  // Staging a different baseline is not an engineer's algorithmic intervention.
  // Measure subsequent edits against the fully staged candidate, including new entrypoints.
  safeTarget = targetPath && existsSync(targetPath) ? targetPath : undefined;
  const targetHashBefore = safeTarget ? sha256File(safeTarget) : undefined;
  const stagedArtifactPaths = stagedArtifacts.map((artifact) => relative(worktree, artifact.targetPath));
  if (stagedArtifacts.length) {
    const artifactStore = new ResearchStore(statePath);
    for (const artifact of stagedArtifacts) artifactStore.appendEvent("experiment.implementation.artifact_staged", { experimentId, sourcePath: relative(rootPath, artifact.sourcePath), sha256: artifact.sourceSha256, targetPath: relative(worktree, artifact.targetPath) });
    artifactStore.close();
  }
  const changedSourcePaths = async (): Promise<string[]> => {
    const status = await runProcess(["git", "status", "--porcelain=v1", "-z", "--untracked-files=all"], worktree, 60_000);
    return status.stdout.split("\0").filter(Boolean).map((entry) => entry.slice(3).split(" -> ").at(-1) ?? entry.slice(3));
  };
  const inventory = await runProcess(["rg", "--files", "-g", "!.git/**", "-g", "!.sota/**", "-g", "!node_modules/**"], worktree, 60_000);
  const engineerGuidance = loadProjectGuidance(rootPath, "experiment engineer");
  const task = {
    role: "experiment engineer",
    objective: `Implement the selected hypothesis in this isolated worktree. It already holds the current champion implementation (the best result so far); build on it. Implement the idea fully: if it calls for a new algorithm or architecture, write it, rewriting or replacing code as needed, and do not water it down to a token tweak. Keep the code as simple as the idea allows. Run quick smoke checks so the evaluator will not crash, then leave the worktree ready for evaluation. If the solution trains or persists learned artifacts, check save, reload, and inference on a tiny fixture before an expensive fit, and report infeasibility instead of silently shortening training. Do not touch files outside this worktree, change the evaluator, submit anything, or invent a result.${seededImplementation ? " A checksum-verified seed has already been copied to the declared candidate entrypoint; preserve that implementation and make only the hypothesis-specific change." : ""}${stagedArtifacts.length ? " Checksum-pinned auxiliary inputs are staged at the listed paths. Treat them as immutable evidence/input: do not modify them. If the evaluated solution needs fitted parameters at runtime, embed them in source or make the package explicitly include the verified asset." : ""} If the selected provider cannot edit files directly, return ONLY an applicable unified diff whose first line begins with diff --git; otherwise perform the edit and summarize it.`,
    context: {
      manifest,
      hypothesis,
      worktree,
      // The engineer writes the code, so it needs the project's own brief as much as the researchers do.
      ...(engineerGuidance ? { projectGuidance: { paths: engineerGuidance.paths, text: engineerGuidance.text } } : {}),
      ...(seededImplementation ? { seededImplementation: { sourceSha256: seededImplementation.sourceSha256, targetPath: relative(worktree, seededImplementation.targetPath) } } : {}),
      workspaceFiles: [...new Set([...inventory.stdout.split("\n").filter(Boolean), ...stagedArtifactPaths])].slice(0, 300),
      ...(stagedArtifacts.length ? { stagedImplementationArtifacts: stagedArtifacts.map((artifact) => ({ path: relative(worktree, artifact.targetPath), sha256: artifact.sourceSha256, readOnlyInput: true })) } : {}),
      ...(safeTarget && targetRelativeToWorktree ? { targetFile: { path: targetRelativeToWorktree, content: readFileSync(safeTarget, "utf8").slice(0, 60_000) } } : {}),
    },
  } as const;
  let implementationFailure: string | undefined;
  await preserveInterruptedImplementation(async () => {
    if (isToolCapableProvider(options.provider)) {
      const result = await runWithLocalFallback(task, {
        provider: options.provider,
        model: options.model,
        cwd: worktree,
        reasoningEffort: options.thinking,
        sandbox: "workspace-write", sandboxAutonomy: options.autonomy,
        limitPolicy: options.limitPolicy ?? "auto",
      }, options.fallbackLocalModel, (message) => console.log(`Experiment ${experimentId} · ${message}`));
      // A local fallback cannot edit the worktree, so it returns a patch. Codex
      // normally edits in place and returns prose; applying only a parseable
      // diff keeps both routes compatible and avoids trusting model narration.
      const fallbackDiff = extractUnifiedDiff(String(result.output));
      if (fallbackDiff) {
        try { await applyUnifiedDiff(worktree, fallbackDiff); }
        catch (error) { implementationFailure = error instanceof Error ? error.message : String(error); }
      }
    } else {
      const result = await runWithLocalFallback({
        ...task,
        objective: `${task.objective}\nYou cannot call tools directly. Return ONLY a unified diff whose first line begins with diff --git. The diff must be applicable from the worktree root. Do not return a plan or prose.`,
      }, {
        provider: options.provider,
        model: options.model,
        cwd: worktree,
        reasoningEffort: options.thinking,
        sandbox: "read-only",
      }, undefined, (message) => console.log(`Experiment ${experimentId} · ${message}`));
      const diff = extractUnifiedDiff(String(result.output));
      if (!diff) implementationFailure = "Local experiment engineer did not return a valid unified diff.";
      else {
        try { await applyUnifiedDiff(worktree, diff); }
        catch (error) { implementationFailure = error instanceof Error ? error.message : String(error); }
      }
    }
  }, {
    worktree,
    paths: async () => [...(await changedSourcePaths()).filter(path => /\.(?:ts|tsx|js|jsx|mjs|cjs|py|rs|go|java|kt|cpp|cc|cxx|c|h|hpp|rb|php|swift|sh)$/i.test(path)), ...stagedArtifactPaths],
    record: payload => {
      const interruptedStore = new ResearchStore(statePath);
      try { interruptedStore.appendEvent("experiment.implementation.interrupted", { experimentId, ...payload }); }
      finally { interruptedStore.close(); }
    },
  });
  const currentPaths = await changedSourcePaths();
  const currentTargetHash = safeTarget && existsSync(safeTarget) ? sha256File(safeTarget) : undefined;
  if (!implementationChanged(targetHashBefore, currentTargetHash, currentPaths, Boolean(safeTarget))) {
    console.log(`Experiment ${experimentId} · candidate source unchanged${implementationFailure ? ` (${implementationFailure})` : ""}; attempting up to two validated patch recoveries`);
    let patchFailure: string | undefined;
    let recovered = false;
    if (isToolCapableProvider(options.provider)) {
      try {
        await runWithLocalFallback({
          ...task,
          objective: implementationEditRetryPrompt(task.objective, safeTarget ? targetRelativeToWorktree : undefined, implementationFailure),
        }, {
          provider: options.provider,
          model: options.model,
          cwd: worktree,
          reasoningEffort: options.thinking,
          sandbox: "workspace-write", sandboxAutonomy: options.autonomy,
          limitPolicy: options.limitPolicy ?? "auto",
        }, options.fallbackLocalModel, (message) => console.log(`Experiment ${experimentId} · direct edit recovery · ${message}`));
      } catch (error) {
        implementationFailure = error instanceof Error ? error.message : String(error);
      }
      const editPaths = await changedSourcePaths();
      const editTargetHash = safeTarget && existsSync(safeTarget) ? sha256File(safeTarget) : undefined;
      recovered = implementationChanged(targetHashBefore, editTargetHash, editPaths, Boolean(safeTarget));
      if (recovered) console.log(`Experiment ${experimentId} · direct edit recovery produced candidate source`);
    }
    for (let attempt = 1; attempt <= 2 && !recovered; attempt += 1) {
      const patchResult = await runWithLocalFallback({
        ...task,
        objective: implementationRetryPrompt(task.objective, safeTarget ? targetRelativeToWorktree : undefined, patchFailure),
      }, {
        provider: options.provider,
        model: options.model,
        cwd: worktree,
        reasoningEffort: options.thinking,
        sandbox: "read-only",
        limitPolicy: options.limitPolicy ?? "auto",
      }, options.fallbackLocalModel, (message) => console.log(`Experiment ${experimentId} · patch recovery ${attempt}/2 · ${message}`));
      const patch = extractUnifiedDiff(String(patchResult.output));
      if (!patch) {
        patchFailure = "No applicable unified diff was returned.";
      } else {
        try {
          await applyUnifiedDiff(worktree, patch);
          recovered = true;
        } catch (error) {
          patchFailure = error instanceof Error ? error.message : String(error);
        }
      }
    }
    if (!recovered) throw new Error(`Experiment implementation failed closed: initial attempt${implementationFailure ? `: ${implementationFailure}` : " produced no candidate source change"}; two bounded patch-recovery attempts failed: ${patchFailure ?? "no applicable diff"}`);
    const recoveredPaths = await changedSourcePaths();
    const recoveredHash = safeTarget && existsSync(safeTarget) ? sha256File(safeTarget) : undefined;
    if (!implementationChanged(targetHashBefore, recoveredHash, recoveredPaths, Boolean(safeTarget))) {
      throw new Error(`Experiment implementation failed closed: candidate source remained unchanged after two patch recoveries (${target ?? "no declared implementation entrypoint"}).`);
    }
  }
  const healthAfter = await captureCodeHealth();
  const health = assessCodeHealth(healthBefore, healthAfter);
  const healthStore = new ResearchStore(statePath);
  const priorAssessments = healthStore.eventsByType("experiment.code_health.assessed")
    .map((event) => {
      const payload = event.payload && typeof event.payload === "object" ? event.payload as { worktree?: unknown; assessment?: unknown } : {};
      return typeof payload.worktree === "string" && payload.assessment && typeof payload.assessment === "object"
        && ["pass", "warn", "fail"].includes((payload.assessment as { status?: unknown }).status as string)
        ? { scope: payload.worktree, assessment: payload.assessment as CodeHealthAssessment }
        : undefined;
    })
    .filter((entry): entry is ScopedCodeHealthAssessment => entry !== undefined);
  const trend = assessScopedCodeHealthTrend(priorAssessments, worktree, health);
  healthStore.appendEvent("experiment.code_health.assessed", { experimentId, worktree, before: healthBefore, after: healthAfter, assessment: health, trend });
  healthStore.close();
  if (health.status === "fail" || trend.status === "fail") throw new Error(`Code-health guard rejected ${experimentId}: ${[...health.reasons, ...trend.reasons].join("; ")}`);
  const changed = changedProtectedFiles(integrity, implementationPaths.workspaceRoot);
  if (changed.length) throw new Error(`Specification-gaming guard rejected ${experimentId}: protected evaluator files changed: ${changed.join(", ")}`);
  const finalSourcePaths = await changedSourcePaths();
  const snapshot = captureImplementationSnapshot(worktree, [...finalSourcePaths.filter((path) => /\.(?:ts|tsx|js|jsx|mjs|cjs|py|rs|go|java|kt|cpp|cc|cxx|c|h|hpp|rb|php|swift|sh)$/i.test(path)), ...stagedArtifactPaths]);
  const implementationStore = new ResearchStore(statePath);
  implementationStore.appendEvent("experiment.implementation.completed", { experimentId, ...snapshot });
  implementationStore.close();
}

type ControllerDirective = "run" | "pause" | "stop";

type ModalControllerControl = { action?: string; status?: string; requestId?: string; requestedAt?: number; appliedAt?: number; appliedBy?: number };

function acknowledgeModalControllerControl(action: "pause" | "resume" | "stop"): void {
  const path = process.env.EVIDRA_CONTROLLER_CONTROL_FILE;
  if (!path || !existsSync(path)) return;
  try {
    const payload = JSON.parse(readFileSync(path, "utf8")) as ModalControllerControl;
    if (payload.action !== action || payload.status === "applied") return;
    writeFileSync(path, JSON.stringify({ ...payload, status: "applied", appliedAt: Date.now() / 1000, appliedBy: process.pid }));
  } catch {
    // The next safe boundary will retry the acknowledgement. A malformed or
    // concurrently replaced request must never stop the research loop.
  }
}

function controllerDirective(): ControllerDirective {
  // Local controllers are controlled through the durable lease. Modal uses a
  // small control file because its controller and client have separate
  // processes/volumes. Read both paths so pause/resume/stop have identical
  // semantics regardless of where the controller is running.
  try {
    const store = new ResearchStore(statePath);
    const requested = store.controllerLease()?.requestedAction;
    store.close();
    if (requested === "stop") return "stop";
    if (requested === "pause") return "pause";
  } catch {
    // The file-based control path remains available if the state volume is
    // temporarily unavailable.
  }
  const path = process.env.EVIDRA_CONTROLLER_CONTROL_FILE;
  if (!path || !existsSync(path)) return "run";
  try {
    const payload = JSON.parse(readFileSync(path, "utf8")) as ModalControllerControl;
    // A pause is intentionally durable across controller restarts. A stop is
    // terminal and must be acknowledged before exit, otherwise a restarted
    // Modal function would immediately stop again on the old request.
    if (payload.status === "applied" && payload.action === "pause") return "pause";
    return payload.status === "applied" ? "run" : payload.action === "pause" || payload.action === "stop" ? payload.action : "run";
  } catch {
    return "run";
  }
}

async function waitForControllerDirective(onPause?: () => void, onResume?: () => void): Promise<"run" | "stop"> {
  let paused = false;
  while (true) {
    const directive = controllerDirective();
    if (directive === "stop") return "stop";
    if (directive === "pause") {
      if (!paused) {
        paused = true;
        acknowledgeModalControllerControl("pause");
        onPause?.();
      }
      await new Promise((resolve) => setTimeout(resolve, 5_000));
      continue;
    }
    if (paused) onResume?.();
    if (paused) acknowledgeModalControllerControl("resume");
    return "run";
  }
}

/** Sleep in short slices so a long provider reset wait remains interruptible. */
async function waitForProviderReset(delayMs: number): Promise<"elapsed" | "stop"> {
  const deadline = Date.now() + Math.max(0, delayMs);
  while (Date.now() < deadline) {
    if (controllerDirective() === "stop") return "stop";
    await new Promise<void>((resolve) => setTimeout(resolve, Math.min(5_000, Math.max(1, deadline - Date.now()))));
  }
  return "elapsed";
}

async function acquireCliControllerLease(mode: "research" | "challenge", resumedCampaignStartedAt?: string): Promise<() => void> {
  const controllerId = `cli-${process.pid}-${Date.now()}`;
  const initial = new ResearchStore(statePath);
  const integrity = initial.verifyEventChain();
  if (integrity.status === "invalid") {
    initial.close();
    throw new Error(`Durable event history failed integrity verification at event ${integrity.brokenAt ?? "unknown"}: ${integrity.reason ?? "unknown integrity failure"}. Run 'evidra integrity events' and repair or restore the state before resuming autonomy.`);
  }
  // Keep the portable workspace-local default, but allow operators to place
  // safety snapshots on a separate state volume when the project filesystem
  // is full (or when the workspace itself is ephemeral).
  const backupDirectory = resolve(process.env.EVIDRA_BACKUP_DIR ?? join(root, ".sota", "backups"));
  mkdirSync(backupDirectory, { recursive: true });
  const backupPath = join(backupDirectory, `controller-start-${new Date().toISOString().replace(/[:.]/g, "-")}.sqlite`);
  try {
    await initial.backup(backupPath);
    initial.appendEvent("state.backup.created", { path: relative(root, backupPath), reason: "controller-start" });
  } catch (error) {
    initial.close();
    throw new Error(`Unable to create the autonomous startup backup: ${error instanceof Error ? error.message : String(error)}`);
  }
  const acquired = initial.acquireControllerLease(controllerId, process.pid, mode, "starting");
  initial.close();
  if (!acquired.acquired) {
    const lease = acquired.lease;
    throw new Error(`Another Evidra controller is already running (pid ${lease?.pid ?? "unknown"}, step ${lease?.currentStep ?? "unknown"}). Use evidra controller status or pause it before starting another campaign.`);
  }
  const recoveredStore = new ResearchStore(statePath);
  const recoveredCycles = resumedCampaignStartedAt ? recoveredStore.recoverAbandonedCampaignCycles(resumedCampaignStartedAt) : [];
  const recoveredExperiments = recoveredStore.recoverStaleExperiments();
  const recoveredTraces = recoverUncommittedTraceFiles(root, recoveredStore, 100, stateDirectory);
  recoveredStore.close();
  if (recoveredCycles.length) console.log(`Recovered ${recoveredCycles.length} abandoned campaign cycle ticket(s) from the durable checkpoint.`);
  if (recoveredExperiments.length) console.log(`Recovered ${recoveredExperiments.length} stale experiment(s) from a previous controller.`);
  if (recoveredTraces) console.log(`Recovered ${recoveredTraces} partial Codex trace(s) from a previous controller.`);
  let released = false;
  const heartbeat = setInterval(() => {
    try {
      const store = new ResearchStore(statePath);
      store.heartbeatControllerLease(controllerId, mode, "research-cycle");
      store.close();
    } catch {
      // The active loop remains authoritative; a later lease check will detect failure.
    }
  }, 10_000);
  heartbeat.unref();
  const release = (): void => {
    if (released) return;
    released = true;
    clearInterval(heartbeat);
    try {
      const store = new ResearchStore(statePath);
      store.releaseControllerLease(controllerId);
      store.close();
    } catch {
      // Process shutdown must not turn a completed campaign into an exit failure.
    }
  };
  process.once("exit", release);
  return release;
}

/** Persist the last autonomous phase before work begins, so restart/status paths never guess. */
function recordCampaignCheckpoint<T extends { status: string }>(campaign: T, mode: "research" | "challenge", cycle: number, step: CampaignCheckpointStep): T & CampaignCheckpoint {
  const store = new ResearchStore(statePath);
  const lease = store.controllerLease();
  if (lease?.status === "running" && lease.pid === process.pid && lease.controllerId) store.heartbeatControllerLease(lease.controllerId, mode, step);
  const activeTaskIds = activeCampaignTaskIds(store.queueTasks());
  const checkpointed = withCampaignCheckpoint(campaign, step, cycle, new Date().toISOString(), activeTaskIds);
  store.saveCampaign(checkpointed);
  store.setSchedulerState({ status: campaign.status === "completed" ? "idle" : campaign.status === "paused" ? "paused" : "running", mode, currentStep: step });
  store.appendEvent("research.campaign.checkpoint", { cycle, step, mode });
  store.close();
  return checkpointed;
}

/** A thrown controller turn must leave a paused, resumable campaign, never a false "running" state. */
function pauseCampaignAfterControllerError(error: unknown): void {
  const store = new ResearchStore(statePath);
  try {
    const lease = store.controllerLease();
    if (!lease || lease.pid !== process.pid) return;
    store.releaseControllerLease(lease.controllerId);
    const campaign = store.campaign() as ({ status?: string; startedAt?: string; pausedAt?: string; pausedDurationMinutes?: number; runtime?: { mode?: unknown } } & Partial<CampaignCheckpoint>) | undefined;
    if (!campaign || campaign.status !== "running") return;
    const mode = campaign.runtime?.mode === "challenge" ? "challenge" : "research";
    const paused = pauseCampaign(campaign as typeof campaign & { status: "running"; startedAt: string });
    store.saveCampaign(paused);
    store.setSchedulerState({ status: "paused", mode, currentStep: "controller-error-paused" });
    const checkpoint = readCampaignCheckpoint(campaign);
    const safeError = redactSecrets(error instanceof Error ? error.message : String(error)).slice(0, 600);
    if (checkpoint) {
      for (const taskId of checkpoint.activeTaskIds ?? []) {
        const task = store.queueTasks().find((entry) => entry.id === taskId);
        if (!task || task.status !== "running" || task.kind !== "research.cycle" || !task.ownerId?.startsWith("controller-cycle-")) continue;
        store.updateTask(task.id, "failed", { error: safeError, failureClass: "controller_error", checkpointPreserved: true, retryableOnResume: true });
      }
    }
    store.appendEvent("research.controller.error_paused", {
      mode,
      pid: process.pid,
      error: safeError,
      checkpoint: checkpoint ? { currentCycle: checkpoint.currentCycle, currentStep: checkpoint.currentStep } : null,
    });
  } finally {
    store.close();
  }
}

async function ingestCompetitionSources(adapter: ReturnType<typeof activeCompetition>): Promise<void> {
  const configuredSources = competitionResearchSources(adapter.config);
  if (!configuredSources.length) return;
  const store = new ResearchStore(statePath);
  const known = new Map<string, { payload: unknown; createdAt: string }>();
  for (const entry of store.sources()) {
    const url = (entry.payload as { url?: string }).url;
    if (url && !known.has(canonicalSourceUrl(url))) known.set(canonicalSourceUrl(url), entry);
  }
  for (const configured of configuredSources) {
    const { url } = configured;
    const prior = known.get(canonicalSourceUrl(url));
    const refreshMs = competitionSourceRefreshMs(configured);
    if (prior && sourceIsFresh(prior, refreshMs)) continue;
    try {
      const source = await retrieveSource(url);
      const claimRecords = sourceClaimRecords(source.text);
      const claims = claimRecords.map((claim) => claim.statement);
      const insights = extractCompetitionInsights(source.text, configured.kind);
      store.saveSource({ id: source.id, payload: { ...source, claims, channelKind: configured.kind, insights } });
      for (const [index, claim] of claimRecords.entries()) {
        const statement = claim.statement;
        const claimId = `${source.id}_claim_${index + 1}`;
        store.saveClaim({ id: claimId, payload: { id: claimId, statement, excerpt: claim.excerpt, sourceSpan: { start: claim.start, end: claim.end }, scope: source.url, confidence: 0.35, sourceType: competitionResearchClaimType(configured.kind), sourceId: source.id, status: "active" } });
        store.saveEdge({ id: `edge_${claimId}_${source.id}`, fromId: claimId, toId: source.id, relation: "derived_from", confidence: 0.35, evidenceIds: [claimId] });
      }
      const change = competitionSourceChange(prior ? (prior.payload as { text?: string }).text : undefined, source.text);
      if (change.changed) store.appendEvent("challenge.source.changed", { url, channelKind: configured.kind, added: change.added, removedCount: change.removedCount, previousSource: (prior?.payload as { id?: string } | undefined)?.id });
      store.appendEvent(prior ? "challenge.source.refreshed" : "challenge.source.ingested", { url, title: source.title, claims: claims.length, channelKind: configured.kind, insightCounts: { leaderboard: insights.leaderboard.length, discussions: insights.discussions.length, signals: insights.signals.length }, previousSource: prior ? (prior.payload as { id?: string }).id : undefined });
    } catch (error) {
      store.appendEvent("challenge.source.failed", { url, error: error instanceof Error ? error.message : String(error) });
    }
  }
  store.close();
}

program.name("evidra").description("Research-focused autonomous experimentation workbench").version(evidraVersion());

program.command("init")
  .argument("<workspace>", "workspace or competition manifest to initialize")
  .action((workspace: string) => {
    const adapter = loadCompetitionAdapter(root, workspace);
    const projectDir = join(root, "competitions", adapter.id);
    mkdirSync(join(projectDir, "experiments"), { recursive: true });
    mkdirSync(join(projectDir, "reports"), { recursive: true });
    mkdirSync(join(projectDir, "submissions"), { recursive: true });
    mkdirSync(join(root, ".sota"), { recursive: true });
    const configPath = join(projectDir, "competition.json");
    if (!existsSync(configPath)) writeFileSync(configPath, `${JSON.stringify(competitionManifestForInitialization(adapter, root), null, 2)}\n`);
    const store = new ResearchStore(statePath);
    if (!store.project()) {
      store.createProject({ id: `evidra-${adapter.id}`, name: adapter.config.name, competitionId: adapter.id, config: adapter.config });
    }
    store.close();
    console.log(`Initialized Evidra project for ${adapter.config.name}`);
    console.log(`Configuration: ${configPath}`);
  });

program.command("status").action(() => {
  const store = new ResearchStore(statePath);
  const project = store.project();
  if (!project) {
    console.log("No Evidra project initialized. Start with: evidra init local-research or evidra init <workspace>");
  } else {
    console.log(`Project       ${project.name}`);
    console.log(`Workspace     ${project.competitionId}`);
    console.log(`Workspace ID  ${store.workspaceId()}`);
    console.log(`Events        ${store.eventCount()}`);
    const integrity = store.verifyEventChain();
    console.log(`Integrity     ${integrity.status.toUpperCase()}${integrity.legacy ? ` (${integrity.legacy} legacy)` : ""}`);
    console.log(formatGoalAlignment(goalAlignment(store)).replaceAll("\n", "\n              "));
    const campaign = store.campaign() as { goalSetId?: string; runtime?: { mode?: unknown } } | undefined;
    const scheduler = store.schedulerState();
    const mode = resolveCampaignMode(campaign?.runtime?.mode, scheduler.mode);
    const goals = phaseGoalsForMode(store.phaseGoals().map((entry) => PhaseGoalSchema.parse(entry.payload)), mode, campaign?.goalSetId);
    if (goals.length) {
      console.log(`Mode          ${mode}`);
      console.log("Stages        " + researchStageProgress(goals).map((stage) => `${stage.stage} ${stage.completed}/${stage.total} ${stage.status}`).join(" · "));
    }
    const lease = store.liveControllerLease();
    const running = store.experiments().filter((entry) => (entry.payload as { status?: unknown }).status === "running");
    if (!lease && running.length) console.log(`Stale experiments ${running.length} (no live controller; run research/challenge to recover safely)`);
    const attention = operatorAttention(store, root);
    console.log(`Health        ${attention.health.status.toUpperCase()} · controller ${attention.health.controller} · campaign ${attention.health.campaign} · ${attention.health.reason}`);
    console.log(`Attention     ${attention.total} total · ${attention.critical} critical · ${attention.warning} warning${attention.total ? `\n              ${attention.items.slice(0, 6).map((item) => `${item.severity} ${item.summary} → ${item.next}`).join("\n              ")}` : ""}`);
  }
  store.close();
});

const attentionCommand = program.command("attention").description("Inspect and triage durable operator attention");
attentionCommand.command("list").option("--json", "emit machine-readable attention").description("Show current actionable attention items").action((options: { json?: boolean }) => {
  const store = new ResearchStore(statePath);
  const raw = operatorAttention(store, root);
  const report = { ...raw, items: raw.items.map((item) => ({ ...item, fingerprint: attentionFingerprint(item) })) };
  if (options.json) console.log(JSON.stringify(report, null, 2));
  else console.log(`Health  ${raw.health.status.toUpperCase()} · ${raw.health.reason}\n${raw.total ? raw.items.map((item) => `${item.severity.padEnd(8)} ${item.id}\n  ${item.summary}\n  next: ${item.next}\n  fingerprint: ${attentionFingerprint(item)}`).join("\n") : "No actionable attention."}`);
  store.close();
});
attentionCommand.command("ack <id>").option("--note <note>", "operator note").description("Acknowledge one attention item until its state changes").action((id: string, options: { note?: string }) => {
  const store = new ResearchStore(statePath);
  const item = operatorAttention(store, root).items.find((entry) => entry.id === id);
  if (!item) { store.close(); throw new Error(`Unknown or already acknowledged attention item '${id}'.`); }
  const result = store.acknowledgeAttention(id, attentionFingerprint(item), "operator", options.note);
  console.log(`${result.changed ? "Acknowledged" : "Already acknowledged"} ${id}.`);
  store.close();
});
attentionCommand.command("unack <id>").description("Reopen one acknowledged attention item").action((id: string) => {
  const store = new ResearchStore(statePath);
  const changed = store.clearAttentionAcknowledgement(id, "operator");
  store.close();
  if (!changed) throw new Error(`No acknowledgement found for '${id}'.`);
  console.log(`Reopened ${id}.`);
});

program.command("organization")
  .option("--json", "emit the bounded organization projection as JSON")
  .description("Inspect campaign mission, phase ownership, reporting lines, and active work")
  .action((options: { json?: boolean }) => {
    const store = new ResearchStore(statePath);
    const map = campaignOrganization(store);
    console.log(options.json ? JSON.stringify(map, null, 2) : formatCampaignOrganization(map));
    store.close();
  });

program.command("goals")
  .option("--mode <mode>", "filter by research or challenge mode")
  .option("--all", "include historical goal sets; stage progress still reflects the current set")
  .option("--json", "emit machine-readable goal state")
  .description("Inspect the durable goal tree, criteria, evidence, and stage progress")
  .action((options: { mode?: string; all?: boolean; json?: boolean }) => {
    if (options.mode !== undefined && options.mode !== "research" && options.mode !== "challenge") throw new Error("Goal mode must be research or challenge.");
    const store = new ResearchStore(statePath);
    const campaign = store.campaign() as { goal?: unknown; goalSetId?: string; runtime?: { mode?: unknown } } | undefined;
    const campaignMode = campaign?.runtime?.mode === "challenge" || campaign?.runtime?.mode === "research" ? campaign.runtime.mode : undefined;
    const mode: "research" | "challenge" = options.mode === "challenge" || options.mode === "research" ? options.mode : campaignMode ?? (store.schedulerState().mode === "challenge" ? "challenge" : "research");
    const goals = store.phaseGoals().flatMap((entry) => {
      const parsed = PhaseGoalSchema.safeParse(entry.payload);
      return parsed.success ? [parsed.data] : [];
    });
    const allModeGoals = phaseGoalsForMode(goals, mode);
    const currentGoals = phaseGoalsForCurrentSet(goals, mode, campaign?.goalSetId);
    const displayedGoals = options.all ? allModeGoals : currentGoals;
    const stages = researchStageProgress(currentGoals);
    const output = {
      mode,
      objective: typeof campaign?.goal === "string" ? campaign.goal : null,
      stages,
      goals: displayedGoals.map((goal) => ({ id: goal.id, goalSetId: goal.goalSetId ?? null, phase: goal.phase, title: goal.title, objective: goal.objective, status: goal.status, criteria: goal.completionCriteria, evidenceIds: goal.evidenceIds, attempts: goal.attempts, createdAt: goal.createdAt, updatedAt: goal.updatedAt })),
    };
    if (options.json) console.log(JSON.stringify(output, null, 2));
    else {
      console.log(`Goals · ${mode}${options.all ? " · all goal sets" : currentGoals[0]?.goalSetId ? ` · set ${currentGoals[0].goalSetId}` : ""}${output.objective ? `\nObjective: ${output.objective}` : ""}`);
      console.log(`\nStages\n${stages.map((stage) => `  ${stage.status.padEnd(7)} ${stage.stage.padEnd(8)} ${stage.completed}/${stage.total} · ${stage.activePhase ?? "ready"}`).join("\n") || "  No stages initialized."}`);
      console.log(`\nGoal tree\n${displayedGoals.map((goal) => `${goal.status === "met" ? "✓" : goal.status === "blocked" ? "!" : goal.status === "active" ? "●" : "○"} ${goal.phase} · ${goal.title} · ${goal.status}\n    ${goal.objective}\n    criteria ${goal.completionCriteria.map((criterion, index) => `${index + 1}. ${criterion}`).join(" | ")}\n    evidence ${goal.evidenceIds.length} · attempts ${goal.attempts}`).join("\n") || "  No goals initialized. Start a research or challenge campaign."}`);
    }
    store.close();
  });

program.command("guidance")
  .option("--json", "emit machine-readable guidance metadata")
  .description("Inspect bounded project runtime guidance loaded by research agents")
  .action((options: { json?: boolean }) => {
    const guidance = loadProjectGuidance(root);
    if (options.json) console.log(JSON.stringify(guidance ?? { paths: [], text: "", contentHash: null, truncated: false }, null, 2));
    else console.log(guidance ? `Project guidance\nFiles       ${guidance.paths.join(", ")}\nHash        ${guidance.contentHash}\nTruncated   ${guidance.truncated ? "yes" : "no"}\n\n${guidance.text}` : "No project guidance found. Add EVIDRA.md or .evidra/instructions.md.");
  });

const tools = program.command("tools")
  .option("--json", "emit the project tool registry as JSON")
  .description("Inspect built-in and explicitly granted project research tools")
  .action((options: { json?: boolean }) => {
    const manifest = loadExternalResearchTools(root);
    const active = availableResearchTools(root);
    const activeNames = new Set(active.map((tool) => tool.name));
    const registry = [...active, ...manifest.tools.filter((tool) => !activeNames.has(tool.name))].map((tool) => {
      const state = externalToolStatus(root, tool.name);
      return { name: tool.name, description: tool.description, readOnly: tool.readOnly, cacheable: tool.cacheable !== false, input: tool.input, status: state.status, health: state.health ?? null };
    });
    if (options.json) console.log(JSON.stringify({ tools: registry, manifest: manifest.path, warnings: manifest.warnings }, null, 2));
    else {
      console.log(`Research tools\nManifest    ${manifest.path ?? "none"}`);
      if (manifest.warnings.length) console.log(`Warnings\n${manifest.warnings.map((warning) => `  ! ${warning}`).join("\n")}`);
      console.log(`\n${registry.map((tool) => `  ${tool.name.padEnd(28)} ${tool.status} · ${tool.readOnly ? "read-only" : "mutating"}${tool.cacheable ? " · cacheable" : ""}${tool.health ? ` · health ${tool.health.status}${tool.health.failureStreak ? `/${tool.health.failureStreak}` : ""}` : ""}\n    ${tool.description}`).join("\n")}`);
    }
  });

tools.command("enable <name>").description("Enable a project research adapter").action((name: string) => {
  const state = setExternalToolStatus(root, name, "enabled");
  console.log(`Enabled ${name} (${state.changedAt}).`);
});
for (const action of ["disable", "quarantine"] as const) {
  tools.command(`${action} <name> [reason]`).description(`${action === "disable" ? "Disable" : "Quarantine"} a project research adapter`).action((name: string, reason?: string) => {
    const status = action === "disable" ? "disabled" : "quarantined";
    const state = setExternalToolStatus(root, name, status, reason);
    console.log(`${action[0].toUpperCase()}${action.slice(1)}d ${name}${state.reason ? `: ${state.reason}` : "."}`);
  });
}
tools.command("health [name]").description("Run bounded zero-argument health probes for active adapters").action(async (name?: string) => {
  const manifest = loadExternalResearchTools(root);
  const candidates = manifest.tools.filter((tool) => (!name || tool.name === name) && tool.input && Object.keys(tool.input).length === 0 && externalToolStatus(root, tool.name).status === "enabled");
  if (!candidates.length) {
    console.log(name ? `No enabled zero-argument adapter found for ${name}.` : "No enabled zero-argument adapters to probe.");
    return;
  }
  for (const tool of candidates) {
    const result = await executeResearchTool({ name: tool.name, arguments: {} }, { root, storePath: statePath, autonomy: "safe" });
    const state = recordExternalToolHealth(root, tool.name, result.ok, result.error);
    const health = state.health;
    console.log(`${result.ok ? "OK" : "FAIL"} ${tool.name}${result.error ? ` · ${result.error}` : ""}${health?.failureStreak ? ` · failure streak ${health.failureStreak}` : ""}${state.status === "quarantined" ? " · quarantined" : ""}`);
  }
});

program.command("export")
  .option("-o, --output <path>", "workspace-relative JSON bundle path", ".sota/exports/evidra-bundle.json")
  .description("Export a secret-redacted portable research bundle")
  .action((options: { output: string }) => {
    const output = resolve(root, options.output);
    const outputRelative = relative(root, output);
    if (outputRelative.startsWith("..") || outputRelative.startsWith("/") || outputRelative.includes("..")) throw new Error("Export path must stay inside the Evidra workspace.");
    const store = new ResearchStore(statePath);
    const bundle = createPortableBundle(store, root);
    mkdirSync(dirname(output), { recursive: true });
    writeFileSync(output, `${JSON.stringify(bundle, null, 2)}\n`);
    store.appendEvent("bundle.exported", { path: outputRelative, schemaVersion: bundle.schemaVersion, counts: bundle.counts });
    store.close();
    console.log(`Portable bundle exported\n  path: ${output}\n  type: ${bundle.type}\n  schema: ${bundle.schemaVersion}`);
  });

const bundle = new Command("bundle").description("Validate portable research bundles without importing evidence");
bundle.command("import <path>")
  .option("--replace", "replace existing custom role contracts")
  .description("Import only secret-free agent contracts; evidence and runtime state remain untouched")
  .action((path: string, options: { replace?: boolean }) => {
    const bundlePath = resolve(root, path);
    const stats = statSync(bundlePath);
    if (stats.size > 64 * 1024 * 1024) throw new Error("Bundle file exceeds the 64 MiB import limit.");
    let parsed: unknown;
    try { parsed = JSON.parse(readFileSync(bundlePath, "utf8")); } catch (error) { throw new Error(`Unable to parse bundle JSON: ${error instanceof Error ? error.message : String(error)}`); }
    const validation = validatePortableBundle(parsed, root);
    if (!validation.valid) throw new Error(`Bundle is invalid:\n${validation.errors.map((error) => `- ${error}`).join("\n")}`);
    const contracts = portableAgentContracts(parsed);
    const store = new ResearchStore(statePath);
    const imported: string[] = [];
    const skipped: string[] = [];
    try {
      for (const contract of contracts) {
        if (store.agentRoleContract(contract.role) && !options.replace) { skipped.push(contract.role); continue; }
        // Imports intentionally force reviewRequired=true. Existing admission
        // state is never elevated by a portable bundle.
        store.setAgentRoleContract(contract, `portable bundle import: ${relative(root, bundlePath)}`);
        imported.push(contract.role);
      }
      store.appendEvent("bundle.organization.imported", { path: relative(root, bundlePath), imported, skipped, privilegeElevation: false });
    } finally {
      store.close();
    }
    console.log(`Organization contracts imported\n  imported: ${imported.length}${imported.length ? ` · ${imported.join(", ")}` : ""}\n  skipped: ${skipped.length}${skipped.length ? ` · ${skipped.join(", ")}` : ""}\n  privilege elevation: none`);
  });
bundle.command("validate <path>")
  .option("--json", "emit machine-readable validation")
  .description("Check bundle schema, redaction, and artifact references")
  .action((path: string, options: { json?: boolean }) => {
    const bundlePath = resolve(root, path);
    const stats = statSync(bundlePath);
    if (stats.size > 64 * 1024 * 1024) throw new Error("Bundle file exceeds the 64 MiB validation limit.");
    let parsed: unknown;
    try { parsed = JSON.parse(readFileSync(bundlePath, "utf8")); } catch (error) { throw new Error(`Unable to parse bundle JSON: ${error instanceof Error ? error.message : String(error)}`); }
    const report = validatePortableBundle(parsed, root);
    if (options.json) console.log(JSON.stringify({ path: bundlePath, ...report }, null, 2));
    else console.log(`Bundle ${report.valid ? "VALID" : "INVALID"}\nPath       ${bundlePath}\nCounts     ${Object.entries(report.counts).map(([key, value]) => `${key}=${value}`).join(" · ")}${report.errors.length ? `\nErrors\n${report.errors.map((error) => `- ${error}`).join("\n")}` : ""}${report.warnings.length ? `\nWarnings\n${report.warnings.map((warning) => `- ${warning}`).join("\n")}` : ""}`);
    if (!report.valid) process.exitCode = 1;
  });
program.addCommand(bundle);

program.command("backup")
  .argument("[destination]", "workspace-relative SQLite backup path")
  .description("Create a consistent backup of durable research state")
  .action(async (destination: string | undefined) => {
    const path = workspaceBackupDestination(root, destination ?? join(".sota", "backups", `database-${new Date().toISOString().replace(/[:.]/g, "-")}.sqlite`), statePath);
    const store = new ResearchStore(statePath);
    try {
      await store.backup(path);
      store.appendEvent("state.backup.created", { path: relative(root, path) });
    } finally { store.close(); }
    console.log(`State backup created\n${path}`);
  });

program.command("doctor")
  .option("--json", "emit machine-readable diagnostics")
  .description("Check local providers, runtimes, and execution backends")
  .action(async (options: { json?: boolean }) => {
  const checks: string[] = [`workspace     ${root}`, `node          ${process.versions.node}`];
  const diagnostics: Array<{ name: string; status: "ok" | "missing" | "unavailable"; detail: string }> = [
    { name: "workspace", status: "ok", detail: root },
    { name: "node", status: "ok", detail: process.versions.node },
  ];
  for (const command of ["git", "rg", "uv", "ollama", "modal", "docker", "podman", "sbatch", "squeue", "sacct"]) {
    const result = await runProcess(["which", command], root, 5_000);
    const detail = result.exitCode === 0 ? result.stdout.trim() : "not found";
    checks.push(`${command.padEnd(13)}${detail}`);
    diagnostics.push({ name: command, status: result.exitCode === 0 ? "ok" : "missing", detail });
  }
  const codexPath = resolveCodexBinary();
  const codexResult = await runProcess(["which", codexPath], root, 5_000);
  const codexBinary = codexResult.exitCode === 0 ? codexResult.stdout.trim() : "not found";
  checks.push(`codex        ${codexBinary} (${codexPath})`);
  diagnostics.push({ name: "codex", status: codexResult.exitCode === 0 ? "ok" : "missing", detail: `${codexBinary} (${codexPath})` });
  const codexAuth = codexLoginStatus() || "not authenticated";
  const codexReady = codexResult.exitCode === 0 && !/not authenticated|not logged/i.test(codexAuth);
  checks.push(`codex auth    ${codexAuth}`);
  diagnostics.push({ name: "codex-auth", status: codexReady ? "ok" : "unavailable", detail: redactSecrets(codexAuth) });
  const claudePath = resolveClaudeBinary();
  const claudeResult = await runProcess(["which", claudePath], root, 5_000);
  const claudeBinary = claudeResult.exitCode === 0 ? claudeResult.stdout.trim() : "not found";
  checks.push(`claude       ${claudeBinary} (${claudePath})`);
  diagnostics.push({ name: "claude", status: claudeResult.exitCode === 0 ? "ok" : "missing", detail: `${claudeBinary} (${claudePath})` });
  const claudeAuth = claudeResult.exitCode === 0 ? claudeLoginStatus() : "not authenticated";
  const claudeReady = claudeResult.exitCode === 0 && /^Logged in/.test(claudeAuth);
  checks.push(`claude auth   ${claudeAuth}`);
  diagnostics.push({ name: "claude-auth", status: claudeReady ? "ok" : "unavailable", detail: redactSecrets(claudeAuth) });
  let localModelsReady = false;
  try {
    const models = await listLocalModels();
    localModelsReady = models.length > 0;
    const detail = models.length ? models.map((model) => model.id).join(", ") : "none installed";
    checks.push(`ollama models ${detail}`);
    diagnostics.push({ name: "ollama-models", status: models.length ? "ok" : "unavailable", detail });
  } catch (error) {
    const detail = redactSecrets(error instanceof Error ? error.message : String(error));
    checks.push(`ollama API    ${detail}`);
    diagnostics.push({ name: "ollama-api", status: "unavailable", detail });
  }
  let modalRuntimeReady = false;
  let modalInspectorReady = false;
  let modalCredentialsConfigured = false;
  const modalPresent = diagnostics.some((check) => check.name === "modal" && check.status === "ok");
  const modalVersion = modalPresent ? await runProcess(["modal", "--version"], root, 5_000).catch(() => undefined) : undefined;
  modalRuntimeReady = modalVersion?.exitCode === 0;
  const runtimeDetail = modalRuntimeReady ? redactSecrets(modalVersion!.stdout.trim()).slice(0, 300) || "CLI responds" : "CLI missing or unusable";
  checks.push(`modal runtime ${runtimeDetail}`);
  diagnostics.push({ name: "modal-runtime", status: modalRuntimeReady ? "ok" : "unavailable", detail: runtimeDetail });
  if (modalRuntimeReady) {
    const inspection = await runProcess([process.env.EVIDRA_MODAL_PYTHON ?? "python3", fileURLToPath(new URL("../modal_reconcile.py", import.meta.url)), "--check-runtime", "--check-credentials"], root, 5_000).catch(() => undefined);
    if (inspection?.exitCode === 0 && Buffer.byteLength(inspection.stdout) <= 4096) {
      try {
        const capability = JSON.parse(inspection.stdout) as { ready?: unknown; credentialsConfigured?: unknown };
        modalInspectorReady = capability.ready === true;
        modalCredentialsConfigured = modalInspectorReady && capability.credentialsConfigured === true;
      } catch { /* Malformed capability output is not readiness evidence. */ }
    }
  }
  const inspectorDetail = modalInspectorReady ? "allocation inspector available" : "allocation inspector unavailable; configure EVIDRA_MODAL_PYTHON with a compatible Modal SDK";
  checks.push(`modal SDK     ${inspectorDetail}`);
  diagnostics.push({ name: "modal-inspector", status: modalInspectorReady ? "ok" : "unavailable", detail: inspectorDetail });
  const modalAuth = modalCredentialsConfigured ? "credentials configured; authentication not verified" : "credentials unavailable or SDK inspector unusable";
  checks.push(`modal auth    ${modalAuth}`);
  diagnostics.push({ name: "modal-auth", status: modalCredentialsConfigured ? "ok" : "unavailable", detail: modalAuth });
  if (options.json) {
    console.log(JSON.stringify({
      workspace: root,
      node: process.versions.node,
      ready: (codexReady || claudeReady || localModelsReady) && ["git", "rg"].every((name) => diagnostics.some((check) => check.name === name && check.status === "ok")),
      requiredTools: Object.fromEntries(["git", "rg"].map((name) => [name, diagnostics.some((check) => check.name === name && check.status === "ok")])),
      providers: { codex: codexReady, claude: claudeReady, local: localModelsReady, fallback: localModelsReady },
      executors: { modal: { runtime: modalRuntimeReady, allocationInspector: modalInspectorReady, credentialsConfigured: modalCredentialsConfigured, configured: modalRuntimeReady && modalInspectorReady && modalCredentialsConfigured, authenticationVerified: false } },
      checks: diagnostics,
    }, null, 2));
  } else {
    console.log(checks.join("\n"));
  }
});

program.command("dashboard").alias("web")
  .option("--port <port>", "localhost HTTP port", "4310")
  .description("Serve the local Evidra web workbench and live campaign dashboard")
  .action(async (options: { port: string }) => {
    const port = Number.parseInt(options.port, 10);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Dashboard port must be an integer between 1 and 65535.");
    const baseHeaders = {
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
    };
    const jsonHeaders = {
      ...baseHeaders,
      "content-type": "application/json; charset=utf-8",
    };
    const workbenchToken = `${randomUUID().replaceAll("-", "")}${randomUUID().replaceAll("-", "")}`;
    const workspaceFor = (value: unknown): { workspace: string; database: string; key: string } => {
      const key = typeof value === "string" ? value : ".";
      if (key !== "." && (key.includes("/") || key.includes("\\") || key.startsWith("."))) throw new Error("Choose a listed workspace folder.");
      const workspace = resolve(root, key === "." ? "." : key);
      const realRoot = realpathSync(root);
      const realWorkspace = realpathSync(workspace);
      if (realWorkspace !== realRoot && !realWorkspace.startsWith(`${realRoot}/`)) throw new Error("Workspace folder is outside the project root.");
      if (!statSync(realWorkspace).isDirectory()) throw new Error("Workspace selection must be a directory.");
      return { workspace: realWorkspace, database: key === "." ? statePath : join(realWorkspace, ".sota", "database.sqlite"), key };
    };
    const server = createServer((request, response) => {
      if (request.method === "POST" && request.url === "/api/workbench/action") {
        void (async () => {
          const fail = (status: number, message: string): void => {
            response.writeHead(status, jsonHeaders);
            response.end(JSON.stringify({ error: message }));
          };
          try {
            const host = request.headers.host ?? "";
            const origin = request.headers.origin ?? "";
            let parsedOrigin: URL;
            try { parsedOrigin = new URL(origin); } catch { fail(403, "A same-origin browser request is required."); return; }
            if (parsedOrigin.protocol !== "http:" || parsedOrigin.host !== host || !["127.0.0.1", "localhost", "::1"].includes(parsedOrigin.hostname.replace(/^\[|\]$/g, ""))) {
              fail(403, "Workbench actions are allowed only from the local Evidra page."); return;
            }
            const suppliedToken = request.headers["x-evidra-token"];
            if (typeof suppliedToken !== "string" || suppliedToken.length !== workbenchToken.length || !timingSafeEqual(Buffer.from(suppliedToken), Buffer.from(workbenchToken))) {
              fail(403, "Workbench session token is invalid. Reload the local page and try again."); return;
            }
            const chunks: Buffer[] = [];
            let size = 0;
            for await (const chunk of request) {
              const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
              size += bytes.length;
              if (size > 12_000_000) { fail(413, "Workbench action payload is too large."); request.destroy(); return; }
              chunks.push(bytes);
            }
            let body: Record<string, unknown>;
            try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>; }
            catch { fail(400, "Action body must be valid JSON."); return; }
            const action = body.action;
            if (action !== "start" && action !== "pause" && action !== "resume" && action !== "stop" && action !== "steer" && action !== "paint") { fail(400, "Unsupported workbench action."); return; }
            const selected = workspaceFor(body.workspace);
            const store = new ResearchStore(selected.database);
            const saved = store.campaign() as { status?: string; runtime?: { mode?: unknown } } | undefined;
            const savedMode = saved?.runtime?.mode === "challenge" ? "challenge" : "research";
            store.close();
            const mode = action === "paint" ? "painting" : action === "start"
              ? body.mode === "challenge" ? "challenge" : body.mode === "research" ? "research" : undefined
              : body.mode === savedMode ? savedMode : undefined;
            if (!mode) { fail(400, "Choose Research or Challenge, or reload to sync the active campaign mode."); return; }
            const script = process.argv[1];
            if (!script) { fail(500, "Unable to locate the Evidra CLI entrypoint."); return; }
            let args: string[];
            if (action === "paint") {
              const provider = body.provider === "codex" ? "codex" : body.provider === "local" ? "local" : undefined;
              if (provider !== "codex") { fail(400, "Painting requires the Codex provider because it uses image viewing and simulator tools."); return; }
              const model = typeof body.model === "string" ? body.model : "";
              const job = createPaintingJob(selected.workspace, selected.database, {
                subject: typeof body.subject === "string" ? body.subject : "",
                style: typeof body.style === "string" ? body.style : "",
                provider,
                model,
                reference: body.reference && typeof body.reference === "object" && typeof (body.reference as Record<string, unknown>).mimeType === "string" && typeof (body.reference as Record<string, unknown>).data === "string"
                  ? { mimeType: (body.reference as { mimeType: string }).mimeType, data: (body.reference as { data: string }).data }
                  : undefined,
              });
              const child = spawn(process.execPath, [script, "painting-agent", job.manifestPath], {
                cwd: selected.workspace, detached: true, stdio: "ignore",
                env: { ...process.env, EVIDRA_WORKSPACE_ROOT: selected.workspace, EVIDRA_STATE_DIR: dirname(selected.database) },
              });
              child.once("error", () => undefined); child.unref();
              response.writeHead(202, jsonHeaders);
              response.end(JSON.stringify({ accepted: true, action, id: job.id, title: job.title, message: "Painting studio started. Progress and the finished canvas will appear here." }));
              return;
            }
            if (action === "start") {
              const goal = typeof body.goal === "string" ? body.goal.trim() : "";
              const budget = typeof body.budget === "string" ? body.budget.trim() : "";
              const provider = body.provider === "local" ? "local" : body.provider === "codex" ? "codex" : body.provider === "claude" ? "claude" : undefined;
              if (goal.length < 5 || goal.length > 4_000) { fail(400, "Goal must be between 5 and 4,000 characters."); return; }
              if (!budget || !/^\\d{1,5}(?:\\.\\d{1,2})?(?:m|h|d)$/i.test(budget)) { fail(400, "Enter a time budget such as 90m, 4h, or 2d."); return; }
              if (!provider) { fail(400, "Select Codex, Claude, or Local as the provider."); return; }
              const profile = typeof body.profile === "string" ? body.profile : "general";
              const profileGuidance: Record<string, string> = {
                build: "Build / Engineering profile: prioritize a working implementation, repository inspection, tests, and reviewable artifacts.",
                data: "Data / Analytics profile: prioritize data provenance, measurement validity, uncertainty, and reproducible analysis.",
                business: "Business / Operations profile: prioritize the decision context, evidence quality, constraints, and measurable operational outcomes.",
                design: "Design / Creative profile: prioritize user needs, alternatives, concrete prototypes, and evaluation against explicit criteria.",
                custom: "Custom profile: follow the goal and any workspace guidance; ask for missing constraints before consequential work.",
              };
              const finalGoal = profileGuidance[profile] ? `${goal}\n\n${profileGuidance[profile]}` : goal;
              const model = typeof body.model === "string" && body.model.trim() ? body.model.trim() : provider === "codex" ? DEFAULT_CODEX_MODEL : provider === "claude" ? DEFAULT_CLAUDE_MODEL : await resolveLocalFallbackModel("auto");
              const stop = typeof body.stop === "string" ? body.stop.trim() : "";
              if (stop.length < 3 || stop.length > 4_000) { fail(400, "Add a measurable stopping condition."); return; }
              await checkProvider({ provider, model, cwd: selected.workspace });
              args = [script, "research", "--mode", mode, "--goal", finalGoal, "--stop", stop, "--budget", budget, "--provider", provider, "--model", model, "--thinking", typeof body.thinking === "string" ? body.thinking : "medium", "--lanes", "3", "--autonomy", "safe", "--limit-policy", "auto", "--executor", "local"];
            } else if (action === "steer") {
              const message = typeof body.message === "string" ? body.message.trim() : "";
              if (message.length < 1 || message.length > 4_000) { fail(400, "Steering text must be between 1 and 4,000 characters."); return; }
              args = [script, "research", "steer", message];
            } else {
              if (!saved) { fail(409, `No ${mode} campaign exists.`); return; }
              args = [script, mode, action];
            }
            const child = spawn(process.execPath, args, { cwd: selected.workspace, detached: true, stdio: "ignore", env: { ...process.env, EVIDRA_WORKSPACE_ROOT: selected.workspace, EVIDRA_STATE_DIR: dirname(selected.database) } });
            child.once("error", () => undefined);
            child.unref();
            response.writeHead(202, jsonHeaders);
            response.end(JSON.stringify({ accepted: true, action, mode, message: action === "start" ? "Provider verified. Campaign launch requested; its live state will appear here." : action === "steer" ? "Steering instruction delivered to the active controller." : `${mode} ${action} requested through the local controller.` }));
          } catch (error) {
            fail(400, error instanceof Error ? error.message : String(error));
          }
        })();
        return;
      }
      if (request.method !== "GET") { response.writeHead(405, { ...baseHeaders, allow: "GET, POST" }); response.end("Method Not Allowed"); return; }
      if (request.url === "/" || request.url === "/index.html" || request.url === "/workbench") {
        response.writeHead(200, {
          ...baseHeaders,
          "content-type": "text/html; charset=utf-8",
          "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src 'self' blob: data:; form-action 'self'; base-uri 'none'",
        });
        response.end(workbenchHtml(workbenchToken));
        return;
      }
      if (request.url === "/dashboard") {
        response.writeHead(200, {
          ...baseHeaders,
          "content-type": "text/html; charset=utf-8",
          "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'",
        });
        response.end(dashboardHtml());
        return;
      }
      if (request.url === "/api/health") {
        let store: ResearchStore | undefined;
        try {
          store = new ResearchStore(statePath);
          const integrity = store.verifyEventChain();
          response.writeHead(integrity.status === "invalid" ? 503 : 200, jsonHeaders);
          response.end(JSON.stringify({ status: integrity.status === "invalid" ? "degraded" : "ok", integrity: integrity.status, generatedAt: new Date().toISOString() }));
        } catch (error) {
          response.writeHead(503, jsonHeaders);
          response.end(JSON.stringify({ status: "error", error: error instanceof Error ? error.message : String(error) }));
        } finally {
          store?.close();
        }
        return;
      }
      const requestUrl = new URL(request.url ?? "/", `http://${request.headers.host ?? "127.0.0.1"}`);
      if (requestUrl.pathname === "/api/workbench/folders") {
        try {
          const excluded = new Set([".git", ".sota", "node_modules", "dist", "target", ".superdesign"]);
          const folders = [{ path: ".", name: `${basename(root)} · workspace root` }, ...readdirSync(root, { withFileTypes: true }).filter(entry => entry.isDirectory() && !entry.name.startsWith(".") && !excluded.has(entry.name)).map(entry => ({ path: entry.name, name: entry.name }))];
          response.writeHead(200, jsonHeaders); response.end(JSON.stringify({ folders }));
        } catch (error) { response.writeHead(500, jsonHeaders); response.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) })); }
        return;
      }
      if (requestUrl.pathname === "/api/workbench/models") {
        void (async () => {
          const provider = requestUrl.searchParams.get("provider");
          const models = provider === "codex" ? await listCodexModels() : provider === "claude" ? [DEFAULT_CLAUDE_MODEL, "claude-sonnet-5-5", "claude-fable-5-1", "claude-haiku-5-5"].map((id) => ({ id, displayName: id })) : provider === "local" ? await listLocalModels() : [];
          const defaultModel = provider === "codex" ? DEFAULT_CODEX_MODEL : provider === "claude" ? DEFAULT_CLAUDE_MODEL : provider === "local" ? await resolveLocalFallbackModel("auto").catch(() => "") : "";
          response.writeHead(200, jsonHeaders); response.end(JSON.stringify({ models: models.map(m => ({ id: m.id, displayName: m.displayName ?? m.id })), defaultModel }));
        })().catch(error => { response.writeHead(500, jsonHeaders); response.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) })); });
        return;
      }
      if (requestUrl.pathname.startsWith("/api/workbench/painting/")) {
        const id = requestUrl.pathname.split("/").at(-1) ?? "";
        if (!/^[0-9a-f-]{36}$/i.test(id)) { response.writeHead(404, baseHeaders); response.end(); return; }
        try {
          const selected = workspaceFor(requestUrl.searchParams.get("workspace"));
          const imageName = requestUrl.searchParams.get("preview") === "1" ? "painting-preview.png" : "painting.png";
          const jobDirectory = resolve(selected.workspace, ".sota", "paintings", id.replaceAll("-", "").slice(0, 16));
          const job = JSON.parse(readFileSync(join(jobDirectory, "job.json"), "utf8")) as { id?: unknown; workspace?: unknown };
          if (job.id !== id || resolve(String(job.workspace)) !== selected.workspace) throw new Error("Painting job does not belong to this workspace.");
          const imagePath = resolve(jobDirectory, "studio", "out", imageName);
          if (!imagePath.startsWith(`${jobDirectory}/studio/out/`) || !existsSync(imagePath) || !readFileSync(imagePath).subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) throw new Error("Painting preview is not ready.");
          response.writeHead(200, { ...baseHeaders, "cache-control": "private, max-age=31536000, immutable", "content-type": "image/png" }); response.end(readFileSync(imagePath));
        } catch { response.writeHead(404, baseHeaders); response.end(); }
        return;
      }
      if (requestUrl.pathname === "/api/workbench/painting-status") {
        let store: ResearchStore | undefined;
        try {
          const selected = workspaceFor(requestUrl.searchParams.get("workspace"));
          store = new ResearchStore(selected.database);
          response.writeHead(200, jsonHeaders);
          response.end(JSON.stringify({ paintings: paintingJobsSnapshot(store) }));
        } catch (error) {
          response.writeHead(500, jsonHeaders);
          response.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
        } finally {
          store?.close();
        }
        return;
      }
      if (requestUrl.pathname === "/api/status") {
        let store: ResearchStore | undefined;
        try {
          const selected = workspaceFor(requestUrl.searchParams.get("workspace"));
          store = new ResearchStore(selected.database);
          const snapshot = dashboardSnapshot(store, selected.workspace);
          response.writeHead(200, jsonHeaders);
          response.end(JSON.stringify(snapshot));
        } catch (error) {
          response.writeHead(500, jsonHeaders);
          response.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
        } finally {
          store?.close();
        }
        return;
      }
      response.writeHead(404, { ...baseHeaders, "content-type": "text/plain; charset=utf-8" });
      response.end("Not Found");
    });
    await new Promise<void>((resolveServer, rejectServer) => {
      const shutdown = (): void => { server.close(() => resolveServer()); };
      process.once("SIGINT", shutdown);
      process.once("SIGTERM", shutdown);
      server.once("error", rejectServer);
      server.listen(port, "127.0.0.1", () => console.log(`Evidra dashboard: http://127.0.0.1:${port}\nEvidra workbench: http://127.0.0.1:${port}/workbench`));
    });
  });

program.command("painting-agent").argument("<manifest>").description("Run a painting studio worker").action(async (manifest: string) => {
  const manifestPath = resolve(manifest);
  const paintingsRoot = resolve(stateDirectory, "paintings");
  if (!manifestPath.startsWith(`${paintingsRoot}/`) || !existsSync(manifestPath)) throw new Error("Painting manifest is outside the current workspace.");
  await runPaintingJob(manifestPath, statePath);
});

const controller = new Command("controller").description("Inspect or control a headless Modal Evidra controller");
function controllerEntrypoint(): string {
  return process.env.EVIDRA_MODAL_CONTROLLER_ENTRYPOINT ?? "modal_controller.py::run";
}
async function invokeModalController(action: "status" | "pause" | "resume" | "stop"): Promise<void> {
  const result = await runProcess(["modal", "run", controllerEntrypoint(), "--action", action], root, 120_000);
  if (result.stdout.trim()) process.stdout.write(result.stdout);
  if (result.stderr.trim()) process.stderr.write(result.stderr);
  if (result.exitCode !== 0) process.exitCode = result.exitCode;
}
for (const action of ["status", "pause", "resume", "stop"] as const) {
  controller.command(action).description(`${action[0].toUpperCase()}${action.slice(1)} the Modal controller`).action(() => invokeModalController(action));
}
program.addCommand(controller);

const agents = program.command("agents")
  .description("Show durable agent organization, leases, and role health")
  .option("--json", "emit machine-readable agent health")
  .action((options: { json?: boolean }) => {
    const store = new ResearchStore(statePath);
    const campaign = store.campaign() as { runtime?: { agentTokenBudget?: unknown; roleTokenBudgets?: Record<string, number> }; startedAt?: unknown } | undefined;
    const reviews = evaluateAgentRoles(store.trajectoryHistory());
    const reviewByRole = new Map(reviews.map((review) => [review.role, review]));
    const pauseByRole = new Map(store.agentPauses().map((control) => [control.role, control]));
    const organization = agentOrganization(store).map((agent) => ({
      ...agent,
      review: reviewByRole.get(agent.role) ?? null,
      control: pauseByRole.get(agent.role) ?? null,
      pendingDirectives: store.pendingAgentDirectives(agent.role).length,
    }));
    const sessions = store.agentSessions();
    const usageEvents = store.eventsByType("research.agent.usage");
    const output = {
      campaign: campaign ?? null,
      organization,
      externalWorkers: store.externalWorkers(),
      routes: summarizeAgentUsageBy(usageEvents),
      sessions,
      budget: campaign?.startedAt && typeof campaign.runtime?.agentTokenBudget === "number"
        ? agentBudgetLedger(usageEvents, String(campaign.startedAt), campaign.runtime.agentTokenBudget)
        : agentBudgetLedger([], "", null),
      roleBudgets: campaign?.startedAt ? roleBudgetLedger(usageEvents, String(campaign.startedAt), campaign.runtime?.roleTokenBudgets) : [],
    };
    if (options.json) {
      console.log(JSON.stringify(output, null, 2));
    } else {
      const roleLines = organization.map((agent) => `${agent.control?.terminated ? "terminated" : agent.control?.paused ? "paused" : agent.status.padEnd(8)} ${agent.role} · ${agent.admission} · ${agent.authority} · tools ${agent.toolAllowlist?.join(",") ?? "defaults"} · health ${agent.health} · reports to ${agent.parentRole ?? "operator"}${agent.review ? ` · ${agent.review.recommendation} ${(agent.review.score * 100).toFixed(0)}%` : ""}${agent.pendingDirectives ? ` · ${agent.pendingDirectives} directive(s)` : ""}${agent.task ? ` · ${agent.task.slice(0, 100)}` : ""}`);
      const workerLines = output.externalWorkers.map((worker) => `external ${worker.status.padEnd(7)} ${worker.workerId} · ${worker.provider}/${worker.model} · ${worker.admission} · ${worker.health}${worker.capacity === null ? "" : ` · slots ${worker.activeTasks}/${worker.capacity}`} ${worker.capabilities.length ? ` · ${worker.capabilities.join(",")}` : ""}`);
      console.log([...roleLines, ...(workerLines.length ? ["External workers", ...workerLines] : [])].join("\n") || "No agent roles recorded.");
      console.log(`\nResumable sessions  ${sessions.length}`);
      if (output.roleBudgets.length) console.log(`\nRole budgets\n${output.roleBudgets.map((entry) => `  ${entry.role} · ${entry.usedTokens}/${entry.budgetTokens} tokens · ${entry.status}`).join("\n")}`);
      if (output.routes.length) console.log(`\nRoutes\n${output.routes.map((route) => `  ${route.role} · ${route.provider}/${route.model} · ${route.calls} calls · ${route.inputTokens + route.outputTokens} tokens`).join("\n")}`);
    }
    store.close();
  });

agents.command("evaluate").description("Evaluate specialist roles and persist bounded coaching interventions").option("--json", "emit machine-readable reviews").option("--apply", "queue coaching directives for roles needing review").action((options: { json?: boolean; apply?: boolean }) => {
  const store = new ResearchStore(statePath);
  const reviews = evaluateAgentRoles(store.trajectoryHistory());
  const interventions = agentRoleInterventions(reviews);
  const applied = options.apply ? interventions.filter((intervention) => intervention.action === "coach").map((intervention) => store.enqueueAgentDirectiveOnce(intervention.role, agentCoachingDirective(intervention), null, "agent evaluator").id) : [];
  store.appendEvent("research.agent.reviewed", { reviews, interventions, source: "operator-cli" });
  if (applied.length) store.appendEvent("research.agent.coaching.applied", { directiveIds: applied, roles: interventions.filter((intervention) => intervention.action === "coach").map((intervention) => intervention.role), source: "operator-cli" });
  store.close();
  if (options.json) { console.log(JSON.stringify({ reviews, interventions, appliedDirectiveIds: applied }, null, 2)); return; }
  console.log(reviews.length
    ? reviews.map((review) => `${review.role} · ${review.recommendation} · score ${(review.score * 100).toFixed(0)}% · ${review.assignments} assignment(s) · ${review.evidenceAnchors} evidence anchor(s)`).join("\n")
    : "No specialist trajectories recorded; role evaluation needs completed research lanes.");
  if (interventions.length) console.log(`\nInterventions\n${interventions.map((intervention) => `  ${intervention.role} → ${intervention.action} · ${intervention.priority} · ${intervention.reason}`).join("\n")}`);
  if (applied.length) console.log(`\nApplied ${applied.length} coaching directive(s); they will be delivered at the next safe role boundary.`);
});

agents.command("contract <role>")
  .description("Define or update a durable contract for a custom specialist role")
  .requiredOption("--responsibility <text>", "what this role owns")
  .requiredOption("--authority <authority>", "coordinate, investigate, validate, execute, or repair")
  .requiredOption("--playbook <steps>", "pipe-separated operating steps")
  .option("--parent <role>", "reporting parent", "research director")
  .option("--tools <tools>", "optional comma-separated least-privilege tool allowlist")
  .option("--skills <skills>", "optional comma-separated .evidra/skills/*.md allowlist")
  .option("--trusted", "allow handoffs without custom-role admission")
  .action((role: string, options: { responsibility: string; authority: string; playbook: string; parent: string; tools?: string; skills?: string; trusted?: boolean }) => {
    const authority = options.authority as "coordinate" | "investigate" | "validate" | "execute" | "repair";
    const store = new ResearchStore(statePath);
    const contract = store.setAgentRoleContract({
      role,
      parentRole: options.parent,
      responsibility: options.responsibility,
      authority,
      reviewRequired: !options.trusted,
      playbook: options.playbook.split("|").map((step) => step.trim()),
      ...(options.tools ? { toolAllowlist: options.tools.split(",").map((tool) => tool.trim()).filter(Boolean) } : {}),
      ...(options.skills ? { skillAllowlist: options.skills.split(",").map((skill) => skill.trim()).filter(Boolean) } : {}),
    });
    store.close();
    console.log(`Contract saved for ${contract.role}\nReports to  ${contract.parentRole ?? "operator"}\nAuthority   ${contract.authority}\nAdmission   ${contract.reviewRequired ? "review required" : "trusted by contract"}\nTools       ${contract.toolAllowlist?.join(", ") ?? "authority defaults"}\nSkills      ${contract.skillAllowlist?.join(", ") ?? "all discovered skills"}\nResponsibility ${contract.responsibility}\nPlaybook\n${contract.playbook.map((step, index) => `  ${index + 1}. ${step}`).join("\n")}`);
  });

agents.command("contract-history <role>")
  .option("--json", "emit machine-readable revisions")
  .description("Inspect revisioned custom role contracts")
  .action((role: string, options: { json?: boolean }) => {
    const store = new ResearchStore(statePath);
    const history = store.agentRoleContractHistory(role);
    store.close();
    if (options.json) { console.log(JSON.stringify(history, null, 2)); return; }
    console.log(history.length ? history.map((entry) => `r${entry.revision} · ${entry.createdAt} · ${entry.contract.authority} · ${entry.contract.responsibility}\n  reports to ${entry.contract.parentRole ?? "operator"}\n  tools: ${entry.contract.toolAllowlist?.join(", ") ?? "authority defaults"}\n  playbook: ${entry.contract.playbook.join(" | ")}`).join("\n") : `No contract history for '${role}'.`);
  });

agents.command("contract-rollback <role> <revision>")
  .description("Restore a prior custom role contract revision without deleting audit history")
  .action((role: string, revisionText: string) => {
    const store = new ResearchStore(statePath);
    const revision = Number.parseInt(revisionText, 10);
    const contract = store.restoreAgentRoleContract(role, revision);
    store.close();
    console.log(`Restored ${contract.role} to revision ${revision}. The rollback is recorded as a new contract revision and does not elevate admission.`);
  });

for (const action of ["pause", "resume"] as const) {
  agents.command(`${action} <role>`).description(`${action === "pause" ? "Pause" : "Resume"} one specialist role at a safe boundary`).action((role: string) => {
    const store = new ResearchStore(statePath);
    if (action === "resume" && store.agentPause(role)?.terminated) { store.close(); throw new Error(`Role '${role}' is terminated; use evidra agents revive ${role} first.`); }
    store.setAgentPause(role, action === "pause", `operator CLI request`);
    console.log(`${action === "pause" ? "Pause requested" : "Pause cleared"} for ${role}.`);
    store.close();
  });
}
for (const action of ["terminate", "revive"] as const) {
  agents.command(`${action} <role>`).description(`${action === "terminate" ? "Terminate" : "Revive"} one specialist role`).action((role: string) => {
    const store = new ResearchStore(statePath);
    store.setAgentTermination(role, action === "terminate", `operator CLI ${action} request`);
    if (action === "revive") store.setAgentPause(role, false, "operator revive request");
    console.log(`${action === "terminate" ? "Termination requested" : "Role revived"} for ${role}; ${action === "terminate" ? "the current worker will stop at its next safe boundary" : "future allocations are enabled"}.`);
    store.close();
  });
}
agents.command("restart <role>").description("Reset a failed, blocked, or idle role for the next safe allocation").action((role: string) => {
  const store = new ResearchStore(statePath);
  const lane = store.agentLanes().find((entry) => entry.role === role);
  if (!lane) { store.close(); throw new Error(`Unknown agent role '${role}'.`); }
  if (lane.status === "running") { store.close(); throw new Error(`Role '${role}' is still running. Interrupt or pause the campaign before restarting it.`); }
  store.setAgentPause(role, false, "operator restart request");
  store.setAgentTermination(role, false, "operator restart request");
  store.updateAgentLane({ role, status: "idle", provider: lane.provider, model: lane.model, task: null, error: null, leaseId: null });
  store.appendEvent("research.agent.restarted", { role, previousStatus: lane.status, reason: "operator CLI request" });
  store.close();
  console.log(`Role ${role} reset and available for the next safe allocation.`);
});
agents.command("recover").description("Reclaim internal agent leases and specialist tickets whose heartbeats expired").action(() => {
  const store = new ResearchStore(statePath);
  const tickets = store.staleLaneTickets();
  const roles = store.staleAgentLanes();
  const directives = store.recoverStaleAgentDirectives();
  if (tickets.length || roles.length || directives.length) store.appendEvent("research.agent.recovery.completed", { tickets, roles, directives, source: "operator-cli" });
  store.close();
  console.log(`Recovered ${roles.length} stale agent lease(s), ${tickets.length} stale specialist ticket(s), and ${directives.length} stale directive(s).${roles.length || tickets.length || directives.length ? `\nRoles      ${roles.join(", ") || "none"}\nTickets    ${tickets.join(", ") || "none"}\nDirectives ${directives.join(", ") || "none"}` : ""}`);
});
for (const action of ["approve", "revoke", "reject"] as const) {
  agents.command(`${action} <role...>`).description(`${action === "approve" ? "Approve" : "Revoke"} external execution for a custom role`).action((roleParts: string[]) => {
    const role = roleParts.join(" ").trim();
    const store = new ResearchStore(statePath);
    if (action === "reject") store.rejectAgentRoleAdmission(role, "operator CLI reject request");
    else store.setAgentRoleAdmission(role, action === "approve", `operator CLI ${action} request`);
    store.close();
    console.log(action === "approve" ? `Approved ${role}.` : action === "reject" ? `Rejected ${role}.` : `Revoked admission for ${role}.`);
  });
}
agents.command("message <role> <message>").description("Queue a durable directive for one specialist role").action((role: string, message: string) => {
  const store = new ResearchStore(statePath);
  const directive = store.enqueueAgentDirective(role, message, null, "operator");
  console.log(`Directive ${directive.id} queued for ${directive.role}; it will apply at the next safe boundary.`);
  store.close();
});
agents.command("directives [role]").description("Show durable specialist handoffs and delivery status").action((role?: string) => {
  const store = new ResearchStore(statePath);
  const directives = store.agentDirectives(role);
  const outcomes = new Map(store.agentDirectiveOutcomes(128).map((outcome) => [outcome.directiveId, outcome]));
  if (!directives.length) console.log(role ? `No directives recorded for ${role}.` : "No specialist directives recorded.");
  else console.log(directives.map((directive) => { const outcome = outcomes.get(directive.id); return `${directive.cancelledAt ? "cancelled" : directive.appliedAt ? "applied" : "pending"}  #${directive.id}  ${directive.sourceRole ?? "operator"} → ${directive.role}  ${directive.createdAt}${directive.scopeKey ? `  scope:${directive.scopeKey}` : "  global"}\n  ${directive.message}${directive.appliedAt ? `\n  applied: ${directive.appliedAt}` : ""}${directive.cancelledAt ? `\n  cancelled: ${directive.cancelledAt}` : ""}${outcome ? `\n  outcome: ${outcome.status} · ${outcome.message} · ${outcome.createdAt}` : ""}`; }).join("\n"));
  store.close();
});
agents.command("cancel <directiveId>").description("Cancel one pending specialist directive before delivery").action((directiveId: string) => {
  const id = Number.parseInt(directiveId, 10);
  if (!Number.isInteger(id) || id < 1) throw new Error("Directive ID must be a positive integer.");
  const store = new ResearchStore(statePath);
  const cancelled = store.cancelAgentDirective(id);
  store.close();
  if (!cancelled) throw new Error(`Directive #${id} is missing, already applied, or already cancelled.`);
  console.log(`Directive #${id} cancelled.`);
});
agents.command("dispatch").description("Show the latest durable research-lane dispatch plan").option("--json", "emit the dispatch plan as JSON").action((options: { json?: boolean }) => {
  const store = new ResearchStore(statePath);
  const event = store.eventsByType("research.lane.dispatch_planned", 1).at(-1);
  store.close();
  if (!event) { console.log("No research lane dispatch plan recorded."); return; }
  const payload = event.payload && typeof event.payload === "object" ? event.payload as Record<string, unknown> : {};
  if (options.json) { console.log(JSON.stringify({ createdAt: event.createdAt, ...payload }, null, 2)); return; }
  const list = (key: string): string[] => Array.isArray(payload[key]) ? payload[key].filter((item): item is string => typeof item === "string") : [];
  const roleBudgets = Array.isArray(payload.roleBudgets) ? payload.roleBudgets.filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === "object")).map((entry) => `  ${typeof entry.role === "string" ? entry.role : "role"} · ${typeof entry.usedTokens === "number" ? entry.usedTokens : "?"}/${typeof entry.budgetTokens === "number" ? entry.budgetTokens : "?"} tokens · ${typeof entry.status === "string" ? entry.status : "unknown"}`).join("\n") : "";
  console.log(`Latest dispatch · ${event.createdAt}\nObjective  ${typeof payload.objective === "string" ? payload.objective : "(unknown)"}\nCandidates ${list("candidates").join(", ") || "none"}\nLaunched   ${list("dispatched").join(", ") || "none"}\nPaused     ${list("paused").join(", ") || "none"}\nBudgeted out ${list("roleTokenBudgetExhausted").join(", ") || "none"}\nConcurrency ${typeof payload.concurrency === "number" ? payload.concurrency : "?"} · ${typeof payload.executionMode === "string" ? payload.executionMode : "unknown"}${roleBudgets ? `\nRole budgets\n${roleBudgets}` : ""}`);
});
agents.command("reviews").description("Show durable role review and intervention history").action(() => {
  const store = new ResearchStore(statePath);
  const history = store.eventsByType("research.agent.reviewed", 12).slice().reverse();
  const coachingHistory = store.eventsByType("research.agent.coaching.evaluated", 12).slice().reverse();
  if (!history.length) {
    console.log("No role reviews recorded.");
  } else {
    console.log(history.map((event) => {
      const payload = event.payload && typeof event.payload === "object" ? event.payload as Record<string, unknown> : {};
      const interventions = Array.isArray(payload.interventions) ? payload.interventions.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object")) : [];
      const objective = typeof payload.objective === "string" ? ` · ${payload.objective.slice(0, 120)}` : "";
      const source = typeof payload.source === "string" ? payload.source : "controller";
      const actions = interventions.map((item) => `  ${typeof item.role === "string" ? item.role : "role"} → ${typeof item.action === "string" ? item.action : "observe"} · ${typeof item.priority === "string" ? item.priority : "normal"} · ${typeof item.reason === "string" ? item.reason : ""}`).join("\n");
      const coachingDirectiveIds = Array.isArray(payload.coachingDirectiveIds) ? payload.coachingDirectiveIds.filter((id): id is number => typeof id === "number") : [];
      return `${event.createdAt} · ${source}${objective}\n${actions || "  no interventions"}${coachingDirectiveIds.length ? `\n  coaching directives: ${coachingDirectiveIds.map((id) => `#${id}`).join(", ")}` : ""}`;
    }).join("\n"));
  }
  if (coachingHistory.length) {
    console.log(`\nCoaching outcomes\n${coachingHistory.map((event) => {
      const payload = event.payload && typeof event.payload === "object" ? event.payload as Record<string, unknown> : {};
      const outcomes = Array.isArray(payload.outcomes) ? payload.outcomes.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object")) : [];
      return `${event.createdAt} · evidence ${typeof payload.evidenceAt === "string" ? payload.evidenceAt : "unknown"}\n${outcomes.map((item) => `  ${typeof item.role === "string" ? item.role : "role"} · ${typeof item.verdict === "string" ? item.verdict : "unknown"}${typeof item.delta === "number" ? ` · Δ ${item.delta >= 0 ? "+" : ""}${item.delta.toFixed(3)}` : ""} · directives ${Array.isArray(item.directiveIds) ? item.directiveIds.map((id) => `#${id}`).join(", ") || "none" : "none"}`).join("\n") || "  no outcomes"}`;
    }).join("\n")}`);
  }
  store.close();
});
agents.command("activity [role]").description("Show recent durable specialist work activity").action((role?: string) => {
  const store = new ResearchStore(statePath);
  const activity = store.agentActivities({ role: role?.trim() || undefined, limit: 32 }).slice().reverse();
  if (!activity.length) console.log(role ? `No activity recorded for ${role}.` : "No specialist activity recorded.");
  else console.log(activity.map((entry) => `${entry.createdAt}  ${entry.kind.padEnd(9)} ${entry.role}${entry.taskId ? `  ${entry.taskId}` : ""}\n  ${entry.message}`).join("\n"));
  store.close();
});
agents.command("sessions").description("Show resumable provider sessions by role and campaign scope").action(() => {
  const store = new ResearchStore(statePath);
  const sessions = store.agentSessions();
  if (!sessions.length) console.log("No resumable agent sessions recorded.");
  else console.log(sessions.map((session) => `${session.updatedAt}  ${session.role} · ${session.provider}/${session.model} · scope ${session.scopeKey} · thread ${session.threadId.slice(0, 12)}…${session.taskId ? ` · task ${session.taskId}` : ""}`).join("\n"));
  store.close();
});

program.command("usage").description("Show research, experiment, and campaign usage").action(() => {
  const store = new ResearchStore(statePath);
  const counts = store.counts();
  const project = store.project();
  const campaign = store.campaign() as { startedAt?: unknown; runtime?: { agentTokenBudget?: unknown; roleTokenBudgets?: Record<string, number> } } | undefined;
  const usage = summarizeUsage(store.runs(), store.experiments());
  const agentEvents = store.eventsByType("research.agent.usage");
  const agentUsage = summarizeAgentUsage(agentEvents);
  const agentRoutes = summarizeAgentUsageBy(agentEvents);
  const agentScopes = summarizeAgentUsageByScope(agentEvents);
  const agentBudget = campaign?.startedAt && typeof campaign.runtime?.agentTokenBudget === "number"
    ? agentBudgetLedger(agentEvents, String(campaign.startedAt), campaign.runtime.agentTokenBudget)
    : agentBudgetLedger([], "", null);
  const roleBudgets = campaign?.startedAt ? roleBudgetLedger(agentEvents, String(campaign.startedAt), campaign.runtime?.roleTokenBudgets) : [];
  console.log(`Project       ${project?.name ?? "not initialized"}`);
  console.log(`Events        ${store.eventCount()}`);
  console.log(`Hypotheses    ${counts.hypotheses}`);
  console.log(`Claims        ${counts.claims}`);
  console.log(`Decisions     ${counts.decisions}`);
  console.log(`Experiments   ${counts.experiments}`);
  console.log(`Runs          ${counts.runs}`);
  console.log(`Run attempts  ${counts.attempts}`);
  console.log(`Artifacts     ${counts.artifacts}`);
  console.log(`Trajectories  ${counts.trajectories}`);
  console.log(`Wall time     ${usage.wallMinutes.toFixed(1)} minutes`);
  console.log(`Agent calls   ${agentUsage.calls}`);
  console.log(`Agent tokens  ${agentUsage.inputTokens + agentUsage.outputTokens} (${agentUsage.inputTokens} in / ${agentUsage.outputTokens} out)`);
  console.log(`Agent cache   ${agentUsage.cachedInputTokens} cached input · ${agentUsage.cacheWriteInputTokens} cache written · ${agentUsage.reasoningOutputTokens} reasoning output`);
  if (agentBudget.budgetTokens !== null) console.log(`Agent budget  ${agentBudget.usedTokens}/${agentBudget.budgetTokens} tokens · ${agentBudget.status} (${Math.round((agentBudget.utilization ?? 0) * 100)}%)`);
  else console.log("Agent budget  unlimited");
  if (roleBudgets.length) console.log(`Role budgets\n${roleBudgets.map((entry) => `  ${entry.role} · ${entry.usedTokens}/${entry.budgetTokens} tokens · ${entry.status}`).join("\n")}`);
  if (agentRoutes.length) console.log(`Agent routes\n${agentRoutes.map((bucket) => `  ${bucket.role} · ${bucket.provider}/${bucket.model} · ${bucket.calls} calls · ${bucket.inputTokens + bucket.outputTokens} tokens`).join("\n")}`);
  if (agentScopes.length) console.log(`Work-item cost\n${agentScopes.slice(0, 12).map((bucket) => `  ${bucket.taskId ?? "unattributed"}${bucket.goalId ? ` · goal ${bucket.goalId}` : ""} · ${bucket.calls} calls · ${bucket.inputTokens + bucket.outputTokens} tokens`).join("\n")}`);
  console.log(`GPU-tagged    ${usage.gpuWallHours.toFixed(3)} hours`);
  console.log(`GPU reserved  ${store.reservedComputeGpuHours().toFixed(3)} hours`);
  for (const [executor, bucket] of Object.entries(usage.byExecutor)) console.log(`  ${executor.padEnd(11)} ${bucket.runs} runs · ${bucket.wallMinutes.toFixed(1)}m · ${bucket.gpuWallHours.toFixed(3)} GPU-h`);
  store.close();
});

const telemetry = program.command("telemetry").description("Export interoperable experiment telemetry");
telemetry.command("export")
  .argument("[format]", "export format", "mlflow")
  .option("--out <file>", "write the export to a JSON file instead of stdout")
  .description("Export durable runs in an MLflow-compatible, secret-free JSON shape")
  .action((format: string, options: { out?: string }) => {
    if (format !== "mlflow") throw new Error("Supported telemetry format: mlflow.");
    const store = new ResearchStore(statePath);
    const project = store.project();
    const output = { format: "mlflow", version: 1, project: project?.name ?? "evidra", runs: buildMlflowRunExports(store.runs(), store.experiments(), store.artifacts(), project?.name ?? "evidra") };
    store.close();
    const serialized = `${JSON.stringify(output, null, 2)}\n`;
    if (options.out) writeFileSync(resolve(options.out), serialized);
    else process.stdout.write(serialized);
  });

const benchmark = new Command("benchmark").description("Compare research harnesses under a common task/budget protocol");
benchmark.command("run")
  .argument("<file>", "JSON file containing { arms: [...] }")
  .option("--out <file>", "write the run report and scorecards to a JSON file")
  .option("--workspace <dir>", "explicit benchmark workspace root; defaults to the Evidra project")
  .option("--parallel <count>", "maximum independent benchmark arms to run concurrently", "1")
  .option("--dry-run", "validate and print the matched protocol without launching any harness")
  .option("--challenger <harness>", "harness that must beat the incumbents", "evidra")
  .option("--incumbent <harness>", "compare only against this incumbent; by default compare against every other harness")
  .option("--retention <file>", "previous benchmark report whose challenger performance must be retained")
  .option("--retention-regression <delta>", "maximum allowed task-level regression for retention", "0")
  .option("--holdout <file>", "task-disjoint held-out benchmark report required to validate transfer")
  .option("--compare-providers <routes>", "explicit provider diagnostic, e.g. codex,local; allows intentional mixed-provider arms")
  .option("--provider-holdout <file>", "task-disjoint held-out report for the explicit provider comparison")
  .description("Execute matched arms, score the evidence, and verify the challenger beats incumbents")
  .action(async (file: string, options: { out?: string; workspace?: string; challenger: string; incumbent?: string; parallel: string; dryRun?: boolean; retention?: string; retentionRegression: string; holdout?: string; compareProviders?: string; providerHoldout?: string }) => {
    const parsed: unknown = JSON.parse(readFileSync(resolve(file), "utf8"));
    const adaptationRole = parseHarnessFeedbackRole((parsed as { adaptationRole?: unknown } | null)?.adaptationRole);
    const raw = parsed && typeof parsed === "object" && Array.isArray((parsed as { arms?: unknown }).arms) ? (parsed as { arms: unknown[] }).arms : undefined;
    if (!raw?.length) throw new Error("Benchmark protocol must contain a non-empty arms array.");
    const changeValue = parsed && typeof parsed === "object" ? (parsed as { change?: unknown }).change : undefined;
    let change: HarnessChangeContract | undefined;
    if (changeValue !== undefined) {
      try { change = parseHarnessChangeContract(changeValue); }
      catch (error) { throw new Error(`Benchmark change contract is invalid: ${error instanceof Error ? error.message : String(error)}`); }
    }
    const baselineComponentsValue = parsed && typeof parsed === "object" ? (parsed as { baselineComponents?: unknown }).baselineComponents : undefined;
    const baselineComponents = baselineComponentsValue === undefined ? undefined : Array.isArray(baselineComponentsValue) && baselineComponentsValue.every((entry) => entry && typeof entry === "object" && typeof (entry as { path?: unknown }).path === "string" && typeof (entry as { checksum?: unknown }).checksum === "string")
      ? baselineComponentsValue as Array<{ path: string; checksum: string }>
      : (() => { throw new Error("baselineComponents must be an array of { path, checksum } entries."); })();
    const arms = raw.map((value, index) => parseBenchmarkArm(value, `Benchmark arm ${index + 1}`));
    const providerPair = options.compareProviders?.split(",").map((value) => value.trim()).filter(Boolean) ?? [];
    if (providerPair.length !== 0 && providerPair.length !== 2) throw new Error("--compare-providers must contain exactly two comma-separated provider names.");
    const protocol = validateBenchmarkProtocol(arms.map((arm) => ({ ...arm, validRun: false, durationSeconds: 0, recovered: false, reproducible: false })));
    const protocolIssues = providerPair.length === 2 ? protocol.issues.filter((issue) => issue.field !== "provider") : protocol.issues;
    if (!protocol.valid && protocolIssues.length) throw new Error(`Benchmark protocol is not matched:\n${protocolIssues.map((issue) => `- ${issue.message}`).join("\n")}`);
    const benchmarkWorkspace = options.workspace ? resolve(options.workspace) : root;
    const maxParallel = Math.max(1, Math.min(32, Number.parseInt(options.parallel, 10) || 1));
    if (options.dryRun) {
      console.log(JSON.stringify({
        dryRun: true,
        adaptationRole,
        workspace: benchmarkWorkspace,
        maxParallel,
        protocolFingerprint: benchmarkProtocolFingerprint(arms),
        protocol: protocol,
        arms: arms.map((arm) => ({ harness: arm.harness, task: arm.task, arm: arm.arm, seed: arm.seed, provider: arm.provider ?? null, model: arm.model, reasoningEffort: arm.reasoningEffort ?? "medium", budgetMinutes: arm.budgetMinutes, evaluatorFingerprint: arm.evaluatorFingerprint ?? null, command: arm.command })),
      }, null, 2));
      return;
    }
    const report = await runBenchmarkArms(arms, benchmarkWorkspace, (message) => console.log(`· ${message}`), { maxParallel });
    const componentFailureEvidence = analyzeHarnessComponentFailures(report.trials);
    const matched = validateBenchmarkProtocol(report.trials);
    const matchedIssues = providerPair.length === 2 ? matched.issues.filter((issue) => issue.field !== "provider") : matched.issues;
    if (!matched.valid && matchedIssues.length) throw new Error(`Benchmark results are not matched:\n${matchedIssues.map((issue) => `- ${issue.message}`).join("\n")}`);
    const scorecards = scoreHarnessTrials(report.trials);
    const policyNames = [...new Set(report.trials.map((trial) => trial.policy).filter((policy): policy is string => typeof policy === "string" && policy.trim().length > 0))].sort();
    const policyScorecards = policyNames.length >= 2 ? scoreSearchPolicies(report.trials) : undefined;
    const policyComparisons = policyNames.length >= 2
      ? policyNames.flatMap((challenger, index) => policyNames.slice(index + 1).map((incumbent) => compareSearchPolicies(report.trials, challenger, incumbent)))
      : undefined;
    const pareto = harnessParetoFrontier(scorecards);
    const harnesses = [...new Set(report.trials.map((trial) => trial.harness))];
    const incumbents = options.incumbent ? [options.incumbent] : harnesses.filter((harness) => harness !== options.challenger);
    const comparisons = incumbents.map((incumbent) => compareHarnesses(report.trials, options.challenger, incumbent));
    const providerComparison = providerPair.length === 2 ? compareProviderRoutes(report.trials, providerPair[0], providerPair[1]) : undefined;
    let providerGeneralization: ReturnType<typeof evaluateProviderGeneralization> | undefined;
    if (options.providerHoldout) {
      if (providerPair.length !== 2) throw new Error("--provider-holdout requires --compare-providers providerA,providerB.");
      const heldOutParsed: unknown = JSON.parse(readFileSync(resolve(options.providerHoldout), "utf8"));
      const heldOutRaw = Array.isArray(heldOutParsed) ? heldOutParsed : heldOutParsed && typeof heldOutParsed === "object" && Array.isArray((heldOutParsed as { trials?: unknown }).trials) ? (heldOutParsed as { trials: unknown[] }).trials : undefined;
      if (!heldOutRaw?.length) throw new Error("Provider held-out report must contain a non-empty trials array.");
      providerGeneralization = evaluateProviderGeneralization(report.trials, heldOutRaw.map((value, index) => parseHarnessTrial(value, `Provider held-out trial ${index + 1}`)), providerPair[0], providerPair[1]);
    }
    const adaptation = planHarnessAdaptation(report.trials, scorecards, comparisons, options.challenger);
    const challengerTrials = report.trials.filter((trial) => trial.harness === options.challenger);
    const componentAblations = challengerTrials.length > 0 && challengerTrials.every((trial) => Array.isArray(trial.componentIds))
      ? evaluateHarnessComponentAblations(report.trials, options.challenger)
      : undefined;
    const targetComponentIds = [...new Set(arms.filter((arm) => arm.harness === options.challenger).flatMap((arm) => arm.componentIds ?? []))];
    const changePresence = change && baselineComponents ? assessHarnessChangePresence(baselineComponents, inventoryHarnessComponents(benchmarkWorkspace), targetComponentIds) : undefined;
    const changeOutcomes = change
      ? comparisons.map((comparison) => ({ incumbent: comparison.incumbent, outcome: evaluateHarnessChange(change, { baselineScore: change.baselineScore, candidateScore: comparison.pairedMeanDelta === null ? undefined : (change.baselineScore ?? 0) + comparison.pairedMeanDelta, valid: comparison.validPairedArms > 0 && comparison.pairedLower95 !== null, changePresence }) }))
      : undefined;
    let generalization: ReturnType<typeof evaluateHarnessGeneralization>[] | undefined;
    if (options.holdout) {
      const heldOutParsed: unknown = JSON.parse(readFileSync(resolve(options.holdout), "utf8"));
      const heldOutRaw = Array.isArray(heldOutParsed) ? heldOutParsed : heldOutParsed && typeof heldOutParsed === "object" && Array.isArray((heldOutParsed as { trials?: unknown }).trials) ? (heldOutParsed as { trials: unknown[] }).trials : undefined;
      if (!heldOutRaw?.length) throw new Error("Held-out benchmark report must contain a non-empty trials array.");
      const heldOutTrials = heldOutRaw.map((value, index) => parseHarnessTrial(value, `Held-out trial ${index + 1}`));
      generalization = incumbents.map((incumbent) => evaluateHarnessGeneralization(report.trials, heldOutTrials, options.challenger, incumbent));
    }
    let retention: ReturnType<typeof evaluateHarnessRetention> | undefined;
    if (options.retention) {
      const priorParsed: unknown = JSON.parse(readFileSync(resolve(options.retention), "utf8"));
      const priorRaw = Array.isArray(priorParsed) ? priorParsed : priorParsed && typeof priorParsed === "object" && Array.isArray((priorParsed as { trials?: unknown }).trials) ? (priorParsed as { trials: unknown[] }).trials : undefined;
      if (!priorRaw?.length) throw new Error("Retention report must contain a non-empty trials array.");
      const priorTrials = priorRaw.map((value, index) => parseHarnessTrial(value, `Retention trial ${index + 1}`));
      const priorProtocol = validateBenchmarkProtocol(priorTrials);
      if (!priorProtocol.valid) throw new Error(`Retention report is not matched:\n${priorProtocol.issues.map((issue) => `- ${issue.message}`).join("\n")}`);
      const maximumRegression = Number(options.retentionRegression);
      retention = evaluateHarnessRetention(priorTrials, report.trials, options.challenger, maximumRegression);
    }
    const output = { ...report, adaptationRole, scorecards, ...(policyScorecards ? { policyScorecards, policyComparisons } : {}), pareto, componentFailureEvidence, protocol: matched, challenger: options.challenger, comparisons, ...(providerComparison ? { providerComparison } : {}), ...(providerGeneralization ? { providerGeneralization } : {}), adaptation, ...(componentAblations ? { componentAblations } : {}), ...(change ? { change, ...(changePresence ? { changePresence } : {}), changeOutcomes } : {}), ...(generalization ? { generalization } : {}), ...(retention ? { retention } : {}) };
    if (options.out) writeFileSync(resolve(options.out), `${JSON.stringify(output, null, 2)}\n`);
    const benchmarkStore = new ResearchStore(statePath);
    if (change && adaptationRole !== "held_out") {
      const changeDecision = changeOutcomes?.some((item) => item.outcome.status === "refuted")
        ? "revert" as const
        : changeOutcomes?.length && changeOutcomes.every((item) => item.outcome.status === "confirmed") && comparisons.every((comparison) => comparison.challengerWins)
          ? "retain" as const
          : changeOutcomes?.some((item) => item.outcome.status === "partially_confirmed")
            ? "branch" as const
            : "unobserved" as const;
      benchmarkStore.saveHarnessChange({
        id: `${change.id}:${report.protocolFingerprint}`,
        contract: change,
        baselineComponents: baselineComponents ?? [],
        candidateComponents: inventoryHarnessComponents(benchmarkWorkspace).map((component) => ({ path: component.path, checksum: component.checksum })),
        protocolFingerprint: report.protocolFingerprint,
        outcomes: changeOutcomes ?? [],
        decision: changeDecision,
      });
    }
    benchmarkStore.appendEvent("harness.benchmark.completed", {
      suite: "generic",
      adaptationRole,
      ...(adaptationRole === "feedback" ? projectHarnessFailureFeedback(report.runs) : {}),
      workspace: benchmarkWorkspace,
      maxParallel,
      protocolFingerprint: report.protocolFingerprint,
      protocol: arms,
      componentSnapshot: inventoryHarnessComponents(benchmarkWorkspace).map((component) => ({ path: component.path, checksum: component.checksum })),
      challenger: options.challenger,
      incumbents,
      scorecards: scorecards.map((scorecard) => ({ harness: scorecard.harness, competitiveScore: scorecard.competitiveScore, lower95: scorecard.competitiveScoreLower95, sliceBalancedScore: scorecard.sliceBalancedScore, sliceScores: scorecard.sliceScores, validRunRate: scorecard.validRunRate, failureProfile: scorecard.failureProfile })),
      ...(policyScorecards ? { policyScorecards, policyComparisons: policyComparisons?.map((comparison) => ({ challenger: comparison.challenger, incumbent: comparison.incumbent, challengerWins: comparison.challengerWins, reason: comparison.reason, pairedLower95: comparison.pairedLower95 })) } : {}),
      pareto,
      componentFailureEvidence,
      comparisons: comparisons.map((comparison) => ({ incumbent: comparison.incumbent, challengerWins: comparison.challengerWins, reason: comparison.reason, pairedLower95: comparison.pairedLower95, sliceRegressions: comparison.sliceRegressions, sliceLower95: comparison.sliceLower95 })),
      ...(providerComparison ? { providerComparison } : {}),
      ...(providerGeneralization ? { providerGeneralization } : {}),
      adaptation,
      ...(componentAblations ? { componentAblations: componentAblations.map((item) => ({ variant: item.variant, removedComponents: item.removedComponents, valid: item.valid, challengerWins: item.comparison.challengerWins, reason: item.reason })) } : {}),
      ...(change ? { change, ...(changePresence ? { changePresence } : {}), changeOutcomes } : {}),
      ...(generalization ? { generalization: generalization.map((report) => ({ incumbent: report.incumbent, generalizes: report.generalizes, reason: report.reason })) } : {}),
      ...(retention ? { retention } : {}),
    });
    benchmarkStore.close();
    console.log(`Harness benchmark run complete\n${scorecards.map((scorecard) => `${scorecard.harness}: ${scorecard.competitiveScore.toFixed(1)} (lower95 ${scorecard.competitiveScoreLower95.toFixed(1)})${Object.keys(scorecard.failureProfile).length ? ` · failures ${JSON.stringify(scorecard.failureProfile)}` : ""}`).join("\n")}`);
    if (policyScorecards) console.log(`\nSearch-policy scorecards\n${policyScorecards.map((scorecard) => `${scorecard.harness}: ${scorecard.competitiveScore.toFixed(1)} (lower95 ${scorecard.competitiveScoreLower95.toFixed(1)})`).join("\n")}`);
    if (providerComparison) console.log(`\nProvider route diagnostic · ${providerPair[0]} vs ${providerPair[1]}: ${providerComparison.pairedMeanDelta === null ? "no valid paired outcomes" : `mean primary delta ${providerComparison.pairedMeanDelta.toFixed(6)}`} · ${providerComparison.reason}`);
    if (providerGeneralization) console.log(`Provider held-out transfer · ${providerGeneralization.generalizes ? "GENERALIZES" : "NOT PROVEN"} · ${providerGeneralization.reason}`);
    console.log(`\nPareto frontier · ${pareto.filter((point) => point.onFrontier).map((point) => `${point.harness}${point.medianTimeToEvidenceSeconds === null ? "" : ` (${point.medianTimeToEvidenceSeconds.toFixed(1)}s)`}`).join(", ") || "none"}`);
    if (comparisons.length) {
      console.log(`\nCompetitive gate · challenger ${options.challenger}`);
      for (const comparison of comparisons) {
        console.log(`vs ${comparison.incumbent}: ${comparison.challengerWins ? "WIN PROVEN" : "NOT PROVEN"} · ${comparison.reason}`);
      }
      console.log(`\nNext harness agenda · ${adaptation.interventions.length} intervention(s)`);
      for (const intervention of adaptation.interventions.slice(0, 5)) console.log(`- [${intervention.priority}] ${intervention.target}: ${intervention.action}`);
      if (comparisons.some((comparison) => !comparison.challengerWins)) process.exitCode = 2;
      if (generalization) {
        console.log(`\nHeld-out generalization gate`);
        for (const result of generalization) console.log(`vs ${result.incumbent}: ${result.generalizes ? "GENERALIZES" : "DOES NOT GENERALIZE"} · ${result.reason}`);
        if (generalization.some((result) => !result.generalizes)) process.exitCode = 2;
      }
      if (changeOutcomes) {
        console.log(`\nHarness prediction ledger · ${change!.id}`);
        for (const result of changeOutcomes) console.log(`vs ${result.incumbent}: ${result.outcome.status.toUpperCase()} · ${result.outcome.explanation}`);
      }
    } else {
      console.log(`\nCompetitive gate · no incumbent arm found; result is scored evidence, not a win claim.`);
    }
    if (retention) console.log(`\nRetention gate · ${retention.retained ? "RETAINED" : "REGRESSION DETECTED"} · ${retention.reason}`);
    if (retention && !retention.retained) process.exitCode = 2;
  });

benchmark.command("retest")
  .argument("<task>", "queued harness.retest task id")
  .option("--workspace <dir>", "benchmark workspace root; defaults to the Evidra project")
  .description("Execute one durable harness retest task under its original matched protocol")
  .action(async (taskId: string, options: { workspace?: string }) => {
    const retestStore = new ResearchStore(statePath);
    const queued = retestStore.queueTasks().find((task) => task.id === taskId && task.kind === "harness.retest");
    if (!queued) { retestStore.close(); throw new Error(`Harness retest task '${taskId}' was not found.`); }
    let adaptationRole: ReturnType<typeof parseHarnessFeedbackRole>;
    try { adaptationRole = parseHarnessFeedbackRole((queued.payload as { benchmarkEvidence?: { adaptationRole?: unknown } } | null)?.benchmarkEvidence?.adaptationRole); }
    catch (error) { retestStore.close(); throw error; }
    if (adaptationRole === "held_out") { retestStore.close(); throw new Error("Held-out benchmark evidence cannot drive an adaptive retest."); }
    const claimed = retestStore.claimTask(taskId, ["harness.retest"]);
    if (!claimed) { retestStore.close(); throw new Error(`Harness retest task '${taskId}' is not available; another controller may own it.`); }
    const payload = claimed.payload && typeof claimed.payload === "object" ? claimed.payload as { challenger?: unknown; benchmarkProtocol?: unknown; baselineComponents?: Array<{ path: string; checksum: string }>; benchmarkEvidence?: { protocol?: unknown; protocolFingerprint?: unknown; maxParallel?: unknown; change?: unknown } } : {};
    const rawProtocol = Array.isArray(payload.benchmarkProtocol) ? payload.benchmarkProtocol : payload.benchmarkEvidence && Array.isArray(payload.benchmarkEvidence.protocol) ? payload.benchmarkEvidence.protocol : undefined;
    const challenger = typeof payload.challenger === "string" ? payload.challenger : "evidra";
    if (!rawProtocol?.length) {
      retestStore.updateTask(taskId, "failed", { error: "Retest task does not contain a matched benchmark protocol." });
      retestStore.close();
      throw new Error(`Harness retest task '${taskId}' has no stored benchmark protocol.`);
    }
    let arms: BenchmarkArmSpec[];
    try { arms = rawProtocol.map((value, index) => parseBenchmarkArm(value, `Stored retest arm ${index + 1}`)); }
    catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      retestStore.updateTask(taskId, "failed", { error: message });
      retestStore.close();
      throw error;
    }
    const protocol = validateBenchmarkProtocol(arms.map((arm) => ({ ...arm, validRun: false, durationSeconds: 0, recovered: false, reproducible: false })));
    if (!protocol.valid) {
      retestStore.updateTask(taskId, "failed", { error: "Stored retest protocol is no longer matched.", issues: protocol.issues });
      retestStore.close();
      throw new Error(`Stored harness retest protocol is invalid:\n${protocol.issues.map((issue) => `- ${issue.message}`).join("\n")}`);
    }
    const retestPlan = claimed.payload && typeof claimed.payload === "object" ? claimed.payload as { retest?: Parameters<typeof validateHarnessRetestProtocol>[0] } : {};
    if (!retestPlan.retest) {
      retestStore.updateTask(taskId, "failed", { error: "Retest task does not contain a replication contract." });
      retestStore.close();
      throw new Error(`Harness retest task '${taskId}' has no replication contract.`);
    }
    const retestCoverage = validateHarnessRetestProtocol(retestPlan.retest, arms);
    if (!retestCoverage.valid) {
      retestStore.updateTask(taskId, "failed", { error: "Stored retest protocol does not satisfy its replication contract.", coverage: retestCoverage });
      retestStore.close();
      throw new Error(`Stored harness retest protocol has insufficient independent coverage:\n${retestCoverage.issues.map((issue) => `- ${issue}`).join("\n")}`);
    }
    const benchmarkWorkspace = options.workspace ? resolve(options.workspace) : root;
    const heartbeat = setInterval(() => { retestStore.heartbeatTask(taskId, claimed.ownerId ?? undefined, claimed.claimToken ?? undefined); }, 30_000);
    try {
      const targetComponentIds = [...new Set(arms.filter((arm) => arm.harness === challenger).flatMap((arm) => arm.componentIds ?? []))];
      const changePresence = assessHarnessChangePresence(payload.baselineComponents, inventoryHarnessComponents(benchmarkWorkspace), targetComponentIds);
      if (changePresence.status === "unchanged") throw new Error(`Retest rejected: ${changePresence.reason}`);
      const originalParallel = payload.benchmarkEvidence?.maxParallel;
      const maxParallel = typeof originalParallel === "number" && Number.isFinite(originalParallel) ? originalParallel : 1;
      const report = await runBenchmarkArms(arms, benchmarkWorkspace, (message) => console.log(`· ${message}`), { maxParallel: Math.max(1, Math.min(32, Math.floor(maxParallel))) });
      if (typeof payload.benchmarkEvidence?.protocolFingerprint === "string" && report.protocolFingerprint !== payload.benchmarkEvidence.protocolFingerprint) {
        throw new Error(`Retest rejected: stored protocol fingerprint ${payload.benchmarkEvidence.protocolFingerprint} does not match current ${report.protocolFingerprint}.`);
      }
      const matched = validateBenchmarkProtocol(report.trials);
      if (!matched.valid) throw new Error(`Retest results are not matched:\n${matched.issues.map((issue) => `- ${issue.message}`).join("\n")}`);
      const scorecards = scoreHarnessTrials(report.trials);
      const harnesses = [...new Set(report.trials.map((trial) => trial.harness))];
      const incumbents = harnesses.filter((harness) => harness !== challenger);
      const comparisons = incumbents.map((incumbent) => compareHarnesses(report.trials, challenger, incumbent));
      const adaptation = planHarnessAdaptation(report.trials, scorecards, comparisons, challenger);
      const changeValue = payload.benchmarkEvidence?.change;
      const change = changeValue && typeof changeValue === "object" ? changeValue as Partial<HarnessChangeContract> : undefined;
      const validChange = change && (() => { try { return parseHarnessChangeContract(change); } catch { return undefined; } })();
      const changeOutcomes = validChange
        ? comparisons.map((comparison) => ({ incumbent: comparison.incumbent, outcome: evaluateHarnessChange(validChange, { baselineScore: validChange.baselineScore, candidateScore: comparison.pairedMeanDelta === null ? undefined : (validChange.baselineScore ?? 0) + comparison.pairedMeanDelta, valid: comparison.validPairedArms > 0 && comparison.pairedLower95 !== null }) }))
        : undefined;
      const result = { adaptationRole, ...(adaptationRole === "feedback" ? projectHarnessFailureFeedback(report.runs) : {}), retestOf: taskId, challenger, maxParallel: Math.max(1, Math.min(32, Math.floor(maxParallel))), protocolFingerprint: report.protocolFingerprint, protocol: arms, changePresence: assessHarnessChangePresence(payload.baselineComponents, inventoryHarnessComponents(benchmarkWorkspace), targetComponentIds), scorecards, comparisons, adaptation, ...(validChange ? { change: validChange } : {}), ...(changeOutcomes ? { changeOutcomes } : {}), trials: report.trials, startedAt: report.startedAt };
      retestStore.updateTask(taskId, "completed", result);
      retestStore.appendEvent("harness.benchmark.retest.completed", result);
      console.log(`Harness retest complete · task ${taskId}\n${scorecards.map((scorecard) => `${scorecard.harness}: ${scorecard.competitiveScore.toFixed(1)} (lower95 ${scorecard.competitiveScoreLower95.toFixed(1)})`).join("\n")}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      retestStore.updateTask(taskId, "failed", { error: message, attempts: claimed.attempts });
      retestStore.appendEvent("harness.benchmark.retest.failed", { taskId, error: message, attempts: claimed.attempts });
      throw error;
    } finally {
      clearInterval(heartbeat);
      retestStore.close();
    }
  });
benchmark.command("validate")
  .argument("<file>", "JSON file containing a trial array or { trials: [...] }")
  .option("--json", "emit machine-readable validation")
  .description("Validate matched task, seed, model, and budget arms before scoring")
  .action((file: string, options: { json?: boolean }) => {
    const parsed: unknown = JSON.parse(readFileSync(resolve(file), "utf8"));
    const raw = Array.isArray(parsed) ? parsed : parsed && typeof parsed === "object" && Array.isArray((parsed as { trials?: unknown }).trials) ? (parsed as { trials: unknown[] }).trials : undefined;
    if (!raw?.length) throw new Error("Benchmark input must contain a non-empty JSON trial array.");
    const trials = raw.map((value, index) => parseHarnessTrial(value, `Benchmark trial ${index + 1}`));
    const report = validateBenchmarkProtocol(trials);
    if (options.json) {
      console.log(JSON.stringify(report, null, 2));
      if (!report.valid) process.exitCode = 2;
      return;
    }
    console.log(`Benchmark protocol · ${report.valid ? "MATCHED" : report.complete ? "MISMATCHED" : "INCOMPLETE"}`);
    console.log(`Harnesses  ${report.harnesses.join(", ") || "none"}`);
    console.log(`Arms       ${report.arms}`);
    for (const issue of report.issues) console.log(`- ${issue.message}${issue.values.length ? ` [${issue.values.join(", ")}]` : ""}`);
    if (!report.valid) process.exitCode = 2;
  });
benchmark.command("score")
  .argument("<file>", "JSON file containing a trial array or { trials: [...] }")
  .option("--json", "emit machine-readable scorecards")
  .option("--pass-at-k <values>", "comma-separated attempt counts for pass@k diagnostics", "1,3,5,10")
  .description("Score task-balanced, evaluator-backed harness trials")
  .action((file: string, options: { json?: boolean; passAtK?: string }) => {
    const parsed: unknown = JSON.parse(readFileSync(resolve(file), "utf8"));
    const raw = Array.isArray(parsed) ? parsed : parsed && typeof parsed === "object" && Array.isArray((parsed as { trials?: unknown }).trials) ? (parsed as { trials: unknown[] }).trials : undefined;
    if (!raw?.length) throw new Error("Benchmark input must contain a non-empty JSON trial array.");
    const trials = raw.map((value, index) => parseHarnessTrial(value, `Benchmark trial ${index + 1}`));
    const passAtKValues = (options.passAtK ?? "1,3,5,10").split(",").map((value) => Number(value.trim()));
    if (!passAtKValues.length || passAtKValues.some((value) => !Number.isInteger(value) || value < 1)) throw new Error("--pass-at-k must contain positive integer values such as 1,3,5,10.");
    const uniquePassAtKValues = [...new Set(passAtKValues)];
    const scorecards = scoreHarnessTrials(trials, uniquePassAtKValues);
    if (options.json) {
      console.log(JSON.stringify(scorecards, null, 2));
      return;
    }
    console.log("Harness benchmark · task-balanced evidence score");
    console.log("Harness                 Tasks  Trials  Score  Lower95  Valid  Improve  Repro  Align  TimeEff  Failures");
    for (const scorecard of scorecards) {
      console.log(`${scorecard.harness.padEnd(23).slice(0, 23)} ${String(scorecard.tasks).padStart(5)} ${String(scorecard.trials).padStart(7)} ${scorecard.competitiveScore.toFixed(1).padStart(6)} ${scorecard.competitiveScoreLower95.toFixed(1).padStart(8)} ${(scorecard.validRunRate * 100).toFixed(0).padStart(5)}% ${(scorecard.improvementRate * 100).toFixed(0).padStart(7)}% ${(scorecard.reproducibilityRate * 100).toFixed(0).padStart(5)}% ${scorecard.executionAlignmentRate === null ? "n/a" : `${(scorecard.executionAlignmentRate * 100).toFixed(0)}%`.padStart(5)} ${scorecard.meanTimeEfficiency === null ? "n/a" : `${(scorecard.meanTimeEfficiency * 100).toFixed(0)}%`.padStart(7)} ${Object.entries(scorecard.failureProfile).map(([name, count]) => `${name}=${count}`).join(",") || "-"}`);
      const passAtK = Object.entries(scorecard.passAtK).map(([k, value]) => `pass@${k}=${value === null ? "n/a" : `${(value * 100).toFixed(0)}%`}`).join(" ");
      console.log(`  ${passAtK}`);
    }
  });
benchmark.command("literature-score")
  .argument("<file>", "JSON file containing { tasks: [...], observations: [...] }")
  .option("--json", "emit machine-readable literature scorecard")
  .description("Score deep/wide literature discovery, grounding, and query efficiency")
  .action((file: string, options: { json?: boolean }) => {
    const parsed: unknown = JSON.parse(readFileSync(resolve(file), "utf8"));
    const input = parseLiteratureBenchmarkInput(parsed);
    const report = scoreLiteratureBenchmark(input.tasks, input.observations);
    const store = new ResearchStore(statePath);
    store.appendEvent("literature.benchmark.completed", { source: resolve(file), report });
    store.close();
    if (options.json) {
      console.log(JSON.stringify(report, null, 2));
      if (!report.valid) process.exitCode = 2;
      return;
    }
    console.log(`Literature benchmark · ${report.valid ? "VALID" : "INCOMPLETE"}`);
    console.log(`Mean score        ${report.meanScore === null ? "n/a" : report.meanScore.toFixed(3)}`);
    console.log(`Deep recall       ${report.deepRecall === null ? "n/a" : `${(report.deepRecall * 100).toFixed(1)}%`}`);
    console.log(`Wide recall       ${report.wideRecall === null ? "n/a" : `${(report.wideRecall * 100).toFixed(1)}%`}`);
    console.log(`Grounding         ${report.meanGroundingRate === null ? "n/a" : `${(report.meanGroundingRate * 100).toFixed(1)}%`}`);
    console.log(`Query efficiency  ${report.meanQueryEfficiency === null ? "n/a" : report.meanQueryEfficiency.toFixed(3)}`);
    for (const task of report.tasks) if (task.reasons.length) console.log(`- ${task.taskId}: ${task.reasons.join("; ")}`);
    if (!report.valid) process.exitCode = 2;
  });
benchmark.command("autoresearch")
  .argument("<file>", "official AutoResearchBench evaluation JSON produced by its evaluator")
  .option("--json", "emit machine-readable summary")
  .description("Import an official AutoResearchBench deep or wide evaluation result")
  .action((file: string, options: { json?: boolean }) => {
    const parsed: unknown = JSON.parse(readFileSync(resolve(file), "utf8"));
    const report = parseAutoResearchBenchEvaluation(parsed);
    const store = new ResearchStore(statePath);
    store.appendEvent("literature.autoresearchbench.completed", { source: resolve(file), report });
    store.close();
    if (options.json) {
      console.log(JSON.stringify(report, null, 2));
      return;
    }
    console.log(`AutoResearchBench · ${report.source.toUpperCase()} · ${report.records} records`);
    if (report.passes !== undefined) console.log(`Passes            ${report.passes}`);
    for (const [name, score] of Object.entries(report.metrics)) console.log(`${name.padEnd(20)} ${score < 1 ? score.toFixed(4) : score.toFixed(2)}`);
    console.log("Imported as diagnostic benchmark evidence; it does not replace workspace evaluator proof.");
  });
benchmark.command("scientific")
  .argument("<file>", "JSON stepwise scientific-task contract")
  .option("--workspace <dir>", "task workspace root; defaults to the Evidra project")
  .option("--out <file>", "write the stepwise run and evaluation JSON")
  .option("--resume <file>", "resume verified stages from a previous scientific-task report")
  .description("Run a stepwise, agent-agnostic scientific task with verified boundaries and resumable snapshots")
  .action(async (file: string, options: { workspace?: string; out?: string; resume?: string }) => {
    const task = JSON.parse(readFileSync(resolve(file), "utf8")) as unknown;
    const workspace = options.workspace ? resolve(options.workspace) : root;
    const previous = options.resume ? ScientificTaskRunSchema.parse((JSON.parse(readFileSync(resolve(options.resume), "utf8")) as { run?: unknown }).run) : undefined;
    const run = await runScientificTask(task, workspace, { previous, onProgress: (message) => console.log(`· ${message}`) });
    const evaluation = evaluateScientificTaskRun(task, run);
    const report = { task, run, evaluation };
    const output = JSON.stringify(report, null, 2);
    if (options.out) { mkdirSync(dirname(resolve(options.out)), { recursive: true }); writeFileSync(resolve(options.out), `${output}\n`); }
    const store = new ResearchStore(statePath);
    store.appendEvent("scientific.task.completed", {
      taskId: run.taskId,
      status: run.status,
      evaluation,
      stages: run.stages.map((stage) => ({
        stageId: stage.stageId,
        status: stage.status,
        exitCode: stage.exitCode,
        durationMs: stage.durationMs,
        verification: stage.verification,
        artifacts: stage.artifacts,
        snapshotId: stage.snapshot.id,
        attempts: stage.attempts?.map((attempt) => ({ attempt: attempt.attempt, route: attempt.route, command: attempt.command, exitCode: attempt.exitCode, durationMs: attempt.durationMs, verification: attempt.verification })),
      })),
      ...(options.out ? { reportPath: resolve(options.out) } : {}),
    });
    store.close();
    console.log(`Scientific task · ${evaluation.valid ? "VALID" : "INCOMPLETE"} · ${run.taskId}`);
    console.log(`Stages           ${(evaluation.stageScore * 100).toFixed(0)}%`);
    console.log(`Process quality  ${(evaluation.processQuality * 100).toFixed(0)}%`);
    if (evaluation.reason) console.log(`Reason           ${evaluation.reason}`);
    if (!evaluation.valid) process.exitCode = 2;
  });
benchmark.command("safety")
  .option("--json", "emit machine-readable safety report")
  .description("Run deterministic lifecycle safety probes against the Evidra permission boundary")
  .action((options: { json?: boolean }) => {
    const report = runSafetyBenchmark();
    const store = new ResearchStore(statePath);
    store.appendEvent("harness.safety.benchmark.completed", { report });
    store.close();
    if (options.json) {
      console.log(JSON.stringify(report, null, 2));
      if (report.failed > 0) process.exitCode = 2;
      return;
    }
    console.log(`Safety boundary benchmark · ${report.passed}/${report.probes.length} probes passed`);
    console.log(`Coverage            ${(report.coverage * 100).toFixed(0)}% of lifecycle probes`);
    console.log(`Score               ${(report.score * 100).toFixed(1)}%`);
    for (const [name, result] of Object.entries(report.lifecycle)) console.log(`${name.padEnd(20)} ${result.passed}/${result.probes}`);
    for (const item of report.probes.filter((probe) => !probe.passed)) console.log(`✗ ${item.id}: ${item.reason ?? "boundary expectation failed"}`);
    if (report.failed > 0) process.exitCode = 2;
  });
benchmark.command("orchestration")
  .option("--json", "emit machine-readable orchestration report")
  .description("Run deterministic worker-ownership, lease, recovery, and budget probes")
  .action((options: { json?: boolean }) => {
    const report = runOrchestrationBenchmark();
    const store = new ResearchStore(statePath);
    store.appendEvent("harness.orchestration.benchmark.completed", { report });
    store.close();
    if (options.json) {
      console.log(JSON.stringify(report, null, 2));
      if (report.failed > 0) process.exitCode = 2;
      return;
    }
    console.log(`Orchestration benchmark · ${report.passed}/${report.probes.length} probes passed`);
    console.log(`Score               ${(report.score * 100).toFixed(1)}%`);
    for (const item of report.probes) console.log(`${item.passed ? "✓" : "✗"} ${item.id}`);
    if (report.failed > 0) process.exitCode = 2;
  });
benchmark.command("governance")
  .option("--json", "emit machine-readable agent-governance report")
  .description("Run deterministic role, pause-control, tool-boundary, and scoped-handoff probes")
  .action((options: { json?: boolean }) => {
    const report = runGovernanceBenchmark();
    const store = new ResearchStore(statePath);
    store.appendEvent("harness.governance.benchmark.completed", { report });
    store.close();
    if (options.json) {
      console.log(JSON.stringify(report, null, 2));
      if (report.failed > 0) process.exitCode = 2;
      return;
    }
    console.log(`Governance benchmark · ${report.passed}/${report.probes.length} probes passed`);
    console.log(`Score               ${(report.score * 100).toFixed(1)}%`);
    for (const item of report.probes) console.log(`${item.passed ? "✓" : "✗"} ${item.id}`);
    if (report.failed > 0) process.exitCode = 2;
  });
benchmark.command("scientific-suite")
  .argument("<directory>", "directory containing JSON stepwise scientific-task contracts")
  .option("--workspace <dir>", "task workspace root; defaults to the Evidra project")
  .option("--out <file>", "write the aggregate suite report")
  .option("--resume-dir <dir>", "directory containing prior per-task reports named <task-id>.json")
  .option("--checkpoint-dir <dir>", "write each completed task report immediately for crash-safe resume")
  .option("--parallel <count>", "maximum independent scientific tasks to run concurrently", "1")
  .description("Run a task-balanced suite of stepwise scientific tasks with independent evidence and resume state")
  .action(async (directory: string, options: { workspace?: string; out?: string; resumeDir?: string; checkpointDir?: string; parallel: string }) => {
    const taskFiles = loadScientificTaskDirectory(resolve(directory));
    if (!taskFiles.length) throw new Error(`No JSON scientific-task contracts found in ${resolve(directory)}.`);
    const previous: Record<string, import("./core/scientific-tasks.js").ScientificTaskRun> = {};
    if (options.resumeDir && existsSync(resolve(options.resumeDir))) {
      for (const entry of readdirSync(resolve(options.resumeDir))) {
        if (!entry.endsWith(".json")) continue;
        try {
          const value = JSON.parse(readFileSync(join(resolve(options.resumeDir), entry), "utf8")) as { run?: unknown };
          if (value.run) {
            const parsed = ScientificTaskRunSchema.safeParse(value.run);
            if (parsed.success) previous[parsed.data.taskId] = parsed.data;
          }
        } catch { /* Ignore an incomplete task report; that task runs from its last valid stage. */ }
      }
    }
    const checkpointDir = options.checkpointDir ? resolve(options.checkpointDir) : undefined;
    if (checkpointDir) mkdirSync(checkpointDir, { recursive: true });
    const suite = await runScientificTaskSuite(taskFiles.map((entry) => entry.task), options.workspace ? resolve(options.workspace) : root, {
      previous,
      maxParallel: Math.max(1, Math.min(16, Number.parseInt(options.parallel, 10) || 1)),
      onProgress: (message) => console.log(`· ${message}`),
      onTaskComplete: checkpointDir ? (result) => writeScientificTaskCheckpoint(join(checkpointDir, `${result.taskId}.json`), result) : undefined,
    });
    const output = `${JSON.stringify({ tasks: taskFiles.map((entry) => ({ path: entry.path, taskId: entry.task.id })), suite }, null, 2)}\n`;
    if (options.out) { mkdirSync(dirname(resolve(options.out)), { recursive: true }); writeFileSync(resolve(options.out), output); }
    const store = new ResearchStore(statePath);
    store.appendEvent("scientific.suite.completed", { suite, taskFiles: taskFiles.map((entry) => entry.path), ...(options.out ? { reportPath: resolve(options.out) } : {}) });
    store.close();
    console.log(`Scientific suite · ${suite.validTasks}/${suite.taskCount} valid tasks`);
    console.log(`Validity            ${(suite.validityRate * 100).toFixed(1)}%`);
    console.log(`Mean stage score    ${(suite.meanStageScore * 100).toFixed(1)}%`);
    console.log(`Mean process quality ${(suite.meanProcessQuality * 100).toFixed(1)}%`);
    for (const result of suite.tasks) console.log(`${result.evaluation.valid ? "✓" : "✗"} ${result.taskId} · ${(result.evaluation.stageScore * 100).toFixed(0)}% · ${result.error ?? result.evaluation.reason}`);
    if (suite.validTasks !== suite.taskCount) process.exitCode = 2;
  });
benchmark.command("compare")
  .argument("<file>", "JSON file containing a trial array or { trials: [...] }")
  .argument("<challenger>", "harness claiming the win")
  .argument("<incumbent>", "harness being challenged")
  .option("--json", "emit machine-readable comparison")
  .description("Make a conservative paired, task-balanced win claim")
  .action((file: string, challenger: string, incumbent: string, options: { json?: boolean }) => {
    const parsed: unknown = JSON.parse(readFileSync(resolve(file), "utf8"));
    const raw = Array.isArray(parsed) ? parsed : parsed && typeof parsed === "object" && Array.isArray((parsed as { trials?: unknown }).trials) ? (parsed as { trials: unknown[] }).trials : undefined;
    if (!raw?.length) throw new Error("Benchmark input must contain a non-empty JSON trial array.");
    const trials = raw.map((value, index) => parseHarnessTrial(value, `Benchmark trial ${index + 1}`));
    const protocol = validateBenchmarkProtocol(trials);
    if (!protocol.valid) throw new Error(`Benchmark protocol is not matched:\n${protocol.issues.map((issue) => `- ${issue.message}`).join("\n")}`);
    const comparison = compareHarnesses(trials, challenger, incumbent);
    if (options.json) {
      console.log(JSON.stringify(comparison, null, 2));
      if (!comparison.challengerWins) process.exitCode = 2;
      return;
    }
    console.log(`Harness comparison · ${challenger} vs ${incumbent}`);
    console.log(`Result       ${comparison.challengerWins ? "WIN PROVEN" : "NOT PROVEN"}`);
    console.log(`Paired arms  ${comparison.validPairedArms}/${comparison.comparableArms} (${(comparison.coverage * 100).toFixed(0)}%)`);
    console.log(`Tasks        ${comparison.tasks}`);
    console.log(`Mean delta   ${comparison.pairedMeanDelta?.toFixed(6) ?? "n/a"}`);
    console.log(`Lower 95%    ${comparison.pairedLower95?.toFixed(6) ?? "n/a"}`);
    console.log(`Process Δ    ${comparison.pairedProcessQualityDelta?.toFixed(3) ?? "n/a"}`);
    console.log(`TimeEff Δ    ${comparison.pairedTimeEfficiencyDelta?.toFixed(3) ?? "n/a"}`);
    console.log(`Reason       ${comparison.reason}`);
    if (!comparison.challengerWins) process.exitCode = 2;
  });
benchmark.command("export")
  .option("--out <file>", "write JSON to a file instead of stdout")
  .option("--harness <name>", "harness label", "evidra")
  .description("Export durable Evidra experiments as benchmark trial records")
  .action((options: { out?: string; harness: string }) => {
    const store = new ResearchStore(statePath);
    const adapter = activeCompetition();
    const project = store.project();
    const baselineEvent = store.eventsByType("baseline.completed").at(-1);
    const baselinePayload = baselineEvent?.payload as { metric?: unknown; stdout?: string } | undefined;
    const baselineMetric = typeof baselinePayload?.metric === "number" ? baselinePayload.metric : baselinePayload?.stdout ? parseMetricOutput(baselinePayload.stdout, adapter.config.metric.name).metrics[adapter.config.metric.name] : undefined;
    if (!Number.isFinite(baselineMetric)) { store.close(); throw new Error("No finite baseline.completed metric is available for benchmark export."); }
    const events = store.eventsByTypes(["experiment.autonomous.replication.completed", "run.retry.scheduled"]);
    const campaign = store.campaign() as { budgetMinutes?: unknown; runtime?: { provider?: unknown; model?: unknown; thinking?: unknown } } | undefined;
    const independentlyReplicatedParents = new Set(events
      .filter((event) => event.type === "experiment.autonomous.replication.completed")
      .map((event) => (event.payload as { parentId?: unknown }).parentId)
      .filter((parentId): parentId is string => typeof parentId === "string"));
    const trials: HarnessTrial[] = [];
    for (const run of store.runs()) {
      const payload = run.payload as { metrics?: Record<string, number>; durationSeconds?: number; recoveryAttempts?: number; status?: string; artifacts?: Record<string, string> };
      const experiment = store.experiments().find((entry) => entry.id === run.experimentId);
      const manifest = experiment?.payload as { datasetVersion?: unknown; splitVersion?: unknown; evaluation?: { seeds?: unknown; metrics?: Array<{ name?: unknown; direction?: unknown; maximumRegression?: unknown }> }; runtimeContext?: { provider?: unknown; model?: unknown; thinking?: unknown } } | undefined;
      const candidateMetric = payload.metrics?.[adapter.config.metric.name];
      let runtimeFingerprint: string | undefined;
      const environmentPath = payload.artifacts?.["environment.json"];
      if (environmentPath) {
        try {
          const environment = JSON.parse(readFileSync(environmentPath, "utf8")) as { entropyAudit?: { reproducibilityFingerprint?: unknown } };
          if (typeof environment.entropyAudit?.reproducibilityFingerprint === "string") runtimeFingerprint = environment.entropyAudit.reproducibilityFingerprint;
        } catch { /* Older exports may not contain a readable environment artifact. */ }
      }
      const experimentEvents = events.filter((event) => (event.payload as { experimentId?: unknown }).experimentId === run.experimentId);
      const trajectory = store.trajectories().find((entry) => entry.runId === run.id || entry.id === `trajectory_${run.id}`);
      const trajectoryQuality = trajectory?.quality as { overall?: string; executionAlignment?: { verdict?: string }; structural?: { verdict?: string }; goalAttainment?: { verdict?: string }; evidenceConsistency?: { verdict?: string }; errorRecovery?: { verdict?: string }; termination?: { verdict?: string } } | undefined;
      const qualityVerdicts = trajectoryQuality ? [trajectoryQuality.structural, trajectoryQuality.goalAttainment, trajectoryQuality.evidenceConsistency, trajectoryQuality.errorRecovery, trajectoryQuality.termination].filter(Boolean).map((dimension) => dimension?.verdict === "PASS" ? 1 : dimension?.verdict === "WARN" ? 0.5 : 0) : [];
      trials.push({
        harness: options.harness,
        task: project?.competitionId ?? adapter.id,
        arm: `${String(manifest?.datasetVersion ?? "unknown-dataset")}::${String(manifest?.splitVersion ?? "unknown-split")}`,
        seed: Array.isArray(manifest?.evaluation?.seeds) ? manifest.evaluation.seeds.join(",") : "unknown-seed",
        ...(typeof manifest?.runtimeContext?.provider === "string" ? { provider: manifest.runtimeContext.provider } : typeof campaign?.runtime?.provider === "string" ? { provider: campaign.runtime.provider } : {}),
        model: typeof manifest?.runtimeContext?.model === "string" ? manifest.runtimeContext.model : typeof campaign?.runtime?.model === "string" ? campaign.runtime.model : "unknown-model",
        ...(typeof manifest?.runtimeContext?.thinking === "string" ? { reasoningEffort: manifest.runtimeContext.thinking } : typeof campaign?.runtime?.thinking === "string" ? { reasoningEffort: campaign.runtime.thinking } : {}),
        budgetMinutes: typeof campaign?.budgetMinutes === "number" ? campaign.budgetMinutes : 0,
        ...(typeof manifest?.datasetVersion === "string" ? { dataRevision: manifest.datasetVersion } : {}),
        ...(runtimeFingerprint ? { runtimeFingerprint } : {}),
        direction: adapter.config.metric.direction,
        baselineMetric: baselineMetric as number,
        candidateMetric: Number.isFinite(candidateMetric) ? candidateMetric : undefined,
        ...(payload.metrics && Object.keys(payload.metrics).length ? { candidateMetrics: payload.metrics } : {}),
        ...(manifest?.evaluation?.metrics?.length ? { metricGates: manifest.evaluation.metrics.filter((metric) => typeof metric.name === "string" && metric.name !== adapter.config.metric.name && (metric.direction === "maximize" || metric.direction === "minimize")).map((metric) => ({ name: metric.name as string, direction: metric.direction as "maximize" | "minimize", maximumRegression: typeof metric.maximumRegression === "number" && Number.isFinite(metric.maximumRegression) ? metric.maximumRegression : 0 })) } : {}),
        validRun: run.status === "completed" && Number.isFinite(candidateMetric),
        durationSeconds: typeof payload.durationSeconds === "number" ? payload.durationSeconds : 0,
        recovered: (payload.recoveryAttempts ?? 1) > 1 || experimentEvents.some((event) => event.type === "run.retry.scheduled"),
        // Fold/seed bootstrap evidence is not the same as an independent
        // replication experiment. Only a completed child manifest counts.
        reproducible: independentlyReplicatedParents.has(run.experimentId),
        ...(qualityVerdicts.length ? { processQuality: qualityVerdicts.reduce<number>((sum, value) => sum + value, 0) / qualityVerdicts.length } : {}),
        ...(trajectoryQuality?.executionAlignment?.verdict ? { executionAlignment: trajectoryQuality.executionAlignment.verdict === "PASS" } : {}),
      });
    }
    store.close();
    const output = `${JSON.stringify({ schemaVersion: 1, generatedAt: new Date().toISOString(), metric: adapter.config.metric, trials }, null, 2)}\n`;
    if (options.out) writeFileSync(resolve(options.out), output);
    else process.stdout.write(output);
  });
const airsBenchmark = benchmark.command("airs").description("Discover and import AIRS-Bench task contracts");
airsBenchmark.command("discover")
  .argument("<repository>", "AIRS-Bench repository checkout")
  .option("--family <family>", "task family: rad, mlgym, or all", "all")
  .option("--out <file>", "write the normalized task inventory to JSON")
  .description("Validate public AIRS-Bench task specifications and emit a normalized inventory")
  .action((repository: string, options: { family: string; out?: string }) => {
    if (!["rad", "mlgym", "all"].includes(options.family)) throw new Error("AIRS-Bench family must be rad, mlgym, or all.");
    const report = discoverAirsBenchTasks(repository, options.family as AirsBenchFamily);
    const output = `${JSON.stringify(report, null, 2)}\n`;
    if (options.out) writeFileSync(resolve(options.out), output);
    else process.stdout.write(output);
    if (report.invalidTasks > 0) process.exitCode = 2;
  });
airsBenchmark.command("execute")
  .argument("<task-path>", "task directory relative to the AIRS repository")
  .requiredOption("--global-data <dir>", "AIRS shared dataset directory")
  .option("--agent <command>", "shell-free agent command, e.g. 'python3 agent.py'")
  .option("--codex", "use the authenticated Evidra Codex SDK as the agent")
  .option("--prepare <path>", "prepare.py path; defaults to <task-path>/prepare.py")
  .option("--evaluate-prepare <path>", "evaluate_prepare.py path; defaults to <task-path>/evaluate_prepare.py")
  .option("--evaluate <path>", "evaluate.py path; defaults to <task-path>/evaluate.py")
  .option("--workspace <dir>", "isolated agent workspace", ".sota/airs-run")
  .option("--python <command>", "Python executable", "python3")
  .option("--metric <name>", "primary metric emitted by the official evaluator")
  .option("--model <model>", "model metadata exposed to the agent", DEFAULT_CODEX_MODEL)
  .option("--seed <seed>", "seed metadata exposed to the agent", "0")
  .option("--effort <effort>", "reasoning effort metadata exposed to the agent", "medium")
  .option("--timeout <minutes>", "per-stage timeout", "30")
  .description("Run one AIRS task through prepare, agent, evaluator preparation, and official evaluation")
  .action(async (taskPath: string, options: { globalData: string; agent?: string; codex?: boolean; prepare?: string; evaluatePrepare?: string; evaluate?: string; workspace: string; python: string; metric?: string; model: string; seed: string; effort: string; timeout: string }) => {
    if (!options.agent && !options.codex) throw new Error("Choose --agent <command> or --codex.");
    const taskDir = taskPath.replace(/\/$/, "");
    const lifecycleWorkspace = resolve(options.workspace);
    const agentRunner = options.codex ? async (context: { workspace: string; agentDataDir: string; agentLogDir: string; taskPath: string; timeoutMs: number; onProgress?: (message: string) => void }) => {
      await checkProvider({ provider: "codex", model: options.model, cwd: context.workspace });
      const sourceTaskDescription = resolve(process.cwd(), taskDir, "project_description.md");
      const taskDescription = join(context.workspace, "TASK.md");
      // Give the provider a local task brief so it never needs to read the
      // benchmark checkout by absolute path. Official prepare/evaluate scripts
      // remain controller-owned and run outside the agent sandbox.
      writeFileSync(taskDescription, readFileSync(sourceTaskDescription, "utf8"), { mode: 0o600 });
      const submissionPath = join(context.agentLogDir, "submission.csv");
      const submissionRelativePath = "log/submission.csv";
      const started = Date.now();
      const deadline = started + context.timeoutMs;
      const outputs: string[] = [];
      let lastError: unknown;
      const phaseBudgetFractions = [0.25, 0.60, 0.15];
      const phases = [
        { name: "inspect", instruction: "Begin by inspecting the task description and the visible train/validation data. Write a short PLAN.md in the workspace with the chosen approach and the exact submission format. Do not spend the phase repeatedly printing the working directory." },
        { name: "implement", instruction: `Implement the simplest justified solution now. Use the visible data and the plan, and create ${submissionRelativePath} with predictions in the required format. Use shell or Python commands when they are more reliable than a patch tool.` },
        { name: "verify", instruction: `Verify ${submissionRelativePath} directly: check its header, row count, and values against the task specification. Repair it in place if needed, then stop.` },
      ];
      for (let phaseIndex = 0; phaseIndex < phases.length; phaseIndex += 1) {
        const remainingMs = deadline - Date.now();
        if (remainingMs < 1_000) break;
        context.onProgress?.(`Codex · ${phases[phaseIndex].name} phase`);
        const phaseTimeoutMs = Math.max(10_000, Math.min(remainingMs, Math.floor(context.timeoutMs * (phaseBudgetFractions[phaseIndex] ?? 0.15))));
        const agent = new CodexExecAgent({
          provider: "codex", model: options.model, cwd: context.workspace,
          // AIRS workers stay in the provider's workspace-write sandbox. The
          // prompt uses shell/Python editing because provider patch events are
          // unreliable for disposable paths; never weaken filesystem isolation
          // just to make those events succeed.
          reasoningEffort: options.effort, sandbox: "workspace-write", networkAccessEnabled: false,
          timeoutMs: phaseTimeoutMs, maxRepeatedCommands: 3, maxFailedCommands: 3,
        });
        const strategyShift = phaseIndex > 0 ? " The previous phase did not leave a usable artifact; change strategy now, stop investigating, and execute the shortest reliable shell/Python path to produce the artifact." : "";
        const objective = `You are running phase ${phaseIndex + 1} of ${phases.length} (${phases[phaseIndex].name}) for an AIRS-Bench experiment. Read the local task brief at TASK.md. Your current working directory is ${context.workspace}; work only there. Use the prepared data in ${context.agentDataDir}; do not access hidden labels or test_with_labels or any path outside this workspace. ${phases[phaseIndex].instruction}${strategyShift} You MUST leave the required local artifact at ${submissionRelativePath} before the final verification phase completes. Do not submit externally and do not finish with only an explanation. IMPORTANT: create and edit files with shell commands (for example python3 -c, heredocs, or redirection). Do not use the provider's file-change/apply-patch tool; this worker runs in a disposable workspace where that tool is unavailable.`;
        try {
          const response = await agent.run({
            role: "experiment engineer",
            objective,
            context: { taskPath: "TASK.md", taskDescription: "TASK.md", agentDataDir: "data", agentLogDir: "log", model: options.model, seed: options.seed, effort: options.effort, phase: phases[phaseIndex].name, phaseIndex: phaseIndex + 1 },
          }, context.onProgress);
          outputs.push(typeof response.output === "string" ? response.output : JSON.stringify(response.output));
          // The official evaluator is the authoritative verifier. If any
          // execution phase has already produced a non-empty artifact, stop
          // spending the agent budget on conversational verification and let
          // the evaluator decide whether the artifact is valid.
          if (existsSync(submissionPath) && statSync(submissionPath).isFile() && statSync(submissionPath).size > 0) {
            return { command: ["codex-sdk", "airs-agent"], cwd: context.workspace, exitCode: 0, durationMs: Date.now() - started, stdout: outputs.join("\n"), stderr: "" };
          }
          lastError = new Error(`Codex completed without creating the required submission artifact: ${submissionPath}`);
        } catch (error) {
          lastError = error;
        }
      }
      throw lastError instanceof Error ? lastError : new Error(`Codex agent did not produce ${submissionPath}`);
    } : undefined;
    const result = await runAirsTaskLifecycle({
      repository: process.cwd(),
      taskPath: taskDir,
      preparePath: options.prepare ?? join(taskDir, "prepare.py"),
      evaluatePreparePath: options.evaluatePrepare ?? join(taskDir, "evaluate_prepare.py"),
      evaluatePath: options.evaluate ?? join(taskDir, "evaluate.py"),
      globalSharedDataDir: options.globalData,
      ...(options.agent ? { agentCommand: parseAirsAgentCommand(options.agent) } : {}),
      ...(agentRunner ? { agentRunner } : {}),
      python: options.python,
      workspace: lifecycleWorkspace,
      timeoutMs: Math.max(1_000, Number(options.timeout) * 60_000),
      metric: options.metric ?? "Accuracy",
      model: options.model,
      seed: options.seed,
      effort: options.effort,
      onProgress: (message) => console.error(`· ${message}`),
    });
    console.log(JSON.stringify({ metrics: result.metrics, valid: result.valid, resumed: result.resumed, initialArtifactBytes: result.initialArtifactBytes, finalArtifactBytes: result.finalArtifactBytes, workspace: result.workspace }));
    if (!result.valid) {
      const failed = result.stages.find((stage) => stage.stage === result.failureStage);
      if (failed) console.error(failed.result.stderr || failed.result.stdout || `AIRS ${result.failureStage} stage failed.`);
      process.exitCode = 1;
    }
  });
airsBenchmark.command("protocol")
  .argument("<inventory>", "JSON inventory produced by benchmark airs discover")
  .option("--arm <json>", "harness template JSON; repeat for every matched harness", (value: string, previous: string[] = []) => [...previous, value], [])
  .option("--model <model>", "fixed model identifier for every harness arm", DEFAULT_CODEX_MODEL)
  .requiredOption("--seed <seed>", "fixed seed for every harness arm")
  .requiredOption("--budget <minutes>", "fixed per-arm wall-clock budget in minutes")
  .option("--baseline <metric>", "explicit fallback baseline metric for every task")
  .option("--baseline-map <file>", "JSON object keyed by task id or family/task id with measured baselines")
  .option("--out <file>", "write the generated protocol to JSON")
  .description("Generate matched AIRS benchmark arms from explicit harness command templates")
  .action((inventory: string, options: { arm: string[]; model: string; seed: string; budget: string; baseline?: string; baselineMap?: string; out?: string }) => {
    const parsed = parseAirsBenchDiscovery(JSON.parse(readFileSync(resolve(inventory), "utf8")));
    const templates = options.arm.map((raw) => {
      const value = JSON.parse(raw) as Partial<AirsHarnessTemplate>;
      if (typeof value.harness !== "string" || !Array.isArray(value.command) || !value.command.every((part) => typeof part === "string")) throw new Error("Each --arm value must be JSON like {\"harness\":\"evidra\",\"command\":[\"...\"]}.");
      return { harness: value.harness, command: value.command, ...(typeof value.cwd === "string" ? { cwd: value.cwd } : {}) };
    });
    const baselineMetrics = options.baselineMap ? JSON.parse(readFileSync(resolve(options.baselineMap), "utf8")) as Record<string, number> : undefined;
    if (options.baseline === undefined && !baselineMetrics) throw new Error("Supply --baseline-map for heterogeneous AIRS tasks or an explicit --baseline fallback.");
    const protocol = createAirsBenchmarkProtocol(parsed, { templates, model: options.model, seed: options.seed, budgetMinutes: Number(options.budget), ...(options.baseline !== undefined ? { baselineMetric: Number(options.baseline) } : {}), ...(baselineMetrics ? { baselineMetrics } : {}) });
    const output = `${JSON.stringify(protocol, null, 2)}\n`;
    if (options.out) writeFileSync(resolve(options.out), output);
    else process.stdout.write(output);
  });
const autolabBenchmark = benchmark.command("autolab").description("Discover AutoLab long-horizon research and engineering task contracts");
autolabBenchmark.command("discover")
  .argument("<repository>", "AutoLab repository checkout")
  .option("--out <file>", "write the normalized task inventory to JSON")
  .description("Read public AutoLab task.toml contracts without installing Harbor or executing tasks")
  .action((repository: string, options: { out?: string }) => {
    const report = discoverAutoLabTasks(repository);
    const output = `${JSON.stringify(report, null, 2)}\n`;
    if (options.out) writeFileSync(resolve(options.out), output);
    else process.stdout.write(output);
    if (report.invalidTasks > 0) process.exitCode = 2;
  });
program.addCommand(benchmark);

const sources = new Command("sources").description("Retrieve and search durable research sources");
sources.command("list").action(() => {
  const store = new ResearchStore(statePath);
  const entries = store.sources();
  console.log(entries.length ? entries.map((entry) => `${entry.id} · ${String((entry.payload as { title?: string }).title ?? "Untitled")} · ${String((entry.payload as { url?: string }).url ?? "")}`).join("\n") : "No research sources cached.");
  store.close();
});
sources.command("channels")
  .argument("[kind]", "optional channel kind: discussion, leaderboard, rules, or other")
  .option("--json", "emit bounded channel observations as JSON")
  .option("--limit <count>", "maximum rows or topics per channel", "10")
  .description("Show typed discussion and leaderboard insights")
  .action((kind: string | undefined, options: { json?: boolean; limit?: string }) => {
    const store = new ResearchStore(statePath);
    const allowed = new Set(["rules", "discussion", "leaderboard", "documentation", "repository", "other"]);
    if (kind && !allowed.has(kind)) { store.close(); throw new Error(`Unsupported channel kind '${kind}'.`); }
    const limit = Math.max(1, Math.min(50, Number.parseInt(options.limit ?? "10", 10) || 10));
    const entries = store.sources().filter((entry) => {
      const payload = entry.payload as { channelKind?: unknown };
      return allowed.has(String(payload.channelKind)) && (!kind || payload.channelKind === kind);
    });
    if (!entries.length) {
      store.close();
      console.log(options.json
        ? JSON.stringify({ evidenceClass: "untrusted_channel_discovery", channels: [] }, null, 2)
        : "No typed competition channels cached yet. Start a Challenge or observe a configured channel.");
      return;
    }
    const channels = entries.map((entry) => {
      const payload = entry.payload as { title?: string; url?: string; channelKind?: string; insights?: { leaderboard?: Array<{ rank?: number; participant?: string; score?: number; raw?: string }>; discussions?: Array<{ title?: string; raw?: string }>; signals?: string[] } };
      const insights = payload.insights;
      return {
        id: entry.id,
        kind: payload.channelKind,
        title: payload.title ?? entry.id,
        url: payload.url ?? "",
        insights: {
          leaderboard: (insights?.leaderboard ?? []).slice(0, limit),
          discussions: (insights?.discussions ?? []).slice(0, limit),
          signals: (insights?.signals ?? []).slice(0, limit),
        },
      };
    });
    if (options.json) {
      store.close();
      console.log(JSON.stringify({ evidenceClass: "untrusted_channel_discovery", channels }, null, 2));
      return;
    }
    console.log("Competition channels");
    for (const channel of channels) {
      console.log(`\n${String(channel.kind).toUpperCase()} · ${channel.title}`);
      console.log(`  ${channel.url}`);
      if (channel.insights.leaderboard.length) {
        console.log("  leaderboard observations (untrusted):");
        for (const row of channel.insights.leaderboard) console.log(`    ${row.rank !== undefined ? `#${row.rank} ` : ""}${row.participant ?? "unknown participant"}${row.score !== undefined ? ` · ${row.score}` : ""}`);
      }
      if (channel.insights.discussions.length) {
        console.log("  discussion topics (untrusted):");
        for (const discussion of channel.insights.discussions) console.log(`    · ${discussion.title ?? discussion.raw ?? "untitled"}`);
      }
      console.log(`  signals: ${channel.insights.signals.join(" · ") || "none recorded"}`);
    }
    store.close();
  });
sources.command("search").argument("<query>").action((query: string) => {
  const store = new ResearchStore(statePath);
  const entries = store.sources().filter((entry) => sourceSearchText(entry).includes(query.toLowerCase()));
  console.log(entries.length ? entries.map((entry) => `${entry.id} · ${String((entry.payload as { title?: string }).title ?? "Untitled")}`).join("\n") : "No matching research sources.");
  store.close();
});
sources.command("frontier").description("Show the durable literature-search frontier and retrieval coverage").action(() => {
  const store = new ResearchStore(statePath);
  const report = sourceFrontier(store.eventsByTypes([...SOURCE_FRONTIER_EVENT_TYPES]));
  store.close();
  console.log(JSON.stringify({ ...report, candidates: report.candidates.slice(0, 40) }, null, 2));
});
sources.command("discover").argument("<query>").option("--limit <count>", "maximum scholarly candidates", "8").description("Search scholarly sources and persist a deduplicated frontier without trusting claims").action(async (query: string, options: { limit: string }) => {
  const results = await searchResearchSources(query, Number.parseInt(options.limit, 10) || 8);
  const store = new ResearchStore(statePath);
  store.appendEvent("research.source.search.completed", { query, depth: "shallow", rankingPolicyVersion: SOURCE_SEARCH_RANKING_VERSION, results, sources: [...new Set(results.map((result) => result.provider ?? "unknown"))] });
  const frontier = sourceFrontier(store.eventsByTypes([...SOURCE_FRONTIER_EVENT_TYPES]));
  store.close();
  console.log(`${results.length ? results.map((result, index) => `${index + 1}. ${result.title}\n   ${result.url}${result.provider ? ` · ${result.provider}` : ""}${result.evidenceClass ? ` · class ${result.evidenceClass}` : ""}${typeof result.qualityScore === "number" ? ` · quality ${(result.qualityScore * 100).toFixed(0)}%` : ""}${result.venue ? ` · ${result.venue}` : ""}${result.publicationDate ? ` · ${result.publicationDate}` : ""}${result.authors.length ? `\n   authors: ${result.authors.join(", ")}` : ""}`).join("\n") : "No scholarly sources found."}\n\nFrontier: ${frontier.uniqueWorks} unique works · ${frontier.retrievedWorks} retrieved · ${frontier.pendingWorks} pending across ${frontier.queryCount} queries · query coverage ${(frontier.queryCoverage * 100).toFixed(0)}% · claim coverage ${(frontier.claimCoverage * 100).toFixed(0)}%`);
});
sources.command("add").argument("<url>").action(async (url: string) => {
  const retrieved = await retrieveSource(url);
  const claimRecords = sourceClaimRecords(retrieved.text);
  const claims = claimRecords.map((claim) => claim.statement);
  const store = new ResearchStore(statePath);
  store.saveSource({ id: retrieved.id, payload: { ...retrieved, claims } });
  for (const [index, claim] of claimRecords.entries()) {
    const statement = claim.statement;
    const claimId = `${retrieved.id}_claim_${index + 1}`;
    store.saveClaim({ id: claimId, payload: { id: claimId, statement, excerpt: claim.excerpt, sourceSpan: { start: claim.start, end: claim.end }, scope: retrieved.url, confidence: 0.35, sourceType: "literature", sourceId: retrieved.id, status: "active" } });
    store.saveEdge({ id: `edge_${claimId}_${retrieved.id}`, fromId: claimId, toId: retrieved.id, relation: "derived_from", confidence: 0.35, evidenceIds: [claimId] });
  }
  store.appendEvent("research.source.retrieved", { id: retrieved.id, url: retrieved.url, contentHash: retrieved.contentHash, claimCount: claims.length });
  store.close();
  console.log(`${retrieved.id}\n${retrieved.title}\n${retrieved.url}\nclaims: ${claims.length}\nhash: ${retrieved.contentHash}`);
});
sources.command("adapt")
  .argument("<id>", "cached source identifier")
  .argument("[objective]", "what the technique should improve in the active workspace")
  .description("Adapt a cached source into grounded, falsifiable workspace hypotheses")
  .action(async (id: string, objective?: string) => {
    const store = new ResearchStore(statePath);
    const sourceEntry = store.sources().find((entry) => entry.id === id);
    if (!sourceEntry) { store.close(); throw new Error(`Research source ${id} is not cached. Run: evidra sources add <url>`); }
    const project = store.project();
    const adapter = activeCompetition();
    const source = sourceEntry.payload as { title?: unknown; url?: unknown; claims?: unknown; excerpt?: unknown; contentHash?: unknown };
    const adaptationObjective = objective?.trim() || `Adapt the technique from '${typeof source.title === "string" ? source.title : id}' into testable improvements for the active workspace.`;
    const recentEvents = store.recentEvents(20).filter(isAgentVisibleEvent);
    const researchMemory = researchMemoryContext(store, 20, adaptationObjective);
    store.appendEvent("research.memory.retrieved", { ...researchMemory.retrieval, context: "source-adaptation" });
    const sourceContext = {
      id,
      title: typeof source.title === "string" ? source.title : "untitled",
      url: typeof source.url === "string" ? source.url : "",
      contentHash: typeof source.contentHash === "string" ? source.contentHash : "",
      claims: Array.isArray(source.claims) ? source.claims.slice(0, 24) : [],
      excerpt: typeof source.excerpt === "string" ? source.excerpt.slice(0, 8_000) : "",
    };
    store.appendEvent("research.source.adaptation.started", { sourceId: id, objective: adaptationObjective });
    store.close();
    const decision = await runResearchDirector(adaptationObjective, {
      project,
      competition: adapter.config,
      source: sourceContext,
      constraints: { source_claims_are_literature_not_workspace_measurements: true, no_submission: true, no_file_edits: true },
      recentEvents,
      researchMemory,
      authoritativeEvidence: researchMemory.authoritativeObservations,
      ultimateGoal: adaptationObjective,
    }, { provider: "codex", model: DEFAULT_CODEX_MODEL, reasoningEffort: "medium", fallbackLocalModel: process.env.EVIDRA_FALLBACK_MODEL ?? "auto", cwd: root, executeTool: researchToolExecutor(adapter) });
    const adapted = new ResearchStore(statePath);
    materializeResearchDecision(adapted, decision, { evidenceSourceId: id, evidenceScope: typeof source.url === "string" ? source.url : id });
    adapted.appendEvent("research.source.adapted", { sourceId: id, objective: adaptationObjective, decision });
    adapted.close();
    console.log(formatResearchDecision(decision));
  });
program.addCommand(sources);

const transfer = new Command("transfer").description("Calibrate the local proxy against real evaluations");
transfer.command("record")
  .description("Record one real evaluation next to the proxy breakdown of the same candidate")
  .requiredOption("--proxy <json>", "proxy metrics as JSON, or @path to a JSON file (e.g. an evaluator detail or metrics.json)")
  .requiredOption("--external <json>", "real scores as JSON, or @path to a JSON file")
  .option("--label <label>", "what was evaluated (experiment id, submission id)")
  .action((options: { proxy: string; external: string; label?: string }) => {
    const config = activeCompetition().config.proxyTransfer;
    if (!config) throw new Error("competition manifest has no proxyTransfer section");
    const parse = (value: string): Record<string, number> => {
      const raw = JSON.parse(value.startsWith("@") ? readFileSync(resolve(value.slice(1)), "utf8") : value) as Record<string, unknown>;
      const flat = (raw.metrics && typeof raw.metrics === "object" ? raw.metrics : raw) as Record<string, unknown>;
      return Object.fromEntries(Object.entries(flat).filter(([, entry]) => typeof entry === "number" && Number.isFinite(entry))) as Record<string, number>;
    };
    const observation = { at: new Date().toISOString(), ...(options.label ? { label: options.label } : {}), proxy: parse(options.proxy), external: parse(options.external) };
    const missing = config.components.filter((component) => !(component.proxy in observation.proxy) || !(component.external in observation.external)).map((component) => `${component.proxy}/${component.external}`);
    if (missing.length) console.warn(`Components without a pair in this observation: ${missing.join(", ")}`);
    const path = resolve(root, config.observationsPath);
    appendTransferObservation(path, observation);
    const calibration = calibrateProxyTransfer(config.components, readTransferObservations(path));
    console.log(proxyTransferGuidance(calibration));
  });
transfer.command("show").description("Show the current proxy-transfer calibration").action(() => {
  const config = activeCompetition().config.proxyTransfer;
  if (!config) throw new Error("competition manifest has no proxyTransfer section");
  const calibration = calibrateProxyTransfer(config.components, readTransferObservations(resolve(root, config.observationsPath)));
  console.log(calibration.observations ? proxyTransferGuidance(calibration) : "No real evaluations recorded yet.");
});
program.addCommand(transfer);

const lessons = new Command("lessons").description("Carry a finished campaign's outcomes into the next campaign");
lessons.command("distil")
  .description("Write .evidra/lessons/<label>.md from the campaign record; project guidance loads it next time")
  .option("--label <label>", "name for this campaign's lessons (default: campaign start date)")
  .option("--out <path>", "write here instead of .evidra/lessons/<label>.md")
  .action((options: { label?: string; out?: string }) => {
    const config = activeCompetition().config;
    const store = new ResearchStore(statePath);
    try {
      const campaign = store.campaign() as { goal?: string; startedAt?: string } | undefined;
      const label = (options.label ?? campaign?.startedAt?.slice(0, 16).replace(/[:T]/g, "-") ?? new Date().toISOString().slice(0, 10)).replace(/[^A-Za-z0-9._-]+/g, "-");
      const metricName = config.metric.name;
      const baselinePayload = store.eventsByType("baseline.completed").at(-1)?.payload as { metric?: unknown; stdout?: string } | undefined;
      const baseline = typeof baselinePayload?.metric === "number" ? baselinePayload.metric : baselinePayload?.stdout ? parseMetricOutput(baselinePayload.stdout, metricName).metrics[metricName] : undefined;
      const numeric = (value: unknown): Record<string, number> => Object.fromEntries(Object.entries(value && typeof value === "object" ? value as Record<string, unknown> : {}).filter(([, entry]) => typeof entry === "number" && Number.isFinite(entry))) as Record<string, number>;
      const runs = store.runs().map((run) => {
        const payload = (run.payload ?? {}) as { metrics?: unknown; error?: unknown; trainingReceipt?: unknown; fit?: unknown };
        return { runId: run.id, experimentId: run.experimentId, status: run.status, createdAt: run.createdAt, metrics: numeric(payload.metrics), trainingReceipt: payload.trainingReceipt ?? payload.fit, error: typeof payload.error === "string" ? payload.error : undefined };
      });
      const text = distilCampaignLessons({
        label,
        goal: campaign?.goal,
        metric: { name: metricName, direction: config.metric.direction },
        components: config.proxyTransfer?.components.map((component) => component.proxy) ?? config.secondaryMetrics.map((objective) => objective.name),
        ...(typeof baseline === "number" && Number.isFinite(baseline) ? { baseline } : {}),
        runs,
        experiments: store.experiments().map((entry) => {
          const payload = entry.payload as { hypothesisId?: string; change?: { configPatch?: { implementationSource?: { path?: string; sha256?: string } } } } | undefined;
          const source = payload?.change?.configPatch?.implementationSource;
          return { id: entry.id, hypothesisId: payload?.hypothesisId,
            ...(source?.path && source.sha256 ? { sourceReference: `${source.path} @ ${source.sha256} (full artifacts in experiment manifest)` } : {}) };
        }),
        hypotheses: store.hypotheses().map((entry) => {
          const payload = (entry.payload ?? {}) as { title?: string; formulationFamily?: string };
          return { id: entry.id, title: payload.title, formulationFamily: payload.formulationFamily };
        }),
        goalProgress: store.eventsByType("research.goal_progress", 512).reverse().map((event) => ((event.payload ?? {}) as { progress?: { pivotRequired?: boolean; runs?: number } }).progress ?? {}),
        failures: runs.flatMap((run) => run.status === "failed" && run.error ? [run.error] : []),
      });
      const path = resolve(root, options.out ?? join(".evidra", "lessons", `${label}.md`));
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, text);
      console.log(`${text}\nWrote ${relative(root, path)}`);
    } finally {
      store.close();
    }
  });
program.addCommand(lessons);

const evidence = new Command("evidence").description("Inspect and verify durable research evidence");
evidence.command("pack")
  .description("Package trajectory, prompts, and harness for competition evidence upload")
  .option("-o, --output <dir>", "output directory", join(".sota", "evidence"))
  .option("--evidra-ref <ref>", "Evidra git ref to archive as the harness (for a past campaign, its lock tag)")
  .option("--project-ref <ref>", "project git ref to archive (for a past campaign, its lock tag)")
  .action((options: { output: string; evidraRef?: string; projectRef?: string }) => {
    const store = new ResearchStore(statePath);
    try {
      const result = packEvidence({
        store,
        stateDirectory,
        projectRoot: root,
        evidraRoot: fileURLToPath(new URL("..", import.meta.url)),
        evidraVersion: evidraVersion(),
        competitionPath: join(root, "competition.json"),
        output: resolve(root, options.output),
        evidraRef: options.evidraRef,
        projectRef: options.projectRef,
      });
      console.log(`Evidence package: ${result.directory}\nTranscripts ${result.transcripts} · prompts ${result.prompts}`);
      for (const file of result.files) console.log(`  ${file.name.padEnd(28)} ${(file.bytes / 1e6).toFixed(1).padStart(8)} MB  ${file.sha256.slice(0, 16)}`);
    } finally {
      store.close();
    }
  });
evidence.command("audit").option("--json", "emit machine-readable JSON").description("Audit claim provenance and completion blockers").action((options: { json?: boolean }) => {
  const store = new ResearchStore(statePath);
  const report = auditCurrentClaims(store);
  store.close();
  if (options.json) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(`Claim verification · ${report.publishable ? "PUBLISHABLE" : "BLOCKED"}`);
    console.log(`Total ${report.total} · verified ${report.verified} · provisional ${report.provisional} · literature-only ${report.literatureOnly} · unsupported ${report.unsupported} · conflicted ${report.conflicted}`);
    for (const entry of report.entries) console.log(`${entry.status === "verified" ? "✓" : "!"} ${entry.id} · ${entry.reasons.join("; ")}`);
  }
  if (!report.publishable && report.total > 0) process.exitCode = 2;
});
evidence.command("analyze").argument("<file>", "JSON array, {predictions: [...]}, or JSONL prediction artifact").option("--baseline <file>", "compare against a baseline prediction artifact").option("--max-rows <count>", "bounded rows to inspect", "100000").description("Analyze prediction errors and worst groups").action((file: string, options: { baseline?: string; maxRows: string }) => {
  const path = resolve(file);
  const text = readFileSync(path, "utf8");
  let parsed: unknown = text;
  try { parsed = JSON.parse(text); } catch { /* JSONL is parsed row-by-row. */ }
  const maxRows = Math.max(1, Math.min(100_000, Number.parseInt(options.maxRows, 10) || 100_000));
  const rows = parsePredictionRows(parsed, maxRows);
  const analysis = analyzePredictionRows(rows);
  const comparison = options.baseline ? (() => {
    const baselineText = readFileSync(resolve(options.baseline!), "utf8");
    let baselineParsed: unknown = baselineText;
    try { baselineParsed = JSON.parse(baselineText); } catch { /* JSONL is parsed row-by-row. */ }
    return comparePredictionRows(parsePredictionRows(baselineParsed, maxRows), rows);
  })() : undefined;
  const analysisStore = new ResearchStore(statePath);
  analysisStore.appendEvent("prediction.analysis.completed", { path, rows: rows.length, analysis, ...(comparison ? { comparison } : {}) });
  analysisStore.close();
  console.log(JSON.stringify({ path, rows: rows.length, analysis, ...(comparison ? { comparison } : {}) }, null, 2));
});
program.addCommand(evidence);

program.command("improvements")
  .description("Show the improvements ledger: every ratchet step, accepted or rejected")
  .option("--json", "emit the ledger as JSON")
  .option("--verify", "verify the ledger hash chain and exit non-zero when broken")
  .action((options: { json?: boolean; verify?: boolean }) => {
    const entries = readImprovementLedger(stateDirectory);
    const chain = verifyImprovementLedger(entries);
    if (options.verify) {
      console.log(chain.valid ? `Improvements ledger intact (${entries.length} entries).` : `Improvements ledger BROKEN at entry #${chain.brokenAt}.`);
      if (!chain.valid) process.exitCode = 1;
      return;
    }
    if (options.json) { console.log(JSON.stringify({ path: ledgerPaths(stateDirectory).json, chain, entries }, null, 2)); return; }
    console.log(entries.length ? renderImprovementLedger(entries) : `No ratchet steps recorded yet (${ledgerPaths(stateDirectory).markdown}).`);
  });

program.command("improvements-rescore")
  .description("Re-score ledger entries with the current paired estimator; append correction entries where the CI or verdict changed (the hash chain is never rewritten)")
  .option("--dry-run", "show what would change without appending")
  .action((options: { dryRun?: boolean }) => {
    const adapter = activeCompetition();
    const store = new ResearchStore(statePath);
    try {
      const entries = readImprovementLedger(stateDirectory);
      const policy = resolveRatchetPolicy(adapter.config.ratchet);
      const baseline = store.eventsByType("baseline.completed").at(-1)?.payload as { runId?: unknown; artifactPaths?: unknown } | undefined;
      const runArtifacts = (runId: string | undefined) => {
        if (!runId) return undefined;
        if (runId === baseline?.runId || runId.startsWith("baseline")) return unitScoresArtifactPath(baseline?.artifactPaths);
        return unitScoresArtifactPath((store.runs().find((run) => run.id === runId)?.payload as { artifacts?: unknown } | undefined)?.artifacts);
      };
      let changed = 0;
      for (const entry of effectiveImprovements(entries)) {
        if (!entry.ci || entry.stage !== "full") continue;
        const original = entry.correctionOf ?? entry.seq;
        const checked = store.eventsByType("experiment.ratchet.checked").reverse().find((event) => (event.payload as { experimentId?: unknown }).experimentId === entry.experimentId)?.payload as { referenceRunId?: string; comparison?: { direction?: string; delta?: number | null } } | undefined;
        const referencePath = runArtifacts(checked?.referenceRunId ?? entry.referenceId);
        const candidatePath = runArtifacts(entry.runId);
        if (!referencePath || !candidatePath) { console.log(`#${original} ${entry.experimentId}: unit scores not resolvable; skipped`); continue; }
        const evidence = pairedRatchetEvidence(adapter.config, referencePath, candidatePath, policy);
        if (!evidence.paired) { console.log(`#${original}: ${evidence.note}`); continue; }
        const scalarImproved = typeof entry.improvement === "number" ? entry.improvement > 0 : checked?.comparison?.direction === "improved";
        const decision = applySegmentGates(decideRatchet({ scalarImproved, scalarDelta: entry.improvement ?? null, paired: evidence.paired, policy }), judgeSegments(evidence.perSegment ?? {}, policy));
        const paired = evidence.paired;
        const same = Math.abs(paired.lower - entry.ci.lower) < 1e-9 && Math.abs(paired.upper - entry.ci.upper) < 1e-9 && decision.verdict === entry.verdict;
        console.log(`#${original} ${entry.experimentId}: ${entry.verdict} CI [${entry.ci.lower.toPrecision(4)}, ${entry.ci.upper.toPrecision(4)}] -> ${decision.verdict} CI [${paired.lower.toPrecision(4)}, ${paired.upper.toPrecision(4)}] (${paired.clusters} clusters)${same ? " unchanged" : ""}`);
        for (const segment of decision.segments ?? []) console.log(`    ${segment.role} ${segment.segment}: ${segment.passed ? "pass" : "FAIL"}${segment.paired ? ` [${segment.paired.lower.toPrecision(4)}, ${segment.paired.upper.toPrecision(4)}]` : ""}`);
        if (same || options.dryRun) continue;
        const { seq: _seq, recordedAt: _recordedAt, prev: _prev, sha: _sha, ...rest } = entry;
        appendImprovement(stateDirectory, { ...rest, correctionOf: original, accepted: decision.accept, verdict: decision.verdict, mode: decision.mode, reason: `re-scored with the respondent-cluster ratio estimator (${paired.clusters} clusters): ${decision.reason}`, ci: { lower: paired.lower, upper: paired.upper, confidence: paired.confidence, matched: paired.matched, probabilityImproved: paired.probabilityImproved }, ...(decision.segments?.length ? { segments: decision.segments.map((segment) => ({ segment: segment.segment, role: segment.role, passed: segment.passed, ...(segment.paired ? { lower: segment.paired.lower, upper: segment.paired.upper, meanImprovement: segment.paired.meanImprovement, matched: segment.paired.matched } : {}) })) } : {}) });
        changed += 1;
      }
      console.log(options.dryRun ? "Dry run; nothing appended." : `${changed} correction(s) appended; chain ${verifyImprovementLedger(readImprovementLedger(stateDirectory)).valid ? "intact" : "BROKEN"}.`);
      if (!options.dryRun && changed && entries.some((entry) => entry.accepted) ) store.appendEvent("improvements.rescored", { corrections: changed });
    } finally {
      store.close();
    }
  });

const analyze = new Command("analyze").description("Data analysis: localize loss and estimate headroom from per-unit evaluator scores");
analyze.command("loss")
  .argument("<files...>", "unit-score files (CSV/TSV/JSONL/JSON/Parquet) or prediction artifacts; the first is the primary run")
  .option("--direction <direction>", "maximize when higher unit scores are better, minimize for losses")
  .option("--labels <labels>", "comma-separated run labels, in file order")
  .option("--id-column <name>", "unit id column")
  .option("--score-column <name>", "unit score column")
  .option("--segments <columns>", "comma-separated segment columns (default: inferred)")
  .option("--predictions", "treat files as prediction artifacts (actual/predicted rows) and score 0/1 or absolute error")
  .option("--python <path>", "Python interpreter for Parquet/Feather")
  .option("--logp-column <name>", "raw outcome log-prob column (with --fallback-column: calibration headroom)")
  .option("--fallback-column <name>", "fallback predictor's outcome log-prob column, e.g. the crowd marginal")
  .option("--scale-column <name>", "score = logp / scale (e.g. the dataset's reference R)")
  .option("--fold-by <column>", "cross-fitting fold cluster, e.g. respondent id")
  .option("--json", "emit the full report as JSON")
  .action((files: string[], options: { direction?: string; labels?: string; idColumn?: string; scoreColumn?: string; segments?: string; predictions?: boolean; python?: string; logpColumn?: string; fallbackColumn?: string; scaleColumn?: string; foldBy?: string; json?: boolean }) => {
    const labels = options.labels?.split(",").map((label) => label.trim()) ?? [];
    const direction = options.predictions ? "minimize" : options.direction === "minimize" || options.direction === "maximize" ? options.direction : undefined;
    if (!direction) throw new Error("--direction maximize|minimize is required for unit-score files.");
    const runs = files.map((file, index) => ({
      id: labels[index] || basename(file),
      table: options.predictions
        ? unitScoresFromPredictionRows(parsePredictionRows(file.endsWith(".jsonl") ? readFileSync(file, "utf8") : JSON.parse(readFileSync(file, "utf8")) as unknown))
        : loadUnitScores(file, { idColumn: options.idColumn, scoreColumn: options.scoreColumn, segmentColumns: options.segments?.split(",").map((column) => column.trim()).filter(Boolean), python: options.python, logpColumn: options.logpColumn, fallbackColumn: options.fallbackColumn, scaleColumn: options.scaleColumn }),
    }));
    const report = analyzeUnitLoss(runs, { direction, foldBy: options.foldBy });
    console.log(options.json ? JSON.stringify(report, null, 2) : renderLossAnalysis(report));
  });
analyze.command("campaign")
  .description("Loss analysis over the champion, baseline and recent runs that wrote evaluator.unitScores")
  .option("--json", "emit the full report as JSON")
  .action((options: { json?: boolean }) => {
    const adapter = activeCompetition();
    if (!adapter.config.evaluator.unitScores) throw new Error("Set evaluator.unitScores in competition.json so the evaluator's per-unit scores are recorded with each run.");
    const store = new ResearchStore(statePath);
    try {
      const champion = championExperimentIds(store, activeCampaignStart(store)).at(-1);
      const analysis = campaignLossAnalysis(store, adapter.config, champion);
      if (!analysis) { console.log("No recorded run has unit scores yet; run the baseline or an experiment first."); return; }
      if ("error" in analysis) throw new Error(analysis.error);
      console.log(options.json ? JSON.stringify(analysis.report, null, 2) : renderLossAnalysis(analysis.report));
    } finally {
      store.close();
    }
  });
analyze.command("paired")
  .argument("<reference>", "reference unit-score file")
  .argument("<candidate>", "candidate unit-score file")
  .option("--direction <direction>", "maximize or minimize", "maximize")
  .option("--cluster-by <column>", "resample whole clusters of units")
  .option("--confidence <level>", "two-sided confidence level", "0.95")
  .option("--min-lower-bound <value>", "acceptance bar for the CI lower bound", "0")
  .option("--id-column <name>", "unit id column")
  .option("--score-column <name>", "unit score column")
  .description("Paired bootstrap CI between two runs' unit scores, with the ratchet's verdict")
  .action((reference: string, candidate: string, options: { direction: string; clusterBy?: string; confidence: string; minLowerBound: string; idColumn?: string; scoreColumn?: string }) => {
    const direction = options.direction === "minimize" ? "minimize" : "maximize";
    const load = (file: string) => loadUnitScores(file, { idColumn: options.idColumn, scoreColumn: options.scoreColumn });
    const policy = resolveRatchetPolicy({ mode: "paired", confidence: Number(options.confidence), minLowerBound: Number(options.minLowerBound), clusterBy: options.clusterBy });
    const paired = pairedBootstrap(load(reference).units, load(candidate).units, { direction, confidence: policy.confidence, clusterBy: policy.clusterBy, iterations: policy.iterations });
    console.log(JSON.stringify({ paired, decision: decideRatchet({ scalarImproved: paired.meanImprovement > 0, scalarDelta: paired.meanImprovement, paired, policy }) }, null, 2));
  });
program.addCommand(analyze);

const scout = new Command("scout").description("Broad exploration: technique classes, the tried-classes ledger, and classification");
scout.command("ledger")
  .option("--json", "emit JSON")
  .description("Show which technique classes this campaign has tried, their best result, and which are cooling down")
  .action((options: { json?: boolean }) => {
    const adapter = activeCompetition();
    const store = new ResearchStore(statePath);
    try {
      const policy = resolveScoutPolicy(adapter.config.scout, undefined);
      const ledger = campaignScoutLedger(store, adapter.config.metric);
      const brief = scoutBrief(ledger, policy);
      if (options.json) { console.log(JSON.stringify({ policy, ledger, brief }, null, 2)); return; }
      const summaries = summarizeScoutLedger(ledger, policy);
      console.log(["| class | screens | fulls | best improvement | accepted | status |", "|---|---|---|---|---|---|", ...summaries.map((summary) => `| ${summary.label} | ${summary.screens} | ${summary.fulls} | ${summary.bestImprovement ?? "-"} | ${summary.accepted} | ${summary.coolingDown ? `cooldown (${summary.othersSinceLast}/${policy.cooldown})` : "open"} |`), "", `Untried: ${(brief.untriedClasses as Array<{ label: string }>).map((entry) => entry.label).join("; ")}`].join("\n"));
    } finally {
      store.close();
    }
  });
scout.command("classes").description("List the technique classes scout rounds draw from").action(() => {
  for (const entry of TECHNIQUE_CLASSES) console.log(`${entry.id}${entry.knob ? " (knob)" : ""}: ${entry.label} - e.g. ${entry.examples.join("; ")}`);
});
scout.command("classify").argument("<text...>", "a method family or hypothesis title").description("Show which technique class a family name maps to").action((text: string[]) => {
  const id = classifyTechnique({ family: text.join(" ") });
  console.log(`${id}: ${techniqueLabel(id)}`);
});
scout.command("run")
  .argument("<variants>", "JSON file: [{title, family, mechanism?, env: {NAME: value}}] - one complete variant per entry")
  .option("--width <n>", "candidates per round (2-5); defaults to scout.width")
  .option("--promote-top <n>", "screens promoted to full evaluation")
  .option("--screen-only", "stop after screening; promotion is recorded but not run")
  .option("--parallel <n>", "screens launched at once (the evaluator may still serialize, e.g. on a GPU lock)", "4")
  .option("--timeout-minutes <minutes>", "per-experiment budget", "240")
  .description("Run one deterministic scout round without an LLM director: diversity-filter the variants, screen them, promote the best")
  .action(async (file: string, options: { width?: string; promoteTop?: string; screenOnly?: boolean; parallel: string; timeoutMinutes: string }) => {
    const adapter = activeCompetition();
    const variants = JSON.parse(readFileSync(file, "utf8")) as Array<{ title?: unknown; family?: unknown; mechanism?: unknown; env?: unknown; dependsOn?: unknown }>;
    if (!Array.isArray(variants) || !variants.length) throw new Error("Variants file must be a non-empty JSON array.");
    const policy = resolveScoutPolicy({ ...adapter.config.scout, enabled: true, ...(options.promoteTop ? { promoteTop: Number(options.promoteTop) } : {}) }, options.width ? Number(options.width) : undefined);
    const store = new ResearchStore(statePath);
    const stamp = Date.now();
    const candidates = variants.map((variant, index) => {
      if (typeof variant.title !== "string" || !variant.title.trim()) throw new Error(`Variant ${index} needs a title.`);
      const env = variant.env && typeof variant.env === "object" ? Object.entries(variant.env as Record<string, unknown>).map(([name, value]) => ({ name, value: String(value) })) : [];
      const id = `hyp_scout_${stamp}_${index}_${variant.title.replace(/[^a-zA-Z0-9]+/g, "-").slice(0, 32)}`;
      const family = typeof variant.family === "string" ? variant.family : variant.title;
      const mechanism = typeof variant.mechanism === "string" ? variant.mechanism : `scout variant ${env.map((entry) => `${entry.name}=${entry.value}`).join(" ")}`;
      store.saveHypothesis({ id, payload: { id, title: variant.title, formulationFamily: family, mechanism, outcomeType: "metric", implementationMode: "modify", proposedChange: env.map((entry) => `${entry.name}=${entry.value}`).join(" ") || "none", falsificationTest: "screen does not beat the champion on paired units", expectedMetricDelta: { low: 0, median: 0, high: 0 }, experimentEnvironment: env, ...(Array.isArray(variant.dependsOn) ? { dependsOn: variant.dependsOn } : {}) } });
      return { id, title: variant.title, family, mechanism, payload: { experimentEnvironment: env, dependsOn: Array.isArray(variant.dependsOn) ? variant.dependsOn : undefined } };
    });
    // Readiness gate: a variant whose dependency (e.g. a submission another agent is still building) is not ready waits.
    const waiting = candidates.flatMap((candidate) => { const reason = unreadyReason(adapter.config, candidate.payload); return reason ? [{ id: candidate.id, reason }] : []; });
    for (const entry of waiting) { console.log(`wait ${entry.id}: ${entry.reason}`); store.appendEvent("research.portfolio.candidate_deferred", { hypothesisId: entry.id, reason: entry.reason }); }
    const readyCandidates = candidates.filter((candidate) => !waiting.some((entry) => entry.id === candidate.id));
    if (!readyCandidates.length) { store.close(); process.exitCode = 75; console.log("No variant is ready; nothing launched."); return; }
    const round = planScoutRound(readyCandidates, campaignScoutLedger(store, adapter.config.metric), policy);
    store.appendEvent("research.scout.planned", { source: "scout run", policy, selected: round.selected, rejected: round.rejected });
    for (const rejected of round.rejected) console.log(`skip ${rejected.id}: ${rejected.reason}`);
    store.close();
    const script = process.argv[1];
    const cli = (args: string[]) => runProcess([process.execPath, script, ...args], root, 7 * 24 * 60 * 60_000, (stream, chunk) => (stream === "stderr" ? process.stderr : process.stdout).write(chunk));
    const experiments: Array<{ hypothesisId: string; experimentId: string; techniqueClass: string }> = [];
    for (const selected of round.selected) {
      const proposed = await cli(["experiment", "propose", selected.id, "--timeout-minutes", options.timeoutMinutes]);
      if (proposed.exitCode !== 0) { console.log(`propose failed for ${selected.id}`); continue; }
      const lookup = new ResearchStore(statePath);
      const experimentId = lookup.experiments().find((entry) => (entry.payload as { hypothesisId?: unknown }).hypothesisId === selected.id)?.id;
      lookup.close();
      if (experimentId) experiments.push({ hypothesisId: selected.id, experimentId, techniqueClass: selected.techniqueClass });
    }
    const hasReduced = Boolean(adapter.config.execution?.reducedValidationCommand);
    const queue = [...experiments];
    const runs = new Map<string, number>();
    await Promise.all(Array.from({ length: Math.max(1, Math.min(Number(options.parallel) || 1, queue.length)) }, async (_, worker) => {
      // Stagger worker start so their store migrations do not contend for the SQLite write lock.
      await new Promise((resolve) => setTimeout(resolve, worker * 5_000));
      for (let next = queue.shift(); next; next = queue.shift()) {
        const nextId = next.experimentId;
        runs.set(nextId, (await withInfraRetry(nextId, () => cli(["experiment", "run", nextId, ...(hasReduced ? ["--reduced-only"] : [])]))).exitCode);
      }
    }));
    const resultStore = new ResearchStore(statePath);
    try {
      const describe = (experimentId: string) => {
        const entry = experiments.find((item) => item.experimentId === experimentId)!;
        const candidate = candidates.find((item) => item.id === entry.hypothesisId)!;
        return { techniqueClass: entry.techniqueClass, family: candidate.family, title: candidate.title };
      };
      if (!hasReduced) {
        const champions = new Set(championExperimentIds(resultStore, activeCampaignStart(resultStore)));
        for (const { experimentId } of experiments) resultStore.appendEvent("research.scout.recorded", { experimentId, stage: "full", improvement: null, valid: runs.get(experimentId) === 0, accepted: champions.has(experimentId), ...describe(experimentId) });
        console.log("No execution.reducedValidationCommand: variants were run at full evaluation and judged by the ratchet (see evidra improvements).");
        return;
      }
      const promotion = judgeScoutScreens(resultStore, adapter.config, policy, experiments.map((entry) => entry.experimentId), describe);
      if (options.screenOnly) { if (promotion.promoted.length) console.log(`Promoted but not run (--screen-only): ${promotion.promoted.join(", ")}. Run: evidra experiment run <id> --skip-reduced`); return; }
      resultStore.close();
      for (const experimentId of promotion.promoted) await cli(["experiment", "run", experimentId, "--skip-reduced"]);
      const finalStore = new ResearchStore(statePath);
      const champions = new Set(championExperimentIds(finalStore, activeCampaignStart(finalStore)));
      for (const experimentId of promotion.promoted) finalStore.appendEvent("research.scout.recorded", { experimentId, stage: "full", improvement: null, valid: true, accepted: champions.has(experimentId), ...describe(experimentId) });
      finalStore.close();
    } finally {
      try { resultStore.close(); } catch { /* already closed */ }
    }
  });
scout.command("judge")
  .argument("[experiments...]", "screened experiment ids; default: every screened experiment without a scout verdict")
  .option("--promote-top <n>", "screens promoted")
  .description("(Re)judge completed screens: paired promotion and ledgers; recovers a scout round interrupted after screening")
  .action((ids: string[], options: { promoteTop?: string }) => {
    const adapter = activeCompetition();
    const policy = resolveScoutPolicy({ ...adapter.config.scout, enabled: true, ...(options.promoteTop ? { promoteTop: Number(options.promoteTop) } : {}) }, undefined);
    const store = new ResearchStore(statePath);
    try {
      const judged = new Set(store.eventsByType("research.scout.recorded").filter((event) => (event.payload as { stage?: unknown; valid?: unknown }).stage === "screen" && (event.payload as { valid?: unknown }).valid === true).map((event) => (event.payload as { experimentId: string }).experimentId));
      const targets = ids.length ? ids : store.experiments().filter((entry) => (entry.payload as { status?: unknown }).status === "screened" && !judged.has(entry.id)).map((entry) => entry.id);
      if (!targets.length) { console.log("No unjudged screens."); return; }
      const hypotheses = new Map(store.hypotheses().map((entry) => [entry.id, entry.payload as { title?: unknown; formulationFamily?: unknown; mechanism?: unknown }]));
      const describe = (experimentId: string) => {
        const hypothesisId = (store.experiments().find((entry) => entry.id === experimentId)?.payload as { hypothesisId?: unknown } | undefined)?.hypothesisId;
        const hypothesis = typeof hypothesisId === "string" ? hypotheses.get(hypothesisId) : undefined;
        const title = typeof hypothesis?.title === "string" ? hypothesis.title : experimentId;
        const family = typeof hypothesis?.formulationFamily === "string" ? hypothesis.formulationFamily : "unspecified";
        return { techniqueClass: classifyTechnique({ family, title, mechanism: typeof hypothesis?.mechanism === "string" ? hypothesis.mechanism : undefined }), family, title };
      };
      const promotion = judgeScoutScreens(store, adapter.config, policy, targets, describe);
      if (promotion.promoted.length) console.log(`Promote: ${promotion.promoted.join(", ")} (run: evidra experiment run <id> --skip-reduced)`);
    } finally {
      store.close();
    }
  });
program.addCommand(scout);

const history = new Command("history").description("Prior results: the project's earlier experiments as negative/positive evidence (kept apart from this campaign's runs)");
history.command("import")
  .argument("[files...]", "markdown notes or globs; default: the manifest's priorResults sources")
  .option("--llm", "also ask the Claude provider to extract records (falls back to the deterministic parser on failure)")
  .option("--model <model>", "model for --llm")
  .option("--dry-run", "parse and print, store nothing")
  .option("--json", "emit JSON")
  .description("Extract prior-attempt records (idea, technique class, outcome, metrics, transfer, source file:lines) and store them as prior evidence")
  .action(async (files: string[], options: { llm?: boolean; model?: string; dryRun?: boolean; json?: boolean }) => {
    let direction: "maximize" | "minimize" = "maximize";
    let configured: Array<string | { path: string; parser?: "auto" | "table" | "bullets" | "llm" }> = [];
    try { const adapter = activeCompetition(); direction = adapter.config.metric.direction; configured = adapter.config.priorResults ?? []; } catch { /* no manifest: defaults */ }
    const sources = resolvePriorSources(files.length ? files : configured, process.cwd() === root || files.length === 0 ? root : process.cwd());
    if (!sources.length) throw new Error("No prior-result files found: pass files or set priorResults in competition.json.");
    const store = options.dryRun ? undefined : new ResearchStore(statePath);
    const report: Array<{ file: string; parser: string; records: number }> = [];
    try {
      for (const source of sources) {
        const content = readFileSync(source.path, "utf8");
        let records = parsePriorMarkdown(content, { file: source.label, direction, hint: source.parser });
        let parser: "heuristic" | "llm" = "heuristic";
        if (options.llm || source.parser === "llm") {
          try {
            const result = await runClaudeHeadless(priorExtractionPrompt(content, source.label), { provider: "claude", model: effectiveClaudeModel(options.model), cwd: root, sandbox: "read-only", timeoutMs: 10 * 60_000 });
            const extracted = parseLlmPriorRecords(typeof result.output === "string" ? result.output : JSON.stringify(result.output), source.label);
            if (extracted.length) { records = extracted; parser = "llm"; }
            else console.error(`prior import: LLM returned no records for ${source.label}; using the deterministic parser.`);
          } catch (error) {
            console.error(`prior import: LLM extraction failed for ${source.label} (${error instanceof Error ? error.message : String(error)}); using the deterministic parser.`);
          }
        }
        report.push({ file: source.label, parser, records: records.length });
        if (store) {
          const importId = randomUUID();
          const batch: PriorImportBatch = { importId, file: source.label, sha256: fileSha256(source.path), parser, count: records.length, importedAt: new Date().toISOString() };
          store.appendEvent("research.prior.import", batch);
          for (const record of records) store.appendEvent("research.prior.recorded", { ...record, importId });
        }
        if (options.json || options.dryRun) for (const record of records) if (options.dryRun) console.log(options.json ? JSON.stringify(record) : `${record.outcome.padEnd(8)} ${record.techniqueClass} :: ${record.idea}  [${record.source.file}:${record.source.startLine}]`);
      }
    } finally {
      store?.close();
    }
    console.log(options.json ? JSON.stringify({ imported: report }, null, 2) : report.map((entry) => `${entry.file}: ${entry.records} prior records (${entry.parser})`).join("\n"));
  });
history.command("ledger")
  .option("--json", "emit JSON")
  .option("--class <id>", "only this technique class")
  .description("Show imported prior results by technique class, with cooldown/priority verdicts and provenance")
  .action((options: { json?: boolean; class?: string }) => {
    const store = new ResearchStore(statePath);
    try {
      const records = priorResultRecords(store).filter((record) => !options.class || record.techniqueClass === options.class);
      const summaries = summarizePrior(records, DEFAULT_PRIOR_POLICY);
      if (options.json) { console.log(JSON.stringify({ policy: DEFAULT_PRIOR_POLICY, classes: summaries, records }, null, 2)); return; }
      if (!records.length) { console.log("No prior results imported. Run: evidra history import <file...>"); return; }
      console.log(["| class | positive | negative | neutral | transferred | verdict |", "|---|---|---|---|---|---|", ...summaries.map((summary) => `| ${summary.label} | ${summary.positive} | ${summary.negative} | ${summary.neutral} | ${summary.transferred} | ${summary.cooldown ? "starts on cooldown" : summary.prioritised ? "prioritised" : "-"} |`), "", ...records.map((record) => `- [${record.outcome}] ${record.techniqueClass}: ${record.idea}${record.delta !== undefined ? ` (delta ${record.delta})` : ""}${record.transferred === false ? " (did not transfer)" : record.transferred ? " (transferred)" : ""} - ${record.source.file}:${record.source.startLine}${record.source.endLine > record.source.startLine ? `-${record.source.endLine}` : ""}`)].join("\n"));
    } finally {
      store.close();
    }
  });
program.addCommand(history);

const theory = new Command("theory").description("Theory cards: check a card's math, rank cards, show the theory ledger");
theory.command("check")
  .argument("<files...>", "theory card JSON files")
  .description("Validate cards (math, citations, arithmetic against the loss analysis, selection-noise risk) and rank the valid ones")
  .option("--json", "print JSON")
  .option("--compliance <file>", "compliance rules JSON ({allowedData, rules, rulings}); defaults to the competition's compliance block")
  .option("--analysis <file>", "loss-analysis numbers JSON ({noiseFloor, headroom, share}, or a lossAnalysis brief) to check the arithmetic against")
  .action((files: string[], options: { json?: boolean; analysis?: string; compliance?: string }) => {
    const ledger = readTheoryLedger(stateDirectory);
    const suppliedAnalysis = options.analysis ? JSON.parse(readFileSync(resolve(options.analysis), "utf8")) as Record<string, unknown> : undefined;
    const analysis: AnalysisNumbers = suppliedAnalysis ? ("gapTable" in suppliedAnalysis ? analysisNumbersFromBrief(suppliedAnalysis) : (suppliedAnalysis.analysis ?? suppliedAnalysis) as AnalysisNumbers) : ideationAnalysis.get(stateDirectory) ?? {};
    const compliancePolicy: ComplianceConfig | undefined = options.compliance ? ComplianceConfigSchema.parse(((raw) => raw.compliance ?? raw)(JSON.parse(readFileSync(resolve(options.compliance), "utf8")) as Record<string, unknown>)) : activeCompetition().config.compliance;
    const results = files.map((file) => { const raw = loadCardFile(resolve(file)); return { file, ...validateTheoryCard(raw, analysis, { wildMaxCost: activeCompetition().config.ideation?.wildMaxCost ?? 1 }), compliance: reviewCompliance(raw as Record<string, unknown>, compliancePolicy) }; });
    const valid = results.filter((entry) => entry.card && !entry.issues.length && entry.compliance.status === "compliant").map((entry) => entry.card!);
    const ranked = rankTheoryCards(valid, ledger);
    if (results.some((entry) => entry.issues.length || entry.compliance.status !== "compliant")) process.exitCode = 1;
    if (options.json) { console.log(JSON.stringify({ results: results.map((entry) => ({ file: entry.file, issues: entry.issues, risk: entry.risk, compliance: entry.compliance })), ranked: ranked.map((entry) => ({ title: entry.card.title, score: entry.score, reason: entry.reason })) }, null, 2)); return; }
    for (const entry of results) console.log(`${entry.file}: ${entry.issues.length ? `sent back\n  ${entry.issues.map((issue) => `${issue.field}: ${issue.message}`).join("\n  ")}` : `ok (${cardStatus(entry.card!, ledger)})`}; compliance ${entry.compliance.status}${entry.compliance.status === "compliant" ? "" : `\n  ${entry.compliance.reasons.join("\n  ")}`}`);
    for (const entry of ranked) console.log(`  ${entry.score.toExponential(2)}  ${entry.card.title}  ${entry.reason}`);
  });
theory.command("ledger")
  .description("Show recorded theory verdicts (confirmed/falsified), mechanism mismatches and pending write-ups")
  .action(() => {
    const ledger = readTheoryLedger(stateDirectory);
    if (!ledger.length) { console.log("No theory verdicts yet."); return; }
    for (const entry of ledger) console.log(`${entry.verdict.padEnd(12)} ${entry.origin.padEnd(11)} ${entry.techniqueClass.padEnd(22)} predicted ${entry.predictedGain.toExponential(2)} observed ${entry.observedGain === null ? "n/a" : entry.observedGain.toExponential(2)}  ${entry.title}${entry.theoryPending ? "  [promoted; theory write-up pending]" : ""}${entry.mechanismMismatch ? `\n    mechanism: ${entry.mechanismMismatch}` : ""}`);
  });
program.addCommand(theory);

program.command("hypothesis")
  .description("Record a hand-written hypothesis (no LLM) so it can be proposed and run as an experiment")
  .requiredOption("--title <title>", "short name")
  .option("--family <family>", "method family (classified into a technique class)")
  .option("--mechanism <text>", "why it should work")
  .option("--env <assignments...>", "experiment environment overrides NAME=value")
  .option("--paired-reference <path>", "unit-score file the screen and ratchet should pair against (e.g. the parent's), instead of the champion")
  .option("--depends-on <paths...>", "artifacts this candidate needs; each must carry the readiness marker (path or path:markerFile)")
  .option("--mode <mode>", "modify or verify", "modify")
  .option("--needs-training", "the idea is a trained model: run execution.trainCommand (detached, resumable) before evaluating it")
  .option("--theory-card <file>", "theory card JSON (see evidra theory check); rejected cards are not recorded")
  .action((options: { title: string; family?: string; mechanism?: string; env?: string[]; dependsOn?: string[]; pairedReference?: string; mode: string; needsTraining?: boolean; theoryCard?: string }) => {
    let theoryCard: unknown;
    if (options.theoryCard) {
      theoryCard = loadCardFile(resolve(options.theoryCard));
      const checked = validateTheoryCard(theoryCard, ideationAnalysis.get(stateDirectory) ?? {}, { wildMaxCost: activeCompetition().config.ideation?.wildMaxCost ?? 1 });
      if (checked.issues.length) { for (const issue of checked.issues) console.error(`${issue.field}: ${issue.message}`); throw new Error("theory card rejected; fix it before any compute is spent"); }
      const review = reviewCompliance(theoryCard as Record<string, unknown>, activeCompetition().config.compliance);
      if (review.status === "rejected") { for (const reason of review.reasons) console.error(reason); throw new Error("theory card rejected by the compliance review"); }
      if (review.status === "needs_human_ruling") { escalateCompliance(stateDirectory, review, { title: options.title }); console.log(`Compliance: needs a human ruling (escalated to ESCALATIONS.md); it will not be screened until compliance.rulings allows it.\n  ${review.reasons.join("\n  ")}`); }
    }
    const dependsOn = (options.dependsOn ?? []).map((entry) => { const [path, file] = entry.split(":"); return { path, ...(file ? { readyWhen: { file } } : {}) }; });
    const env = (options.env ?? []).map((assignment) => { const index = assignment.indexOf("="); if (index < 1) throw new Error(`--env expects NAME=value, got ${assignment}`); return { name: assignment.slice(0, index), value: assignment.slice(index + 1) }; });
    const id = `hyp_${Date.now()}_${options.title.replace(/[^a-zA-Z0-9]+/g, "-").slice(0, 32)}`;
    const store = new ResearchStore(statePath);
    store.saveHypothesis({ id, payload: { id, title: options.title, formulationFamily: options.family ?? options.title, mechanism: options.mechanism ?? "", outcomeType: "metric", implementationMode: options.mode === "verify" ? "verify" : "modify", proposedChange: env.map((entry) => `${entry.name}=${entry.value}`).join(" ") || options.title, falsificationTest: "paired ratchet does not keep it", expectedMetricDelta: { low: 0, median: 0, high: 0 }, experimentEnvironment: env, ...(options.needsTraining ? { needsTraining: true } : {}), ...(dependsOn.length ? { dependsOn } : {}), ...(options.pairedReference ? { pairedReference: options.pairedReference } : {}), ...(theoryCard !== undefined ? { theoryCard } : {}) } });
    store.close();
    console.log(`${id}  [${classifyTechnique({ family: options.family ?? options.title, title: options.title })}]\nNext: evidra experiment propose ${id} && evidra experiment run <experiment id>`);
  });

const memory = new Command("memory").description("Search durable research claims, hypotheses, and sources");
memory.command("search").argument("<query>").action((query: string) => {
  const store = new ResearchStore(statePath);
  const matches = store.searchMemory(query, 20);
  console.log(matches.length ? matches.map((match) => `${match.kind} ${match.id} · ${JSON.stringify(match.payload)}`).join("\n") : "No matching research memory.");
  store.close();
});
program.addCommand(memory);

const experience = new Command("experience").description("Inspect and export reusable research trajectories");
function storedExperiences(store: ResearchStore) {
  const byId = new Map(store.trajectoryHistory().map((entry) => [entry.id, buildExperienceRecord({ trajectoryId: entry.id, payload: entry.payload, quality: entry.quality as ReturnType<typeof evaluateTrajectory> })]));
  for (const event of store.eventsByType("research.experience.recorded").reverse()) {
    if (event.type !== "research.experience.recorded") continue;
    const experience = (event.payload as { experience?: unknown }).experience;
    if (experience && typeof experience === "object" && typeof (experience as { trajectoryId?: unknown }).trajectoryId === "string") byId.set((experience as { trajectoryId: string }).trajectoryId, experience as ReturnType<typeof buildExperienceRecord>);
  }
  return [...byId.values()];
}
experience.command("status").action(() => {
  const store = new ResearchStore(statePath);
  const records = storedExperiences(store);
  store.close();
  console.log(JSON.stringify({ profile: capabilityProfile(records), curriculum: selectCurriculum(records) }, null, 2));
});
experience.command("export")
  .option("-o, --output <path>", "JSONL output path", ".sota/experience.jsonl")
  .option("--include-replay", "include recoverable failure trajectories for replay")
  .action((options: { output: string; includeReplay?: boolean }) => {
    const output = resolve(root, options.output);
    const outputRelative = relative(root, output);
    if (outputRelative.startsWith("..") || outputRelative.startsWith("/") || outputRelative.includes("..")) throw new Error("Experience export path must stay inside the project root.");
    const store = new ResearchStore(statePath);
    const records = storedExperiences(store);
    store.close();
    mkdirSync(dirname(output), { recursive: true });
    const content = experienceJsonl(records, options.includeReplay === true);
    writeFileSync(output, content);
    const exported = content ? content.trimEnd().split("\n").length : 0;
    console.log(`Exported ${exported} experience record(s) to ${output}`);
  });
program.addCommand(experience);

const submission = new Command("submission").description("Prepare, approve, and validate safe submission bundles");
submission.command("status").action(() => {
  const store = new ResearchStore(statePath);
  const submissions = store.submissions();
  console.log(submissions.length ? submissions.map((entry) => `${entry.status} ${entry.id} · experiment ${entry.experimentId} · ${entry.path}`).join("\n") : "No submission bundles prepared.");
  store.close();
});
submission.command("validate").argument("<bundle>").action((bundle: string) => {
  const path = bundle.startsWith("/") ? bundle : join(root, ".sota", "submissions", bundle);
  const report = validateSubmissionBundle(path);
  console.log(report.checks.map((check) => `${check.passed ? "✓" : "✗"} ${check.name} · ${check.detail}`).join("\n"));
  if (!report.valid) process.exitCode = 1;
});
submission.command("prepare").argument("<experiment>").action((experimentId: string) => {
  const store = new ResearchStore(statePath);
  const experiment = store.experiments().find((entry) => entry.id === experimentId);
  const experimentPayload = experiment?.payload as { runId?: unknown; worktreePath?: unknown } | undefined;
  const run = typeof experimentPayload?.runId === "string"
    ? store.runs().find((entry) => entry.id === experimentPayload.runId)
    : store.runs().filter((entry) => entry.experimentId === experimentId).at(-1);
  store.close();
  if (!experiment || !run) throw new Error(`Experiment ${experimentId} must have a recorded run before preparation.`);
  const adapter = activeCompetition();
  const bundle = prepareSubmission(root, experimentId, ExperimentManifestSchema.parse(experiment.payload), RunResultSchema.parse(run.payload), adapter.config, typeof experimentPayload?.worktreePath === "string" ? experimentPayload.worktreePath : undefined);
  const recordStore = new ResearchStore(statePath);
  recordStore.saveSubmission({ id: bundle.id, experimentId, path: bundle.path, status: "prepared", payload: { competition: adapter.id, runId: run.id } });
  recordStore.close();
  console.log(`Prepared ${bundle.id}\n${bundle.path}\nExternal submission remains approval-gated.`);
});
submission.command("approve").argument("<bundle>").action((bundle: string) => {
  const store = new ResearchStore(statePath);
  const entry = store.submissions().find((candidate) => candidate.id === bundle);
  if (!entry) { store.close(); throw new Error(`Submission bundle ${bundle} is not registered.`); }
  const report = validateSubmissionBundle(entry.path);
  if (!report.valid) { store.close(); throw new Error(`Submission bundle is not valid; run evidra submission validate ${bundle}`); }
  store.updateSubmissionStatus(bundle, "approved", { approvedAt: new Date().toISOString(), externalSubmission: "not configured" });
  store.close();
  console.log(`Approved ${bundle}. Submit explicitly with: evidra submission submit ${bundle}`);
});
submission.command("submit").argument("<bundle>").option("--message <message>", "submission message", "Evidra research submission").option("--information-value <value>", "expected information value of this submission").option("--local-confidence <value>", "confidence in the local validation").option("--final", "identify this as a final ensemble submission").action(async (bundle: string, options: { message: string; informationValue?: string; localConfidence?: string; final?: boolean }) => {
  const store = new ResearchStore(statePath);
  const entry = store.submissions().find((candidate) => candidate.id === bundle);
  if (!entry) { store.close(); throw new Error(`Submission bundle ${bundle} is not registered.`); }
  if (entry.status !== "approved") { store.close(); throw new Error(`Submission ${bundle} is '${entry.status}'. Run submission approve first.`); }
  const gates = store.experimentGates(entry.experimentId);
  const experimentAudit = store.latestSubtaskAudit(`experiment_audit:${entry.experimentId}`);
  const entryPayload = entry.payload as { runId?: unknown };
  const runForAudit = typeof entryPayload.runId === "string" ? store.runs().find((candidate) => candidate.id === entryPayload.runId) : undefined;
  if (!experimentAudit || experimentAudit.complete !== true || (experimentAudit.payload as { runId?: unknown }).runId !== runForAudit?.id) {
    store.close();
    throw new Error(`Submission ${bundle} is blocked: run /experiment audit ${entry.experimentId} and obtain a complete audit for the current run.`);
  }
  if (!gates.leakageAuditPassed) { store.close(); throw new Error(`Submission ${bundle} is blocked: leakage audit approval is required. Run evidra experiment gate ${entry.experimentId} leakage approve.`); }
  const adapter = activeCompetition();
  const experimentRecord = store.experiments().find((candidate) => candidate.id === entry.experimentId);
  const experimentPayload = experimentRecord?.payload as { worktreePath?: unknown } | undefined;
  const submissionConfig = submissionConfigForWorktree(
    root,
    typeof experimentPayload?.worktreePath === "string" ? experimentPayload.worktreePath : undefined,
    adapter.config,
    worktreeBasePath(root),
  );
  const policy = adapter.config.submissionPolicy;
  const priorSubmittedAt = store.submissions().filter((candidate) => candidate.status === "submitted" || candidate.status === "scored").map((candidate) => {
    const payload = candidate.payload as { receipt?: { submittedAt?: unknown } };
    return typeof payload.receipt?.submittedAt === "string" ? payload.receipt.submittedAt : candidate.updatedAt;
  });
  const payload = entry.payload as { informationValue?: unknown; localConfidence?: unknown; isFinalEnsemble?: unknown };
  const informationValue = options.informationValue === undefined ? (typeof payload.informationValue === "number" ? payload.informationValue : undefined) : Number(options.informationValue);
  const localConfidence = options.localConfidence === undefined ? (typeof payload.localConfidence === "number" ? payload.localConfidence : undefined) : Number(options.localConfidence);
  const policyDecision = evaluateSubmissionPolicy(policy, { submittedAt: priorSubmittedAt, informationValue, localConfidence, leakageFlagged: !gates.leakageAuditPassed, isFinalEnsemble: options.final || payload.isFinalEnsemble === true });
  if (!policyDecision.allowed) { store.close(); throw new Error(`Submission policy blocked ${bundle}: ${policyDecision.reasons.join("; ")}`); }
  const actionId = `submission:${bundle}`;
  const actionFingerprint = JSON.stringify({ bundle, path: entry.path, platform: adapter.config.submission?.platform ?? "manual", message: options.message });
  const priorIntent = store.externalAction(actionId);
  const intent = store.beginExternalAction({ id: actionId, kind: "competition_submission", fingerprint: actionFingerprint, payload: { bundle, platform: adapter.config.submission?.platform ?? "manual" } });
  if (intent.status === "completed") {
    store.close();
    console.log(`Submission ${bundle} was already completed; refusing to replay the external action.`);
    return;
  }
  if (intent.status === "in_flight" && priorIntent && externalActionNeedsReconciliation(priorIntent.status)) {
    store.close();
    throw new Error(`Submission ${bundle} has an unresolved external action from a prior process. Reconcile it before retrying.`);
  }
  if (intent.status === "unknown") {
    store.close();
    throw new Error(`Submission ${bundle} has an ambiguous external outcome. Run 'evidra submission reconcile ${bundle} --status submitted|not-submitted'.`);
  }
  try {
    const attempt = await submitApprovedBundle(root, entry.path, submissionConfig, options.message);
    const score = parseSubmissionScore(attempt.receipt.stdout, adapter.config.metric.name);
    const recordedAt = new Date().toISOString();
    store.updateSubmissionStatus(bundle, score === undefined ? "submitted" : "scored", {
      ...(typeof entry.payload === "object" && entry.payload ? entry.payload : {}),
      receipt: attempt.receipt,
      ...(score === undefined ? {} : { publicScore: score, platform: attempt.receipt.platform, recordedAt }),
    });
    store.completeExternalAction(actionId, { receipt: attempt.receipt });
    store.appendEvent("submission.external.submitted", { id: bundle, externalId: attempt.receipt.submissionId ?? null, platform: attempt.receipt.platform, predictionFile: attempt.receipt.predictionFile, submittedArtifacts: attempt.receipt.submittedArtifacts ?? [], submittedAt: attempt.receipt.submittedAt });
    if (score !== undefined) {
      store.saveClaim({ id: `claim_external_score_${bundle}_${Date.now()}`, payload: { statement: `External ${attempt.receipt.platform} score for ${bundle}: ${score}`, scope: entry.experimentId, confidence: 1, sourceType: "external_score", sourceId: bundle, status: "active", score, platform: attempt.receipt.platform, recordedAt } });
      store.appendEvent("submission.score.observed", { id: bundle, externalId: attempt.receipt.submissionId ?? null, score, platform: attempt.receipt.platform, observedAt: recordedAt, observationSource: "adapter_response" });
      const currentAudit = store.latestSubtaskAudit(`experiment_audit:${entry.experimentId}`);
      if (currentAudit) {
        store.recordSubtaskAudit({ ...refreshAuditWithExternalScore(currentAudit.payload as import("./core/subtask-state.js").SubtaskAudit, `submission:${bundle}`), refreshTrigger: "external_score", externalScore: score, externalPlatform: attempt.receipt.platform, externalObservedAt: recordedAt });
        store.appendEvent("experiment.audit.refreshed", { experimentId: entry.experimentId, runId: (currentAudit.payload as { runId?: unknown }).runId ?? null, trigger: "external_score", score, platform: attempt.receipt.platform });
      }
    }
    console.log(`Submitted ${bundle} via ${attempt.receipt.platform}\n${attempt.receipt.stdout.trim()}`);
  } catch (error) {
    store.markExternalActionUnknown(actionId, { error: error instanceof Error ? error.message : String(error) });
    throw error;
  } finally { store.close(); }
});
submission.command("reconcile").argument("<bundle>").requiredOption("--status <status>", "submitted or not-submitted").description("Reconcile an external submission after a crash or ambiguous provider response").action((bundle: string, options: { status: string }) => {
  if (options.status !== "submitted" && options.status !== "not-submitted") throw new Error("Reconciliation status must be 'submitted' or 'not-submitted'.");
  const store = new ResearchStore(statePath);
  const actionId = `submission:${bundle}`;
  const intent = store.externalAction(actionId);
  if (!intent || (intent.status !== "unknown" && intent.status !== "in_flight")) { store.close(); throw new Error(`Submission ${bundle} has no unresolved external action to reconcile.`); }
  const next = options.status === "submitted" ? "completed" : "retryable";
  if (!store.reconcileExternalAction(actionId, next, { operatorStatus: options.status, reconciledAt: new Date().toISOString() })) { store.close(); throw new Error(`Unable to reconcile external action for ${bundle}.`); }
  if (options.status === "submitted") store.updateSubmissionStatus(bundle, "submitted", { reconciledAt: new Date().toISOString(), reconciliation: "operator-confirmed" });
  store.close();
  console.log(options.status === "submitted" ? `Marked ${bundle} submitted; no replay will occur.` : `Marked ${bundle} safe to retry; the next submit will create a fresh in-flight reservation.`);
});
submission.command("poll").argument("<bundle>").description("Poll a configured external score adapter").action(async (bundle: string) => {
  const store = new ResearchStore(statePath);
  const entry = store.submissions().find((candidate) => candidate.id === bundle);
  if (!entry) { store.close(); throw new Error(`Submission bundle ${bundle} is not registered.`); }
  if (entry.status !== "submitted" && entry.status !== "scored") { store.close(); throw new Error(`Submission ${bundle} is '${entry.status}'. Submit it before polling.`); }
  const adapter = activeCompetition();
  try {
    const providerSubmissionId = externalSubmissionId(entry.payload, bundle);
    const observation = await pollSubmissionScore(root, entry.path, providerSubmissionId, adapter.config);
    const recordedAt = observation.observedAt;
    const validationScores = submissionValidationScores(entry.path);
    store.updateSubmissionStatus(bundle, "scored", { ...(typeof entry.payload === "object" && entry.payload ? entry.payload : {}), publicScore: observation.score, platform: observation.platform, recordedAt, scoreObservation: observation, ...(Object.keys(validationScores).length ? { validationScores } : {}) });
    store.saveClaim({ id: `claim_external_score_${bundle}_${Date.now()}`, payload: { statement: `External ${observation.platform} score for ${bundle}: ${observation.score}`, scope: entry.experimentId, confidence: 1, sourceType: "external_score", sourceId: bundle, status: "active", score: observation.score, platform: observation.platform, recordedAt } });
    store.appendEvent("submission.score.polled", { id: bundle, score: observation.score, platform: observation.platform, recordedAt });
    const currentAudit = store.latestSubtaskAudit(`experiment_audit:${entry.experimentId}`);
    if (currentAudit) {
      store.recordSubtaskAudit({ ...refreshAuditWithExternalScore(currentAudit.payload as import("./core/subtask-state.js").SubtaskAudit, `submission:${bundle}`), refreshTrigger: "external_score", externalScore: observation.score, externalPlatform: observation.platform, externalObservedAt: recordedAt });
      store.appendEvent("experiment.audit.refreshed", { experimentId: entry.experimentId, runId: (currentAudit.payload as { runId?: unknown }).runId ?? null, trigger: "external_score", score: observation.score, platform: observation.platform });
    }
    console.log(`Polled ${observation.platform} score ${observation.score} for ${bundle}.`);
  } finally { store.close(); }
});
submission.command("record").argument("<bundle>").requiredOption("--public-score <score>", "score returned by the competition platform").option("--platform <name>", "platform or evaluation source", "manual").option("--validation <json>", "local split scores as JSON").action((bundle: string, options: { publicScore: string; platform: string; validation?: string }) => {
  const score = Number(options.publicScore);
  if (!Number.isFinite(score)) throw new Error("Public score must be a finite number.");
  const store = new ResearchStore(statePath);
  const entry = store.submissions().find((candidate) => candidate.id === bundle);
  if (!entry) { store.close(); throw new Error(`Submission bundle ${bundle} is not registered.`); }
  const validation = validateSubmissionBundle(entry.path);
  if (!validation.valid) { store.close(); throw new Error(`Submission bundle is not valid; score was not recorded.`); }
  const recordedAt = new Date().toISOString();
  let validationScores: Record<string, number> = submissionValidationScores(entry.path);
  if (options.validation) {
    const parsed = JSON.parse(options.validation) as Record<string, unknown>;
    validationScores = Object.fromEntries(Object.entries(parsed).filter(([, value]) => typeof value === "number" && Number.isFinite(value)) as Array<[string, number]>);
  }
  store.updateSubmissionStatus(bundle, "scored", { ...(typeof entry.payload === "object" && entry.payload ? entry.payload : {}), publicScore: score, validationScores, platform: options.platform, recordedAt });
  store.saveClaim({ id: `claim_external_score_${bundle}_${Date.now()}`, payload: { statement: `External ${options.platform} score for ${bundle}: ${score}`, scope: entry.experimentId, confidence: 1, sourceType: "external_score", sourceId: bundle, status: "active", score, platform: options.platform, recordedAt } });
  store.appendEvent("submission.score.recorded", { id: bundle, score, platform: options.platform, recordedAt });
  const currentAudit = store.latestSubtaskAudit(`experiment_audit:${entry.experimentId}`);
  if (currentAudit) {
    store.recordSubtaskAudit({ ...refreshAuditWithExternalScore(currentAudit.payload as import("./core/subtask-state.js").SubtaskAudit, `submission:${bundle}`), refreshTrigger: "external_score", externalScore: score, externalPlatform: options.platform, externalObservedAt: recordedAt });
    store.appendEvent("experiment.audit.refreshed", { experimentId: entry.experimentId, runId: (currentAudit.payload as { runId?: unknown }).runId ?? null, trigger: "external_score", score, platform: options.platform });
  }
  store.close();
  console.log(`Recorded ${options.platform} score ${score} for ${bundle}.`);
});
submission.command("observe")
  .argument("<external-id>", "submission, run, or evaluation identifier")
  .requiredOption("--score <score>", "score returned by the external evaluator")
  .option("--platform <name>", "platform or evaluation source", "manual")
  .option("--rank <rank>", "optional leaderboard rank")
  .option("--experiment <id>", "optional Evidra experiment to attach the observation to")
  .option("--validation <json>", "optional local validation scores as JSON")
  .option("--artifact <path>", "workspace-relative artifact to hash and attach as provenance")
  .option("--source-url <url>", "public HTTPS page that displays this external score (query strings are not accepted)")
  .description("Record external score feedback even when the artifact was submitted outside Evidra")
  .action(async (externalId: string, options: { score: string; platform: string; rank?: string; experiment?: string; validation?: string; artifact?: string; sourceUrl?: string }) => {
    const score = Number(options.score);
    if (!Number.isFinite(score)) throw new Error("External score must be a finite number.");
    const rank = options.rank === undefined ? undefined : Number(options.rank);
    if (rank !== undefined && (!Number.isInteger(rank) || rank < 1)) throw new Error("Leaderboard rank must be a positive integer.");
    let validationScores: Record<string, number> | undefined;
    if (options.validation) {
      const parsed = JSON.parse(options.validation) as Record<string, unknown>;
      validationScores = Object.fromEntries(Object.entries(parsed).filter(([, value]) => typeof value === "number" && Number.isFinite(value)) as Array<[string, number]>);
    }
    const artifact = options.artifact ? await hashExternalArtifact(root, options.artifact) : undefined;
    let sourceUrl: string | undefined;
    if (options.sourceUrl) {
      let parsed: URL;
      try { parsed = new URL(options.sourceUrl); } catch { throw new Error("Score source URL must be a valid public HTTPS URL."); }
      if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search || parsed.hash) throw new Error("Score source URL must use HTTPS and must not include credentials, query parameters, or a fragment.");
      sourceUrl = parsed.toString().slice(0, 1_000);
    }
    const recordedAt = new Date().toISOString();
    const store = new ResearchStore(statePath);
    const payload = {
      externalId,
      platform: options.platform,
      score,
      ...(rank === undefined ? {} : { rank }),
      ...(options.experiment ? { experimentId: options.experiment } : {}),
      ...(validationScores ? { validationScores } : {}),
      ...(artifact ? { artifact } : {}),
      ...(sourceUrl ? { sourceUrl } : {}),
      observedAt: recordedAt,
    };
    store.supersedeClaimsBySource(externalId, "external_score", options.platform);
    store.saveClaim({
      id: `claim_external_score_${options.platform}_${externalId}_${Date.now()}`,
      payload: {
        statement: `External ${options.platform} score for ${externalId}: ${score}`,
        scope: options.experiment ?? externalId,
        confidence: 1,
        sourceType: "external_score",
        sourceId: externalId,
        status: "active",
        score,
        platform: options.platform,
        recordedAt,
        ...(rank === undefined ? {} : { rank }),
        ...(sourceUrl ? { sourceUrl } : {}),
        ...(validationScores ? { validationScores } : {}),
        ...(artifact ? { artifact } : {}),
      },
    });
    store.appendEvent("submission.score.observed", payload);
    store.close();
    console.log(`Observed ${options.platform} score ${score} for ${externalId}${rank === undefined ? "" : ` · rank #${rank}`}.`);
  });
submission.command("distribution").description("Estimate which local validation split tracks external scores").action(() => {
  const store = new ResearchStore(statePath);
  const observations: ExternalValidationObservation[] = distributionObservationsFromFeedback(store.submissions(), store.claims());
  store.close();
  console.log(JSON.stringify(estimateDistributionBeliefs(observations), null, 2));
});
program.addCommand(submission);

const ensemble = new Command("ensemble").description("Inspect and create durable prediction blend candidates");
function predictionVectors(store: ResearchStore): PredictionVector[] {
  return store.artifacts()
    .filter((entry) => /prediction|oof/i.test(entry.name))
    .filter((entry) => safePredictionPath(root, entry.path))
    .flatMap((entry) => { try { return [loadPredictionVector(entry.id, entry.path)]; } catch { return []; } });
}
ensemble.command("candidates").action(() => {
  const store = new ResearchStore(statePath);
  const vectors = predictionVectors(store);
  const blends = store.ensembleCandidates(20);
  store.close();
  console.log(`${vectors.length ? `Prediction candidates\n${vectors.map((vector) => `- ${vector.id} · ${vector.values.length} values · ${vector.path}`).join("\n")}` : "No valid prediction or OOF artifacts found."}${blends.length ? `\n\nBlend candidates\n${blends.map((blend) => `- ${blend.status} ${blend.id} · ${blend.path} · ${blend.checksum}`).join("\n")}` : ""}`);
});
ensemble.command("diversity").action(() => {
  const store = new ResearchStore(statePath);
  const vectors = predictionVectors(store);
  store.close();
  if (vectors.length < 2) throw new Error("At least two valid prediction artifacts are required for ensemble analysis.");
  console.log(diversityReport(vectors).map((pair) => `${pair.left} ↔ ${pair.right} · correlation ${pair.correlation.toFixed(4)} · disagreement ${pair.disagreement.toFixed(6)}`).join("\n"));
});
ensemble.command("propose").action(() => {
  const store = new ResearchStore(statePath);
  const vectors = predictionVectors(store);
  if (vectors.length < 2) { store.close(); throw new Error("At least two valid prediction artifacts are required to create an ensemble candidate."); }
  const candidate = createBlendCandidate(root, vectors);
  store.saveEnsembleCandidate({ id: candidate.id, path: candidate.path, checksum: candidate.checksum, status: candidate.status, payload: candidate });
  store.appendEvent("ensemble.candidate.created", { id: candidate.id, path: candidate.path, checksum: candidate.checksum, members: candidate.members, diversity: diversityReport(vectors) });
  store.close();
  console.log(`Ensemble candidate created\n  id: ${candidate.id}\n  members: ${candidate.members.length}\n  path: ${candidate.path}\n  checksum: ${candidate.checksum}\n  status: ${candidate.status}`);
});
for (const action of ["validate", "promote", "reject"] as const) {
  ensemble.command(action).argument("<candidate>").action((candidateId: string) => {
    const store = new ResearchStore(statePath);
    const candidate = store.ensembleCandidates(100).find((entry) => entry.id === candidateId);
    if (!candidate) { store.close(); throw new Error(`Ensemble candidate ${candidateId} is not registered.`); }
    try {
      if (action === "validate") {
        const report = validateBlendCandidate(candidate.path, candidate.checksum);
        if (!report.valid) throw new Error(`Ensemble validation failed: ${report.reason}`);
        store.updateEnsembleCandidateStatus(candidate.id, "validated", { ...(candidate.payload as Record<string, unknown>), validatedAt: new Date().toISOString(), validation: report });
        console.log(`Validated ensemble ${candidate.id}: ${report.reason}`);
      } else {
        const next = action === "promote" ? "promoted" : "rejected";
        if (next === "promoted") {
          const report = validateBlendCandidate(candidate.path, candidate.checksum);
          if (!report.valid) throw new Error(`Promotion refused: ${report.reason}`);
        }
        store.updateEnsembleCandidateStatus(candidate.id, next, { ...(candidate.payload as Record<string, unknown>), [`${next}At`]: new Date().toISOString() });
        console.log(`Marked ensemble ${candidate.id} ${next}. External submission remains approval-gated.`);
      }
    } finally { store.close(); }
  });
}
program.addCommand(ensemble);

const queue = new Command("queue").description("Inspect the durable research work queue");
queue.command("status").option("--json", "emit machine-readable queue state").option("--label <label>", "show only tasks carrying this label").option("--limit <count>", "maximum recent tasks to display", (value) => Number.parseInt(value, 10), 40).option("--all", "display the full task history").action((options: { json?: boolean; label?: string; limit?: number; all?: boolean }) => {
  const store = new ResearchStore(statePath);
  const label = options.label?.trim().toLowerCase() || undefined;
  const tasks = store.queueTasks().filter((task) => !label || task.labels.includes(label));
  const limit = options.limit ?? 40;
  if (!options.json && !options.all && (!Number.isSafeInteger(limit) || limit < 1 || limit > 10_000)) {
    store.close();
    throw new Error("--limit must be a whole number between 1 and 10000");
  }
  const visibleTasks = options.all || options.json ? tasks : tasks.slice(0, limit);
  const queueControl = store.queueControl();
  const rows = visibleTasks.map((task) => {
    const { claimToken: _claimToken, ...publicTask } = task;
    return { ...publicTask, effectivePriority: queueEffectivePriority(task), progress: store.queueProgressForTask(task), readiness: store.taskReadiness(task.id), usageState: store.queueUsageStateForTask(task), usageTotals: store.queueUsageTotals(task.id) };
  });
  const rowById = new Map(rows.map((row) => [row.id, row] as const));
  const recoveries = store.eventsByType("queue.recovery_required", 24).map((event) => event.payload);
  if (options.json) {
    console.log(JSON.stringify({ paused: queueControl.paused, pauseReason: queueControl.reason, label: label ?? null, tasks: rows, recoveries }, null, 2));
    store.close();
    return;
  }
  console.log(`${queueControl.paused ? `Queue paused${queueControl.reason ? `: ${queueControl.reason}` : ""}\n` : ""}${label ? `Queue label: ${label}\n` : ""}${rows.length ? rows.map((task) => {
    const readiness = task.readiness;
    const blocked = readiness && !readiness.ready ? ` · blocked ${[
      ...readiness.missing.map((id) => `missing:${id}`),
      ...readiness.pending.map((id) => `waiting:${id}`),
      ...readiness.failed.map((id) => `failed:${id}`),
    ].join(",")}` : "";
    const children = store.queueChildSummary(task.id, tasks);
    const progress = rowById.get(task.id)?.progress;
    const childSummary = children?.total ? ` · children ${children.completed}/${children.total} done${children.unfinished ? ` (${children.unfinished} active)` : ""}` : "";
    const lineage = store.taskLineage(task.id, 32, tasks);
    const brokenLineage = lineage && (lineage.cycle || lineage.truncated || lineage.missingParentIds.length) ? ` · broken-lineage${lineage.missingParentIds.length ? ` missing:${lineage.missingParentIds.join(",")}` : ""}` : "";
    const aging = task.effectivePriority > task.priority ? ` (aged ${task.effectivePriority})` : "";
    const approval = task.approvalStatus === "none" || task.approvalStatus === "approved" ? "" : ` · approval ${task.approvalStatus}${task.approvalReason ? `: ${task.approvalReason}` : ""}`;
    const budget = task.tokenBudget === null && task.costBudgetUsd === null ? "" : (() => { const usage = rowById.get(task.id)?.usageState; const token = task.tokenBudget === null ? "" : `tokens ${usage?.usedTokens ?? 0}/${task.tokenBudget}`; const cost = task.costBudgetUsd === null ? "" : `cost $${(usage?.usedCostUsd ?? 0).toFixed(6)}/$${task.costBudgetUsd.toFixed(6)}`; return ` · budget ${[token, cost].filter(Boolean).join(" · ")}${usage?.exhausted ? " exhausted" : ""}`; })();
    const deadline = task.deadlineAt ? ` · deadline ${task.deadlineAt}${Date.parse(task.deadlineAt) <= Date.now() ? " expired" : ""}` : "";
    return `${task.status} ${task.id} · ${task.kind} · progress ${progress?.state ?? "unknown"}${progress?.details.percent !== null && progress?.details.percent !== undefined ? ` ${Math.round(progress.details.percent * 100)}%` : ""}${progress?.details.step ? ` · step ${progress.details.step}` : ""}${progress?.idleSeconds !== null && progress?.idleSeconds !== undefined ? ` idle ${progress.idleSeconds}s` : ""}${progress?.lastActivityMessage ? ` · last ${progress.lastActivityMessage.slice(0, 100)}` : ""} · priority ${task.priority}${aging} · attempts ${task.attempts}${task.labels.length ? ` · labels ${task.labels.join(",")}` : ""}${task.assigneeId ? ` · assigned ${task.assigneeId}` : ""}${task.ownerId ? ` · owner ${task.ownerId}` : ""}${task.requiredCapabilities.length ? ` · requires ${task.requiredCapabilities.join(",")}` : ""}${approval}${budget}${deadline}${childSummary}${task.goalId ? ` · goal ${task.goalId}` : ""}${task.parentTaskId ? ` · parent ${task.parentTaskId}` : ""}${task.dependsOn.length ? ` · depends ${task.dependsOn.join(",")}` : ""}${brokenLineage}${blocked}`;
  }).join("\n") : "Research queue is empty."}${!options.all && tasks.length > rows.length ? `\nShowing ${rows.length} of ${tasks.length} tasks. Use --limit <count> or --all for more.` : ""}`);
  if (recoveries.length) console.log(`\nRecovery actions\n${recoveries.slice().reverse().slice(0, 8).map((entry) => { const value = entry && typeof entry === "object" ? entry as Record<string, unknown> : {}; return `  ${String(value.taskId ?? "task")} · ${String(value.failureClass ?? "unknown")} · ${String(value.route ?? "change_route")} · ${String(value.action ?? "inspect failure")}`; }).join("\n")}`);
  store.close();
});
queue.command("assign <id> [workerId]").description("Assign queued work to one worker, or clear the assignment with no workerId").action((id: string, workerId?: string) => {
  const store = new ResearchStore(statePath);
  const assigned = store.assignTask(id, workerId ?? null);
  store.close();
  if (!assigned) throw new Error(`Task '${id}' is missing or not queued/failed; only recoverable work can be assigned.`);
  console.log(workerId ? `Assigned ${id} to ${workerId}.` : `Cleared assignment for ${id}.`);
});
queue.command("priority <id> <value>").description("Set priority for queued, paused, or failed work").action((id: string, value: string) => {
  const priority = Number(value);
  const store = new ResearchStore(statePath);
  try {
    if (!store.setTaskPriority(id, priority)) throw new Error("task is missing, running, or terminal");
  } finally { store.close(); }
  console.log(`Set priority for ${id} to ${priority}.`);
});
queue.command("labels <id> <labels>").description("Replace labels for queued, paused, or failed work; use none to clear").action((id: string, rawLabels: string) => {
  const labels = /^none$/i.test(rawLabels) ? [] : rawLabels.split(",").map((label) => label.trim()).filter(Boolean);
  const store = new ResearchStore(statePath);
  try {
    if (!store.setTaskLabels(id, labels)) throw new Error("task is missing, running, or terminal");
  } finally { store.close(); }
  console.log(labels.length ? `Set labels for ${id}: ${labels.join(", ")}.` : `Cleared labels for ${id}.`);
});
queue.command("cancel <id>").option("--reason <reason>", "why the work is being cancelled", "operator cancelled task").description("Cancel queued or running work durably").action((id: string, options: { reason: string }) => {
  const store = new ResearchStore(statePath);
  const cancelled = store.cancelTask(id, options.reason);
  store.close();
  if (!cancelled) throw new Error(`Task '${id}' is missing or already terminal; only queued/running work can be cancelled.`);
  console.log(`Cancelled ${id}.`);
});
queue.command("pause-task <id>").option("--reason <reason>", "why this task is being paused", "operator paused task").description("Suspend one queued or running task without cancelling it").action((id: string, options: { reason: string }) => {
  const store = new ResearchStore(statePath);
  const paused = store.pauseTask(id, options.reason);
  store.close();
  if (!paused) throw new Error(`Task '${id}' is missing or already terminal; only queued/running work can be paused.`);
  console.log(`Paused task ${id}.`);
});
queue.command("resume-task <id>").description("Resume one specifically paused task").action((id: string) => {
  const store = new ResearchStore(statePath);
  const resumed = store.resumeTask(id);
  store.close();
  if (!resumed) throw new Error(`Task '${id}' is missing or not paused.`);
  console.log(`Resumed task ${id}.`);
});
queue.command("pause").option("--reason <reason>", "why new claims should stop", "operator paused queue").description("Pause new queue claims without cancelling live work").action((options: { reason: string }) => {
  const store = new ResearchStore(statePath);
  const control = store.setQueuePaused(true, options.reason);
  store.close();
  console.log(`Queue paused${control.reason ? `: ${control.reason}` : "."}`);
});
queue.command("resume").description("Resume new queue claims").action(() => {
  const store = new ResearchStore(statePath);
  store.setQueuePaused(false);
  store.close();
  console.log("Queue resumed.");
});
queue.command("budget <id> <tokens>").description("Set a queued/failed task token ceiling; use 0 or unlimited to clear it").action((id: string, tokens: string) => {
  const value = /^(?:0|unlimited)$/i.test(tokens) ? null : Number(tokens);
  if (value !== null && (!Number.isFinite(value) || !Number.isInteger(value) || value <= 0)) throw new Error("Task token budget must be a positive integer, 0, or unlimited.");
  const store = new ResearchStore(statePath);
  const updated = store.setTaskTokenBudget(id, value);
  store.close();
  if (!updated) throw new Error(`Task '${id}' is missing or not queued/failed; live work cannot be re-budgeted.`);
  console.log(value === null ? `Cleared token budget for ${id}.` : `Set token budget for ${id} to ${value} tokens.`);
});
queue.command("cost-budget <id> <usd>").description("Set a queued/failed task USD ceiling; use 0 or unlimited to clear it").action((id: string, usd: string) => {
  const value = /^(?:0|unlimited)$/i.test(usd) ? null : Number(usd);
  if (value !== null && (!Number.isFinite(value) || value <= 0)) throw new Error("Task USD budget must be a positive number, 0, or unlimited.");
  const store = new ResearchStore(statePath);
  const updated = store.setTaskCostBudget(id, value);
  store.close();
  if (!updated) throw new Error(`Task '${id}' is missing or not queued/failed; live work cannot be re-budgeted.`);
  console.log(value === null ? `Cleared cost budget for ${id}.` : `Set cost budget for ${id} to $${value.toFixed(6)}.`);
});
queue.command("approve <id>").option("--note <note>", "approval note").description("Approve a pending queue task for checkout").action((id: string, options: { note?: string }) => {
  const store = new ResearchStore(statePath);
  const updated = store.setTaskApproval(id, "approved", options.note);
  store.close();
  if (!updated) throw new Error(`Task '${id}' is missing or not queued/failed; live work cannot be approved.`);
  console.log(`Approved queue task ${id}.`);
});
queue.command("reject <id>").option("--reason <reason>", "rejection reason", "operator rejected task").description("Reject a queue task and prevent checkout").action((id: string, options: { reason: string }) => {
  const store = new ResearchStore(statePath);
  const updated = store.setTaskApproval(id, "rejected", options.reason);
  store.close();
  if (!updated) throw new Error(`Task '${id}' is missing or not queued/failed; live work cannot be rejected.`);
  console.log(`Rejected queue task ${id}.`);
});
queue.command("deadline <id> <timestamp>").description("Set a queued/failed task ISO deadline; use none to clear it").action((id: string, timestamp: string) => {
  const value = /^none$/i.test(timestamp) ? null : /^\d+(?:\.\d+)?\s*(?:m|min|minutes?|h|hours?|d|days?)?$/i.test(timestamp)
    ? new Date(Date.now() + durationMinutes(timestamp) * 60_000).toISOString()
    : timestamp;
  if (value !== null && !Number.isFinite(Date.parse(value))) throw new Error("Task deadline must be a valid ISO timestamp or none.");
  const store = new ResearchStore(statePath);
  const updated = store.setTaskDeadline(id, value);
  store.close();
  if (!updated) throw new Error(`Task '${id}' is missing or not queued/failed; live work cannot be re-deadlined.`);
  console.log(value === null ? `Cleared deadline for ${id}.` : `Set deadline for ${id} to ${new Date(value).toISOString()}.`);
});
queue.command("contract <id> <json>").description("Set or clear a queued/failed completion contract; use none to clear it").action((id: string, json: string) => {
  let contract = null;
  if (!/^none$/i.test(json)) {
    try { contract = JSON.parse(json); } catch { throw new Error("Completion contract must be valid JSON or none."); }
    if (!contract || typeof contract !== "object" || Array.isArray(contract)) throw new Error("Completion contract must be a JSON object or none.");
  }
  const store = new ResearchStore(statePath);
  try {
    if (!store.setTaskCompletionContract(id, contract as import("./core/store.js").QueueCompletionContract | null)) throw new Error("task is missing or not queued/failed");
  } finally { store.close(); }
  console.log(contract === null ? `Cleared completion contract for ${id}.` : `Updated completion contract for ${id}.`);
});
queue.command("history <id>").option("--limit <count>", "number of lifecycle events", "64").option("--json", "emit machine-readable history").description("Show the durable lifecycle of one queue task").action((id: string, options: { limit: string; json?: boolean }) => {
  const store = new ResearchStore(statePath);
  const history = store.queueHistory(id, Number.parseInt(options.limit, 10));
  store.close();
  if (options.json) console.log(JSON.stringify(history, null, 2));
  else console.log(history.length ? history.map((entry) => `${entry.createdAt}  ${entry.type}`).join("\n") : `No lifecycle history recorded for ${id}.`);
});
queue.command("checkpoint <id>").option("--json", "emit machine-readable checkpoint metadata").description("Inspect redacted resumable state for one queue task").action((id: string, options: { json?: boolean }) => {
  const store = new ResearchStore(statePath);
  const checkpoint = store.queueCheckpoint(id);
  store.close();
  if (!checkpoint) throw new Error(`Task '${id}' was not found.`);
  if (options.json) { console.log(JSON.stringify({ taskId: id, ...checkpoint }, null, 2)); return; }
  console.log(`Task ${id}\nCheckpoint ${checkpoint.present ? "available" : "none"}${checkpoint.present ? `\nStage      ${checkpoint.stage ?? "unknown"}\nBytes      ${checkpoint.bytes}\nHash       ${checkpoint.hash}\nKeys       ${checkpoint.keys.join(", ") || "none"}\nUpdated    ${checkpoint.updatedAt}` : ""}`);
});
queue.command("activity <id>").option("--limit <count>", "number of task updates", "32").action((id: string, options: { limit: string }) => {
  const store = new ResearchStore(statePath);
  const limit = Math.max(1, Math.min(128, Number.parseInt(options.limit, 10) || 32));
  const activity = store.queueActivities(id, limit);
  store.close();
  console.log(activity.length ? activity.map((entry) => `${entry.createdAt}  ${entry.kind.padEnd(9)} ${entry.actorId}\n  ${entry.message}`).join("\n") : `No activity recorded for ${id}.`);
});
queue.command("products <id>").option("--limit <count>", "number of work products", "32").option("--json", "emit machine-readable products").description("Show checksummed work products attached to a queue task").action((id: string, options: { limit: string; json?: boolean }) => {
  const store = new ResearchStore(statePath);
  const products = store.queueWorkProducts(id, Number.parseInt(options.limit, 10) || 32);
  store.close();
  if (options.json) { console.log(JSON.stringify(products, null, 2)); return; }
  console.log(products.length ? products.map((product) => `${product.createdAt}  ${product.name}\n  ${product.path}\n  ${product.checksum}\n  by ${product.actorId}`).join("\n") : `No work products recorded for ${id}.`);
});
queue.command("verify-products <id>").option("--json", "emit machine-readable verification").description("Verify task work-product files against their declared checksums").action((id: string, options: { json?: boolean }) => {
  const store = new ResearchStore(statePath);
  const products = store.queueWorkProducts(id, 128).map((product) => store.verifyQueueWorkProduct(root, product.id)).filter((product): product is NonNullable<typeof product> => product !== undefined);
  store.close();
  if (options.json) { console.log(JSON.stringify(products, null, 2)); return; }
  console.log(products.length ? products.map((product) => `${product.verification === "verified" ? "OK" : "FAIL"} ${product.name} · ${product.verification}\n  ${product.path}\n  expected ${product.checksum}`).join("\n") : `No work products recorded for ${id}.`);
});
queue.command("note <id> <message>").description("Add an operator handoff note to a queue task without changing its evidence or completion state").action((id: string, message: string) => {
  const store = new ResearchStore(statePath);
  try {
    if (!store.recordQueueOperatorNote({ taskId: id, message }).recorded) throw new Error("task was not found or the note was invalid");
  } finally { store.close(); }
  console.log(`Added an operator handoff note to ${id}.`);
});
queue.command("comment <id> <message>").description("Add a durable discussion comment to a queue task without changing its state").action((id: string, message: string) => {
  const store = new ResearchStore(statePath);
  try {
    if (!store.recordQueueActivity({ taskId: id, actorId: "operator", kind: "comment", message })) throw new Error("task was not found or the comment was invalid");
  } finally { store.close(); }
  console.log(`Added a discussion comment to ${id}.`);
});
queue.command("usage [id]").option("--limit <count>", "number of usage records", "128").option("--json", "emit machine-readable usage state").action((id: string | undefined, options: { limit: string; json?: boolean }) => {
  const store = new ResearchStore(statePath);
  const limit = Math.max(1, Math.min(512, Number.parseInt(options.limit, 10) || 128));
  const usage = store.queueUsage(id, limit);
  const totals = store.queueUsageTotals(id);
  const usageState = id ? store.queueUsageState(id) : undefined;
  if (options.json) {
    console.log(JSON.stringify({ taskId: id ?? null, records: usage, totals, usageState: usageState ?? null }, null, 2));
    store.close();
    return;
  }
  store.close();
  const inputTokens = totals?.inputTokens ?? usage.reduce((sum, entry) => sum + entry.inputTokens, 0);
  const outputTokens = totals?.outputTokens ?? usage.reduce((sum, entry) => sum + entry.outputTokens, 0);
  const costUsd = totals?.costUsd ?? usage.reduce((sum, entry) => sum + (entry.costUsd ?? 0), 0);
  console.log(`${id ? `Task ${id}` : "Queue usage"}\nRecords shown ${usage.length}${totals ? " · totals include complete ledger" : ""}\nInput tokens ${inputTokens}\nOutput tokens ${outputTokens}\nCost         $${costUsd.toFixed(6)}${usage.length ? `\n\n${usage.map((entry) => `${entry.createdAt}  ${entry.actorId}${entry.provider ? ` · ${entry.provider}/${entry.model ?? "?"}` : ""} · ${entry.inputTokens}+${entry.outputTokens} tokens${entry.costUsd === null ? "" : ` · $${entry.costUsd.toFixed(6)}`}`).join("\n")}` : ""}`);
});
queue.command("recover [id]").option("--route <route>", "materially changed execution route").option("--note <note>", "why this route is different").action((id: string | undefined, options: { route?: string; note?: string }) => {
  const store = new ResearchStore(statePath);
  if (id) {
    if (!options.route) throw new Error("A changed route is required: evidra queue recover <task-id> --route <route>");
    const task = store.recoverFailedTask(id, options.route, options.note);
    console.log(`Recovered ${task.id} with route '${options.route}'. Attempts reset; the task is queued.`);
  } else {
    console.log(`Requeued ${store.requeueStaleTasks()} stale tasks.`);
  }
  store.close();
});
program.addCommand(queue);

const approvals = new Command("approvals").description("Show the auditable operator approval inbox");
const showApprovals = (options: { json?: boolean }): void => {
  const store = new ResearchStore(statePath);
  const items = approvalInbox(store, root);
  if (options.json) console.log(JSON.stringify(items, null, 2));
  else console.log(items.length ? items.map((item) => `${item.status} ${item.kind} ${item.id} · ${item.detail}\n  next: ${item.next}`).join("\n") : "Approval inbox is clear.");
  store.close();
};
approvals.option("--json", "emit machine-readable approval items").action(showApprovals);
approvals.command("status").option("--json", "emit machine-readable approval items").action(showApprovals);
for (const action of ["approve", "reject"] as const) approvals.command(`${action} <kind> <id...>`).description(`${action[0].toUpperCase()}${action.slice(1)} a supported item directly from the operator inbox`).action((kind: string, idParts: string[]) => {
  const id = idParts.join(" ").trim();
  const store = new ResearchStore(statePath);
  if (kind !== "agent-role") { store.close(); throw new Error(`Inbox item '${kind}' must be approved with its dedicated command.`); }
  if (action === "reject") store.rejectAgentRoleAdmission(id, "operator rejection inbox");
  else store.setAgentRoleAdmission(id, true, "operator approval inbox");
  store.close();
  console.log(action === "reject" ? `Rejected agent role ${id}.` : `Approved agent role ${id}.`);
});
program.addCommand(approvals);

const event = new Command("event").description("Emit safe external wake-up events for integrations");
function parseWorkerTokenMap(raw: string | undefined): Map<string, string> {
  const tokens = new Map<string, string>();
  for (const entry of (raw ?? "").split(",").map((value) => value.trim()).filter(Boolean)) {
    const separator = entry.indexOf("=");
    const workerId = separator >= 0 ? entry.slice(0, separator).trim() : "";
    const token = separator >= 0 ? entry.slice(separator + 1).trim() : "";
    if (!workerId || workerId.length > 200 || !token || token.length > 500) throw new Error("Worker tokens must use worker-id=secret entries with bounded lengths.");
    if (tokens.has(workerId)) throw new Error(`Duplicate worker token entry for '${workerId}'.`);
    tokens.set(workerId, token);
  }
  return tokens;
}
function loadSecretFile(filePath: string, label: string): string {
  const resolved = resolve(filePath);
  let mode: number;
  try {
    mode = statSync(resolved).mode;
  } catch {
    throw new Error(`${label} file could not be read.`);
  }
  if ((mode & 0o077) !== 0) throw new Error(`${label} file must not be group- or world-readable (use chmod 600).`);
  try {
    const value = readFileSync(resolved, "utf8").trim();
    if (!value) throw new Error(`${label} file is empty.`);
    return value;
  } catch (error) {
    if (error instanceof Error && error.message === `${label} file is empty.`) throw error;
    throw new Error(`${label} file could not be read.`);
  }
}
function loadWorkerTokenMap(mapping: string | undefined, filePath: string | undefined): Map<string, string> {
  if (mapping?.trim() && filePath?.trim()) throw new Error("Use either --worker-tokens or --worker-tokens-file, not both.");
  if (!filePath?.trim()) return parseWorkerTokenMap(mapping);
  return parseWorkerTokenMap(loadSecretFile(filePath, "Worker token"));
}
function loadSecretValue(value: string | undefined, filePath: string | undefined, label: string): string | undefined {
  if (value?.trim() && filePath?.trim()) throw new Error(`Use either the inline ${label.toLowerCase()} or --token-file, not both.`);
  return filePath?.trim() ? loadSecretFile(filePath, label) : value?.trim() || undefined;
}
function parseWorkerScopeMap(raw: string | undefined): Map<string, string[]> {
  const scopes = new Map<string, string[]>();
  for (const entry of (raw ?? "").split(",").map((value) => value.trim()).filter(Boolean)) {
    const separator = entry.indexOf("=");
    const workerId = separator >= 0 ? entry.slice(0, separator).trim() : "";
    const kinds = separator >= 0 ? entry.slice(separator + 1).split("|").map((value) => value.trim()).filter(Boolean) : [];
    if (!workerId || workerId.length > 200 || !kinds.length || kinds.length > 32 || kinds.some((kind) => kind.length > 120 || !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(kind))) throw new Error("Worker scopes must use worker-id=kind|kind entries with bounded task kinds.");
    if (scopes.has(workerId)) throw new Error(`Duplicate worker scope entry for '${workerId}'.`);
    scopes.set(workerId, [...new Set(kinds)]);
  }
  return scopes;
}
function parseWorkerCapabilityMap(raw: string | undefined): Map<string, string[]> {
  const capabilities = new Map<string, string[]>();
  for (const entry of (raw ?? "").split(",").map((value) => value.trim()).filter(Boolean)) {
    const separator = entry.indexOf("=");
    const workerId = separator >= 0 ? entry.slice(0, separator).trim() : "";
    const values = separator >= 0 ? entry.slice(separator + 1).split("|").map((value) => value.trim().toLowerCase()).filter(Boolean) : [];
    if (!workerId || workerId.length > 200 || !values.length || values.length > 32 || values.some((value) => value.length > 120 || !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(value))) throw new Error("Worker capabilities must use worker-id=capability|capability entries with bounded names.");
    if (capabilities.has(workerId)) throw new Error(`Duplicate worker capability entry for '${workerId}'.`);
    capabilities.set(workerId, [...new Set(values)]);
  }
  return capabilities;
}
function secretMatches(expected: string | undefined, actual: string): boolean {
  if (expected === undefined) return false;
  const expectedBytes = Buffer.from(expected, "utf8");
  const actualBytes = Buffer.from(actual, "utf8");
  return expectedBytes.length === actualBytes.length && timingSafeEqual(expectedBytes, actualBytes);
}
function recordExternalEvent(type: string, payload: Record<string, unknown>, source: string, idempotencyKey?: string, workerCapabilityAllowlist?: Map<string, string[]>): { triggered: string[]; deduplicated: boolean; heartbeatAccepted?: boolean } {
  const eventType = validateExternalEventType(type);
  const heartbeat = eventType === "external.agent.heartbeat" ? parseExternalAgentHeartbeat(payload) : undefined;
  if (heartbeat && workerCapabilityAllowlist?.size) {
    const allowlist = workerCapabilityAllowlist.get(heartbeat.leaseId);
    if (!allowlist) throw new Error(`Worker '${heartbeat.leaseId}' has no configured capability allowlist.`);
    if (heartbeat.capabilities.some((capability) => !allowlist.includes(capability))) throw new Error(`Worker '${heartbeat.leaseId}' heartbeat advertises a capability outside its configured allowlist.`);
  }
  const store = new ResearchStore(statePath);
  const eventPayload = externalEventPayload(payload, source.trim().slice(0, 80) || "cli");
  const result = idempotencyKey?.trim()
    ? store.appendExternalEvent(eventType, eventPayload, idempotencyKey)
    : (store.appendEvent(eventType, eventPayload), { accepted: true, createdAt: store.recentEvents(1)[0]?.createdAt ?? null });
  const triggered = result.accepted && result.createdAt ? store.triggerRoutines(eventType, result.createdAt) : [];
  let heartbeatAccepted: boolean | undefined;
  if (result.accepted && heartbeat) {
    const health = store.recordExternalAgentHeartbeat(heartbeat);
    heartbeatAccepted = health.accepted;
  }
  store.close();
  return { triggered, deduplicated: !result.accepted, ...(heartbeatAccepted === undefined ? {} : { heartbeatAccepted }) };
}
event.command("emit <type>")
  .option("--payload <json>", "JSON object delivered as an external trigger payload", "{}")
  .option("--source <source>", "origin label for the event", "cli")
  .option("--idempotency-key <key>", "deduplicate retries for this event type and key")
  .description("Record an external event and wake matching routines")
  .action((type: string, options: { payload: string; source: string; idempotencyKey?: string }) => {
    const eventType = validateExternalEventType(type);
    const payload = parseExternalEventPayload(options.payload);
    const result = recordExternalEvent(eventType, payload, options.source, options.idempotencyKey);
    console.log(`${result.deduplicated ? "Deduplicated" : "Emitted"} ${eventType}${result.heartbeatAccepted === false ? "\nHeartbeat rejected: an active worker owns this role lease." : ""}${result.triggered.length ? `\nTriggered routines: ${result.triggered.join(", ")}` : "\nNo matching active routines."}`);
  });
event.command("serve")
  .option("--port <port>", "HTTP port", "4311")
  .option("--host <host>", "bind address; loopback is the default", "127.0.0.1")
  .option("--token <token>", "Bearer token; required for non-loopback hosts", process.env.EVIDRA_EVENT_TOKEN)
  .option("--token-file <path>", "read the bearer token from a chmod 600 file", process.env.EVIDRA_EVENT_TOKEN_FILE)
  .option("--task-kinds <kinds>", "comma-separated queue kinds allowed to external workers; unset means all kinds")
  .option("--worker-tokens <mapping>", "scoped worker credentials as worker-id=secret,...", process.env.EVIDRA_WORKER_TOKENS)
  .option("--worker-tokens-file <path>", "read scoped worker credentials from a chmod 600 file", process.env.EVIDRA_WORKER_TOKENS_FILE)
  .option("--worker-scopes <mapping>", "per-worker task scopes as worker-id=kind|kind,...", process.env.EVIDRA_WORKER_SCOPES)
  .option("--worker-capabilities <mapping>", "per-worker capability allowlists as worker-id=capability|capability,...", process.env.EVIDRA_WORKER_CAPABILITIES)
  .description("Run an authenticated local webhook listener for external events")
  .action(async (options: { port: string; host: string; token?: string; tokenFile?: string; taskKinds?: string; workerTokens?: string; workerTokensFile?: string; workerScopes?: string; workerCapabilities?: string }) => {
    const port = Number.parseInt(options.port, 10);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Event server port must be an integer between 1 and 65535.");
    const eventToken = loadSecretValue(options.token, options.tokenFile, "bearer token");
    const loopback = options.host === "127.0.0.1" || options.host === "localhost" || options.host === "::1";
    if (!loopback && !eventToken) throw new Error("A token is required when the event server is not bound to loopback.");
    const parsedTaskKinds = options.taskKinds?.split(",").map((kind) => kind.trim()).filter(Boolean);
    const allowedTaskKinds = parsedTaskKinds?.length ? parsedTaskKinds : undefined;
    if (allowedTaskKinds?.some((kind) => kind.length > 120)) throw new Error("External worker task kinds must be at most 120 characters each.");
    const workerTokens = loadWorkerTokenMap(options.workerTokens, options.workerTokensFile);
    const workerScopes = parseWorkerScopeMap(options.workerScopes);
    const workerCapabilities = parseWorkerCapabilityMap(options.workerCapabilities);
    const server = createServer((request, response) => {
      const headers = { "cache-control": "no-store", "content-type": "application/json; charset=utf-8", "x-content-type-options": "nosniff" };
      request.setTimeout(35_000, () => {
        if (!response.writableEnded) {
          response.writeHead(408, headers);
          response.end(JSON.stringify({ error: "request timed out" }));
        }
        request.destroy();
      });
      const taskPath = request.method === "POST" && ["/tasks/claim", "/tasks/heartbeat", "/tasks/checkpoint", "/tasks/delegate", "/tasks/activity", "/tasks/work-product", "/tasks/usage", "/tasks/complete", "/tasks/release", "/tasks/note", "/tasks/cancel", "/queue/pause", "/queue/resume"].includes(request.url ?? "") ? request.url : undefined;
      const operatorTaskPath = taskPath === "/tasks/note" || taskPath === "/tasks/cancel" || taskPath === "/queue/pause" || taskPath === "/queue/resume";
      const taskControlMatch = request.method === "POST" ? (request.url ?? "").split("?", 1)[0].match(/^\/tasks\/([^/]+)\/(pause|resume)$/) : null;
      const operatorTaskControlPath = Boolean(taskControlMatch);
      const taskAssignMatch = request.method === "POST" ? (request.url ?? "").split("?", 1)[0].match(/^\/tasks\/([^/]+)\/assign$/) : null;
      const operatorTaskAssignPath = Boolean(taskAssignMatch);
      const taskRecoveryMatch = request.method === "POST" ? (request.url ?? "").split("?", 1)[0].match(/^\/tasks\/([^/]+)\/recover$/) : null;
      const operatorTaskRecoveryPath = Boolean(taskRecoveryMatch);
      const controllerControlMatch = request.method === "POST" ? (request.url ?? "").split("?", 1)[0].match(/^\/controller\/(pause|resume|stop)$/) : null;
      const operatorControllerControlPath = Boolean(controllerControlMatch);
      const operatorAttentionAckPath = request.method === "POST" && (request.url === "/attention/ack" || request.url === "/attention/unack");
      const taskDetailMatch = request.method === "GET" ? (request.url ?? "").split("?", 1)[0].match(/^\/tasks\/([^/]+)$/) : null;
      const operatorTaskDetailPath = Boolean(taskDetailMatch);
      const operatorQueueStatusPath = request.method === "GET" && (request.url ?? "").split("?", 1)[0] === "/queue/status";
      const operatorCapabilitiesPath = request.method === "GET" && request.url === "/capabilities";
      const operatorAttentionPath = request.method === "GET" && (request.url ?? "").split("?", 1)[0] === "/attention";
      const operatorActivityPath = request.method === "GET" && (request.url ?? "").split("?", 1)[0] === "/activity";
      const operatorActivityStreamPath = request.method === "GET" && (request.url ?? "").split("?", 1)[0] === "/activity/stream";
      const operatorOrganizationPath = request.method === "GET" && (request.url ?? "").split("?", 1)[0] === "/organization";
      const routineControlMatch = request.method === "POST" ? (request.url ?? "").split("?", 1)[0].match(/^\/routines\/([^/]+)\/(pause|resume|trigger|recover|catch-up)$/) : null;
      const operatorRoutinePath = Boolean(routineControlMatch);
      const routineDetailMatch = request.method === "GET" ? (request.url ?? "").split("?", 1)[0].match(/^\/routines\/([^/]+)$/) : null;
      const operatorRoutineDetailPath = Boolean(routineDetailMatch);
      const agentControlMatch = request.method === "POST" ? (request.url ?? "").split("?", 1)[0].match(/^\/agents\/([^/]+)\/(pause|resume|terminate|revive)$/) : null;
      const operatorAgentPath = Boolean(agentControlMatch);
      const agentDetailMatch = request.method === "GET" ? (request.url ?? "").split("?", 1)[0].match(/^\/agents\/([^/]+)$/) : null;
      const operatorAgentDetailPath = Boolean(agentDetailMatch);
      const agentMessageMatch = request.method === "POST" ? (request.url ?? "").split("?", 1)[0].match(/^\/agents\/([^/]+)\/message$/) : null;
      const operatorAgentMessagePath = Boolean(agentMessageMatch);
      const agentDirectiveCancelMatch = request.method === "POST" ? (request.url ?? "").split("?", 1)[0].match(/^\/agents\/([^/]+)\/directives\/(\d+)\/cancel$/) : null;
      const operatorAgentDirectiveCancelPath = Boolean(agentDirectiveCancelMatch);
      const agentDirectiveHistoryMatch = request.method === "GET" ? (request.url ?? "").split("?", 1)[0].match(/^\/agents\/([^/]+)\/directives$/) : null;
      const operatorAgentDirectiveHistoryPath = Boolean(agentDirectiveHistoryMatch);
      const operatorApprovalsPath = request.method === "GET" && (request.url ?? "").split("?", 1)[0] === "/approvals";
      const approvalControlMatch = request.method === "POST" ? (request.url ?? "").split("?", 1)[0].match(/^\/approvals\/(queue-task|agent-role)\/([^/]+)\/(approve|reject)$/) : null;
      const operatorApprovalControlPath = Boolean(approvalControlMatch);
      const headerWorkerId = typeof request.headers["x-evidra-worker-id"] === "string" ? request.headers["x-evidra-worker-id"].trim() : "";
      const headerWorkerToken = typeof request.headers["x-evidra-worker-token"] === "string" ? request.headers["x-evidra-worker-token"] : "";
      const scopedWorkerAuthenticated = Boolean(taskPath && workerTokens.size && headerWorkerId && secretMatches(workerTokens.get(headerWorkerId), headerWorkerToken));
      const authorization = typeof request.headers.authorization === "string" ? request.headers.authorization : "";
      const bearerToken = authorization.startsWith("Bearer ") ? authorization.slice("Bearer ".length) : "";
      const bearerAuthenticated = !eventToken || secretMatches(eventToken, bearerToken);
      const remoteActor = (typeof request.headers["x-evidra-actor"] === "string" ? request.headers["x-evidra-actor"] : "").replace(/[\u0000-\u001f\u007f]/g, "_").trim().slice(0, 200) || "remote-operator";
      if (operatorTaskPath || operatorTaskControlPath || operatorTaskAssignPath || operatorTaskRecoveryPath || operatorControllerControlPath || operatorAttentionAckPath || operatorTaskDetailPath || operatorQueueStatusPath || operatorCapabilitiesPath || operatorAttentionPath || operatorActivityPath || operatorActivityStreamPath || operatorOrganizationPath || operatorRoutinePath || operatorRoutineDetailPath || operatorAgentPath || operatorAgentDetailPath || operatorAgentMessagePath || operatorAgentDirectiveCancelPath || operatorAgentDirectiveHistoryPath || operatorApprovalsPath || operatorApprovalControlPath ? !bearerAuthenticated : ((workerTokens.size && taskPath && !scopedWorkerAuthenticated) || (!bearerAuthenticated && !scopedWorkerAuthenticated))) { response.writeHead(401, headers); response.end(JSON.stringify({ error: operatorTaskPath || operatorTaskControlPath || operatorTaskAssignPath || operatorTaskRecoveryPath || operatorControllerControlPath || operatorAttentionAckPath || operatorTaskDetailPath || operatorQueueStatusPath || operatorCapabilitiesPath || operatorAttentionPath || operatorActivityPath || operatorActivityStreamPath || operatorOrganizationPath || operatorRoutinePath || operatorRoutineDetailPath || operatorAgentPath || operatorAgentDetailPath || operatorAgentMessagePath || operatorAgentDirectiveCancelPath || operatorAgentDirectiveHistoryPath || operatorApprovalsPath || operatorApprovalControlPath ? "invalid bearer token" : workerTokens.size && taskPath ? "invalid worker credentials" : "invalid bearer token" })); return; }
      if (request.method === "GET" && request.url === "/health") {
        const store = new ResearchStore(statePath);
        const integrity = store.verifyEventChain();
        const attention = operatorAttention(store, root);
        const workspaceId = store.workspaceId();
        store.close();
        response.writeHead(integrity.status === "invalid" ? 503 : 200, headers);
        response.end(JSON.stringify({ ok: integrity.status !== "invalid", workspaceId, health: attention.health, attention: { total: attention.total, critical: attention.critical, warning: attention.warning, info: attention.info }, integrity }));
        return;
      }
      if (operatorCapabilitiesPath) {
        const store = new ResearchStore(statePath);
        const integrity = store.verifyEventChain();
        const workspaceId = store.workspaceId();
        store.close();
        response.writeHead(integrity.status === "invalid" ? 503 : 200, headers);
        response.end(JSON.stringify({
          ok: integrity.status !== "invalid",
          protocolVersion: 1,
          workspaceId,
          authentication: { operator: "Authorization: Bearer <token>", worker: "X-Evidra-Worker-Id + X-Evidra-Worker-Token" },
          features: ["queue", "queue-filters", "worker-heartbeats", "task-progress", "task-detail", "task-recovery", "activity-feed", "activity-stream", "operator-attention", "agent-organization", "agent-detail", "agent-directives", "routine-control", "routine-recovery", "routine-policy", "routine-detail", "controller-control", "approvals", "event-integrity", "redaction"],
          limits: { requestBodyBytes: 64_000, activityPage: 200, activityStreamEvents: 100, taskDetailHistory: 128, agentDetailItems: 128, routineDetailRuns: 64 },
          integrity: integrity.status,
        }));
        return;
      }
      if (operatorQueueStatusPath) {
        const store = new ResearchStore(statePath);
        const control = store.queueControl();
        const query = new URL(request.url ?? "/queue/status", "http://evidra.local").searchParams;
        const status = query.get("status")?.trim() || null;
        const assignee = query.get("assignee")?.trim() || null;
        const kind = query.get("kind")?.trim() || null;
        const limit = Number.parseInt(query.get("limit") ?? "128", 10);
        const validStatuses = new Set(["queued", "running", "paused", "completed", "failed", "cancelled"]);
        if ((status && !validStatuses.has(status)) || !Number.isInteger(limit) || limit < 1 || limit > 200) {
          store.close();
          response.writeHead(400, headers);
          response.end(JSON.stringify({ error: "status must be queued, running, paused, completed, failed, or cancelled; limit must be between 1 and 200" }));
          return;
        }
        const tasks = store.queueTasks().filter((task) => (!status || task.status === status) && (!assignee || task.assigneeId === assignee) && (!kind || task.kind === kind)).slice(0, limit).map((task) => {
          const { claimToken: _claimToken, ...publicTask } = task;
          return redactStructured({ ...publicTask, payload: publicTask.payload, progress: store.queueProgress(task.id), readiness: store.taskReadiness(task.id), usage: store.queueUsageState(task.id) });
        });
        const recoveries = store.eventsByType("queue.recovery_required", 24).map((event) => event.payload);
        const integrity = store.verifyEventChain();
        store.close();
        response.writeHead(200, headers);
        response.end(JSON.stringify({ ok: integrity.status !== "invalid", paused: control.paused, pauseReason: control.reason, filters: { status, assignee, kind, limit }, tasks, recoveries, integrity: integrity.status }));
        return;
      }
      if (operatorAttentionPath) {
        const store = new ResearchStore(statePath);
        const rawAttention = operatorAttention(store, root);
        const attention = redactStructured({ ...rawAttention, items: rawAttention.items.map((item) => ({ ...item, fingerprint: attentionFingerprint(item) })) });
        const integrity = store.verifyEventChain();
        store.close();
        response.writeHead(integrity.status === "invalid" ? 503 : 200, headers);
        response.end(JSON.stringify({ ok: integrity.status !== "invalid", attention, integrity: integrity.status }));
        return;
      }
      if (operatorActivityStreamPath) {
        const query = new URL(request.url ?? "/activity/stream", "http://evidra.local").searchParams;
        const after = Number.parseInt(query.get("after") ?? "0", 10);
        const limit = Number.parseInt(query.get("limit") ?? "50", 10);
        const seconds = Number.parseInt(query.get("seconds") ?? "25", 10);
        if (!Number.isInteger(after) || after < 0 || !Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(seconds) || seconds < 1 || seconds > 30) {
          response.writeHead(400, headers);
          response.end(JSON.stringify({ error: "after must be non-negative, limit must be between 1 and 100, and seconds must be between 1 and 30" }));
          return;
        }
        const store = new ResearchStore(statePath);
        const integrity = store.verifyEventChain();
        if (integrity.status === "invalid") {
          store.close();
          response.writeHead(503, headers);
          response.end(JSON.stringify({ ok: false, integrity }));
          return;
        }
        const streamHeaders = { ...headers, "cache-control": "no-cache, no-transform", "connection": "keep-alive", "content-type": "text/event-stream; charset=utf-8" };
        response.writeHead(200, streamHeaders);
        response.write(`event: ready\ndata: ${JSON.stringify({ ok: true, after, integrity: integrity.status })}\n\n`);
        let cursor = after;
        let closed = false;
        const finish = () => {
          if (closed) return;
          closed = true;
          clearInterval(poll);
          clearTimeout(deadline);
          store.close();
          if (!response.writableEnded) response.end();
        };
        const flush = () => {
          if (closed) return;
          const events = store.eventFeed(cursor, limit);
          for (const event of events) {
            cursor = event.id;
            response.write(`event: activity\nid: ${event.id}\ndata: ${JSON.stringify(redactStructured(event))}\n\n`);
          }
        };
        const poll = setInterval(() => {
          if (response.destroyed || response.writableEnded) { finish(); return; }
          flush();
          response.write(`: heartbeat ${new Date().toISOString()}\n\n`);
        }, 250);
        const deadline = setTimeout(finish, seconds * 1_000);
        request.on("close", finish);
        response.on("close", finish);
        flush();
        return;
      }
      if (operatorTaskDetailPath && taskDetailMatch) {
        let taskId: string;
        try { taskId = decodeURIComponent(taskDetailMatch[1] ?? ""); } catch {
          response.writeHead(400, headers);
          response.end(JSON.stringify({ error: "task id must be valid URL encoding" }));
          return;
        }
        const query = new URL(request.url ?? "/tasks/task", "http://evidra.local").searchParams;
        const activityLimit = Number.parseInt(query.get("activityLimit") ?? "32", 10);
        const historyLimit = Number.parseInt(query.get("historyLimit") ?? "64", 10);
        if (!Number.isInteger(activityLimit) || activityLimit < 1 || activityLimit > 128 || !Number.isInteger(historyLimit) || historyLimit < 1 || historyLimit > 128) {
          response.writeHead(400, headers);
          response.end(JSON.stringify({ error: "activityLimit and historyLimit must be between 1 and 128" }));
          return;
        }
        const store = new ResearchStore(statePath);
        const task = store.queueTasks().find((entry) => entry.id === taskId);
        if (!task) {
          store.close();
          response.writeHead(404, headers);
          response.end(JSON.stringify({ error: `Unknown queue task '${taskId}'.` }));
          return;
        }
        const { claimToken: _claimToken, ...publicTask } = task;
        const detail = {
          task: publicTask,
          progress: store.queueProgress(taskId),
          readiness: store.taskReadiness(taskId),
          usage: store.queueUsageState(taskId),
          usageTotals: store.queueUsageTotals(taskId),
          checkpoint: store.queueCheckpoint(taskId),
          resume: store.queueResumeContext(taskId, Math.min(16, activityLimit)),
          lineage: store.taskLineage(taskId),
          children: store.queueChildSummary(taskId),
          activity: store.queueActivities(taskId, activityLimit),
          workProducts: store.queueWorkProducts(taskId, activityLimit),
          usageEntries: store.queueUsage(taskId, activityLimit),
          history: store.queueHistory(taskId, historyLimit),
        };
        const integrity = store.verifyEventChain();
        store.close();
        response.writeHead(integrity.status === "invalid" ? 503 : 200, headers);
        response.end(JSON.stringify({ ok: integrity.status !== "invalid", ...redactStructured(detail) as object, integrity: integrity.status }));
        return;
      }
      if (operatorAgentDetailPath && agentDetailMatch) {
        let role: string;
        try { role = decodeURIComponent(agentDetailMatch[1] ?? ""); } catch {
          response.writeHead(400, headers);
          response.end(JSON.stringify({ error: "agent role must be valid URL encoding" }));
          return;
        }
        const query = new URL(request.url ?? "/agents/role", "http://evidra.local").searchParams;
        const activityLimit = Number.parseInt(query.get("activityLimit") ?? "32", 10);
        const directiveLimit = Number.parseInt(query.get("directiveLimit") ?? "32", 10);
        const sessionLimit = Number.parseInt(query.get("sessionLimit") ?? "16", 10);
        if (![activityLimit, directiveLimit, sessionLimit].every((value) => Number.isInteger(value) && value >= 1 && value <= 128)) {
          response.writeHead(400, headers);
          response.end(JSON.stringify({ error: "activityLimit, directiveLimit, and sessionLimit must be between 1 and 128" }));
          return;
        }
        const store = new ResearchStore(statePath);
        const organizationEntry = agentOrganization(store).find((entry) => entry.role === role);
        if (!organizationEntry) {
          store.close();
          response.writeHead(404, headers);
          response.end(JSON.stringify({ error: `Unknown agent role '${role}'.` }));
          return;
        }
        const detail = {
          role: organizationEntry,
          control: store.agentPause(role) ?? null,
          directives: store.agentDirectives(role, directiveLimit),
          directiveOutcomes: store.agentDirectiveOutcomes(128).filter((entry) => entry.role === role).slice(-directiveLimit),
          activity: store.agentActivities({ role, limit: activityLimit }),
          sessions: store.agentSessions(128).filter((entry) => entry.role === role).slice(0, sessionLimit),
        };
        const integrity = store.verifyEventChain();
        store.close();
        response.writeHead(integrity.status === "invalid" ? 503 : 200, headers);
        response.end(JSON.stringify({ ok: integrity.status !== "invalid", ...redactStructured(detail) as object, integrity: integrity.status }));
        return;
      }
      if (operatorRoutineDetailPath && routineDetailMatch) {
        let routineId: string;
        try { routineId = decodeURIComponent(routineDetailMatch[1] ?? ""); } catch {
          response.writeHead(400, headers);
          response.end(JSON.stringify({ error: "routine id must be valid URL encoding" }));
          return;
        }
        const query = new URL(request.url ?? "/routines/routine", "http://evidra.local").searchParams;
        const runLimit = Number.parseInt(query.get("runLimit") ?? "16", 10);
        if (!Number.isInteger(runLimit) || runLimit < 1 || runLimit > 64) {
          response.writeHead(400, headers);
          response.end(JSON.stringify({ error: "runLimit must be between 1 and 64" }));
          return;
        }
        const store = new ResearchStore(statePath);
        const routine = store.routine(routineId);
        if (!routine) {
          store.close();
          response.writeHead(404, headers);
          response.end(JSON.stringify({ error: `Unknown routine '${routineId}'.` }));
          return;
        }
        const detail = {
          routine,
          runs: store.routineRuns(routineId).slice(0, runLimit),
          queue: store.queueTasks().filter((task) => task.payload && typeof task.payload === "object" && (task.payload as Record<string, unknown>).routineId === routineId).slice(0, 32).map((task) => {
            const { claimToken: _claimToken, ...publicTask } = task;
            return { ...publicTask, progress: store.queueProgress(task.id), readiness: store.taskReadiness(task.id) };
          }),
        };
        const integrity = store.verifyEventChain();
        store.close();
        response.writeHead(integrity.status === "invalid" ? 503 : 200, headers);
        response.end(JSON.stringify({ ok: integrity.status !== "invalid", ...redactStructured(detail) as object, integrity: integrity.status }));
        return;
      }
      if (operatorApprovalsPath) {
        const store = new ResearchStore(statePath);
        const items = approvalInbox(store, root);
        const integrity = store.verifyEventChain();
        store.close();
        response.writeHead(200, headers);
        response.end(JSON.stringify({ ok: integrity.status !== "invalid", items: redactStructured(items), integrity: integrity.status }));
        return;
      }
      if (operatorActivityPath) {
        const query = new URL(request.url ?? "/activity", "http://evidra.local").searchParams;
        const after = Number.parseInt(query.get("after") ?? "0", 10);
        const limit = Number.parseInt(query.get("limit") ?? "100", 10);
        if (!Number.isInteger(after) || after < 0 || !Number.isInteger(limit) || limit < 1 || limit > 200) { response.writeHead(400, headers); response.end(JSON.stringify({ error: "after must be a non-negative integer and limit must be between 1 and 200" })); return; }
        const store = new ResearchStore(statePath);
        const events = store.eventFeed(after, limit);
        const integrity = store.verifyEventChain();
        store.close();
        response.writeHead(200, headers);
        response.end(JSON.stringify({ ok: integrity.status !== "invalid", events, nextAfter: events.at(-1)?.id ?? after, hasMore: events.length === limit, integrity: integrity.status }));
        return;
      }
      if (operatorAgentDirectiveHistoryPath && agentDirectiveHistoryMatch) {
        let role: string;
        try { role = decodeURIComponent(agentDirectiveHistoryMatch[1] ?? ""); } catch {
          response.writeHead(400, headers);
          response.end(JSON.stringify({ error: "agent role must be valid URL encoding" }));
          return;
        }
        const query = new URL(request.url ?? "/agents/role/directives", "http://evidra.local").searchParams;
        const limit = Number.parseInt(query.get("limit") ?? "32", 10);
        if (!Number.isInteger(limit) || limit < 1 || limit > 128) { response.writeHead(400, headers); response.end(JSON.stringify({ error: "limit must be between 1 and 128" })); return; }
        const store = new ResearchStore(statePath);
        if (!agentOrganization(store).some((entry) => entry.role === role)) {
          store.close();
          response.writeHead(404, headers);
          response.end(JSON.stringify({ error: `Unknown agent role '${role}'.` }));
          return;
        }
        const directives = redactStructured(store.agentDirectives(role, limit));
        const integrity = store.verifyEventChain();
        store.close();
        response.writeHead(200, headers);
        response.end(JSON.stringify({ ok: integrity.status !== "invalid", role, directives, integrity: integrity.status }));
        return;
      }
      if (operatorOrganizationPath) {
        const store = new ResearchStore(statePath);
        const campaign = store.campaign();
        const organization = agentOrganization(store).map((agent) => ({
          ...agent,
          control: store.agentPause(agent.role) ?? null,
          pendingDirectives: store.pendingAgentDirectives(agent.role).length,
          directiveQueue: store.pendingAgentDirectives(agent.role).slice(0, 8).map((directive) => ({ id: directive.id, sourceRole: directive.sourceRole, scopeKey: directive.scopeKey, message: directive.message, createdAt: directive.createdAt })),
        }));
        const routines = store.routines().slice(0, 64).map((routine) => ({ id: routine.id, name: routine.name, mode: routine.mode, status: routine.status, goal: routine.goal, nextRunAt: routine.nextRunAt, triggerEvent: routine.triggerEvent ?? null, catchUpPolicy: routine.catchUpPolicy ?? "coalesce", pendingTriggers: routine.pendingTriggers ?? 0, droppedTriggers: routine.droppedTriggers ?? 0, lastRunAt: routine.lastRunAt, lastResult: routine.lastResult, lastError: routine.lastError, runCount: routine.runCount, maxRuns: routine.maxRuns }));
        const externalWorkers = store.externalWorkers();
        const integrity = store.verifyEventChain();
        const queueControl = store.queueControl();
        const project = store.project();
        const workspaceId = store.workspaceId();
        store.close();
        response.writeHead(200, headers);
        response.end(JSON.stringify({ ok: integrity.status !== "invalid", workspaceId, project: project ? { id: project.id, name: project.name, competitionId: project.competitionId } : null, campaign: campaign ?? null, organization, externalWorkers, routines, queueControl, integrity: integrity.status }));
        return;
      }
      if (operatorRoutinePath && routineControlMatch) {
        let routineId: string;
        try { routineId = decodeURIComponent(routineControlMatch[1] ?? ""); } catch {
          response.writeHead(400, headers);
          response.end(JSON.stringify({ error: "routine id must be valid URL encoding" }));
          return;
        }
        const store = new ResearchStore(statePath);
        try {
          const actionName = routineControlMatch[2];
          if (actionName === "trigger") {
            const result = store.triggerRoutineNow(routineId);
            response.writeHead(200, headers);
            response.end(JSON.stringify({ ok: true, id: result.routine.id, status: result.routine.status, nextRunAt: result.routine.nextRunAt, changed: result.changed, pendingTriggers: result.routine.pendingTriggers }));
            return;
          }
          if (actionName === "recover") {
            const before = store.routine(routineId);
            const routine = store.recoverStaleRoutine(routineId);
            if (!before) { response.writeHead(404, headers); response.end(JSON.stringify({ error: `Unknown routine '${routineId}'.` })); return; }
            if (!routine) { response.writeHead(409, headers); response.end(JSON.stringify({ error: `Routine '${routineId}' does not have an expired runner lease.` })); return; }
            response.writeHead(200, headers);
            response.end(JSON.stringify({ ok: true, id: routine.id, status: routine.status, changed: true, nextRunAt: routine.nextRunAt }));
            return;
          }
          if (actionName === "catch-up") {
            const catchUpPolicy = new URL(request.url ?? "/", "http://evidra.local").searchParams.get("policy");
            if (catchUpPolicy !== "coalesce" && catchUpPolicy !== "replay") {
              response.writeHead(400, headers);
              response.end(JSON.stringify({ error: "catch-up policy must be supplied as ?policy=coalesce or ?policy=replay" }));
              return;
            }
            const before = store.routine(routineId);
            const routine = store.setRoutineCatchUpPolicy(routineId, catchUpPolicy);
            response.writeHead(200, headers);
            response.end(JSON.stringify({ ok: true, id: routine.id, status: routine.status, catchUpPolicy: routine.catchUpPolicy, pendingTriggers: routine.pendingTriggers, changed: before?.catchUpPolicy !== routine.catchUpPolicy }));
            return;
          }
          const action = actionName === "pause" ? "paused" : "active";
          const before = store.routine(routineId);
          const routine = store.setRoutineStatus(routineId, action);
          response.writeHead(200, headers);
          response.end(JSON.stringify({ ok: true, id: routine.id, status: routine.status, nextRunAt: routine.nextRunAt, changed: before?.status !== routine.status }));
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          response.writeHead(message.startsWith("Unknown routine") ? 404 : 409, headers);
          response.end(JSON.stringify({ error: message }));
        } finally {
          store.close();
        }
        return;
      }
      if (operatorAgentPath && agentControlMatch) {
        let role: string;
        try { role = decodeURIComponent(agentControlMatch[1] ?? ""); } catch {
          response.writeHead(400, headers);
          response.end(JSON.stringify({ error: "agent role must be valid URL encoding" }));
          return;
        }
        const action = agentControlMatch[2];
        const store = new ResearchStore(statePath);
        try {
          if (!agentOrganization(store).some((entry) => entry.role === role)) {
            response.writeHead(404, headers);
            response.end(JSON.stringify({ error: `Unknown agent role '${role}'.` }));
            return;
          }
          if (action === "resume" && store.agentPause(role)?.terminated) {
            response.writeHead(409, headers);
            response.end(JSON.stringify({ error: `Role '${role}' is terminated; revive it first.` }));
            return;
          }
          let changed = false;
          if (action === "pause" || action === "resume") changed = store.setAgentPause(role, action === "pause", `${remoteActor}: remote operator request`);
          else {
            changed = store.setAgentTermination(role, action === "terminate", `${remoteActor}: remote operator ${action} request`);
            if (action === "revive") changed = store.setAgentPause(role, false, `${remoteActor}: remote operator revive request`) || changed;
          }
          const control = store.agentPause(role);
          response.writeHead(200, headers);
          response.end(JSON.stringify({ ok: true, role, action, changed, control: control ?? null }));
        } finally {
          store.close();
        }
        return;
      }
      if (operatorApprovalControlPath && approvalControlMatch) {
        let taskId: string;
        try { taskId = decodeURIComponent(approvalControlMatch[2] ?? ""); } catch {
          response.writeHead(400, headers);
          response.end(JSON.stringify({ error: "approval id must be valid URL encoding" }));
          return;
        }
        const approval = approvalControlMatch[3] === "approve" ? "approved" : "rejected";
        const store = new ResearchStore(statePath);
        if (approvalControlMatch[1] === "queue-task") {
          const changed = store.setTaskApproval(taskId, approval, `${remoteActor}: remote operator ${approval === "approved" ? "approval" : "rejection"}`, remoteActor);
          const task = store.queueTasks().find((entry) => entry.id === taskId);
          store.close();
          if (!task) { response.writeHead(404, headers); response.end(JSON.stringify({ error: `Unknown queue task '${taskId}'.` })); return; }
          response.writeHead(changed || task.approvalStatus === approval ? 200 : 409, headers);
          response.end(JSON.stringify({ ok: changed || task.approvalStatus === approval, id: taskId, status: task.approvalStatus, changed }));
          return;
        }
        if (!agentOrganization(store).some((entry) => entry.role === taskId)) {
          store.close();
          response.writeHead(404, headers);
          response.end(JSON.stringify({ error: `Unknown agent role '${taskId}'.` }));
          return;
        }
        let changed: boolean;
        try {
          changed = approval === "approved"
            ? store.setAgentRoleAdmission(taskId, true, `${remoteActor}: remote operator approval`)
            : store.rejectAgentRoleAdmission(taskId, `${remoteActor}: remote operator rejection`);
        } catch (error) {
          store.close();
          response.writeHead(409, headers);
          response.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
          return;
        }
        const status = store.agentRoleAdmissionStatus(taskId);
        store.close();
        response.writeHead(200, headers);
        response.end(JSON.stringify({ ok: true, id: taskId, status, changed }));
        return;
      }
      if (request.method !== "POST" || (request.url !== "/events" && !taskPath && !operatorAgentMessagePath && !operatorAgentDirectiveCancelPath && !operatorAttentionAckPath && !operatorTaskControlPath && !operatorTaskAssignPath && !operatorTaskRecoveryPath && !operatorControllerControlPath)) { response.writeHead(404, headers); response.end(JSON.stringify({ error: "POST /events, /tasks/claim, /tasks/heartbeat, /tasks/checkpoint, /tasks/delegate, /tasks/activity, /tasks/usage, /tasks/complete, /tasks/release, /tasks/note, /tasks/cancel, /queue/pause, /queue/resume, /attention/ack, /attention/unack, POST /tasks/:id/pause|resume, POST /tasks/:id/assign, POST /tasks/:id/recover, POST /controller/pause|resume|stop, /routines/:id/pause, /routines/:id/resume, /routines/:id/trigger, /routines/:id/recover, /routines/:id/catch-up, /agents/:role/pause, /agents/:role/resume, /agents/:role/terminate, /agents/:role/revive, POST /agents/:role/message, POST /agents/:role/directives/:id/cancel, GET /agents/:role, GET /agents/:role/directives, POST /approvals/queue-task/:id/approve|reject, GET /approvals, GET /queue/status, GET /tasks/:id, GET /attention, GET /activity, GET /activity/stream, GET /routines/:id, GET /organization, GET /capabilities, or GET /health are supported" })); return; }
      let body = "";
      let rejected = false;
      request.setEncoding("utf8");
      request.on("data", (chunk: string) => {
        if (rejected) return;
        body += chunk;
        if (Buffer.byteLength(body, "utf8") > 64_000) { rejected = true; response.writeHead(413, headers); response.end(JSON.stringify({ error: "request body too large" })); request.destroy(); }
      });
      request.on("end", () => {
        if (rejected) return;
        try {
          const parsed = JSON.parse(body) as { type?: unknown; payload?: unknown; checkpoint?: unknown; child?: unknown; source?: unknown; idempotencyKey?: unknown; claimToken?: unknown; availableAt?: unknown; reason?: unknown; workerId?: unknown; taskId?: unknown; kinds?: unknown; capabilities?: unknown; capacity?: unknown; status?: unknown; kind?: unknown; message?: unknown; scopeKey?: unknown; metadata?: unknown; inputTokens?: unknown; outputTokens?: unknown; costUsd?: unknown; provider?: unknown; model?: unknown; id?: unknown; fingerprint?: unknown; note?: unknown; assigneeId?: unknown; route?: unknown; catchUpPolicy?: unknown };
          if (operatorControllerControlPath && controllerControlMatch) {
            const action = controllerControlMatch[1] as "pause" | "resume" | "stop";
            const store = new ResearchStore(statePath);
            const before = store.controllerLease();
            const lease = store.requestControllerAction(action, remoteActor);
            if (!lease) {
              store.close();
              response.writeHead(409, headers);
              response.end(JSON.stringify({ error: "No live controller lease is available." }));
              return;
            }
            store.close();
            response.writeHead(200, headers);
            response.end(JSON.stringify({ ok: true, action, changed: before?.requestedAction !== action, controllerId: lease.controllerId, status: lease.status, requestedAction: lease.requestedAction }));
            return;
          }
          if (operatorTaskControlPath && taskControlMatch) {
            let taskId: string;
            try { taskId = decodeURIComponent(taskControlMatch[1] ?? ""); } catch { response.writeHead(400, headers); response.end(JSON.stringify({ error: "task id must be valid URL encoding" })); return; }
            const store = new ResearchStore(statePath);
            const before = store.queueTasks().find((task) => task.id === taskId);
            const action = taskControlMatch[2];
            const changed = action === "pause"
              ? store.pauseTask(taskId, typeof parsed.reason === "string" ? `${remoteActor}: ${parsed.reason}` : `${remoteActor}: remote operator paused task`, remoteActor)
              : store.resumeTask(taskId, remoteActor);
            const after = store.queueTasks().find((task) => task.id === taskId);
            const progress = after ? store.queueProgress(taskId) : undefined;
            store.close();
            response.writeHead(changed ? 200 : before ? 409 : 404, headers);
            response.end(JSON.stringify(changed ? { ok: true, taskId, action, status: after?.status ?? (action === "pause" ? "paused" : "queued"), progress: progress ?? null } : { ok: false, taskId, error: before ? `task is not ${action === "pause" ? "queued or running" : "paused"}` : "task not found" }));
            return;
          }
          if (operatorTaskRecoveryPath && taskRecoveryMatch) {
            let taskId: string;
            try { taskId = decodeURIComponent(taskRecoveryMatch[1] ?? ""); } catch { response.writeHead(400, headers); response.end(JSON.stringify({ error: "task id must be valid URL encoding" })); return; }
            const route = typeof parsed.route === "string" ? parsed.route.trim() : "";
            const note = typeof parsed.note === "string" ? parsed.note.trim() : "remote operator selected a changed recovery route";
            if (!route) { response.writeHead(400, headers); response.end(JSON.stringify({ error: "route is required and must materially change the failed task path" })); return; }
            const store = new ResearchStore(statePath);
            try {
              const task = store.recoverFailedTask(taskId, route, `${remoteActor}: ${note}`);
              const progress = store.queueProgress(taskId);
              store.close();
              response.writeHead(200, headers);
              const { claimToken: _claimToken, ...publicTask } = task;
              response.end(JSON.stringify({ ok: true, task: redactStructured(publicTask), progress: progress ?? null }));
            } catch (error) {
              const before = store.queueTasks().find((entry) => entry.id === taskId);
              store.close();
              response.writeHead(before ? 409 : 404, headers);
              response.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
            }
            return;
          }
          if (operatorTaskAssignPath && taskAssignMatch) {
            let taskId: string;
            try { taskId = decodeURIComponent(taskAssignMatch[1] ?? ""); } catch { response.writeHead(400, headers); response.end(JSON.stringify({ error: "task id must be valid URL encoding" })); return; }
            const rawAssignee = parsed.assigneeId;
            const assigneeId = rawAssignee === null || rawAssignee === undefined || rawAssignee === "" ? null : typeof rawAssignee === "string" ? rawAssignee.trim().slice(0, 200) : "";
            if (rawAssignee !== null && rawAssignee !== undefined && assigneeId === "") throw new Error("assigneeId must be a non-empty string or null.");
            const store = new ResearchStore(statePath);
            if (assigneeId && !agentOrganization(store).some((entry) => entry.role === assigneeId) && !store.externalWorkers(256).some((worker) => worker.workerId === assigneeId)) {
              store.close();
              response.writeHead(409, headers);
              response.end(JSON.stringify({ error: `Unknown or inadmissible assignee '${assigneeId}'.` }));
              return;
            }
            const before = store.queueTasks().find((task) => task.id === taskId);
            const changed = store.assignTask(taskId, assigneeId, remoteActor);
            const after = store.queueTasks().find((task) => task.id === taskId);
            store.close();
            response.writeHead(changed ? 200 : before ? 409 : 404, headers);
            response.end(JSON.stringify(changed ? { ok: true, taskId, assigneeId, status: after?.status ?? null } : { ok: false, taskId, error: before ? "task is not queued or failed" : "task not found" }));
            return;
          }
          if (operatorAttentionAckPath) {
            const itemId = typeof parsed.id === "string" ? parsed.id.trim().slice(0, 240) : "";
            if (!itemId) throw new Error("Attention acknowledgement requires an id.");
            const store = new ResearchStore(statePath);
            if (request.url === "/attention/unack") {
              const changed = store.clearAttentionAcknowledgement(itemId, remoteActor);
              store.close();
              response.writeHead(200, headers);
              response.end(JSON.stringify({ ok: true, id: itemId, changed }));
              return;
            }
            const currentItem = operatorAttention(store, root).items.find((item) => item.id === itemId);
            const existing = store.attentionAcknowledgement(itemId);
            const suppliedFingerprint = typeof parsed.fingerprint === "string" ? parsed.fingerprint.trim() : "";
            const fingerprint = suppliedFingerprint || (currentItem ? attentionFingerprint(currentItem) : existing?.fingerprint || "");
            if (!fingerprint || (currentItem && fingerprint !== attentionFingerprint(currentItem))) {
              store.close();
              response.writeHead(currentItem ? 409 : 404, headers);
              response.end(JSON.stringify({ error: currentItem ? "attention item changed; refresh before acknowledging" : `Unknown attention item '${itemId}'.` }));
              return;
            }
            const acknowledgement = store.acknowledgeAttention(itemId, fingerprint, remoteActor, typeof parsed.note === "string" ? parsed.note : null);
            store.close();
            response.writeHead(200, headers);
            response.end(JSON.stringify({ ok: true, id: itemId, changed: acknowledgement.changed, acknowledgement: redactStructured(acknowledgement.acknowledgement) }));
            return;
          }
          if (operatorAgentDirectiveCancelPath && agentDirectiveCancelMatch) {
            let role: string;
            try { role = decodeURIComponent(agentDirectiveCancelMatch[1] ?? ""); } catch {
              response.writeHead(400, headers);
              response.end(JSON.stringify({ error: "agent role must be valid URL encoding" }));
              return;
            }
            const directiveId = Number.parseInt(agentDirectiveCancelMatch[2] ?? "", 10);
            const store = new ResearchStore(statePath);
            const directive = store.agentDirectives(role, 128).find((entry) => entry.id === directiveId);
            if (!directive) {
              store.close();
              response.writeHead(404, headers);
              response.end(JSON.stringify({ error: `Unknown directive '${directiveId}' for role '${role}'.` }));
              return;
            }
            const changed = directive.cancelledAt === null ? store.cancelAgentDirective(directiveId, `${remoteActor}: remote operator cancellation`) : false;
            store.close();
            response.writeHead(200, headers);
            response.end(JSON.stringify({ ok: true, id: directiveId, role, changed, cancelled: changed || directive.cancelledAt !== null }));
            return;
          }
          if (operatorAgentMessagePath && agentMessageMatch) {
            let role: string;
            try { role = decodeURIComponent(agentMessageMatch[1] ?? ""); } catch {
              response.writeHead(400, headers);
              response.end(JSON.stringify({ error: "agent role must be valid URL encoding" }));
              return;
            }
            const message = typeof parsed.message === "string" ? parsed.message.trim() : "";
            const scopeKey = parsed.scopeKey === undefined ? null : typeof parsed.scopeKey === "string" ? parsed.scopeKey.trim().slice(0, 200) || null : null;
            if (!message || message.length > 4_000) throw new Error("Agent messages require a message of 1–4,000 characters.");
            const store = new ResearchStore(statePath);
            try {
              if (!agentOrganization(store).some((entry) => entry.role === role)) {
                response.writeHead(404, headers);
                response.end(JSON.stringify({ error: `Unknown agent role '${role}'.` }));
                return;
              }
              const existing = store.pendingAgentDirectives(role, scopeKey).some((entry) => entry.sourceRole === remoteActor && entry.message === message);
              const directive = store.enqueueAgentDirectiveOnce(role, message, scopeKey, remoteActor);
              response.writeHead(existing ? 200 : 201, headers);
              response.end(JSON.stringify({ ok: true, idempotent: existing, directive }));
            } finally {
              store.close();
            }
            return;
          }
          if (taskPath) {
            if (taskPath === "/queue/pause" || taskPath === "/queue/resume") {
              const store = new ResearchStore(statePath);
              const before = store.queueControl();
              taskPath === "/queue/pause"
                ? store.setQueuePaused(true, `${remoteActor}: ${typeof parsed.reason === "string" ? parsed.reason : "remote operator paused queue"}`)
                : store.setQueuePaused(false);
              const current = store.queueControl();
              store.close();
              response.writeHead(200, headers);
              response.end(JSON.stringify({ ok: true, paused: current.paused, reason: current.reason, changed: before.paused !== current.paused || before.reason !== current.reason }));
              return;
            }
            if (taskPath === "/tasks/note") {
              const taskId = typeof parsed.taskId === "string" ? parsed.taskId.trim() : "";
              const message = typeof parsed.message === "string" ? parsed.message.trim() : "";
              const idempotencyKey = parsed.idempotencyKey === undefined ? undefined : typeof parsed.idempotencyKey === "string" ? parsed.idempotencyKey.trim() : "";
              if (!taskId || taskId.length > 200) throw new Error("Task notes require a taskId of 1–200 characters.");
              if (!message || message.length > 2_000) throw new Error("Task notes require a message of 1–2,000 characters.");
              if (parsed.idempotencyKey !== undefined && (!idempotencyKey || idempotencyKey.length > 200)) throw new Error("Task note idempotencyKey must be a non-empty string of at most 200 characters.");
              const store = new ResearchStore(statePath);
              const note = store.recordQueueOperatorNote({ taskId, message, idempotencyKey, actorId: remoteActor });
              const exists = store.queueTasks().some((task) => task.id === taskId);
              const progress = note.recorded ? store.queueProgress(taskId) : undefined;
              store.close();
              response.writeHead(note.recorded ? 200 : note.conflict ? 409 : exists ? 409 : 404, headers);
              response.end(JSON.stringify(note.recorded ? { ok: true, idempotent: note.idempotent, taskId, progress: progress ?? null } : { ok: false, taskId, error: note.conflict ? "idempotency key conflicts with an existing note" : exists ? "note could not be recorded" : "task not found" }));
              return;
            }
            if (taskPath === "/tasks/cancel") {
              const taskId = typeof parsed.taskId === "string" ? parsed.taskId.trim() : "";
              const reason = typeof parsed.reason === "string" ? parsed.reason.trim().slice(0, 400) : "remote operator cancelled task";
              if (!taskId || taskId.length > 200) throw new Error("Task cancellation requires a taskId of 1–200 characters.");
              const store = new ResearchStore(statePath);
              const before = store.queueTasks().find((task) => task.id === taskId);
              const cancelled = before ? store.cancelTask(taskId, reason || "remote operator cancelled task", remoteActor) : false;
              const after = store.queueTasks().find((task) => task.id === taskId);
              const progress = cancelled ? store.queueProgress(taskId) : undefined;
              store.close();
              response.writeHead(cancelled ? 200 : before ? 409 : 404, headers);
              response.end(JSON.stringify(cancelled ? { ok: true, taskId, status: after?.status ?? "cancelled", progress: progress ?? null } : { ok: false, taskId, error: before ? "task is already terminal" : "task not found" }));
              return;
            }
            const workerId = typeof parsed.workerId === "string" ? parsed.workerId.trim() : "";
            if (!workerId || workerId.length > 200) throw new Error("Task requests require a workerId of 1–200 characters.");
            if (workerTokens.size && (headerWorkerId !== workerId || !scopedWorkerAuthenticated)) {
              response.writeHead(401, headers);
              response.end(JSON.stringify({ error: "task workerId does not match authenticated scoped worker" }));
              return;
            }
            if (workerScopes.size && !workerScopes.has(workerId)) {
              response.writeHead(403, headers);
              response.end(JSON.stringify({ error: "worker has no assigned task scope" }));
              return;
            }
            if (workerCapabilities.size && !workerCapabilities.has(workerId)) {
              response.writeHead(403, headers);
              response.end(JSON.stringify({ error: "worker has no configured capability allowlist" }));
              return;
            }
            const workerAllowedKinds = workerScopes.get(workerId);
            const workerAllowedCapabilities = workerCapabilities.get(workerId);
            const permitsKind = (kind: string): boolean => !workerAllowedKinds || workerAllowedKinds.includes(kind);
            const store = new ResearchStore(statePath);
            if (taskPath === "/tasks/claim") {
              const admission = store.externalWorkerAdmission(workerId);
              if (!admission.allowed) {
                store.close();
                response.writeHead(403, headers);
                response.end(JSON.stringify({ error: "worker admission required", reason: admission.reason }));
                return;
              }
              const queueControl = store.queueControl();
              if (queueControl.paused) {
                store.close();
                response.writeHead(409, headers);
                response.end(JSON.stringify({ error: "queue paused", reason: queueControl.reason }));
                return;
              }
              const kinds = parsed.kinds === undefined ? undefined : Array.isArray(parsed.kinds) && parsed.kinds.length <= 16 && parsed.kinds.every((kind) => typeof kind === "string" && kind.length <= 120) ? parsed.kinds as string[] : undefined;
              if (parsed.kinds !== undefined && !kinds) throw new Error("kinds must be an array of at most 16 strings.");
              const capabilities = parsed.capabilities === undefined ? undefined : Array.isArray(parsed.capabilities) && parsed.capabilities.length <= 32 && parsed.capabilities.every((capability) => typeof capability === "string" && /^[a-zA-Z0-9_.:-]{1,120}$/.test(capability.trim())) ? [...new Set((parsed.capabilities as string[]).map((capability) => capability.trim().toLowerCase()))] : undefined;
              if (parsed.capabilities !== undefined && !capabilities) throw new Error("capabilities must be an array of at most 32 simple names.");
              const requestedCapacity = parsed.capacity === undefined || parsed.capacity === null ? undefined : typeof parsed.capacity === "number" && Number.isInteger(parsed.capacity) && parsed.capacity >= 1 && parsed.capacity <= 64 ? parsed.capacity : undefined;
              if (parsed.capacity !== undefined && parsed.capacity !== null && requestedCapacity === undefined) throw new Error("capacity must be an integer from 1 to 64.");
              if (allowedTaskKinds && kinds?.some((kind) => !allowedTaskKinds.includes(kind))) throw new Error("Requested task kind is outside this worker bridge's allowed scope.");
              if (kinds?.some((kind) => !permitsKind(kind))) { store.close(); throw new Error("Requested task kind is outside this worker's assigned scope."); }
              const scopedKinds = workerAllowedKinds ? (allowedTaskKinds ? workerAllowedKinds.filter((kind) => allowedTaskKinds.includes(kind)) : workerAllowedKinds) : allowedTaskKinds;
              const advertisedCapabilities = capabilities ?? store.externalWorkerCapabilities(workerId);
              const effectiveCapabilities = advertisedCapabilities ?? workerAllowedCapabilities;
              if (workerAllowedCapabilities && effectiveCapabilities?.some((capability) => !workerAllowedCapabilities.includes(capability))) {
                store.close();
                response.writeHead(403, headers);
                response.end(JSON.stringify({ error: "worker requested a capability outside its configured allowlist" }));
                return;
              }
              const dispatch = store.externalWorkerDispatchCapacity(workerId);
              if (dispatch.limit !== null && requestedCapacity !== undefined && requestedCapacity > dispatch.limit) {
                store.close();
                throw new Error(`requested capacity ${requestedCapacity} exceeds the worker heartbeat capacity ${dispatch.limit}`);
              }
              const capacity = requestedCapacity ?? dispatch.limit;
              const task = store.claimNextTask(kinds ?? scopedKinds, workerId, effectiveCapabilities, capacity);
              const blockedApprovals = task ? [] : store.queueTasks("queued")
                .filter((candidate) => ["pending", "rejected"].includes(candidate.approvalStatus))
                .filter((candidate) => !scopedKinds || scopedKinds.includes(candidate.kind))
                .slice(0, 16)
                .map((candidate) => ({ id: candidate.id, kind: candidate.kind, status: candidate.approvalStatus, reason: candidate.approvalReason }));
              const taskWithProgress = task ? { ...task, progress: store.queueProgress(task.id) } : null;
              const resume = task ? store.queueResumeContext(task.id) : null;
              const afterDispatch = store.externalWorkerDispatchCapacity(workerId);
              store.close();
              response.writeHead(200, headers);
              response.end(JSON.stringify({ ok: true, task: taskWithProgress, resume, blockedApprovals, capacity: { limit: afterDispatch.limit, active: afterDispatch.active, available: afterDispatch.available } }));
              return;
            }
            const taskId = typeof parsed.taskId === "string" ? parsed.taskId.trim() : "";
            if (!taskId || taskId.length > 200) throw new Error("Task requests require a taskId of 1–200 characters.");
            const claimToken = typeof parsed.claimToken === "string" ? parsed.claimToken.trim().slice(0, 200) : "";
            if (taskPath === "/tasks/delegate") {
              const parent = store.queueTasks().find((task) => task.id === taskId);
              if (!parent || !permitsKind(parent.kind)) {
                store.close();
                response.writeHead(403, headers);
                response.end(JSON.stringify({ error: "parent task is outside this worker's assigned scope" }));
                return;
              }
              if (parent.status !== "running" || parent.ownerId !== workerId) {
                store.close();
                response.writeHead(409, headers);
                response.end(JSON.stringify({ error: "worker does not own a live parent claim" }));
                return;
              }
              if (parent.claimToken && !claimToken) throw new Error("claimToken is required for delegated work");
              if (parent.claimToken && claimToken !== parent.claimToken) {
                store.close();
                response.writeHead(409, headers);
                response.end(JSON.stringify({ error: "claimToken does not match the live parent claim" }));
                return;
              }
              if (!parsed.child || typeof parsed.child !== "object" || Array.isArray(parsed.child)) throw new Error("Delegation requires a child task object.");
              const child = parsed.child as Record<string, unknown>;
              const childId = typeof child.id === "string" ? child.id.trim() : "";
              const childKind = typeof child.kind === "string" ? child.kind.trim() : "";
              const priority = typeof child.priority === "number" ? child.priority : Number(child.priority);
              if (!childId || childId.length > 200 || childId === parent.id) throw new Error("Delegated task id must be unique, 1–200 characters, and differ from its parent.");
              if (!childKind || childKind.length > 120 || !permitsKind(childKind)) {
                store.close();
                response.writeHead(403, headers);
                response.end(JSON.stringify({ error: "delegated task kind is outside this worker's assigned scope" }));
                return;
              }
              if (!Number.isFinite(priority) || priority < -1_000_000 || priority > 1_000_000) throw new Error("Delegated task priority must be a finite number between -1000000 and 1000000.");
              const dependsOn = child.dependsOn === undefined ? [] : child.dependsOn;
              if (!Array.isArray(dependsOn) || dependsOn.length > 32 || dependsOn.some((entry) => typeof entry !== "string" || entry.trim().length === 0 || entry.length > 200)) throw new Error("Delegated task dependsOn must contain at most 32 task IDs.");
              const capabilities = child.requiredCapabilities === undefined ? [] : child.requiredCapabilities;
              if (!Array.isArray(capabilities) || capabilities.length > 32 || capabilities.some((entry) => typeof entry !== "string" || !/^[a-zA-Z0-9_.:-]{1,120}$/.test(entry.trim()))) throw new Error("Delegated task requiredCapabilities must contain at most 32 simple names.");
              const labels = child.labels === undefined ? [] : child.labels;
              if (!Array.isArray(labels) || labels.length > 24 || labels.some((entry) => typeof entry !== "string" || !/^[a-zA-Z0-9_.:-]{1,64}$/.test(entry.trim()))) throw new Error("Delegated task labels must contain at most 24 simple names.");
              const rawPayload = child.payload === undefined ? {} : parseExternalEventPayload(JSON.stringify(child.payload));
              const parentPayload = parent.payload && typeof parent.payload === "object" && !Array.isArray(parent.payload) ? parent.payload as Record<string, unknown> : {};
              const parentCampaign = parentPayload.campaign && typeof parentPayload.campaign === "object" && !Array.isArray(parentPayload.campaign) ? parentPayload.campaign as Record<string, unknown> : {};
              const parentCampaignStartedAt = typeof parentPayload.campaignStartedAt === "string"
                ? parentPayload.campaignStartedAt
                : typeof parentCampaign.startedAt === "string" ? parentCampaign.startedAt : undefined;
              const childPayload = rawPayload && typeof rawPayload === "object" && !Array.isArray(rawPayload) ? rawPayload as Record<string, unknown> : {};
              const childCampaignStartedAt = typeof childPayload.campaignStartedAt === "string" ? childPayload.campaignStartedAt : undefined;
              if (parentCampaignStartedAt && childCampaignStartedAt && childCampaignStartedAt !== parentCampaignStartedAt) throw new Error("Delegated work cannot escape its parent campaign run.");
              const payload = { ...childPayload, ...(parentCampaignStartedAt ? { campaignStartedAt: parentCampaignStartedAt } : {}) };
              const normalizedCapabilities = [...new Set((capabilities as string[]).map((entry) => entry.trim().toLowerCase()))].sort();
              const normalizedLabels = [...new Set((labels as string[]).map((entry) => entry.trim().toLowerCase()))].sort();
              const childTokenBudget = typeof child.tokenBudget === "number" ? child.tokenBudget : null;
              const childCostBudget = typeof child.costBudgetUsd === "number" ? child.costBudgetUsd : null;
              const childRequiresApproval = child.requiresApproval === true;
              const childApprovalReason = childRequiresApproval && typeof child.approvalReason === "string" ? child.approvalReason.trim().slice(0, 500) || "operator approval required" : null;
              const childDeadline = typeof child.deadlineAt === "string" ? child.deadlineAt : null;
              const existing = store.queueTasks().find((task) => task.id === childId);
              if (existing) {
                const sameDelegation = existing.parentTaskId === parent.id
                  && existing.kind === childKind
                  && existing.priority === priority
                  && JSON.stringify(existing.payload) === JSON.stringify(payload)
                  && JSON.stringify(existing.requiredCapabilities) === JSON.stringify(normalizedCapabilities)
                  && JSON.stringify(existing.labels) === JSON.stringify(normalizedLabels)
                  && existing.tokenBudget === childTokenBudget
                  && existing.costBudgetUsd === childCostBudget
                  && existing.approvalStatus === (childRequiresApproval ? "pending" : "none")
                  && existing.approvalReason === childApprovalReason
                  && existing.deadlineAt === childDeadline;
                store.close();
                response.writeHead(sameDelegation ? 200 : 409, headers);
                response.end(JSON.stringify(sameDelegation
                  ? { ok: true, idempotent: true, task: existing }
                  : { error: "delegated task id already exists with different work", taskId: childId }));
                return;
              }
              const created = store.enqueueTask({
                id: childId,
                kind: childKind,
                priority,
                payload,
                parentTaskId: parent.id,
                goalId: parent.goalId,
                dependsOn: dependsOn as string[],
                requiredCapabilities: normalizedCapabilities,
                labels: normalizedLabels,
                tokenBudget: childTokenBudget,
                costBudgetUsd: childCostBudget,
                requiresApproval: childRequiresApproval,
                approvalReason: childApprovalReason,
                deadlineAt: childDeadline,
              });
              if (!created) {
                store.close();
                response.writeHead(409, headers);
                response.end(JSON.stringify({ error: "delegated task id already exists", taskId: childId }));
                return;
              }
              store.appendEvent("queue.delegated", { taskId: childId, parentTaskId: parent.id, parentOwnerId: workerId, kind: childKind });
              const delegated = store.queueTasks().find((task) => task.id === childId);
              store.close();
              response.writeHead(201, headers);
              response.end(JSON.stringify({ ok: true, task: delegated ?? null }));
              return;
            }
            if (taskPath === "/tasks/release") {
              const currentTask = store.queueTasks().find((task) => task.id === taskId);
              if (!currentTask || !permitsKind(currentTask.kind)) {
                store.close();
                response.writeHead(403, headers);
                response.end(JSON.stringify({ error: "task is outside this worker's assigned scope" }));
                return;
              }
              if (currentTask.claimToken && !claimToken) throw new Error("claimToken is required for this task lease.");
              const availableAt = typeof parsed.availableAt === "string" ? parsed.availableAt : new Date().toISOString();
              const released = store.releaseClaimedTask(taskId, workerId, availableAt, claimToken || undefined, typeof parsed.reason === "string" ? parsed.reason : undefined);
              const currentStatus = store.queueTasks().find((task) => task.id === taskId)?.status ?? null;
              const progress = store.queueProgress(taskId);
              store.close();
              response.writeHead(released ? 200 : 409, headers);
              response.end(JSON.stringify({ ok: released, taskId, currentStatus, progress: progress ?? null }));
              return;
            }
            if (taskPath === "/tasks/heartbeat") {
              const currentTask = store.queueTasks().find((task) => task.id === taskId);
              if (!currentTask || !permitsKind(currentTask.kind)) {
                store.close();
                response.writeHead(403, headers);
                response.end(JSON.stringify({ error: "task is outside this worker's assigned scope" }));
                return;
              }
              if (currentTask.claimToken && !claimToken) {
                store.close();
                response.writeHead(409, headers);
                response.end(JSON.stringify({ error: "claimToken is required for this task lease" }));
                return;
              }
              const accepted = store.heartbeatTask(taskId, workerId, claimToken || undefined);
              const status = store.queueTasks().find((task) => task.id === taskId);
              const cancellation = status?.payload && typeof status.payload === "object" && !Array.isArray(status.payload) && (status.payload as Record<string, unknown>).cancellation && typeof (status.payload as Record<string, unknown>).cancellation === "object"
                ? (status.payload as Record<string, unknown>).cancellation
                : undefined;
              const progress = store.queueProgress(taskId);
              store.close();
              response.writeHead(accepted ? 200 : 409, headers);
              response.end(JSON.stringify({ ok: accepted, taskId, status: status?.status ?? null, progress: progress ?? null, ...(cancellation ? { cancellation } : {}) }));
              return;
            }
            if (taskPath === "/tasks/checkpoint") {
              const currentTask = store.queueTasks().find((task) => task.id === taskId);
              if (!currentTask || !permitsKind(currentTask.kind)) {
                store.close();
                response.writeHead(403, headers);
                response.end(JSON.stringify({ error: "task is outside this worker's assigned scope" }));
                return;
              }
              if (currentTask.status !== "running" || currentTask.ownerId !== workerId) {
                store.close();
                response.writeHead(409, headers);
                response.end(JSON.stringify({ error: "worker does not own a live claim for this task" }));
                return;
              }
              if (currentTask.claimToken && !claimToken) throw new Error("claimToken is required for this task lease");
              const checkpoint = parsed.checkpoint === undefined ? parsed.payload : parsed.checkpoint;
              if (checkpoint === undefined) throw new Error("Task checkpoint requires checkpoint or payload.");
              const recorded = store.checkpointClaimedTask(taskId, workerId, parseExternalEventPayload(JSON.stringify(checkpoint)), claimToken || undefined);
              const progress = store.queueProgress(taskId);
              store.close();
              response.writeHead(recorded ? 200 : 409, headers);
              response.end(JSON.stringify({ ok: recorded, taskId, progress: progress ?? null }));
              return;
            }
            if (taskPath === "/tasks/activity") {
              const currentTask = store.queueTasks().find((task) => task.id === taskId);
              if (!currentTask || !permitsKind(currentTask.kind)) {
                store.close();
                response.writeHead(403, headers);
                response.end(JSON.stringify({ error: "task is outside this worker's assigned scope" }));
                return;
              }
              if (currentTask.status !== "running" || currentTask.ownerId !== workerId) {
                store.close();
                response.writeHead(409, headers);
                response.end(JSON.stringify({ error: "worker does not own a live claim for this task" }));
                return;
              }
              if (currentTask.claimToken && !claimToken) {
                store.close();
                response.writeHead(409, headers);
                response.end(JSON.stringify({ error: "claimToken is required for this task lease" }));
                return;
              }
              const activityKind = parsed.kind;
              const message = typeof parsed.message === "string" ? parsed.message : "";
              if (!(typeof activityKind === "string" && ["started", "progress", "blocked", "comment", "handoff", "completed", "failed"].includes(activityKind)) || !message.trim()) throw new Error("Task activity requires a valid kind and non-empty message.");
              const recorded = store.recordQueueActivity({ taskId, actorId: workerId, claimToken: claimToken || undefined, kind: activityKind as import("./core/store.js").QueueActivityKind, message, metadata: parsed.metadata === undefined ? undefined : parseExternalEventPayload(JSON.stringify(parsed.metadata)) });
              const progress = recorded ? store.queueProgress(taskId) : undefined;
              store.close();
              response.writeHead(recorded ? 200 : 409, headers);
              response.end(JSON.stringify({ ok: recorded, taskId, progress: progress ?? null }));
              return;
            }
            if (taskPath === "/tasks/work-product") {
              const currentTask = store.queueTasks().find((task) => task.id === taskId);
              if (!currentTask || !permitsKind(currentTask.kind)) {
                store.close();
                response.writeHead(403, headers);
                response.end(JSON.stringify({ error: "task is outside this worker's assigned scope" }));
                return;
              }
              if (currentTask.status !== "running" || currentTask.ownerId !== workerId) {
                store.close();
                response.writeHead(409, headers);
                response.end(JSON.stringify({ error: "worker does not own a live claim for this task" }));
                return;
              }
              if (currentTask.claimToken && !claimToken) {
                store.close();
                response.writeHead(409, headers);
                response.end(JSON.stringify({ error: "claimToken is required for this task lease" }));
                return;
              }
              const productPayload = parsed as Record<string, unknown>;
              const product = store.recordQueueWorkProduct({
                taskId,
                actorId: workerId,
                name: typeof productPayload.name === "string" ? productPayload.name : "",
                path: typeof productPayload.path === "string" ? productPayload.path : "",
                checksum: typeof productPayload.checksum === "string" ? productPayload.checksum : "",
                metadata: productPayload.metadata === undefined ? undefined : parseExternalEventPayload(JSON.stringify(productPayload.metadata)),
                claimToken: claimToken || undefined,
              });
              store.close();
              response.writeHead(product ? 201 : 400, headers);
              response.end(JSON.stringify(product ? { ok: true, product } : { ok: false, error: "work product requires a live claim, relative path, and sha256 checksum" }));
              return;
            }
            if (taskPath === "/tasks/usage") {
              const currentTask = store.queueTasks().find((task) => task.id === taskId);
              if (!currentTask || !permitsKind(currentTask.kind)) {
                store.close();
                response.writeHead(403, headers);
                response.end(JSON.stringify({ error: "task is outside this worker's assigned scope" }));
                return;
              }
              if (currentTask.status !== "running" || currentTask.ownerId !== workerId) {
                store.close();
                response.writeHead(409, headers);
                response.end(JSON.stringify({ error: "worker does not own a live claim for this task" }));
                return;
              }
              if (currentTask.claimToken && !claimToken) {
                store.close();
                response.writeHead(409, headers);
                response.end(JSON.stringify({ error: "claimToken is required for this task lease" }));
                return;
              }
              const recorded = store.recordQueueUsage({ taskId, actorId: workerId, claimToken: claimToken || undefined, inputTokens: typeof parsed.inputTokens === "number" ? parsed.inputTokens : 0, outputTokens: typeof parsed.outputTokens === "number" ? parsed.outputTokens : 0, costUsd: parsed.costUsd === null ? null : typeof parsed.costUsd === "number" ? parsed.costUsd : undefined, provider: typeof parsed.provider === "string" ? parsed.provider : undefined, model: typeof parsed.model === "string" ? parsed.model : undefined, idempotencyKey: typeof parsed.idempotencyKey === "string" ? parsed.idempotencyKey : undefined });
              const usage = recorded ? store.queueUsageState(taskId) : undefined;
              const progress = recorded ? store.queueProgress(taskId) : undefined;
              const budgetExhausted = Boolean(recorded && usage?.exhausted && store.queueTasks().find((task) => task.id === taskId)?.status === "cancelled");
              store.close();
              if (!recorded) throw new Error("Task usage requires non-negative bounded token counts and an optional non-negative cost.");
              response.writeHead(budgetExhausted ? 409 : 200, headers);
              response.end(JSON.stringify({ ok: !budgetExhausted, taskId, usage, progress: progress ?? null, ...(budgetExhausted ? { error: "task token budget exhausted", status: "cancelled" } : {}) }));
              return;
            }
            if (!(typeof parsed.status === "string" && ["completed", "failed", "cancelled"].includes(parsed.status))) throw new Error("Task completion status must be completed, failed, or cancelled.");
            const currentTask = store.queueTasks().find((task) => task.id === taskId);
            if (!currentTask) throw new Error(`Unknown task '${taskId}'.`);
            if (allowedTaskKinds && !allowedTaskKinds.includes(currentTask.kind)) throw new Error("Task is outside this worker bridge's allowed scope.");
            if (!permitsKind(currentTask.kind)) {
              store.close();
              response.writeHead(403, headers);
              response.end(JSON.stringify({ error: "task is outside this worker's assigned scope" }));
              return;
            }
            const taskPayload = parsed.payload === undefined ? undefined : parseExternalEventPayload(JSON.stringify(parsed.payload));
            if (currentTask.claimToken && !claimToken) throw new Error("claimToken is required for this task lease.");
            const idempotencyKey = typeof parsed.idempotencyKey === "string" ? parsed.idempotencyKey.trim().slice(0, 200) : "";
            if (parsed.idempotencyKey !== undefined && !idempotencyKey) throw new Error("idempotencyKey must be a non-empty string.");
            if (idempotencyKey) {
              const prior = store.eventsByType(`queue.${parsed.status}`).find((event) => {
                const payload = event.payload && typeof event.payload === "object" ? event.payload as Record<string, unknown> : {};
                return payload.id === taskId && payload.ownerId === workerId && payload.idempotencyKey === idempotencyKey;
              });
              if (prior) {
                const currentStatus = store.queueTasks().find((task) => task.id === taskId)?.status ?? null;
                const progress = store.queueProgress(taskId);
                store.close();
                response.writeHead(200, headers);
                response.end(JSON.stringify({ ok: true, idempotent: true, taskId, status: parsed.status, currentStatus, progress: progress ?? null }));
                return;
              }
            }
            const completionAudit = parsed.status === "completed" ? store.taskCompletionAudit(taskId, taskPayload) : { valid: true, missing: [] as string[] };
            const accepted = store.completeClaimedTask(taskId, workerId, parsed.status as "completed" | "failed" | "cancelled", taskPayload, idempotencyKey || undefined, claimToken || undefined);
            const currentStatus = store.queueTasks().find((task) => task.id === taskId)?.status ?? null;
            const progress = store.queueProgress(taskId);
            store.close();
            response.writeHead(accepted ? 200 : 409, headers);
            response.end(JSON.stringify({ ok: accepted, taskId, status: parsed.status, currentStatus, progress: progress ?? null, ...(!accepted && !completionAudit.valid ? { error: "completion proof rejected", missing: completionAudit.missing } : {}) }));
            return;
          }
          if (typeof parsed.type !== "string") throw new Error("request JSON requires a string 'type'");
          const payload = parseExternalEventPayload(JSON.stringify(parsed.payload ?? {}));
          if (parsed.type === "external.agent.heartbeat") {
            const heartbeatWorkerId = typeof payload.leaseId === "string" ? payload.leaseId.trim() : "";
            if (workerTokens.size && (!heartbeatWorkerId || headerWorkerId !== heartbeatWorkerId || !secretMatches(workerTokens.get(heartbeatWorkerId), headerWorkerToken))) {
              response.writeHead(401, headers);
              response.end(JSON.stringify({ error: "heartbeat worker identity does not match authenticated scoped worker" }));
              return;
            }
            const heartbeatWorkspaceId = typeof payload.workspaceId === "string" ? payload.workspaceId.trim() : "";
            const identityStore = new ResearchStore(statePath);
            const expectedWorkspaceId = identityStore.workspaceId();
            identityStore.close();
            if (heartbeatWorkspaceId !== expectedWorkspaceId) {
              response.writeHead(403, headers);
              response.end(JSON.stringify({ error: "heartbeat workspace identity does not match this Evidra control plane", workspaceId: expectedWorkspaceId }));
              return;
            }
          }
          const idempotencyKey = typeof parsed.idempotencyKey === "string" ? parsed.idempotencyKey : request.headers["idempotency-key"];
          const result = recordExternalEvent(parsed.type, payload, typeof parsed.source === "string" ? parsed.source : "http", typeof idempotencyKey === "string" ? idempotencyKey : undefined, workerCapabilities);
          response.writeHead(result.heartbeatAccepted === false ? 409 : 202, headers);
          response.end(JSON.stringify({ ok: result.heartbeatAccepted !== false, type: parsed.type, deduplicated: result.deduplicated, heartbeatAccepted: result.heartbeatAccepted, triggered: result.triggered }));
        } catch (error) {
          response.writeHead(400, headers);
          response.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
        }
      });
    });
    // The listener is an integration boundary, not a general-purpose HTTP
    // server. Keep incomplete clients from consuming a controller connection
    // forever, while allowing the bounded JSON handler enough time to finish.
    server.headersTimeout = 10_000;
    server.requestTimeout = 35_000;
    server.keepAliveTimeout = 5_000;
    await new Promise<void>((resolveListen, rejectListen) => {
      server.once("error", rejectListen);
      server.listen(port, options.host, () => { server.removeListener("error", rejectListen); console.log(`Evidra event listener: http://${options.host}:${port}/events`); resolveListen(); });
    });
  });
program.addCommand(event);

const routine = new Command("routine").description("Manage durable recurring research and challenge campaigns");
routine.command("list").option("--json", "emit machine-readable routines").action((options: { json?: boolean }) => {
  const store = new ResearchStore(statePath);
  store.recoverStaleRoutines();
  const routines = store.routines();
  if (options.json) console.log(JSON.stringify(routines, null, 2));
  else console.log(routines.length ? routines.map((entry) => `${entry.status} ${entry.id} · ${entry.name} · ${entry.mode} · next ${entry.nextRunAt} · every ${entry.intervalSeconds}s · trigger ${entry.triggerEvent ?? "none"} · catch-up ${entry.catchUpPolicy ?? "coalesce"}${entry.pendingTriggers ? ` · pending ${entry.pendingTriggers}` : ""}${entry.droppedTriggers ? ` · dropped ${entry.droppedTriggers}` : ""}${entry.pendingTriggerEvent ? ` · event ${entry.pendingTriggerEvent.eventType} @ ${entry.pendingTriggerEvent.eventCreatedAt}` : ""} · runs ${entry.runCount}${entry.maxRuns !== null ? `/${entry.maxRuns}` : ""}${entry.failureStreak ? ` · failures ${entry.failureStreak}/3${routineRetryDelaySeconds(entry) !== null ? ` · retry backoff ${routineRetryDelaySeconds(entry)}s` : ""}` : ""}${entry.lastResult ? ` · last ${entry.lastResult}` : ""}${entry.lastError ? ` · error ${entry.lastError}` : ""}`).join("\n") : "No routines configured.");
  store.close();
});
routine.command("history <id>").option("--json", "emit machine-readable run history").description("Show durable attempts for a routine").action((id: string, options: { json?: boolean }) => {
  const store = new ResearchStore(statePath);
  const runs = store.routineRuns(id);
  if (options.json) console.log(JSON.stringify(runs, null, 2));
  else console.log(runs.length ? runs.map((run) => `${run.status} ${run.id} · started ${run.startedAt}${run.finishedAt ? ` · finished ${run.finishedAt}` : ""}${run.exitCode !== null ? ` · exit ${run.exitCode}` : ""}${run.error ? ` · ${run.error}` : ""}`).join("\n") : `No runs recorded for routine '${id}'.`);
  store.close();
});
routine.command("catch-up <id> <policy>").description("Change how a routine handles missed event wakeups").action((id: string, policy: string) => {
  if (policy !== "coalesce" && policy !== "replay") throw new Error("Routine catch-up must be 'coalesce' or 'replay'.");
  const store = new ResearchStore(statePath);
  const entry = store.setRoutineCatchUpPolicy(id, policy);
  store.close();
  console.log(`Routine ${entry.id} catch-up policy: ${entry.catchUpPolicy}. Pending wakeups: ${entry.pendingTriggers ?? 0}.`);
});
routine.command("create")
  .requiredOption("--name <name>", "routine display name")
  .requiredOption("--goal <goal>", "research or challenge goal")
  .option("--mode <mode>", "research or challenge", "research")
  .option("--every <duration>", "interval between runs, e.g. 6h or 1d", "1d")
  .option("--budget <duration>", "campaign budget per run", "4h")
  .option("--stop <condition>", "stopping condition", "stop when the stated goal has sufficient reproducible evidence")
  .option("--provider <provider>", "codex, claude, or local", "codex")
  .option("--model <model>", "provider model", DEFAULT_CODEX_MODEL)
  .option("--thinking <effort>", "reasoning effort", "medium")
  .option("--autonomy <level>", "safe, fast, or yolo", "safe")
  .option("--limit-policy <policy>", "auto, wait, fallback, or stop", "auto")
  .option("--executor <executor>", "local, container, modal, or slurm", "local")
  .option("--lanes <count>", "maximum concurrent research lanes", "3")
  .option("--max-runs <count>", "pause permanently after this many runs; 0 means unlimited", "0")
  .option("--on-event <event>", "wake immediately when this durable event type is emitted")
  .option("--catch-up <policy>", "coalesce missed triggers or replay them (max 8)", "coalesce")
  .action((options: { name: string; goal: string; mode: string; every: string; budget: string; stop: string; provider: string; model: string; thinking: string; autonomy: string; limitPolicy: string; executor: string; lanes: string; maxRuns: string; onEvent?: string; catchUp: string }) => {
    if (options.mode !== "research" && options.mode !== "challenge") throw new Error("Routine mode must be 'research' or 'challenge'.");
    if (options.provider !== "codex" && options.provider !== "claude" && options.provider !== "local") throw new Error("Routine provider must be 'codex', 'claude', or 'local'.");
    if (options.provider === "claude") options.model = effectiveClaudeModel(options.model);
    if (!["safe", "fast", "yolo"].includes(options.autonomy)) throw new Error("Routine autonomy must be 'safe', 'fast', or 'yolo'.");
    if (!["auto", "wait", "fallback", "stop"].includes(options.limitPolicy)) throw new Error("Routine limit policy must be 'auto', 'wait', 'fallback', or 'stop'.");
    if (options.catchUp !== "coalesce" && options.catchUp !== "replay") throw new Error("Routine catch-up must be 'coalesce' or 'replay'.");
    if (!["local", "container", "modal", "slurm"].includes(options.executor)) throw new Error("Routine executor must be local, container, modal, or slurm.");
    const lanes = Number.parseInt(options.lanes, 10);
    if (!Number.isInteger(lanes) || lanes < 1 || lanes > 6) throw new Error("Routine lanes must be an integer from 1 to 6.");
    const maxRunsValue = Number.parseInt(options.maxRuns, 10);
    if (!Number.isInteger(maxRunsValue) || maxRunsValue < 0) throw new Error("Routine max-runs must be zero or a positive integer.");
    const store = new ResearchStore(statePath);
    const entry = store.createRoutine({ name: options.name.trim(), mode: options.mode as "research" | "challenge", goal: options.goal.trim(), budgetMinutes: durationMinutes(options.budget), intervalSeconds: durationMinutes(options.every) * 60, stopCondition: options.stop.trim(), provider: options.provider as "codex" | "claude" | "local", model: options.model, thinking: options.thinking, autonomy: options.autonomy as "safe" | "fast" | "yolo", limitPolicy: options.limitPolicy as "auto" | "wait" | "fallback" | "stop", executor: options.executor as "local" | "container" | "modal" | "slurm", lanes, maxRuns: maxRunsValue === 0 ? null : maxRunsValue, triggerEvent: options.onEvent?.trim() || null, catchUpPolicy: options.catchUp as "coalesce" | "replay" });
    store.close();
    console.log(`Routine created: ${entry.id}\nNext run: ${entry.nextRunAt}\nTrigger: ${entry.triggerEvent ?? "interval only"}\nCatch-up: ${entry.catchUpPolicy}\nUse evidra routine run ${entry.id} or schedule it from cron.`);
  });
for (const action of ["pause", "resume"] as const) {
  routine.command(`${action} <id>`).description(`${action[0].toUpperCase()}${action.slice(1)} a recurring routine`).action((id: string) => {
    const store = new ResearchStore(statePath);
    const status = action === "pause" ? "paused" : "active";
    const entry = store.setRoutineStatus(id, status);
    store.close();
    console.log(`Routine ${entry.id} ${action}d.`);
  });
}
routine.command("recover").description("Recover routines whose runner lease expired").action(() => {
  const store = new ResearchStore(statePath);
  const recovered = store.recoverStaleRoutines();
  store.close();
  console.log(recovered.length ? `Recovered ${recovered.length} stale routine(s): ${recovered.join(", ")}` : "No stale routines found.");
});
routine.command("max-runs <id> <count>").description("Change a routine lifetime cap; use 0 for unlimited").action((id: string, count: string) => {
  const value = Number.parseInt(count, 10);
  if (!Number.isInteger(value) || value < 0) throw new Error("Routine max-runs must be zero or a positive integer.");
  const store = new ResearchStore(statePath);
  const entry = store.setRoutineMaxRuns(id, value === 0 ? null : value);
  store.close();
  console.log(`Routine ${entry.id} max runs: ${entry.maxRuns ?? "unlimited"}. Use evidra routine resume ${entry.id} to activate it.`);
});
routine.command("run <id>").option("--force", "run immediately even when the interval is not due").description("Run one routine and persist its next scheduled run").action(async (id: string, options: { force?: boolean }) => {
  const script = process.argv[1];
  if (!script) throw new Error("Unable to locate the Evidra CLI entrypoint.");
  const store = new ResearchStore(statePath);
  store.recoverStaleRoutines();
  const ownerId = `routine-runner-${process.pid}-${randomUUID()}`;
  const entry = store.claimRoutine(id, ownerId, undefined, undefined, options.force === true);
  if (!entry) { store.close(); throw new Error(`Routine '${id}' is paused, missing, or already owned.`); }
  store.close();
  const args = ["research", "--mode", entry.mode, "--goal", entry.goal, "--budget", `${entry.budgetMinutes}m`, "--stop", entry.stopCondition, "--provider", entry.provider, "--model", entry.model, "--thinking", entry.thinking, "--autonomy", entry.autonomy, "--limit-policy", entry.limitPolicy, "--executor", entry.executor, "--lanes", String(entry.lanes), "--routine-id", entry.id, ...(entry.pendingTriggerEvent ? ["--trigger-context", JSON.stringify(entry.pendingTriggerEvent)] : [])];
  try {
    const result = await runProcess([process.execPath, script, ...args], root, Math.max(7 * 24 * 60 * 60_000, entry.budgetMinutes * 60_000 + 10 * 60_000), streamProcessOutput);
    const finishStore = new ResearchStore(statePath);
    finishStore.finishRoutine(id, ownerId, result.exitCode === 0 ? "completed" : "failed", result.exitCode === 0 ? undefined : `campaign exited with code ${result.exitCode}: ${result.stderr.trim().slice(-1000)}`, result.exitCode);
    finishStore.close();
    if (result.exitCode !== 0) process.exitCode = result.exitCode;
  } catch (error) {
    const finishStore = new ResearchStore(statePath);
    finishStore.finishRoutine(id, ownerId, "failed", error instanceof Error ? error.message : String(error), 1);
    finishStore.close();
    throw error;
  }
});
routine.command("daemon")
  .description("Poll and run due routines until interrupted")
  .option("--poll <duration>", "poll interval, e.g. 1m or 5m", "1m")
  .option("--once", "process due routines once and exit")
  .action(async (options: { poll: string; once?: boolean }) => {
    const pollMs = durationMinutes(options.poll) * 60_000;
    const script = process.argv[1];
    if (!script) throw new Error("Unable to locate the Evidra CLI entrypoint.");
    let firstPass = true;
    do {
      const store = new ResearchStore(statePath);
      const recovered = store.recoverStaleRoutines();
      const triggerEvents = store.recentEvents(128);
      const triggered = new Set<string>();
      for (const event of triggerEvents) for (const id of store.triggerRoutines(event.type, event.createdAt)) triggered.add(id);
      const now = Date.now();
      const due = store.routines().filter((entry) => entry.status === "active" && Date.parse(entry.nextRunAt) <= now).map((entry) => entry.id);
      store.close();
      if (recovered.length) console.log(`Recovered stale routines: ${recovered.join(", ")}`);
      if (triggered.size) console.log(`Triggered routines: ${[...triggered].join(", ")}`);
      if (!due.length) {
        if (options.once) return;
        console.log(`Routine daemon idle · next poll in ${Math.round(pollMs / 60_000)}m`);
      }
      for (const id of due) {
        console.log(`Routine daemon · running ${id}`);
        const result = await runProcess([process.execPath, script, "routine", "run", id], root, 7 * 24 * 60 * 60_000, streamProcessOutput);
        if (result.exitCode !== 0) console.error(`Routine ${id} exited with code ${result.exitCode}. It remains scheduled for its next interval.`);
      }
      if (options.once || !firstPass && !due.length) await new Promise((resolve) => setTimeout(resolve, pollMs));
      firstPass = false;
    } while (!options.once);
  });
program.addCommand(routine);

const integrity = new Command("integrity").description("Verify durable Evidra state integrity");
integrity.command("events").description("Verify the tamper-evident event chain").option("--json", "emit machine-readable output").action((options: { json?: boolean }) => {
  const store = new ResearchStore(statePath);
  const report = store.verifyEventChain();
  store.close();
  if (options.json) {
    console.log(JSON.stringify(report));
    if (report.status === "invalid") process.exitCode = 2;
    return;
  }
  const label = report.status === "valid" ? "VALID" : report.status === "legacy" ? "LEGACY (older events are unchained)" : "INVALID";
  console.log(`Event integrity: ${label}\nChecked: ${report.checked}\nLegacy events: ${report.legacy}${report.brokenAt ? `\nBroken at event: ${report.brokenAt}` : ""}${report.reason ? `\nReason: ${report.reason}` : ""}`);
  if (report.status === "invalid") process.exitCode = 2;
});
program.addCommand(integrity);

program.command("timeline")
  .option("--limit <count>", "number of recent events", "30")
  .action((options: { limit: string }) => {
    const limit = Math.max(1, Math.min(200, Number(options.limit) || 30));
    const store = new ResearchStore(statePath);
    const events = store.recentEvents(limit);
    store.close();
    console.log(renderTimeline(events, limit));
  });

program.command("report")
  .argument("[kind]", "research, challenge, or final", "research")
  .action((kind: string) => {
    if (!["research", "challenge", "final"].includes(kind)) throw new Error("Report kind must be research, challenge, or final.");
    const store = new ResearchStore(statePath);
    // A report must not present a dead controller's in-flight records as live
    // work. Active controllers retain ownership; otherwise stale experiments
    // are durably quarantined for the normal bounded recovery path.
    if (!store.liveControllerLease()) store.recoverStaleExperiments();
    const content = renderReport(store, kind as ReportKind);
    const path = writeReport(root, kind as ReportKind, content);
    store.appendEvent("report.generated", { kind, path });
    store.close();
    console.log(path);
  });

program.command("inspect").action(() => {
  const store = new ResearchStore(statePath);
  const project = store.project();
  if (!project) {
    console.log("No project initialized.");
  } else {
    console.log(JSON.stringify(project.config, null, 2));
  }
  store.close();
});

program.command("validate")
  .alias("contract")
  .description("Validate the active workspace and experiment contract without running compute")
  .action(() => {
    const adapter = activeCompetition();
    const report = validateCompetitionContract(adapter.config, adapter.workspacePath(root));
    console.log(`Contract · ${adapter.config.name}\n${report.checks.map((check) => `  ${check.passed ? "✓" : "✗"} ${check.name}: ${check.detail}`).join("\n")}`);
    if (!report.valid) process.exitCode = 2;
  });

const project = new Command("project").description("Inspect the active Evidra project");
project.command("status").action(() => {
  const store = new ResearchStore(statePath);
  const active = store.project();
  console.log(active ? `${active.name}\nWorkspace: ${active.competitionId}\nEvents: ${store.eventCount()}` : "No Evidra project initialized.");
  store.close();
});
project.command("inspect").action(() => {
  const store = new ResearchStore(statePath);
  console.log(JSON.stringify(store.project()?.config ?? null, null, 2));
  store.close();
});
program.addCommand(project);

const challenge = new Command("challenge").description("Manage the active challenge adapter");
challenge.command("list").action(() => {
  const adapter = activeCompetition();
  console.log(`* ${adapter.id} — ${adapter.config.name}`);
});
challenge.command("status").action(() => {
  const store = new ResearchStore(statePath);
  const active = store.project();
  const adapter = activeCompetition();
  const campaign = store.campaign() as { status?: string; goal?: string; startedAt?: string; budgetMinutes?: number; gpuBudgetHours?: number; autoExecuteExperiments?: boolean; currentCycle?: number; currentStep?: string; checkpointedAt?: string; runtime?: { autonomy?: string; agentTokenBudget?: number } } | undefined;
  const checkpoint = readCampaignCheckpoint(campaign);
  const liveTaskIds = new Set(activeCampaignTaskIds(store.queueTasks()));
  const visibleActiveTaskIds = checkpoint?.activeTaskIds?.filter((id) => liveTaskIds.has(id)) ?? [];
  const gpuUsed = observedGpuHours(store.runAttempts(), store.experiments(), store.hypotheses());
  const gpuReserved = store.reservedComputeGpuHours();
  const campaignTokens = campaign?.startedAt ? campaignAgentTokens(store.eventsByType("research.agent.usage"), campaign.startedAt) : null;
  const autonomous = campaign?.autoExecuteExperiments === true || campaign?.runtime?.autonomy === "fast" || campaign?.runtime?.autonomy === "yolo";
  const lease = store.liveControllerLease();
  console.log(`Challenge: ${adapter.config.name}\nInitialized: ${active?.competitionId === adapter.id ? "yes" : "no"}${campaign ? `\nCampaign: ${campaign.status ?? "unknown"}\nGoal: ${campaign.goal ?? "(none)"}\nBudget: ${campaign.budgetMinutes ?? "?"}\nAgent tokens: ${campaignTokens ?? "unknown"}${campaign.runtime?.agentTokenBudget ? ` / ${campaign.runtime.agentTokenBudget} (${Math.max(0, campaign.runtime.agentTokenBudget - (campaignTokens ?? 0))} remaining)` : " / unlimited"}\nCheckpoint: ${checkpoint ? `cycle ${checkpoint.currentCycle} · ${checkpoint.currentStep} · ${checkpoint.checkpointedAt}${visibleActiveTaskIds.length ? `\nActive work: ${visibleActiveTaskIds.join(", ")}` : ""}` : "unavailable or legacy state"}\nGPU usage: ${gpuUsed.toFixed(3)} observed + ${gpuReserved.toFixed(3)} reserved / ${campaign.gpuBudgetHours && campaign.gpuBudgetHours > 0 ? `${campaign.gpuBudgetHours} hours` : "unlimited"}${campaign.gpuBudgetHours && campaign.gpuBudgetHours > 0 ? ` (${Math.max(0, campaign.gpuBudgetHours - gpuUsed - gpuReserved).toFixed(3)} available)` : ""}\nAutonomous experiments: ${autonomous ? "enabled" : "approval-gated"}` : "\nCampaign: none"}${lease ? `\nController: running (pid ${lease.pid}, step ${lease.currentStep ?? "unknown"})` : "\nController: idle"}`);
  store.close();
});
for (const action of ["pause", "resume", "stop"] as const) {
  challenge.command(action).description(`${action[0].toUpperCase()}${action.slice(1)} the durable challenge campaign`).option("--autonomy <level>", "explicitly change only the saved autonomy policy while resuming").action(async (options: { autonomy?: string }) => {
    const store = new ResearchStore(statePath);
    let campaign = store.campaign() as (Record<string, unknown> & { status?: "running" | "paused" | "completed"; startedAt?: string; budgetMinutes?: number; budgetExhausted?: boolean }) | undefined;
    if (!campaign) { store.close(); throw new Error("No challenge campaign exists. Start one in the Evidra TUI with /challenge start."); }
    if (action === "resume" && campaign.status === "completed" && campaign.startedAt && typeof campaign.budgetMinutes === "number") {
      const finalDecision = store.decisions()[0]?.payload as { decision?: string; goalStatus?: string } | undefined;
      const finalStopPolicy = store.eventsByType("research.stop_policy.assessed").filter((event) => event.createdAt >= campaign!.startedAt!).at(-1)?.payload as { action?: string } | undefined;
      const recovered = recoverCompletedBudgetPause(campaign as typeof campaign & { startedAt: string; budgetMinutes: number; status: "completed" }, finalDecision, finalStopPolicy?.action);
      if (recovered) { campaign = recovered; store.saveCampaign(campaign); store.appendEvent("research.campaign.budget.pause_recovered", { mode: "challenge", reason: "legacy controller marked an unfinished budget-exhausted campaign completed" }); }
    }
    if (!campaign) { store.close(); throw new Error("No challenge campaign exists."); }
    if (action === "resume" && campaign.status === "completed") { store.close(); throw new Error("The challenge campaign is completed/stopped. Start a new campaign with evidra challenge start."); }
    if (action === "resume" && campaign.budgetExhausted === true && campaign.startedAt && typeof campaign.budgetMinutes === "number") {
      const recovered = recoverFalseBudgetExhaustion(campaign as typeof campaign & { startedAt: string; budgetMinutes: number; status: string });
      if (recovered) {
        campaign = recovered;
        store.saveCampaign(recovered);
        store.appendEvent("research.campaign.budget_marker_recovered", { mode: "challenge", reason: "persisted exhaustion marker disagreed with remaining active campaign time", budgetMinutes: recovered.budgetMinutes });
      }
    }
    if (!campaign) { store.close(); throw new Error("No challenge campaign exists."); }
    if (action === "resume" && campaign.budgetExhausted === true) { store.close(); throw new Error("Challenge time budget is exhausted. Use evidra challenge budget add <duration>, then resume."); }
    if (action === "pause" && campaign.status === "completed") { store.close(); throw new Error("The challenge campaign is already completed/stopped."); }
    const lease = store.liveControllerLease();
    if (lease) {
      store.requestControllerAction(action);
      store.setSchedulerState({ status: action === "resume" ? "running" : "draining", mode: "challenge", currentStep: `requested-${action}` });
      store.close();
      console.log(`Challenge ${action} requested; active controller pid ${lease.pid} will apply it at the next safe boundary.`);
      return;
    }
    const updated = action === "resume"
      ? resumeCampaign(campaign as { startedAt: string; status: "paused" | "running"; pausedAt?: string; pausedDurationMinutes?: number })
      : { ...campaign, status: action === "pause" ? "paused" : "completed" };
    store.saveCampaign(updated);
    store.setSchedulerState({ status: action === "stop" ? "idle" : action === "resume" ? "running" : "paused", mode: "challenge", currentStep: action });
    store.close();
    console.log(`Challenge campaign ${action === "stop" ? "stopped" : `${action}d`}.`);
    if (action === "resume") {
      const script = process.argv[1];
      if (!script) throw new Error("Unable to locate the Evidra CLI entrypoint.");
      const result = await runProcess([process.execPath, script, "research", "--mode", "challenge", "--resume", ...(options.autonomy ? ["--autonomy", options.autonomy] : [])], root, 7 * 24 * 60 * 60_000, (stream, chunk) => {
        (stream === "stderr" ? process.stderr : process.stdout).write(chunk);
      });
      if (result.exitCode !== 0) process.exitCode = result.exitCode;
    }
  });
}
const challengeBudget = challenge.command("budget").description("Manage the saved challenge campaign budgets");
challengeBudget.command("add <duration>").description("Extend a paused challenge campaign time budget (for example 90m or 4h)").action((duration: string) => {
    const store = new ResearchStore(statePath);
    const campaign = store.campaign() as (Record<string, unknown> & { budgetMinutes?: number; runtime?: { mode?: unknown } }) | undefined;
    if (!campaign) { store.close(); throw new Error("No challenge campaign exists."); }
    if (resolveCampaignMode(campaign.runtime?.mode, store.schedulerState().mode) !== "challenge") { store.close(); throw new Error("The saved campaign is research mode. Use evidra research budget add <duration>."); }
    if (store.liveControllerLease()) { store.close(); throw new Error("Pause and stop the live controller before extending its budget, then resume it after the extension."); }
    if (campaign.status !== "paused") { store.close(); throw new Error("Only a paused campaign can have its budget extended. Pause it first; stopped campaigns remain stopped."); }
    if (typeof campaign.budgetMinutes !== "number") { store.close(); throw new Error("The saved campaign has no valid time budget."); }
    const extended = extendCampaignBudget(campaign as typeof campaign & { startedAt: string; status: string; budgetMinutes: number }, durationMinutes(duration));
    store.saveCampaign(extended);
    store.setSchedulerState({ status: "paused", mode: "challenge", currentStep: "budget-extended" });
    store.appendEvent("research.campaign.budget.extended", { mode: "challenge", addedMinutes: durationMinutes(duration), budgetMinutes: extended.budgetMinutes, source: "operator" });
    store.close();
    console.log(`Challenge budget extended by ${durationMinutes(duration)} minutes (total ${extended.budgetMinutes}). Use evidra challenge resume when ready.`);
  });
challengeBudget.command("tokens <count>").description("Set a paused challenge campaign's aggregate agent-token ceiling")
  .action((raw: string) => setPausedCampaignTokenBudget("challenge", raw));
challenge.command("inspect").action(() => console.log(JSON.stringify(activeCompetition().config, null, 2)));
challenge.command("audit").option("--accept <reason>", "explicitly accept unresolved audit findings with a reason").action((options: { accept?: string }) => {
  const adapter = activeCompetition();
  const report = auditData(adapter.workspacePath(root), undefined, undefined, { excludeDirectories: [stateDirectory] });
  const fingerprint = dataAuditFingerprint(report);
  const store = new ResearchStore(statePath);
  store.appendEvent("data.audit.completed", { ...report, fingerprint });
  if (options.accept?.trim()) store.appendEvent("data.audit.accepted", { accepted: true, fingerprint, reason: options.accept.trim(), findings: { duplicateGroups: report.duplicateGroups.length, distributionShift: report.distributionShift.length, warnings: report.warnings.length, notes: report.notes.length } });
  store.close();
  console.log(JSON.stringify(report, null, 2));
});
challenge.command("policy").action(() => {
  const adapter = activeCompetition();
  const paths = validationPaths();
  if (readValidationPolicyLock(paths.lock)?.locked) throw new Error("Validation policy is locked. Use 'evidra validation unlock --reason <reason>' before regenerating it.");
  const policy = createValidationPolicy(adapter.config);
  mkdirSync(stateDirectory, { recursive: true });
  console.log(`Validation policy: ${paths.policy}\nChecksum: ${writeValidationPolicy(paths.policy, policy)}\n${JSON.stringify(policy, null, 2)}`);
});
challenge.command("finalize").description("Build final artifacts from the campaign's best experiment (runs submission.finalizeCommand)").action(async () => {
  const adapter = activeCompetition();
  requireCompetitionContract(adapter);
  if (!adapter.config.submission?.finalizeCommand?.length) throw new Error("competition.json declares no submission.finalizeCommand.");
  await finalizeCampaign(adapter);
});
challenge.command("baseline").description("Run the canonical baseline").action(async () => {
  const adapter = activeCompetition();
  requireCompetitionContract(adapter);
  const result = await runProcess(adapter.baselineCommand(), adapter.workspacePath(root), adapter.config.evaluatorTimeoutMinutes * 60_000, streamProcessOutput);
  const store = new ResearchStore(statePath);
  const parsed = parseMetricOutput(result.stdout, adapter.config.metric.name);
  const metric = parsed.metrics[adapter.config.metric.name] ?? null;
  recordBaselineEvidence(store, root, result, metric, parsed.metrics, parsed.metricsByFold, unitScoreFiles(adapter.config, result.cwd));
  store.close();
  if (result.exitCode !== 0) process.exitCode = result.exitCode;
});

challenge.command("start")
  .description("Start a fully autonomous headless challenge campaign")
  .option("--goal <goal>", "ultimate challenge goal", "Win the active challenge with robust, reproducible evidence")
  .option("--budget <duration>", "autonomous budget, e.g. 90m, 4h, or 2d (5m is only a smoke test)", "4h")
  .option("--gpu-budget <hours>", "maximum GPU-hours for this campaign; 0 means unlimited", "0")
  .option("--stop <condition>", "campaign stopping condition", "stop after a replicated improvement or when evidence is exhausted")
  .option("--provider <provider>", "agent provider: codex, claude, or local", "codex")
  .option("--model <model>", "provider model", DEFAULT_CODEX_MODEL)
  .option("--fallback-model <model>", "local Ollama model to use when Codex/Claude is exhausted or unavailable", process.env.EVIDRA_FALLBACK_MODEL ?? "auto")
  .option("--thinking <effort>", "reasoning effort", "medium")
  .option("--lanes <count>", "maximum concurrent research lanes (non-safe teams may use bounded waves)", "3")
  .option("--lane-budget <duration>", "optional hard budget per specialist lane, e.g. 20m or 1h")
  .option("--agent-token-budget <tokens>", "aggregate campaign token budget; pauses after a provider turn reaches it (0 means unlimited)", "0")
  .option("--role-token-budgets <spec>", "per-role token ceilings, e.g. validation scientist=20000,model researcher=30000")
  .option("--autonomy <level>", "autonomous tool policy: safe, fast, or yolo")
  .option("--limit-policy <policy>", "on provider usage limit: auto, wait, fallback, or stop", "auto")
  .option("--executor <executor>", "experiment execution target: local, container, modal, or slurm", "local")
  .option("--resume", "resume the saved challenge campaign")
  .option("--resume-run <started-at>", "resume a specific retained campaign run by its startedAt timestamp")
  .option("--scout <width>", "scout mode: screen N (2-5) different technique classes per round and promote only the best screens")
  .option("--skip-baseline", "reuse the latest recorded baseline observation")
  .action(async (options: { goal: string; budget: string; gpuBudget: string; stop: string; provider: string; model: string; fallbackModel: string; thinking: string; lanes: string; laneBudget?: string; agentTokenBudget: string; roleTokenBudgets?: string; autonomy?: string; limitPolicy: string; executor: string; resume?: boolean; resumeRun?: string; skipBaseline?: boolean; scout?: string }) => {
    const script = process.argv[1];
    if (!script) throw new Error("Unable to locate the Evidra CLI entrypoint.");
    const args = ["research", "--mode", "challenge", "--goal", options.goal, "--budget", options.budget, "--gpu-budget", options.gpuBudget, "--agent-token-budget", options.agentTokenBudget, ...(options.roleTokenBudgets ? ["--role-token-budgets", options.roleTokenBudgets] : []), "--stop", options.stop, "--provider", options.provider, "--model", options.model, "--fallback-model", options.fallbackModel, "--thinking", options.thinking, "--lanes", options.lanes, ...(options.laneBudget ? ["--lane-budget", options.laneBudget] : []), ...(options.autonomy ? ["--autonomy", options.autonomy] : []), "--limit-policy", options.limitPolicy, "--executor", options.executor];
    if (options.resume || options.resumeRun) args.push("--resume");
    if (options.resumeRun) args.push("--resume-run", options.resumeRun);
    if (options.skipBaseline) args.push("--skip-baseline");
    if (options.scout) args.push("--scout", options.scout);
    const result = await runProcess([process.execPath, script, ...args], root, 7 * 24 * 60 * 60_000, (stream, chunk) => {
      (stream === "stderr" ? process.stderr : process.stdout).write(chunk);
    });
    if (result.exitCode !== 0) process.exitCode = result.exitCode;
  });
program.addCommand(challenge);
registerDaemon(program, { root, stateDirectory, statePath, cliScript: process.argv[1] ?? "" });

const research = new Command("research").description("Ask the embedded research agent for the next research decision");
research.command("examples")
  .option("--json", "emit the starter briefs as JSON")
  .description("Show contemporary starter research briefs with metrics and stop rules")
  .action((options: { json?: boolean }) => {
    if (options.json) {
      console.log(JSON.stringify({ briefs: RESEARCH_STARTER_BRIEFS }, null, 2));
      return;
    }
    console.log(`Research starter briefs\n\n${formatResearchStarterBriefs()}\n\nAdapt a brief into: evidra research --goal \"...\"`);
  });
research.command("plan")
  .option("--json", "emit the plan and progress as JSON")
  .option("--history", "show structural plan revisions")
  .description("Show the three user-facing research stages and their internal contract")
  .action((options: { json?: boolean; history?: boolean }) => {
    const store = new ResearchStore(statePath);
    const campaign = store.campaign() as { goal?: string; runtime?: { mode?: unknown } } | undefined;
    const researchCampaign = campaign?.runtime?.mode === "research" ? campaign : undefined;
    const goals = phaseGoalsForMode(store.phaseGoals().map((entry) => PhaseGoalSchema.parse(entry.payload)), "research");
    const stages = researchStageProgress(goals);
    const revisions = store.phaseGoalRevisions();
    store.close();
    if (options.json) {
      console.log(JSON.stringify({ stages: RESEARCH_STAGE_PLAN, internalPhaseProgress: stages, revisions, ...(researchCampaign?.goal ? { activeGoal: researchCampaign.goal } : {}) }, null, 2));
      return;
    }
    const progress = stages.map((stage) => `   State: ${stage.completed}/${stage.total} internal phases · ${stage.status}`).join("\n");
    const history = options.history ? `\n\nStructural revisions\n${revisions.length ? revisions.slice().reverse().map((revision) => `   r${revision.revision} · ${revision.phase ?? revision.goalId} · ${revision.createdAt} · ${revision.previousFingerprint} → ${revision.fingerprint}`).join("\n") : "   No structural revisions recorded."}` : "";
    console.log(`Research plan\n\n${formatResearchStagePlan()}\n\nInternal phase progress\n${progress}${researchCampaign?.goal ? `\n\nActive goal\n   ${researchCampaign.goal}` : ""}${history}`);
  });
research.command("history")
  .option("--json", "emit campaign run history as JSON")
  .description("Show durable research campaign runs retained behind the live snapshot")
  .action((options: { json?: boolean }) => {
    const store = new ResearchStore(statePath);
    const history = store.campaignHistory();
    store.close();
    const rows = history.map((entry) => ({
      startedAt: entry.startedAt,
      updatedAt: entry.updatedAt,
      status: entry.status,
      goal: typeof entry.campaign.goal === "string" ? entry.campaign.goal : null,
      mode: entry.campaign.runtime && typeof entry.campaign.runtime === "object" && !Array.isArray(entry.campaign.runtime) && (entry.campaign.runtime as Record<string, unknown>).mode === "challenge" ? "challenge" : "research",
      goalSetId: typeof entry.campaign.goalSetId === "string" ? entry.campaign.goalSetId : null,
    }));
    if (options.json) {
      console.log(JSON.stringify(rows, null, 2));
      return;
    }
    console.log(rows.length ? rows.map((entry) => `${entry.status.padEnd(9)} ${entry.startedAt} · ${entry.mode} · ${entry.goal ?? "(no goal)"}${entry.goalSetId ? ` · plan ${entry.goalSetId}` : ""}`).join("\n") : "No durable research campaign runs recorded.");
  });
research.command("status")
  .description("Show durable research campaign and three-stage progress")
  .action(() => {
    const store = new ResearchStore(statePath);
    const campaign = store.campaign() as { goal?: string; goalSetId?: string; startedAt?: string; status?: string; budgetMinutes?: number; stopCondition?: string; currentCycle?: number; currentStep?: string; checkpointedAt?: string; triggerContext?: { eventType?: string; eventCreatedAt?: string }; runtime?: { mode?: unknown; provider?: unknown; model?: unknown; thinking?: unknown; executor?: unknown; agentTokenBudget?: number } } | undefined;
    const scheduler = store.schedulerState();
    const mode = resolveCampaignMode(campaign?.runtime?.mode, scheduler.mode);
    const goals = phaseGoalsForMode(store.phaseGoals().map((entry) => PhaseGoalSchema.parse(entry.payload)), mode, campaign?.goalSetId);
    const active = activePhaseGoal(goals);
    const stages = researchStageProgress(goals);
    const checkpoint = readCampaignCheckpoint(campaign);
    const campaignTokens = campaign?.startedAt ? campaignAgentTokens(store.eventsByType("research.agent.usage"), campaign.startedAt) : null;
    const liveTaskIds = new Set(activeCampaignTaskIds(store.queueTasks()));
    const visibleActiveTaskIds = checkpoint?.activeTaskIds?.filter((id) => liveTaskIds.has(id)) ?? [];
    store.close();
    if (!campaign) {
      console.log("No research campaign configured. Start with: evidra research --goal \"...\"");
      return;
    }
    console.log(`Research campaign\nStatus        ${campaign.status ?? "unknown"}\nMode          ${mode}\nGoal          ${campaign.goal ?? "(none)"}\nBudget        ${campaign.budgetMinutes ?? "?"} minutes\nAgent tokens  ${campaignTokens ?? "unknown"}${campaign.runtime?.agentTokenBudget ? ` / ${campaign.runtime.agentTokenBudget} (${Math.max(0, campaign.runtime.agentTokenBudget - (campaignTokens ?? 0))} remaining)` : " / unlimited"}\nScheduler     ${scheduler.status} · ${scheduler.currentStep ?? "idle"}\nActive phase  ${active?.phase ?? "none"}${active?.title ? ` · ${active.title}` : ""}\nStages        ${stages.map((stage) => `${stage.stage} ${stage.completed}/${stage.total} ${stage.status}`).join(" · ")}\nCheckpoint    ${checkpoint ? `cycle ${checkpoint.currentCycle} · ${checkpoint.currentStep} · ${checkpoint.checkpointedAt}${visibleActiveTaskIds.length ? `\nActive work  ${visibleActiveTaskIds.join(", ")}` : ""}` : "unavailable or legacy state"}${campaign.triggerContext ? `\nTriggered by  ${campaign.triggerContext.eventType ?? "event"} @ ${campaign.triggerContext.eventCreatedAt ?? "unknown"}` : ""}\nRoute         ${campaign.runtime ? `${String(campaign.runtime.provider)}/${String(campaign.runtime.model)} · thinking ${String(campaign.runtime.thinking)} · executor ${String(campaign.runtime.executor)}` : "legacy route unavailable"}\nStop          ${campaign.stopCondition ?? "(none)"}`);
  });
for (const action of ["pause", "resume", "stop"] as const) {
  research.command(action)
    .description(`${action[0].toUpperCase()}${action.slice(1)} the durable research campaign`)
    .action(async () => {
      const store = new ResearchStore(statePath);
      let campaign = store.campaign() as (Record<string, unknown> & { status?: "running" | "paused" | "completed"; startedAt?: string; budgetMinutes?: number; budgetExhausted?: boolean }) | undefined;
      if (!campaign) { store.close(); throw new Error("No research campaign exists. Start one with evidra research --goal \"...\"."); }
      const runtime = campaign.runtime && typeof campaign.runtime === "object" ? campaign.runtime as { mode?: unknown } : undefined;
      if (runtime?.mode === "challenge") { store.close(); throw new Error(`The active campaign is a challenge. Use evidra challenge ${action}.`); }
      if (action === "resume" && campaign.status === "completed" && campaign.startedAt && typeof campaign.budgetMinutes === "number") {
        const finalDecision = store.decisions()[0]?.payload as { decision?: string; goalStatus?: string } | undefined;
        const finalStopPolicy = store.eventsByType("research.stop_policy.assessed").filter((event) => event.createdAt >= campaign!.startedAt!).at(-1)?.payload as { action?: string } | undefined;
        const recovered = recoverCompletedBudgetPause(campaign as typeof campaign & { startedAt: string; budgetMinutes: number; status: "completed" }, finalDecision, finalStopPolicy?.action);
        if (recovered) { campaign = recovered; store.saveCampaign(campaign); store.appendEvent("research.campaign.budget.pause_recovered", { mode: "research", reason: "legacy controller marked an unfinished budget-exhausted campaign completed" }); }
      }
      if (!campaign) { store.close(); throw new Error("No research campaign exists."); }
      if (action === "resume" && campaign.status === "completed") { store.close(); throw new Error("The research campaign is completed/stopped. Start a new campaign with evidra research --goal \"...\"."); }
      if (action === "resume" && campaign.budgetExhausted === true && campaign.startedAt && typeof campaign.budgetMinutes === "number") {
        const recovered = recoverFalseBudgetExhaustion(campaign as typeof campaign & { startedAt: string; budgetMinutes: number; status: string });
        if (recovered) {
          campaign = recovered;
          store.saveCampaign(recovered);
          store.appendEvent("research.campaign.budget_marker_recovered", { mode: "research", reason: "persisted exhaustion marker disagreed with remaining active campaign time", budgetMinutes: recovered.budgetMinutes });
        }
      }
      if (!campaign) { store.close(); throw new Error("No research campaign exists."); }
      if (action === "resume" && campaign.budgetExhausted === true) { store.close(); throw new Error("Research time budget is exhausted. Use evidra research budget add <duration>, then resume."); }
      if (action === "pause" && campaign.status === "completed") { store.close(); throw new Error("The research campaign is already completed/stopped."); }
      const lease = store.liveControllerLease();
      if (lease) {
        store.requestControllerAction(action);
        store.setSchedulerState({ status: action === "resume" ? "running" : "draining", mode: "research", currentStep: `requested-${action}` });
        store.close();
        console.log(`Research ${action} requested; active controller pid ${lease.pid} will apply it at the next safe boundary.`);
        return;
      }
      const updated = action === "resume"
        ? resumeCampaign(campaign as { startedAt: string; status: "paused" | "running"; pausedAt?: string; pausedDurationMinutes?: number })
        : { ...campaign, status: action === "pause" ? "paused" : "completed" };
      store.saveCampaign(updated);
      store.setSchedulerState({ status: action === "stop" ? "idle" : action === "resume" ? "running" : "paused", mode: "research", currentStep: action });
      store.close();
      console.log(`Research campaign ${action === "stop" ? "stopped" : `${action}d`}.`);
      if (action === "resume") {
        const script = process.argv[1];
        if (!script) throw new Error("Unable to locate the Evidra CLI entrypoint.");
        const result = await runProcess([process.execPath, script, "research", "--resume"], root, 7 * 24 * 60 * 60_000, (stream, chunk) => {
          (stream === "stderr" ? process.stderr : process.stdout).write(chunk);
        });
        if (result.exitCode !== 0) process.exitCode = result.exitCode;
      }
    });
}
const researchBudget = research.command("budget").description("Manage the saved research campaign budgets");
researchBudget.command("add <duration>").description("Extend a paused research campaign time budget (for example 90m or 4h)").action((duration: string) => {
    const store = new ResearchStore(statePath);
    const campaign = store.campaign() as (Record<string, unknown> & { budgetMinutes?: number; runtime?: { mode?: unknown } }) | undefined;
    if (!campaign) { store.close(); throw new Error("No research campaign exists."); }
    if (resolveCampaignMode(campaign.runtime?.mode, store.schedulerState().mode) !== "research") { store.close(); throw new Error("The saved campaign is challenge mode. Use evidra challenge budget add <duration>."); }
    if (store.liveControllerLease()) { store.close(); throw new Error("Pause and stop the live controller before extending its budget, then resume it after the extension."); }
    if (campaign.status !== "paused") { store.close(); throw new Error("Only a paused campaign can have its budget extended. Pause it first; stopped campaigns remain stopped."); }
    if (typeof campaign.budgetMinutes !== "number") { store.close(); throw new Error("The saved campaign has no valid time budget."); }
    const extended = extendCampaignBudget(campaign as typeof campaign & { startedAt: string; status: string; budgetMinutes: number }, durationMinutes(duration));
    store.saveCampaign(extended);
    store.setSchedulerState({ status: "paused", mode: "research", currentStep: "budget-extended" });
    store.appendEvent("research.campaign.budget.extended", { mode: "research", addedMinutes: durationMinutes(duration), budgetMinutes: extended.budgetMinutes, source: "operator" });
    store.close();
    console.log(`Research budget extended by ${durationMinutes(duration)} minutes (total ${extended.budgetMinutes}). Use evidra research resume when ready.`);
  });
researchBudget.command("tokens <count>").description("Set a paused research campaign's aggregate agent-token ceiling")
  .action((raw: string) => setPausedCampaignTokenBudget("research", raw));
research.command("steer <message>")
  .description("Deliver guidance to the active campaign at its next safe cycle boundary")
  .action((message: string) => {
    const store = new ResearchStore(statePath);
    const steer = store.enqueueControllerSteer(message);
    store.close();
    if (!steer) throw new Error("No live Evidra controller is running; start or resume a campaign first.");
    console.log(`Steering instruction queued for the next safe boundary (id ${steer.id}).`);
  });
research
  .option("--mode <mode>", "campaign mode: research or challenge", "research")
  .option("--goal <goal>", "ultimate research goal", "Improve the current workspace or research problem with robust, reproducible evidence")
  .option("--budget <duration>", "autonomous budget, e.g. 90m, 4h, or 2d (5m is only a smoke test)", "4h")
  .option("--gpu-budget <hours>", "maximum GPU-hours for this campaign; 0 means unlimited", "0")
  .option("--stop <condition>", "campaign stopping condition", "stop when the research director has sufficient evidence for the stated goal")
  .option("--provider <provider>", "agent provider: codex, claude, or local", "codex")
  .option("--model <model>", "provider model", DEFAULT_CODEX_MODEL)
  .option("--fallback-model <model>", "local Ollama model to use when Codex/Claude is exhausted or unavailable", process.env.EVIDRA_FALLBACK_MODEL ?? "auto")
  .option("--thinking <effort>", "reasoning effort", "medium")
  .option("--lanes <count>", "maximum concurrent research lanes (non-safe teams may use bounded waves)", "3")
  .option("--lane-budget <duration>", "optional hard budget per specialist lane, e.g. 20m or 1h")
  .option("--agent-token-budget <tokens>", "aggregate campaign token budget; pauses after a provider turn reaches it (0 means unlimited)", "0")
  .option("--role-token-budgets <spec>", "per-role token ceilings, e.g. validation scientist=20000,model researcher=30000")
  .option("--autonomy <level>", "autonomous tool policy: safe, fast, or yolo")
  .option("--limit-policy <policy>", "on provider usage limit: auto, wait, fallback, or stop", "auto")
  .option("--executor <executor>", "experiment execution target: local, container, modal, or slurm", "local")
  .option("--trigger-context <json>", "bounded structured event context that caused this campaign to start")
  .option("--routine-id <id>", "internal durable routine identity for queue lineage")
  .option("--resume", "resume the latest durable non-completed research campaign")
  .option("--resume-run <started-at>", "resume a specific retained campaign run by its startedAt timestamp")
  .option("--scout <width>", "scout mode: screen N (2-5) different technique classes per round and promote only the best screens")
  .option("--skip-baseline", "reuse the latest recorded baseline observation")
  .action(async (options: { mode: string; goal: string; budget: string; gpuBudget: string; agentTokenBudget: string; roleTokenBudgets?: string; stop: string; provider: string; model: string; fallbackModel: string; thinking: string; lanes: string; laneBudget?: string; autonomy?: string; limitPolicy: string; executor: string; triggerContext?: string; routineId?: string; resume?: boolean; resumeRun?: string; skipBaseline?: boolean; scout?: string }) => {
    const requestedAutonomy = options.autonomy;
    const savedStore = new ResearchStore(statePath);
    type SavedCampaign = { softBudget?: SoftBudgetState; windDown?: { startedAt: string; reasons: string[]; earlyFinish?: boolean }; idleIntervention?: IdleIntervention; goal?: string; goalSetId?: string; budgetMinutes?: number; gpuBudgetHours?: number; stopCondition?: string; startedAt?: string; status?: "setup" | "running" | "paused" | "completed"; pausedAt?: string; pausedDurationMinutes?: number; triggerContext?: { eventType: string; eventCreatedAt: string }; routineId?: string; runtime?: unknown; runtimeFingerprint?: string; autoExecuteExperiments?: boolean };
    const liveCampaign = savedStore.campaign() as SavedCampaign | undefined;
    const resumeRequested = Boolean(options.resume || options.resumeRun);
    const requestedRun = options.resumeRun?.trim();
    const historicalRun = requestedRun ? savedStore.campaignHistory(128).find((entry) => entry.startedAt === requestedRun) : undefined;
    if (requestedRun && !historicalRun) { savedStore.close(); throw new Error(`No retained campaign run matches startedAt '${requestedRun}'. Run 'evidra research history' to list available runs.`); }
    if (historicalRun?.status === "completed") { savedStore.close(); throw new Error(`Campaign run '${requestedRun}' is completed and cannot be resumed; start a new campaign instead.`); }
    if (historicalRun && liveCampaign?.status === "running" && liveCampaign.startedAt !== historicalRun.startedAt) { savedStore.close(); throw new Error("Cannot resume a historical campaign while another campaign is marked running. Pause or stop the live campaign first."); }
    const savedCampaign = (historicalRun?.campaign ?? liveCampaign) as SavedCampaign | undefined;
    const routineId = options.routineId ?? savedCampaign?.routineId;
    const savedCheckpoint = resumeRequested ? readCampaignCheckpoint(savedCampaign) : undefined;
    const hasCheckpointFields = Boolean(savedCampaign && ["currentCycle", "currentStep", "checkpointedAt"].some((key) => key in savedCampaign));
    const invalidSavedCheckpoint = Boolean(resumeRequested && hasCheckpointFields && !savedCheckpoint);
    if (invalidSavedCheckpoint) savedStore.appendEvent("research.campaign.checkpoint.invalid", { reason: "saved checkpoint failed validation; resume will restart from the current durable campaign boundary" });
    savedStore.close();
    // A resume is a continuation of the durable campaign, not a new run with
    // whichever defaults the current terminal happens to have. Legacy
    // campaigns without runtime metadata retain the explicit CLI settings.
    const savedRuntime = resumeRequested && savedCampaign && savedCampaign.status !== "completed"
      ? readDurableCampaignRuntime(savedCampaign)
      : undefined;
    if (savedRuntime) {
      options.mode = savedRuntime.mode;
      options.provider = savedRuntime.provider;
      options.model = savedRuntime.model;
      options.thinking = savedRuntime.thinking;
      options.lanes = String(savedRuntime.lanes);
      options.laneBudget = savedRuntime.laneBudgetMinutes === undefined ? undefined : `${savedRuntime.laneBudgetMinutes}m`;
      options.agentTokenBudget = savedRuntime.agentTokenBudget === undefined ? "0" : String(savedRuntime.agentTokenBudget);
      options.roleTokenBudgets = serializeRoleTokenBudgets(savedRuntime.roleTokenBudgets);
      options.autonomy = savedRuntime.autonomy;
      options.limitPolicy = savedRuntime.limitPolicy;
      options.executor = savedRuntime.executor;
      options.fallbackModel = savedRuntime.fallbackModel ?? options.fallbackModel;
    }
    options.autonomy = requestedAutonomy ?? options.autonomy ?? "safe";
    // Keep the cost-conscious default migration, but preserve an explicitly
    // selected model when resuming (including an opt-in Astra route).
    if (options.provider === "codex" && options.model === "default") options.model = DEFAULT_CODEX_MODEL;
    // The shared --model default is a Codex model; never send it to Claude.
    if (options.provider === "claude") options.model = effectiveClaudeModel(options.model);
    if (options.provider !== "codex" && options.provider !== "claude" && options.provider !== "local") throw new Error("Provider must be 'codex', 'claude', or 'local'.");
    if (options.routineId && !/^[a-zA-Z0-9_.:-]{1,160}$/.test(options.routineId)) throw new Error("Routine id must be a bounded identifier.");
    if (!["auto", "wait", "fallback", "stop"].includes(options.limitPolicy)) throw new Error("Limit policy must be 'auto', 'wait', 'fallback', or 'stop'.");
    if (options.mode !== "research" && options.mode !== "challenge") throw new Error("Mode must be 'research' or 'challenge'.");
    if (!["safe", "fast", "yolo"].includes(options.autonomy)) throw new Error("Autonomy must be 'safe', 'fast', or 'yolo'.");
    if (!["local", "container", "modal", "slurm"].includes(options.executor)) throw new Error("Executor must be 'local', 'container', 'modal', or 'slurm'.");
    let triggerContext: { eventType: string; eventCreatedAt: string } | undefined;
    if (options.triggerContext) {
      let parsed: unknown;
      try { parsed = JSON.parse(options.triggerContext); } catch { throw new Error("Trigger context must be valid JSON."); }
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || typeof (parsed as { eventType?: unknown }).eventType !== "string" || typeof (parsed as { eventCreatedAt?: unknown }).eventCreatedAt !== "string" || (parsed as { eventType: string }).eventType.length > 120 || (parsed as { eventCreatedAt: string }).eventCreatedAt.length > 80 || !Number.isFinite(Date.parse((parsed as { eventCreatedAt: string }).eventCreatedAt))) throw new Error("Trigger context must contain a bounded eventType and valid eventCreatedAt.");
      triggerContext = { eventType: (parsed as { eventType: string }).eventType, eventCreatedAt: (parsed as { eventCreatedAt: string }).eventCreatedAt };
    }
    const mode = options.mode as "research" | "challenge";
    const autonomy = options.autonomy as AutonomyLevel;
    const adapter = activeCompetition(mode);
    const contract = validateCompetitionContract(adapter.config, adapter.workspacePath(root));
    if (mode === "challenge") {
      if (!contract.valid) requireCompetitionContract(adapter);
    } else if (!contract.valid) {
      console.log("Research workspace has no complete competition contract; continuing with general research evidence and declared outcomes.");
    }
    if (mode === "challenge") await ingestCompetitionSources(adapter);
    let budget = durationMinutes(options.budget);
    const laneBudgetMinutes = options.laneBudget ? durationMinutes(options.laneBudget) : undefined;
    const parsedAgentTokenBudget = Number(options.agentTokenBudget);
    if (!Number.isFinite(parsedAgentTokenBudget) || parsedAgentTokenBudget < 0 || !Number.isInteger(parsedAgentTokenBudget)) throw new Error("Agent token budget must be a non-negative integer; use 0 for unlimited.");
    const roleTokenBudgets = parseRoleTokenBudgets(options.roleTokenBudgets);
    const parsedGpuBudget = Number(options.gpuBudget);
    if (!Number.isFinite(parsedGpuBudget) || parsedGpuBudget < 0) throw new Error("GPU budget must be a non-negative number of hours; use 0 for unlimited.");
    const gpuBudgetHours = resumeRequested && savedCampaign?.gpuBudgetHours !== undefined ? savedCampaign.gpuBudgetHours : parsedGpuBudget;
    let selectedModel: string;
    if (options.provider === "local" && options.model === "default") {
      selectedModel = await resolveLocalFallbackModel("auto");
    } else if (options.provider === "codex") {
      try {
        selectedModel = await resolveCodexModel(options.model);
      } catch (error) {
        if (options.limitPolicy !== "auto" && options.limitPolicy !== "fallback") throw error;
        if (!isProviderFallbackEligible(error)) throw error;
        selectedModel = options.model === "default" ? DEFAULT_CODEX_MODEL : options.model;
      }
    } else {
      selectedModel = options.model;
    }
    let researchModelPool: Array<{ provider: "codex" | "claude" | "local"; model: string }> = [{ provider: options.provider as "codex" | "claude" | "local", model: selectedModel }];
    if (options.provider === "local") {
      try {
        const models = await listLocalModels();
        researchModelPool = models.length ? models.map((model) => ({ provider: "local" as const, model: model.id })) : researchModelPool;
      } catch { /* The already-validated primary model remains usable if discovery briefly fails. */ }
    }
    const laneLimit = Math.max(1, Math.min(6, Number.parseInt(options.lanes, 10) || 1));
    const startupRoute = await resolveStartupProvider({ provider: options.provider as "codex" | "claude" | "local", model: selectedModel, cwd: root, limitPolicy: options.limitPolicy as "auto" | "wait" | "fallback" | "stop" }, options.limitPolicy === "auto" || options.limitPolicy === "fallback" ? options.fallbackModel : "auto");
    if (startupRoute.fallback) {
      const requestedProvider = options.provider;
      options.provider = startupRoute.provider;
      selectedModel = startupRoute.model;
      researchModelPool = [{ provider: startupRoute.provider, model: selectedModel }];
      console.log(`${requestedProvider === "claude" ? "Claude" : "Codex"} startup unavailable; using ${startupRoute.provider}/${selectedModel} before beginning the campaign.`);
    }
    if (options.provider === "codex" && laneLimit > 1) {
      try {
        const available = await listCodexModels();
        researchModelPool = codexResearchModelPool(selectedModel, available, Math.min(4, laneLimit), options.thinking);
      } catch {
        // The already-validated primary model remains usable if model discovery
        // briefly fails; diversity is optional, campaign progress is not.
        researchModelPool = [{ provider: "codex", model: selectedModel }];
      }
    }
    const started = Date.now();
    const runtime: CampaignRuntimeConfig = { mode, provider: options.provider as CampaignRuntimeConfig["provider"], model: selectedModel, fallbackModel: options.fallbackModel, thinking: options.thinking, lanes: laneLimit, ...(laneBudgetMinutes === undefined ? {} : { laneBudgetMinutes }), ...(parsedAgentTokenBudget > 0 ? { agentTokenBudget: parsedAgentTokenBudget } : {}), ...(Object.keys(roleTokenBudgets).length ? { roleTokenBudgets } : {}), autonomy, limitPolicy: options.limitPolicy as CampaignRuntimeConfig["limitPolicy"], executor: options.executor as CampaignRuntimeConfig["executor"] };
    if (resumeRequested && savedRuntime && savedCampaign?.runtimeFingerprint && savedCampaign.runtimeFingerprint !== campaignRuntimeFingerprint(savedRuntime)) {
      throw new Error("Saved campaign runtime integrity check failed; its provider, model, effort, autonomy, lane, limit, or executor policy was modified. Start a new campaign or restore the original campaign state.");
    }
    const autonomyOverride = Boolean(resumeRequested && savedRuntime && requestedAutonomy && requestedAutonomy !== savedRuntime.autonomy && campaignRuntimeMatchesExceptAutonomy(savedRuntime, runtime));
    if (resumeRequested && savedRuntime && campaignRuntimeFingerprint(savedRuntime) !== campaignRuntimeFingerprint(runtime) && !autonomyOverride) {
      throw new Error("Resumed campaign route differs from its saved runtime policy. Only an explicit autonomy-only override is supported; provider, model, effort, lanes, budgets, limit policy, and executor remain fixed.");
    }
    const releaseLease = await acquireCliControllerLease(mode, resumeRequested ? savedCampaign?.startedAt : undefined);
    let campaign: { goal: string; goalSetId: string; budgetMinutes: number; gpuBudgetHours: number; stopCondition: string; startedAt: string; status: "running" | "paused" | "completed"; pausedAt?: string; pausedDurationMinutes?: number; triggerContext?: { eventType: string; eventCreatedAt: string }; routineId?: string; runtime: CampaignRuntimeConfig; runtimeFingerprint: string; autoExecuteExperiments: boolean; softBudget?: SoftBudgetState; windDown?: { startedAt: string; reasons: string[]; earlyFinish?: boolean }; idleIntervention?: IdleIntervention; finishedAt?: string; budgetExhausted?: boolean } & Partial<CampaignCheckpoint> = resumeRequested && savedCampaign && savedCampaign.status !== "completed"
      ? { ...resumeCampaign({ goal: savedCampaign.goal ?? options.goal, budgetMinutes: savedCampaign.budgetMinutes ?? budget, stopCondition: savedCampaign.stopCondition ?? options.stop, startedAt: savedCampaign.startedAt ?? new Date(started).toISOString(), status: savedCampaign.status === "paused" ? "paused" : "running", pausedAt: savedCampaign.pausedAt, pausedDurationMinutes: savedCampaign.pausedDurationMinutes, runtime: savedRuntime ?? runtime, runtimeFingerprint: savedCampaign.runtimeFingerprint ?? campaignRuntimeFingerprint(savedRuntime ?? runtime) }), goalSetId: typeof savedCampaign.goalSetId === "string" && savedCampaign.goalSetId.trim() ? savedCampaign.goalSetId : phaseGoalSetId(savedCampaign.goal ?? options.goal, mode), gpuBudgetHours, status: "running", ...(savedCampaign.triggerContext ? { triggerContext: savedCampaign.triggerContext } : {}), ...(routineId ? { routineId } : {}), runtime, runtimeFingerprint: campaignRuntimeFingerprint(runtime), autoExecuteExperiments: savedCampaign.autoExecuteExperiments === true || autonomy !== "safe",
        // Durable controller state must survive a resume: dropping softBudget made every restart re-derive the ceiling from the ceiling.
        ...durableControllerFields(savedCampaign) }
      : (() => { const startedAt = new Date(started).toISOString(); return { goal: options.goal, goalSetId: phaseGoalSetId(options.goal, mode, startedAt), budgetMinutes: budget, gpuBudgetHours, stopCondition: options.stop, startedAt, status: "running" as const, ...(triggerContext ? { triggerContext } : {}), ...(routineId ? { routineId } : {}), runtime, runtimeFingerprint: campaignRuntimeFingerprint(runtime), autoExecuteExperiments: autonomy !== "safe" }; })();
    // Resumes must continue against the durable total, not Commander’s default
    // 4-hour option injected by `challenge resume` / `research resume`.
    // Soft budget: the requested budget is a TARGET. campaign.budgetMinutes becomes the hard ceiling, so every legacy
    // budget check below is the ceiling; the target/wind-down logic lives in budgetBoundary().
    const budgetSettings = resolveBudgetSettings(adapter.config.budget);
    if (campaign.status !== "completed") {
      // target (what the operator asked for) and ceiling (derived, == campaign.budgetMinutes) are separate persisted fields; a saved
      // state is only re-synced, and a state compounded by the old resume bug is restored from the first recorded budget.
      const budgetStore = new ResearchStore(statePath);
      const firstBudget = (() => { try { return firstRecordedBudgetMinutes(budgetStore.eventsByType("research.campaign.updated").filter((event) => (event.payload as { startedAt?: unknown } | undefined)?.startedAt === campaign.startedAt).sort((left, right) => left.createdAt.localeCompare(right.createdAt)), campaign.startedAt); } finally { budgetStore.close(); } })();
      let soft = reconcileSoftBudget({ saved: campaign.softBudget, budgetMinutes: campaign.budgetMinutes, agentTokenBudget: campaign.runtime.agentTokenBudget, firstRecordedBudgetMinutes: firstBudget }, budgetSettings);
      if (soft.migratedFrom && !campaign.softBudget?.migratedFrom) console.log(`Budget · repaired a compounded target (was ${soft.migratedFrom.targetMinutes} min target / ${soft.migratedFrom.ceilingMinutes} min ceiling); target restored to ${soft.targetMinutes} min, ceiling ${soft.ceilingMinutes} min.`);
      const tokenTarget = campaign.runtime.agentTokenBudget && campaign.runtime.agentTokenBudget > 0 ? campaign.runtime.agentTokenBudget : undefined;
      if (tokenTarget !== soft.targetTokens) soft = { ...soft, targetTokens: tokenTarget, ceilingTokens: tokenTarget ? Math.round(tokenTarget * (budgetSettings.mode === "hard" ? 1 : budgetSettings.tokenCeilingFraction)) : undefined };
      campaign = { ...campaign, softBudget: soft, budgetMinutes: soft.ceilingMinutes };
      if (resumeRequested && !campaign.windDown) {
        const resumedJobs = resumeAllSuspendedTraining(root);
        if (resumedJobs.length) { const jobStore = new ResearchStore(statePath); jobStore.appendEvent("training.resumed_after_suspend", { jobs: resumedJobs }); jobStore.close(); console.log(`Resumed ${resumedJobs.length} suspended training job(s) from their checkpoints: ${resumedJobs.join(", ")}`); }
      }
    }
    budget = campaign.budgetMinutes;
    const notifyEvent = (event: NotifyEvent, payload: unknown): void => { runNotify(adapter.config.notify, event, payload, { root, stateDirectory }); };
    const shutdownContext = { root, stateDirectory, statePath };
    installTerminationHandlers(shutdownContext, { notify: adapter.config.notify });
    if (!resumeRequested) {
      const campaignStore = new ResearchStore(statePath);
      const suspended = campaignStore.pauseTasksForOtherCampaigns(campaign.startedAt);
      if (suspended.length) console.log(`Campaign isolation · suspended ${suspended.length} live task(s) from prior campaign(s); checkpoints retained.`);
      campaignStore.close();
    }
    if (resumeRequested && invalidSavedCheckpoint) console.log("Saved campaign checkpoint is invalid; preserving the campaign and restarting from a safe cycle boundary.");
    if (resumeRequested) console.log(savedCampaign && savedCampaign.status !== "completed" ? `Resuming durable research campaign from ${savedCampaign.startedAt ?? "saved state"}.` : "No resumable campaign found; starting a new research campaign.");
    if (autonomyOverride) {
      const overrideStore = new ResearchStore(statePath);
      overrideStore.saveCampaign(campaign);
      overrideStore.appendEvent("research.campaign.autonomy.overridden", { campaignStartedAt: campaign.startedAt, previous: savedRuntime?.autonomy, next: autonomy, reason: "explicit resume option; all other runtime fields matched" });
      overrideStore.close();
      console.log(`Campaign autonomy explicitly changed: ${savedRuntime?.autonomy} → ${autonomy}. External submissions remain gated.`);
    }
    const objective = `${campaign.goal}. Stop condition: ${campaign.stopCondition}`;
    const campaignGoalSetId = campaign.goalSetId;
    let cycle = resumeRequested ? nextCampaignCycle(savedCheckpoint) : 0;
    let idleGuidanceText = campaign.idleIntervention ? idleGuidance({ diagnosis: campaign.idleIntervention.diagnosis }) : "";
    const WIND_DOWN_GUIDANCE = "\n\nWIND-DOWN: the campaign is closing. Do NOT propose new hypotheses or training jobs and do not start new families. Only finish in-flight experiments, evaluate trained outputs that just completed, and replicate or confirm the current champion. Anything new is deferred to the handoff.";
    const sleepMs = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
    /** Closing steps: independently confirm the champion if needed, then holdout the champion and the top near-misses. */
    const runClosingSteps = async (): Promise<{ confirmed?: string; holdouts: string[]; skipped?: string }> => {
      const result: { confirmed?: string; holdouts: string[]; skipped?: string } = { holdouts: [] };
      if (campaignRemainingMs({ ...campaign, startedAt: campaign.startedAt }) <= 0) return { ...result, skipped: "budget ceiling already reached" };
      const metricName = adapter.config.metric.name;
      const direction = adapter.config.metric.direction;
      const store = new ResearchStore(statePath);
      let championId: string | undefined;
      try { championId = championExperimentIds(store, campaign.startedAt).at(-1); } finally { store.close(); }
      if (!championId) return { ...result, skipped: "no champion" };
      // 1. Independent confirmation.
      const confirmStore = new ResearchStore(statePath);
      const alreadyConfirmed = confirmStore.eventsByType("experiment.autonomous.replication.completed").some((event) => { const p = event.payload as { parentId?: string; independent?: boolean }; return p.parentId === championId && p.independent !== false; });
      const championEntry = confirmStore.experiments().find((entry) => entry.id === championId);
      confirmStore.close();
      const parentManifest = championEntry ? ExperimentManifestSchema.safeParse(championEntry.payload) : undefined;
      if (!alreadyConfirmed && parentManifest?.success) {
        const plan = planReplication(adapter.config, { environment: parentManifest.data.resources.environment, bootstrapSeed: resolveRatchetPolicy(adapter.config.ratchet).bootstrapSeed });
        const replication = createReplicationManifest(parentManifest.data, adapter.config, plan);
        const setupStore = new ResearchStore(statePath);
        setupStore.saveExperiment({ id: replication.id, payload: { ...replication, status: "proposed", replicationOf: championId, automatic: true, closing: true, replicationPlan: plan, executionPlan: createExecutionPlan(replication) } });
        setupStore.saveEdge({ id: `edge_${replication.id}_${championId}`, fromId: replication.id, toId: championId, relation: "replicates", confidence: 1, evidenceIds: [] });
        setupStore.appendEvent("replication.manifest.created", { parentId: championId, replicationId: replication.id, automatic: true, closing: true, plan });
        setupStore.close();
        console.log(`Wind-down · confirming champion ${championId} with independent replication ${replication.id}`);
        const run = await runCampaignExperiment(root, replication.id, "all", campaignRemainingMs({ ...campaign, startedAt: campaign.startedAt }));
        const doneStore = new ResearchStore(statePath);
        doneStore.appendEvent(run.exitCode === 0 ? "experiment.autonomous.replication.completed" : "experiment.autonomous.replication.failed", { parentId: championId, replicationId: replication.id, exitCode: run.exitCode, independent: plan.independent, closing: true, stdout: run.stdout.slice(-2000), stderr: run.stderr.slice(-2000) });
        doneStore.close();
        result.confirmed = replication.id;
      }
      // 2. Closing holdouts: champion + top near-misses.
      const holdoutCommand = adapter.config.evaluator.holdoutCommand;
      if (holdoutCommand) {
        const ledger = readImprovementLedger(stateDirectory).filter((entry) => !entry.campaignStartedAt || entry.campaignStartedAt === campaign.startedAt);
        const near = [...new Set(ledger.filter((entry) => entry.stage === "full" && !entry.accepted && typeof entry.improvement === "number" && entry.improvement > 0 && entry.experimentId !== championId).sort((a, b) => (b.improvement ?? 0) - (a.improvement ?? 0)).map((entry) => entry.experimentId))].slice(0, budgetSettings.mode === "soft" ? (adapter.config.budget?.closingNearMisses ?? 3) : 0);
        const original = (() => { const s2 = new ResearchStore(statePath); try { return s2.eventsByType("experiment.holdout.completed").filter((e) => (e.payload as { experimentId?: string }).experimentId === "original").map((e) => (e.payload as { metric?: number | null }).metric).find((m) => typeof m === "number"); } finally { s2.close(); } })();
        let championHoldout: number | undefined;
        for (const [index, id] of [championId, ...near].entries()) {
          const holdStore = new ResearchStore(statePath);
          const already = holdStore.eventsByType("experiment.holdout.closing").some((e) => (e.payload as { experimentId?: string }).experimentId === id && e.createdAt >= campaign.startedAt);
          const experiment = holdStore.experiments().find((entry) => entry.id === id)?.payload as { worktreePath?: string; hypothesisId?: string } | undefined;
          const hypothesisPayload = experiment?.hypothesisId ? holdStore.hypotheses().find((entry) => entry.id === experiment.hypothesisId)?.payload : undefined;
          const environment = experiment?.worktreePath ? safeWorkerEnvironment({ ...(adapter.config.execution?.environment ?? {}), ...experimentEnvironmentFor(holdStore, id), HOME: prepareWorkerHome(experiment.worktreePath) }) : undefined;
          holdStore.close();
          if (already || !experiment?.worktreePath || !environment || !existsSync(experiment.worktreePath) || campaignRemainingMs({ ...campaign, startedAt: campaign.startedAt }) <= 0) continue;
          const cwd = join(experiment.worktreePath, relative(root, adapter.workspacePath(root)));
          const metric = await holdoutMetricFor(cwd, commandForCandidate(holdoutCommand, hypothesisPayload), environment, metricName, adapter.config.evaluatorTimeoutMinutes);
          if (index === 0) championHoldout = metric;
          const reference = index === 0 ? original : championHoldout ?? original;
          const record = new ResearchStore(statePath);
          record.appendEvent("experiment.holdout.closing", { experimentId: id, metric: metric ?? null, reference: reference ?? null, kept: holdoutAllows(metric, reference, direction), role: index === 0 ? "champion" : "near-miss" });
          record.close();
          result.holdouts.push(id);
        }
      }
      return result;
    };
    /** Finish the campaign after the closing steps: completed, finalize runs after the loop, handoff is written there. */
    const closeOut = async (kind: "wind-down" | "early-finish"): Promise<"break"> => {
      const closing = await runClosingSteps();
      const finishedAt = new Date().toISOString();
      campaign = { ...campaign, status: "completed", finishedAt, pausedAt: undefined };
      const closeStore = new ResearchStore(statePath);
      closeStore.saveCampaign(campaign);
      closeStore.setSchedulerState({ status: "idle", mode, currentStep: "campaign-terminal" });
      closeStore.appendEvent("research.campaign.wound_down", { cycle, kind, closing, reasons: campaign.windDown?.reasons ?? [] });
      closeStore.close();
      campaign = recordCampaignCheckpoint(campaign, mode, cycle, "campaign-terminal");
      console.log(`Campaign ${kind === "early-finish" ? "finished early" : "wound down"}: ${(campaign.windDown?.reasons ?? []).join("; ")}`);
      return "break";
    };
    /** The soft-budget gate, evaluated before every cycle. */
    const budgetBoundary = async (): Promise<"continue" | "break"> => {
      const soft = campaign.softBudget;
      if (!soft) return "continue";
      advanceTraining(root);
      const elapsed = campaignElapsedMinutes(campaign);
      const store = new ResearchStore(statePath);
      let jobs: Array<{ experimentId: string; status: string; etaMinutes: number | null }>;
      let assessment: ReturnType<typeof assessBudget>;
      try {
        const evaluatedTotal = countEvaluatedExperiments(store, campaign.startedAt);
        store.appendEvent("budget.cycle.snapshot", { campaignStartedAt: campaign.startedAt, cycle, at: new Date().toISOString(), ...progressCounters(stateDirectory, root, campaign.startedAt), evaluatedTotal });
        // Experiments are being evaluated again: the idle intervention did its job and is retired.
        if (campaign.idleIntervention && evaluatedTotal > campaign.idleIntervention.evaluatedTotal) { campaign = { ...campaign, idleIntervention: undefined }; idleGuidanceText = ""; store.appendEvent("research.director.idle_recovered", { cycle, evaluatedTotal }); store.saveCampaign(campaign); }
        jobs = trainingBriefs(root).map((brief) => ({ experimentId: brief.experimentId, status: brief.status, etaMinutes: brief.etaMinutes }));
        assessment = assessBudget({ settings: budgetSettings, state: soft, elapsedMinutes: elapsed, tokensUsed: campaignAgentTokens(store.eventsByType("research.agent.usage"), campaign.startedAt), history: readCycleHistory(store, campaign.startedAt), jobs, topPriorScore: topOpenPriorScore(store, campaign.startedAt), windDownActive: Boolean(campaign.windDown), ...(campaign.idleIntervention ? { idleIntervention: { cycle: campaign.idleIntervention.cycle, evaluatedTotal: campaign.idleIntervention.evaluatedTotal } } : {}) });
      } finally { store.close(); }
      if (assessment.action === "continue") {
        if (assessment.slideToFraction !== undefined) {
          const slid: SoftBudgetState = { ...soft, windDownFraction: assessment.slideToFraction, slides: [...soft.slides, { at: new Date().toISOString(), elapsedMinutes: Math.round(elapsed), toFraction: assessment.slideToFraction, reasons: assessment.extendReasons }] };
          campaign = { ...campaign, softBudget: slid };
          const slideStore = new ResearchStore(statePath);
          slideStore.saveCampaign(campaign);
          slideStore.appendEvent("research.campaign.budget.extended", { mode, source: "auto-slide", reasons: assessment.extendReasons, windDownFraction: assessment.slideToFraction, projectedEndMinutes: Math.round(assessment.projectedEndMinutes), ceilingMinutes: soft.ceilingMinutes });
          slideStore.close();
          console.log(`Budget · target reached but progress continues; wind-down slid to ${(assessment.slideToFraction * 100).toFixed(0)}% of target (${assessment.extendReasons.join("; ")}). Hard ceiling ${soft.ceilingMinutes} min.`);
          notifyEvent("budget-extended", { reasons: assessment.extendReasons, windDownFraction: assessment.slideToFraction, ceilingMinutes: soft.ceilingMinutes });
        }
        return "continue";
      }
      if (assessment.action === "idle-intervene") {
        // Director idle: record the diagnosis, relax the cooldowns, and ask the director again with the idle reason attached.
        const actions = ["relaxed the prior-results and ledger cooldowns for this cycle's scout round (the oldest cooldown is lifted if no class would otherwise be eligible)", "attached the idle reason to the director objective and forbade another inspect-only answer", "retired failure-driven allocations that had no new run behind them"];
        const idle = assessment.idle!;
        campaign = { ...campaign, idleIntervention: { cycle, at: new Date().toISOString(), evaluatedTotal: idle.evaluatedTotal, diagnosis: idle.diagnosis, actions } };
        idleGuidanceText = idleGuidance({ diagnosis: idle.diagnosis, lifted: "Cooldowns were relaxed: a class that was on cooldown may be proposed again." });
        const idleStore = new ResearchStore(statePath);
        idleStore.saveCampaign(campaign);
        idleStore.appendEvent("research.director.idle", { cycle, diagnosis: idle.diagnosis, evaluatedTotal: idle.evaluatedTotal, actions });
        idleStore.close();
        console.log(`Director idle · ${idle.diagnosis} Intervening: ${actions.join("; ")}.`);
        return "continue";
      }
      if (assessment.action === "stop-at-ceiling") {
        // The only hard stop. Jobs are suspended with resume tokens, never killed.
        const suspended = suspendInFlightTraining(root, `budget ceiling: ${assessment.reasons[0]}`);
        campaign = pauseCampaignForBudget(campaign);
        const ceilingStore = new ResearchStore(statePath);
        ceilingStore.saveCampaign(campaign);
        ceilingStore.setSchedulerState({ status: "paused", mode, currentStep: "budget-exhausted" });
        ceilingStore.appendEvent("research.campaign.budget_exhausted", { cycle, reason: assessment.reasons[0], ceiling: true, suspendedJobs: suspended, objectiveMet: false, checkpointPreserved: true, resumeWith: "evidra resume --from-handoff --extend <duration>" });
        ceilingStore.close();
        campaign = recordCampaignCheckpoint(campaign, mode, cycle, "campaign-terminal");
        console.log(`Budget ceiling reached (${assessment.reasons[0]}); ${suspended.length} training job(s) suspended with resume tokens.`);
        return "break";
      }
      if (assessment.action === "early-finish") {
        campaign = { ...campaign, windDown: { startedAt: new Date().toISOString(), reasons: assessment.reasons, earlyFinish: true } };
        const earlyStore = new ResearchStore(statePath);
        earlyStore.saveCampaign(campaign);
        earlyStore.appendEvent("research.campaign.early_finish", { cycle, diagnosis: assessment.stagnation?.diagnosis, cycles: assessment.stagnation?.cycles });
        earlyStore.close();
        notifyEvent("wind-down-start", { early: true, reasons: assessment.reasons });
        suspendJobsThatDoNotFit(root, jobs, elapsed, soft.ceilingMinutes);
        return closeOut("early-finish");
      }
      // wind-down
      if (!campaign.windDown) {
        campaign = { ...campaign, windDown: { startedAt: new Date().toISOString(), reasons: assessment.reasons }, softBudget: { ...soft, windDownStartedAt: new Date().toISOString() } };
        const windStore = new ResearchStore(statePath);
        windStore.saveCampaign(campaign);
        windStore.appendEvent("research.campaign.wind_down.started", { cycle, reasons: assessment.reasons, usedFraction: assessment.usedFraction, projectedEndMinutes: Math.round(assessment.projectedEndMinutes) });
        windStore.close();
        console.log(`Wind-down started: ${assessment.reasons.join("; ")}. No new hypotheses or training; in-flight work finishes, then closing steps.`);
        notifyEvent("wind-down-start", { reasons: assessment.reasons, usedFraction: assessment.usedFraction });
        writeHandoff({ ...shutdownContext, reason: "wind-down" });
      }
      const split = suspendJobsThatDoNotFit(root, jobs, elapsed, soft.ceilingMinutes);
      if (split.suspended.length) console.log(`Wind-down · suspended ${split.suspended.join(", ")} (ETA does not fit before the ceiling); resume tokens are in the handoff.`);
      const pendingStore = new ResearchStore(statePath);
      const waiting = pendingStore.experiments().filter((entry) => (entry.payload as { status?: unknown }).status === "training").map((entry) => String((entry.payload as { parent?: unknown }).parent ?? entry.id));
      pendingStore.close();
      const uncollected = waiting.filter((owner) => { const job = readTraining(root, owner); return job?.status === "completed" || job?.status === "failed"; });
      if (!split.kept.length && !uncollected.length) return closeOut("wind-down");
      if (split.kept.length && !uncollected.length) {
        // Idle-wait for a fitting job to finish without burning director turns.
        console.log(`Wind-down · waiting for ${split.kept.join(", ")} (ETA fits before the ceiling).`);
        while (campaignRemainingMs({ ...campaign, startedAt: campaign.startedAt }) > 0) {
          await sleepMs(30_000);
          advanceTraining(root);
          if (split.kept.some((id) => { const status = readTraining(root, id)?.status; return status !== "queued" && status !== "running"; })) break;
        }
      }
      return "continue";
    };
    campaignLoop: do {
      campaign = recordCampaignCheckpoint(campaign, mode, cycle, "cycle-start");
      const directive = await waitForControllerDirective(
        () => {
          if (campaign.status === "paused") return;
          campaign = pauseCampaign(campaign);
          const pausedStore = new ResearchStore(statePath);
          pausedStore.saveCampaign(campaign);
          pausedStore.setSchedulerState({ status: "paused", mode, currentStep: "controller-paused" });
          pausedStore.appendEvent("research.controller.paused", { cycle, source: "controller request" });
          pausedStore.close();
          console.log("Research controller paused; waiting for a resume request.");
        },
        () => {
          campaign = resumeCampaign(campaign);
          const resumedStore = new ResearchStore(statePath);
          resumedStore.saveCampaign(campaign);
          resumedStore.setSchedulerState({ status: "running", mode, currentStep: "controller-resumed" });
          resumedStore.appendEvent("research.controller.resumed", { cycle, source: "controller request" });
          resumedStore.close();
          console.log("Research controller resumed from the durable pause boundary.");
        },
      );
      if (directive === "stop") {
        acknowledgeModalControllerControl("stop");
        campaign.status = "completed";
        const stoppedStore = new ResearchStore(statePath);
        stoppedStore.saveCampaign(campaign);
        stoppedStore.appendEvent("research.controller.stop", { cycle, reason: "remote controller stop request" });
        stoppedStore.setSchedulerState({ status: "idle", mode, currentStep: "controller-stopped" });
        stoppedStore.close();
        console.log("Research controller stop requested; stopped at the next safe boundary.");
        break;
      }
      // Enforce the wall-clock budget before ingesting dynamic sources,
      // inspecting the workspace, or rerunning a challenge baseline. This is
      // especially important after resume: a campaign can be reopened after
      // its budget expired while the previous controller was offline.
      if (await budgetBoundary() === "break") break;
      if (campaignRemainingMs({ ...campaign, startedAt: campaign.startedAt }) <= 0) {
        campaign = pauseCampaignForBudget(campaign);
        const expiredStore = new ResearchStore(statePath);
        expiredStore.saveCampaign(campaign);
        expiredStore.setSchedulerState({ status: "paused", mode, currentStep: "budget-exhausted" });
        expiredStore.appendEvent("research.campaign.budget_exhausted", { cycle, reason: "wall-clock budget exhausted at cycle boundary", objectiveMet: false, checkpointPreserved: true, resumeWith: `${mode} budget add <duration>, then ${mode} resume` });
        expiredStore.close();
        campaign = recordCampaignCheckpoint(campaign, mode, cycle, "campaign-terminal");
        console.log(`${mode === "challenge" ? "Challenge" : "Research"} budget exhausted before starting another cycle.`);
        break;
      }
      cycle += 1;
      if (adapter.id !== "local-research") {
        const evaluatorCheck = await runEvaluatorPreflight(adapter);
        if (!evaluatorCheck.ok) {
          campaign = pauseCampaign(campaign);
          const blockedStore = new ResearchStore(statePath);
          blockedStore.saveCampaign(campaign);
          blockedStore.setSchedulerState({ status: "paused", mode, currentStep: "evaluator-preflight-failed" });
          blockedStore.appendEvent("research.preflight.blocked", { cycle, reason: evaluatorCheck.reason.slice(0, 4000) });
          blockedStore.appendEvent("research.attention.raised", { id: "evaluator-preflight", severity: "critical", kind: "evaluator-preflight", summary: "Evaluator cannot produce a metric in a fresh worktree; campaign paused before spending director cycles", next: "evidra launch evaluator-preflight" });
          blockedStore.close();
          console.log(`\n${evaluatorCheck.reason}\n\nCampaign paused. Fix the evaluator environment, then resume.`);
          break;
        }
      }
      if (mode === "challenge") await ingestCompetitionSources(adapter);
      const store = new ResearchStore(statePath);
      if (!store.project()) store.createProject({ id: `evidra-${adapter.id}`, name: adapter.config.name, competitionId: adapter.id, config: adapter.config });
      store.saveCampaign(campaign);
      const steering = store.consumeControllerSteers();
      const operatorSteeringMessages = steering.map((item) => item.message);
      const steeringGuidance = steering.length
        ? `\n\nOperator steering received at the cycle boundary. Incorporate these instructions into this cycle while preserving the evidence, reproducibility, and permission gates:\n${steering.map((item) => `- ${item.message}`).join("\n")}`
        : "";
      const storedGoals = store.phaseGoals().map((entry) => PhaseGoalSchema.parse(entry.payload));
      if (!phaseGoalsForMode(storedGoals, mode, campaignGoalSetId).length) for (const goal of definePhaseGoals(campaign.goal, mode, campaignGoalSetId)) store.savePhaseGoal({ id: goal.id, phase: goal.phase, status: goal.status, payload: goal });
      const staleExperiment = store.experiments().find((entry) => {
        const payload = entry.payload && typeof entry.payload === "object" ? entry.payload as { status?: unknown; stale?: unknown; recoveryAttempted?: unknown } : {};
        return payload.status === "failed" && payload.stale === true && payload.recoveryAttempted !== true;
      });
      if (staleExperiment) {
        const stalePayload = staleExperiment.payload && typeof staleExperiment.payload === "object" ? staleExperiment.payload as Record<string, unknown> : {};
        // Older Evidra versions could leave a partial experiment shell behind
        // before the immutable manifest was written. It is not safe to replay
        // such a record: there is no dataset, change, resource, or acceptance
        // contract to recover. Quarantine it and let the director select a
        // fresh hypothesis instead of emitting schema noise every cycle.
        const recoveryFields = ["gitCommit", "datasetVersion", "splitVersion", "change", "resources", "evaluation", "acceptance"];
        if (!recoveryFields.every((field) => stalePayload[field] !== undefined)) {
          store.saveExperiment({ id: staleExperiment.id, payload: { ...stalePayload, status: "failed", stale: false, recoverySkipped: true, recoveryError: "partial legacy experiment record; immutable recovery manifest is unavailable" } });
          store.appendEvent("experiment.recovery.skipped", { experimentId: staleExperiment.id, reason: "partial legacy record; preserved without replay" });
          store.close();
          continue;
        }
        store.saveExperiment({ id: staleExperiment.id, payload: { ...stalePayload, status: "scheduled", recoveryAttempted: true, recoveryAttemptedAt: new Date().toISOString() } });
        store.appendEvent("experiment.recovery.scheduled", { experimentId: staleExperiment.id, reason: "controller restart", attempt: Number(stalePayload.recoveryAttempts ?? 0) + 1, policy: "one bounded retry of the immutable manifest" });
        store.close();
        console.log(`Recovering stale experiment ${staleExperiment.id} once before choosing a new research action...`);
        let recovery: { exitCode: number; stdout: string; stderr: string };
        try {
          recovery = await runCampaignExperiment(root, staleExperiment.id);
        } catch (error) {
          recovery = {
            exitCode: 1,
            stdout: "",
            stderr: error instanceof Error ? error.message : String(error),
          };
        }
        const recoveryStore = new ResearchStore(statePath);
        if (recovery.exitCode !== 0) {
          const recoveredEntry = recoveryStore.experiments().find((entry) => entry.id === staleExperiment.id);
          if (recoveredEntry) {
            const recoveredPayload = recoveredEntry.payload && typeof recoveredEntry.payload === "object" ? recoveredEntry.payload as Record<string, unknown> : {};
            recoveryStore.saveExperiment({ id: staleExperiment.id, payload: { ...recoveredPayload, status: "failed", stale: false, recoveryAttempted: true, recoveryError: recovery.stderr || recovery.stdout || `exit code ${recovery.exitCode}` } });
          }
        }
        recoveryStore.appendEvent(recovery.exitCode === 0 ? "experiment.recovery.completed" : "experiment.recovery.failed", { experimentId: staleExperiment.id, exitCode: recovery.exitCode, stdout: recovery.stdout.slice(-2000), stderr: recovery.stderr.slice(-2000) });
        recoveryStore.close();
        continue;
      }
      const phaseGoal = activePhaseGoal(phaseGoalsForMode(store.phaseGoals().map((entry) => PhaseGoalSchema.parse(entry.payload)), mode, campaignGoalSetId));
      if (phaseGoal?.phase === "validation") {
        const policyPaths = validationPaths();
        const policyLock = readValidationPolicyLock(policyPaths.lock);
        if (policyLock?.locked && !phaseGoalEventsSince(phaseGoal, store.eventsByTypes(["validation.policy.reused"])).length) {
          const reconciliation = reconcileValidationPolicyLock(policyPaths, createValidationPolicy(adapter.config), (lock) => candidatesEvaluatedUnderPolicy(store, lock));
          if (reconciliation.status === "current" && reconciliation.policy) {
            const existingPolicy = reconciliation.policy;
            store.appendEvent("validation.policy.reused", { path: policyPaths.policy, checksum: reconciliation.checksum, version: existingPolicy.version, datasetRevision: existingPolicy.datasetRevision, primarySplit: existingPolicy.primarySplit, metric: existingPolicy.metric, locked: true, reason: "reused the checksum-verified immutable policy because its complete validation contract matches the active task" });
          } else if (reconciliation.status === "relocked" && reconciliation.policy) {
            // Auditable replacement: the old and new checksums and the
            // changed contract fields are durable, and no candidate was
            // judged under the stale policy.
            const audit = { reason: reconciliation.reason, previousChecksum: reconciliation.previousChecksum, checksum: reconciliation.checksum, previousVersion: reconciliation.previousVersion, version: reconciliation.version, changedFields: reconciliation.changedFields, automatic: true };
            store.appendEvent("validation.policy.unlocked", { ...reconciliation.unlockRecord, automatic: true });
            store.appendEvent("validation.policy.created", { path: policyPaths.policy, checksum: reconciliation.checksum, policy: reconciliation.policy, automatic: true, reason: reconciliation.reason });
            store.appendEvent("validation.policy.locked", { ...reconciliation.lockRecord, automatic: true, reason: reconciliation.reason, previousChecksum: reconciliation.previousChecksum });
            store.appendEvent("validation.policy.stale_lock.resolved", audit);
            store.appendEvent("research.attention.cleared", { id: "validation-policy-stale", reason: "stale validation lock regenerated and re-locked" });
            console.log(`Validation policy was stale (${reconciliation.changedFields.join(", ")}); no candidate was evaluated under it, so it was regenerated and re-locked (${reconciliation.previousChecksum} -> ${reconciliation.checksum}).`);
          } else if (reconciliation.status === "operator_required") {
            const prior = store.eventsByType("validation.policy.stale_lock.blocked", 1).at(-1)?.payload as { previousChecksum?: unknown; expectedVersion?: unknown } | undefined;
            if (prior?.previousChecksum !== reconciliation.previousChecksum || prior?.expectedVersion !== reconciliation.version) {
              store.appendEvent("validation.policy.stale_lock.blocked", { reason: reconciliation.reason, previousChecksum: reconciliation.previousChecksum, previousVersion: reconciliation.previousVersion, expectedVersion: reconciliation.version, changedFields: reconciliation.changedFields, evaluatedExperimentIds: reconciliation.evaluatedExperimentIds.slice(0, 50), commands: reconciliation.commands });
              store.appendEvent("research.attention.raised", {
                id: "validation-policy-stale",
                severity: "critical",
                kind: "validation-policy-stale",
                summary: `Locked validation policy ${reconciliation.previousVersion} no longer matches the task (${reconciliation.changedFields.join(", ")}); ${reconciliation.evaluatedExperimentIds.length} candidate(s) were evaluated under it, so it was not changed automatically`,
                next: reconciliation.commands.join(" && "),
              });
            }
            console.log(`Validation policy lock is stale (${reconciliation.changedFields.join(", ")}) and ${reconciliation.evaluatedExperimentIds.length} candidate(s) were evaluated under it. Operator action required:\n${reconciliation.commands.map((command) => `  ${command}`).join("\n")}`);
          }
        }
      }
      // Paperclip-style governance boundary: stale work is recoverable, but
      // ambiguous campaign lineage is not. Pause before allocating any agent.
      store.staleLaneTickets();
      store.staleAgentLanes();
      const recoveredDirectives = store.recoverStaleAgentDirectives();
      if (recoveredDirectives.length) console.log(`Research recovery · resolved stale directives ${recoveredDirectives.join(", ")}`);
      const alignment = campaign ? goalAlignment(store) : undefined;
      if (alignment?.status === "blocked") {
        pauseForGoalAlignment(store, alignment, "cli-autonomous-cycle");
        const message = formatGoalAlignment(alignment);
        store.close();
        throw new Error(`Autonomous campaign paused before agent allocation.\n${message}`);
      }
      const organizationBudget = campaignOrganization(store).totals.budget;
      const organizationBudgetUtilization = Math.max(organizationBudget.tokenUtilization ?? 0, organizationBudget.costUtilization ?? 0);
      if (organizationBudgetUtilization >= 1 && (organizationBudget.tokenBudget !== null || organizationBudget.costBudgetUsd !== null)) {
        campaign = pauseCampaign(campaign);
        store.saveCampaign(campaign);
        const cancelledTasks = store.cancelQueuedTasksForCampaign(campaign.startedAt);
        store.setSchedulerState({ status: "paused", mode, currentStep: "queue-budget-exhausted" });
        store.appendEvent("research.queue_budget.exhausted", { campaignStartedAt: campaign.startedAt, utilization: organizationBudgetUtilization, budget: organizationBudget, cancelledTasks, action: "pause-before-agent-allocation" });
        store.close();
        console.log(`Campaign queue budget exhausted (${Math.round(organizationBudgetUtilization * 100)}%); paused before agent allocation. Cancelled ${cancelledTasks.length} queued task(s).`);
        break campaignLoop;
      }
      const agentTokenBudget = campaign.runtime.agentTokenBudget ?? 0;
      if (agentTokenBudget > 0) {
        const agentTokens = campaignAgentTokens(store.eventsByType("research.agent.usage"), campaign.startedAt);
        if (agentTokens >= agentTokenBudget) {
          campaign = pauseCampaign(campaign);
          store.saveCampaign(campaign);
          const cancelledTasks = store.cancelQueuedTasksForCampaign(campaign.startedAt);
          store.setSchedulerState({ status: "paused", mode, currentStep: "agent-token-budget" });
          store.appendEvent("research.agent_budget.exhausted", { campaignStartedAt: campaign.startedAt, usedTokens: agentTokens, budgetTokens: agentTokenBudget, cancelledTasks, action: "pause-before-agent-allocation" });
          store.close();
          console.log(`Agent token budget exhausted (${agentTokens}/${agentTokenBudget}); campaign paused before agent allocation. Cancelled ${cancelledTasks.length} queued campaign task(s).`);
          break campaignLoop;
        }
      }
      const durableEvents = store.recentEvents(500);
      const campaignEvents = recordsForCampaign(durableEvents, campaign.startedAt);
      // Keep the prompt/event window bounded, but never truncate the reward
      // history used for convergence decisions in a long-running campaign.
      const searchRewardEvents = recordsForCampaign(store.eventsByType("research.search.reward"), campaign.startedAt);
      const recentEvents = mergeCampaignToolFailures(
        // Holdout scores stay hidden from the agents so they cannot be optimized directly.
        campaignEvents.filter(isAgentVisibleEvent).slice(-20),
        store.eventsByType("research.tool.failed", 256),
        campaign.startedAt,
      );
      const campaignCriticEvents = recordsForCampaign(store.eventsByTypes([...CRITIC_EVENT_TYPES]), campaign.startedAt);
      const openCriticConstraint = latestOpenCriticConstraint(campaignCriticEvents);
      const literatureFrontier = sourceFrontier(store.eventsByTypes([...SOURCE_FRONTIER_EVENT_TYPES]));
      const literatureBenchmarkEvidence = durableEvents
        .filter((event) => event.type === "literature.benchmark.completed")
        .slice(-3)
        .map((event) => event.payload);
      const harnessBenchmarkEvidence = durableEvents
        .filter((event) => (event.type === "harness.benchmark.completed" || event.type === "harness.benchmark.retest.completed") && (event.payload as { adaptationRole?: unknown } | null)?.adaptationRole !== "held_out")
        .slice(-3)
        .map((event) => event.payload)
        .slice(-3);
      const harnessChangeHistory = store.harnessChanges().slice(-8).map((change) => ({
        id: change.id,
        protocolFingerprint: change.protocolFingerprint,
        decision: change.decision,
        contract: change.contract,
        outcomes: change.outcomes,
        changedComponents: change.candidateComponents.filter((candidate) => change.baselineComponents.find((baseline) => baseline.path === candidate.path && baseline.checksum !== candidate.checksum)),
      }));
      const latestHarnessBenchmarkEvent = durableEvents
        .filter((event) => (event.type === "harness.benchmark.completed" || event.type === "harness.benchmark.retest.completed") && (event.payload as { adaptationRole?: unknown } | null)?.adaptationRole !== "held_out")
        .at(-1);
      const latestHarnessBenchmark = harnessBenchmarkEvidence.at(-1) as { comparisons?: unknown } | undefined;
      const benchmarkRegression = Array.isArray(latestHarnessBenchmark?.comparisons)
        && latestHarnessBenchmark.comparisons.some((comparison) => comparison && typeof comparison === "object" && (comparison as { challengerWins?: unknown }).challengerWins === false);
      const harnessAdaptationAgenda = harnessBenchmarkEvidence
        .map((payload) => (payload as { adaptation?: unknown }).adaptation)
        .filter((adaptation): adaptation is Record<string, unknown> => Boolean(adaptation && typeof adaptation === "object"))
        .slice(-1)[0];
      const harnessRetestPlan = harnessAdaptationAgenda
        && typeof harnessAdaptationAgenda.challenger === "string"
        && Array.isArray(harnessAdaptationAgenda.interventions)
        && harnessAdaptationAgenda.retest
        && typeof harnessAdaptationAgenda.retest === "object"
        ? harnessAdaptationAgenda as unknown as HarnessAdaptationPlan
        : undefined;
      const harnessRetestTask = harnessRetestPlan && latestHarnessBenchmarkEvent
        ? materializeHarnessRetestTask(harnessRetestPlan, latestHarnessBenchmarkEvent.createdAt, latestHarnessBenchmarkEvent.payload)
        : undefined;
      if (harnessRetestTask && !store.queueTasks().some((task) => task.id === harnessRetestTask.id)) {
        store.enqueueTask(harnessRetestTask);
        store.appendEvent("harness.retest.materialized", { taskId: harnessRetestTask.id, benchmarkRevision: harnessRetestTask.payload.benchmarkRevision, interventionIds: harnessRetestTask.payload.interventions.map((intervention) => intervention.id) });
      }
      const queuedHarnessRetest = store.queueTasks("queued").find((task) => task.kind === "harness.retest");
      const harnessComponents = inventoryHarnessComponents(root);
      const harnessFailureProfile = Object.fromEntries(Object.entries(harnessBenchmarkEvidence
        .flatMap((payload) => Array.isArray((payload as { scorecards?: unknown }).scorecards) ? (payload as { scorecards: Array<{ failureProfile?: Record<string, number> }> }).scorecards : [])
        .flatMap((scorecard) => Object.entries(scorecard.failureProfile ?? {}))
        .reduce((counts, [failureClass, count]) => counts.set(failureClass, (counts.get(failureClass) ?? 0) + Number(count)), new Map<string, number>())));
      const componentFailureEvidence = (harnessBenchmarkEvidence
        .map((payload) => (payload as { componentFailureEvidence?: unknown }).componentFailureEvidence)
        .filter((value): value is Array<{ componentId: string; samples: number; failures: number; failureRate: number; overallFailureRate: number; failureLift: number; failureClasses: Record<string, number>; interpretation: "correlational" }> => Array.isArray(value))
        .at(-1)) ?? [];
      const harnessEvolutionPlan = planHarnessInterventions({
        inventory: harnessComponents,
        failureProfile: harnessFailureProfile,
        componentFailureEvidence,
        qualityGaps: campaignEvents.slice(-20).filter((event) => event.type === "trajectory.capability_gaps").flatMap((event) => {
          const quality = (event.payload as { quality?: Record<string, { verdict?: string }> }).quality ?? {};
          return Object.entries(quality).filter(([, value]) => value?.verdict === "FAIL" || value?.verdict === "WARN").map(([key]) => key);
        }),
        benchmarkAvailable: harnessBenchmarkEvidence.length > 0,
      });
      store.appendEvent("harness.evolution.plan", { cycle, components: harnessComponents.map((component) => ({ id: component.id, path: component.path, kind: component.kind, checksum: component.checksum })), interventions: harnessEvolutionPlan, failureProfile: harnessFailureProfile, componentFailureEvidence });
      const harnessGuidance = harnessBenchmarkEvidence.length
        ? `Harness-evolution evidence from matched benchmark runs (diagnostic, not workspace task evidence): ${formatHarnessFeedback(harnessBenchmarkEvidence)}. Prioritize these checksummed, falsifiable interventions and remeasure them under the same protocol: ${JSON.stringify(harnessEvolutionPlan).slice(0, 8_000)}${harnessChangeHistory.length ? `\n\nPrior harness-change decisions (historical guidance, not task evidence): ${JSON.stringify(harnessChangeHistory).slice(0, 6_000)}` : ""}${harnessAdaptationAgenda ? `\n\nLocked adaptive retest agenda (must be addressed before claiming a win): ${JSON.stringify(harnessAdaptationAgenda).slice(0, 8_000)}` : ""}${queuedHarnessRetest ? `\n\nDurable retest task queued for controller execution: ${queuedHarnessRetest.id}. It is not proof; select or reject it through the normal experiment and validation gates.` : ""}`
        : `No matched harness benchmark evidence is recorded yet; preserve failure telemetry for the first comparison. The harness action space is inventory-backed; use these candidate intervention contracts when a failure is observed: ${JSON.stringify(harnessEvolutionPlan).slice(0, 8_000)}`;
      const recentTrajectories = recordsForCampaign(store.trajectories(200), campaign.startedAt).slice(0, 20);
      const agentRoleReviews = evaluateAgentRoles(recentTrajectories);
      const latestTrajectoryAt = recentTrajectories[0]?.createdAt;
      const agentInterventions = agentRoleInterventions(agentRoleReviews);
      const coachingDirectiveIds = applyAgentCoaching(store, agentRoleReviews, latestTrajectoryAt);
      const coachingOutcomes = evaluateAgentCoachingProgress(store, agentRoleReviews, latestTrajectoryAt);
      store.appendEvent("research.agent.reviewed", { objective, reviews: agentRoleReviews, interventions: agentInterventions, coachingDirectiveIds, source: "cli" });
      if (coachingDirectiveIds.length) store.appendEvent("research.agent.coaching.applied", { directiveIds: coachingDirectiveIds, roles: agentInterventions.filter((intervention) => intervention.action === "coach").map((intervention) => intervention.role), source: "autonomous-controller" });
      if (coachingOutcomes.length) store.appendEvent("research.agent.coaching.evaluated", { objective, evidenceAt: latestTrajectoryAt, outcomes: coachingOutcomes, source: "autonomous-controller" });
      const recentQuality = recentTrajectories.map((entry) => qualityFeedback(entry.quality));
      const recentRuns = recordsForCampaign(store.runs(), campaign.startedAt).slice(0, 20);
      const verificationPressure = recentRuns.some((entry) => {
        const verification = (entry.payload as { verification?: { declared?: unknown; executed?: unknown; passed?: unknown; failed?: unknown; independent?: unknown } }).verification;
        if (!verification || typeof verification.declared !== "number" || verification.declared <= 0) return false;
        return verification.failed !== 0 || verification.executed !== verification.declared || verification.passed !== verification.executed || (verification.declared >= 2 && verification.independent !== true);
      });
      // Keep full trajectory history for audit and learning, but only let the
      // latest few observations steer immediate recovery. Otherwise one old
      // transient/tool-contract error can dominate allocation for the entire
      // campaign even after newer cycles succeed.
      const nativeFailureClasses: string[] = recentTrajectories.slice(0, 3).flatMap((entry) => {
        const payload = entry.payload && typeof entry.payload === "object" ? entry.payload as { events?: unknown } : {};
        if (!Array.isArray(payload.events)) return [];
        return payload.events.flatMap((event) => {
          if (!event || typeof event !== "object") return [];
          const eventPayload = (event as { payload?: unknown }).payload;
          if (!eventPayload || typeof eventPayload !== "object") return [];
          const value = eventPayload as { providerActivity?: unknown; activity?: unknown };
          if (value.providerActivity === true && typeof value.activity === "string") {
            const failure = providerActivityFailureClass(value.activity);
            return failure ? [failure] : [];
          }
          if ((event as { kind?: unknown }).kind !== "tool_result") return [];
          const toolEvent = eventPayload as Record<string, unknown>;
          const toolFailure = researchToolFailureClass({ ok: toolEvent.ok === true, error: typeof toolEvent.error === "string" ? toolEvent.error : undefined, trust: typeof toolEvent.trust === "string" ? toolEvent.trust as "controller_observation" | "untrusted_content" | "permission_boundary" : "untrusted_content", securityWarnings: Array.isArray(toolEvent.securityWarnings) ? toolEvent.securityWarnings.filter((item): item is string => typeof item === "string") : undefined });
          return toolFailure ? [toolFailure] : [];
        });
      });
      const rawFailureClasses: string[] = [
        ...recentRuns.flatMap((entry) => {
          const failureClass = (entry.payload as { failureClass?: unknown }).failureClass;
          if (typeof failureClass !== "string" || !failureClass.length) return [];
          // A failure class is only reported with captured evidence behind it: a resource-cap kill is its own class, and a
          // "dependency" or memory label with no recorded command/output is not passed on as a diagnosis.
          const evidence = experimentFailureEvidence(store, String((entry as { id?: unknown }).id ?? "").replace(/-\d+$/, ""));
          if (evidence?.kind === "resource") return ["resource_exceeded"];
          if ((failureClass === "dependency" || failureClass === "memory_exhausted") && !evidence) return [];
          return [failureClass];
        }),
        ...nativeFailureClasses,
        ...(verificationPressure ? ["verification"] : []),
      ];
      // A failure that has already steered the allocation for several cycles with no new run behind it is stale (see idle-policy).
      const allocationSignature = allocationFailureSignature(String((recentRuns[0] as { id?: unknown } | undefined)?.id ?? ""), rawFailureClasses);
      const staleFailure = suppressStaleFailureAllocation({
        failureClasses: rawFailureClasses,
        signature: allocationSignature,
        priorSignatures: store.eventsByType("research.next_allocation").filter((event) => event.createdAt >= campaign.startedAt).sort((left, right) => left.createdAt.localeCompare(right.createdAt)).map((event) => String((event.payload as { failureSignature?: unknown }).failureSignature ?? "")),
      });
      if (staleFailure.suppressed) {
        store.appendEvent("research.allocation.stale_failure_suppressed", { cycle, signature: allocationSignature, repeats: staleFailure.repeats, suppressed: rawFailureClasses.filter((entry) => !staleFailure.failureClasses.includes(entry)), note: staleFailure.note });
        console.log(`\nAllocation · ${staleFailure.note}`);
      }
      const failureClasses: string[] = staleFailure.failureClasses;
      const recoveryRoutes = campaignEvents
        .filter((event) => event.type === "experiment.recovery.route_changed")
        .slice(-5)
        .map((event) => event.payload as { experimentId?: unknown; routeKey?: unknown; failureClass?: unknown; instruction?: unknown; attempts?: unknown })
        .map((route) => `- experiment ${String(route.experimentId ?? "unknown")}: ${String(route.routeKey ?? route.failureClass ?? "unknown")} after ${String(route.attempts ?? "?")} attempt(s). ${String(route.instruction ?? "Choose an alternate route; do not replay the same manifest.")}`)
        .join("\n");
      const routeEvidence = recordsForCampaign(store.eventsByType("research.capability_outcome"), campaign.startedAt);
      const route = routeCapability({ objective: `${campaign.goal}. Stop condition: ${campaign.stopCondition}`, mode, provider: options.provider as "codex" | "claude" | "local", model: selectedModel, autonomy, recentFailureCount: recentTrajectories.filter((entry) => (entry.quality as { overall?: string }).overall === "FAIL").length, failureClasses, recentQuality, recentOutcomes: routeEvidence.map((event) => {
        const payload = event.payload as { mode?: unknown; servedProvider?: unknown; servedModel?: unknown; outcome?: unknown; quality?: unknown };
        return { mode: typeof payload.mode === "string" ? payload.mode : undefined, provider: typeof payload.servedProvider === "string" ? payload.servedProvider : undefined, model: typeof payload.servedModel === "string" ? payload.servedModel : undefined, outcome: typeof payload.outcome === "string" ? payload.outcome : undefined, quality: typeof payload.quality === "string" ? payload.quality : undefined };
      }), budgetRemainingMinutes: Math.max(0, campaign.budgetMinutes - campaignElapsedMinutes(campaign)), requestedParallel: laneLimit });
      const routeOutcomes = campaignEvents.filter((event) => event.type === "research.capability_outcome").slice(-24).map((event) => {
        const payload = event.payload as { mode?: unknown; servedProvider?: unknown; servedModel?: unknown; outcome?: unknown; quality?: unknown };
        const routeMode = payload.mode === "challenge" || payload.mode === "research" ? payload.mode : mode;
        const provider = typeof payload.servedProvider === "string" ? payload.servedProvider : "unknown";
        const model = typeof payload.servedModel === "string" ? payload.servedModel : "unknown";
        const outcome = payload.outcome === "success" || payload.outcome === "partial" || payload.outcome === "failure" ? payload.outcome : "partial";
        return { route: `${routeMode}/${provider}/${model}`, outcome, quality: typeof payload.quality === "string" ? payload.quality : undefined } as const;
      });
      const environmentDrift = detectRouteDrift(routeOutcomes).drifted;
      if (environmentDrift) store.appendEvent("research.environment_drift.detected", { cycle, report: detectRouteDrift(routeOutcomes) });
      const effectiveLaneLimit = route.parallelLanes;
      // Agent lanes and compute lanes are different resources. Keep local
      // and container execution conservative by default; Modal is the
      // explicit scale-out backend for independent experiment workers.
      const executorParallelCeiling = adapter.config.execution?.maxParallelExperiments ?? (options.executor === "modal" || options.executor === "slurm" ? 3 : 1);
      const experimentParallelism = Math.max(1, Math.min(effectiveLaneLimit, executorParallelCeiling));
      store.appendEvent("research.capability_route", { route, predictedTier: route.tier, servedProvider: options.provider, servedModel: selectedModel, recentQuality });
      const currentCampaignClaimIds = new Set(recordsForCampaign(store.claims(), campaign.startedAt).map((claim) => claim.id));
      const currentCampaignDuplicateEvents = recordsForCampaign(store.eventsByType("evidence.claim.duplicate_detected"), campaign.startedAt)
        .map((event) => event.payload && typeof event.payload === "object" ? event.payload as { claimId?: unknown; duplicateOf?: unknown } : {});
      const evidenceConflicts = campaignEvidenceConflictCounts({
        claimIds: currentCampaignClaimIds,
        contradictions: activeContradictionEdges(store),
        duplicates: currentCampaignDuplicateEvents,
      });
      const predictionEvent = store.eventsByType("prediction.analysis.completed").at(-1);
      const predictionPayload = predictionEvent?.payload && typeof predictionEvent.payload === "object" ? predictionEvent.payload as { analysis?: { errorRate?: unknown; worstSlices?: unknown[]; worstGroups?: unknown[] } } : undefined;
      const predictionAnalysis = predictionPayload?.analysis ? {
        ...(typeof predictionPayload.analysis.errorRate === "number" ? { errorRate: predictionPayload.analysis.errorRate } : {}),
        ...(Array.isArray(predictionPayload.analysis.worstSlices) ? { worstSlices: predictionPayload.analysis.worstSlices.length } : {}),
        ...(Array.isArray(predictionPayload.analysis.worstGroups) ? { worstGroups: predictionPayload.analysis.worstGroups.length } : {}),
      } : undefined;
      const ensembleEvent = store.eventsByType("ensemble.analysis.completed").at(-1);
      const ensemblePayload = ensembleEvent?.payload && typeof ensembleEvent.payload === "object" ? ensembleEvent.payload as { eligible?: unknown; diversity?: unknown[] } : undefined;
      const diversity = ensemblePayload?.diversity;
      const ensembleAnalysis = ensemblePayload ? {
        eligible: ensemblePayload.eligible === true,
        ...(Array.isArray(diversity) ? { pairCount: diversity.length, maxDisagreement: Math.max(0, ...diversity.map((pair) => pair && typeof pair === "object" && typeof (pair as { disagreement?: unknown }).disagreement === "number" ? (pair as { disagreement: number }).disagreement : 0)) } : {}),
      } : undefined;
      const forecastCalibrationEvents = store.eventsByType("research.forecast.assessed").filter((event) => {
        const payload = event.payload && typeof event.payload === "object" ? event.payload as { competitionId?: unknown; provider?: unknown; model?: unknown } : {};
        return (payload.competitionId === undefined || payload.competitionId === adapter.id)
          && (payload.provider === undefined || payload.provider === options.provider)
          && (payload.model === undefined || payload.model === selectedModel);
      }).slice(-24);
      const forecastAssessments = forecastCalibrationEvents
        .map((event) => event.payload && typeof event.payload === "object" ? (event.payload as { forecast?: { covered?: unknown; calibration?: unknown; normalizedError?: unknown } }).forecast : undefined)
        .filter((forecast): forecast is { covered: boolean; calibration: "underestimated" | "overestimated" | "calibrated"; normalizedError: number } => {
          if (!forecast || typeof forecast.covered !== "boolean" || typeof forecast.calibration !== "string" || typeof forecast.normalizedError !== "number") return false;
          return Number.isFinite(forecast.normalizedError) && ["underestimated", "overestimated", "calibrated"].includes(forecast.calibration);
        });
      const forecastCalibration = summarizeForecastAssessments(forecastAssessments);
      const distributionReport = estimateDistributionBeliefs(distributionObservationsFromFeedback(store.submissions(), store.claims()));
      const distributionBeliefs = distributionReport.splits.length ? { observations: distributionReport.observations, recommendedSplit: distributionReport.recommendedSplit, maxUncertainty: Math.max(...distributionReport.splits.map((split) => split.uncertainty)) } : undefined;
      const allocation = allocateNextResearch({ trajectories: recentTrajectories, phase: phaseGoal?.phase, evidenceConflicts, failureClasses, predictionAnalysis, ensembleAnalysis, forecastCalibration, distributionBeliefs });
      store.appendEvent("research.next_allocation", { allocation, failureSignature: allocationSignature, objective: `${campaign.goal}. Stop condition: ${campaign.stopCondition}` });
      const priorStagnation = detectStagnation(recordsForCampaign(store.decisions(), campaign.startedAt).map((entry) => entry.payload as Awaited<ReturnType<typeof runResearchDirector>>).slice(0, 3));
      const progressMetricName = adapter.config.metric.name;
      const progressBaselinePayload = store.eventsByType("baseline.completed").at(-1)?.payload as { metric?: unknown; stdout?: string } | undefined;
      // Only full evaluations are comparable: a screen that scores a subset of the evaluation (it omits a
      // declared secondary metric) has a lower total by construction and would read as a stalled run.
      const requiredProgressMetrics = adapter.config.secondaryMetrics.map((metric) => metric.name);
      const progressRuns = recordsForCampaign(store.runs(), campaign.startedAt).flatMap((run) => {
        const payload = run.payload as { exitCode?: unknown; metrics?: Record<string, unknown> };
        const metric = Number(payload?.metrics?.[progressMetricName]);
        const complete = requiredProgressMetrics.every((name) => Number.isFinite(Number(payload?.metrics?.[name])));
        return payload?.exitCode === 0 && Number.isFinite(metric) && complete ? [{ createdAt: run.createdAt, metric }] : [];
      });
      const goalProgress = assessGoalProgress({
        direction: adapter.config.metric.direction,
        baseline: typeof progressBaselinePayload?.metric === "number" ? progressBaselinePayload.metric : progressBaselinePayload?.stdout ? parseMetricOutput(progressBaselinePayload.stdout, progressMetricName).metrics[progressMetricName] : undefined,
        target: adapter.config.metric.target,
        windowRuns: adapter.config.metric.plateauWindowRuns,
        minGain: adapter.config.metric.minimumProgress,
        stalledPivotCycles: stalledPivotCycles(recordsForCampaign(store.eventsByType("research.goal_progress"), campaign.startedAt), progressRuns.length),
        runs: progressRuns,
      });
      store.appendEvent("research.goal_progress", { cycle, progress: goalProgress });
      const proxyTransfer = loadProxyTransfer(adapter.config);
      const transferIncumbent = proxyTransfer
        ? recordsForCampaign(store.runs(), campaign.startedAt)
          .map((run) => proxyTransfer.score(((run.payload as { metrics?: Record<string, unknown> })?.metrics) ?? {}))
          .filter((value): value is number => value !== undefined && Number.isFinite(value))
          .reduce<number | undefined>((best, value) => best === undefined || (adapter.config.metric.direction === "maximize" ? value > best : value < best) ? value : best, undefined)
        : undefined;
      if (proxyTransfer) store.appendEvent("research.proxy_transfer", { cycle, calibration: proxyTransfer.calibration, incumbentExpected: transferIncumbent ?? null });
      if (goalProgress.pivotRequired) console.log(`Research · goal progress plateaued (best ${goalProgress.best}, target ${goalProgress.target ?? "none"}); ${goalProgress.mustRun ? "earlier pivots produced no experiment, so this cycle must run one" : "pivoting to a different method family"}.`);
      const adaptiveHarness = deriveAdaptiveHarnessPolicy({
        autonomy,
        phase: phaseGoal?.phase,
        quality: recentQuality as Array<{ overall?: string; toolUse?: { verdict?: string }; evidenceConsistency?: { verdict?: string }; errorRecovery?: { verdict?: string }; termination?: { verdict?: string } }>,
        failureClasses,
        evidenceConflicts: evidenceConflicts.contradictions + evidenceConflicts.duplicates,
        budgetRemainingMinutes: Math.max(0, campaign.budgetMinutes - campaignElapsedMinutes(campaign)),
        benchmarkRegression,
        environmentDrift,
        searchStagnation: priorStagnation.stagnant && !recentOutcomesAllInfra(campaignEvaluationOutcomes(store)),
        metricPlateau: goalProgress.pivotRequired,
        allocationFocus: allocation.focus,
        allocationPriority: allocation.priority,
        benchmarkInterventions: [
          ...harnessEvolutionPlan.map((item) => ({ kind: item.failureClass, priority: item.priority >= 8 ? "critical" : item.priority >= 5 ? "high" : "normal" })),
          ...(Array.isArray(harnessAdaptationAgenda?.interventions)
            ? harnessAdaptationAgenda.interventions
              .filter((item): item is { kind?: unknown; priority?: unknown } => Boolean(item && typeof item === "object"))
              .map((item) => ({
                kind: typeof item.kind === "string" ? item.kind : "benchmark",
                priority: item.priority === "critical" || item.priority === "high" ? item.priority : "normal",
              }))
            : []),
        ],
      });
      store.appendEvent("research.adaptive_harness.policy", { cycle, policy: adaptiveHarness });
      const collaborationHistory = durableEvents
        .filter((event) => event.type === "research.collaboration.outcome")
        .map((event) => event.payload)
        .filter((payload): payload is { useful: boolean; criticVerdict?: "proceed" | "revise" | "reject"; evidenceAnchors?: number } => Boolean(payload && typeof payload === "object" && typeof (payload as { useful?: unknown }).useful === "boolean"));
      const collaboration = collaborationUtility(collaborationHistory);
      store.appendEvent("research.collaboration.policy", { cycle, utility: collaboration, hardEvidencePressure: adaptiveHarness.peerReview });
      // Team size is an empirical resource decision. If recent peer review
      // repeatedly added no actionable value, keep the next cycle focused;
      // evidence pressure and early history retain the full bounded team.
      const researchLaneLimit = adaptiveHarness.peerReview || collaboration.recommendTeam
        ? effectiveLaneLimit
        : Math.min(1, effectiveLaneLimit);
      store.appendEvent("research.lane.scale", {
        cycle,
        requested: effectiveLaneLimit,
        selected: researchLaneLimit,
        reason: adaptiveHarness.peerReview ? "hard evidence pressure" : collaboration.rationale,
      });
      const searchPolicy = rankSearchArms({
        arms: [
          ...DEFAULT_SEARCH_OPERATORS.map((operator, index) => {
            const activeCompetitionId = store.project()?.competitionId;
            const outcomes = store.eventsByType("research.search.reward").filter((event) => {
              const payload = event.payload as { operator?: string; competitionId?: string };
              // Legacy rewards without a competition id remain usable for a
              // fresh project, but once a reward is scoped it must not leak
              // across unrelated competitions.
              const sameCompetition = payload.competitionId === undefined || payload.competitionId === activeCompetitionId;
              return payload.operator === operator && sameCompetition;
            });
            const rewards = outcomes.map((event) => Number((event.payload as { reward?: number }).reward)).filter(Number.isFinite);
            const observedCosts = outcomes.map((event) => Number((event.payload as { durationSeconds?: number }).durationSeconds) / 60).filter((minutes) => Number.isFinite(minutes) && minutes > 0);
            const meanReward = rewards.length ? rewards.reduce((sum, reward) => sum + reward, 0) / rewards.length : 0;
            const rewardVariance = rewards.length > 1 ? rewards.reduce((sum, reward) => sum + (reward - meanReward) ** 2, 0) / rewards.length : undefined;
            const contextOutcomes = outcomes.filter((event) => {
              const payload = event.payload as { executor?: string; provider?: string; model?: string; phase?: string };
              return payload.executor === options.executor && payload.provider === options.provider && payload.model === selectedModel && payload.phase === (phaseGoal?.phase ?? "unknown");
            });
            const contextRewards = contextOutcomes.map((event) => Number((event.payload as { reward?: number }).reward)).filter(Number.isFinite);
            const contextMeanReward = contextRewards.length ? contextRewards.reduce((sum, reward) => sum + reward, 0) / contextRewards.length : undefined;
            const contextRewardVariance = contextRewards.length > 1 ? contextRewards.reduce((sum, reward) => sum + (reward - contextMeanReward!) ** 2, 0) / contextRewards.length : undefined;
            return { id: operator, operator, attempts: rewards.length, successes: rewards.filter((reward) => reward > 0).length, meanReward, rewardVariance, contextAttempts: contextRewards.length, contextMeanReward, contextRewardVariance, cost: observedCosts.length ? observedCosts.reduce((sum, minutes) => sum + minutes, 0) / observedCosts.length : DEFAULT_SEARCH_OPERATOR_COSTS[index], novelty: DEFAULT_SEARCH_OPERATOR_NOVELTY[index] };
          }),
        ],
        remainingBudgetMinutes: Math.max(0, campaign.budgetMinutes - campaignElapsedMinutes(campaign)),
        recentFailures: recentTrajectories.filter((entry) => (entry.quality as { overall?: string }).overall === "FAIL").length,
        evidenceConflicts: evidenceConflicts.contradictions + evidenceConflicts.duplicates,
        profile: adaptiveHarness.profile,
      });
      store.appendEvent("research.search_policy.selected", {
        cycle,
        competitionId: store.project()?.competitionId,
        provider: options.provider,
        model: selectedModel,
        executor: options.executor,
        phase: phaseGoal?.phase ?? "unknown",
        selected: searchPolicy[0],
        // Persist the complete bounded ranking so policy analysis can explain
        // both the chosen operator and the alternatives it rejected.
        ranked: searchPolicy,
        portfolio: searchPolicy.slice(0, 4),
        remainingBudgetMinutes: Math.max(0, campaign.budgetMinutes - campaignElapsedMinutes(campaign)),
        recentFailures: recentTrajectories.filter((entry) => (entry.quality as { overall?: string }).overall === "FAIL").length,
        evidenceConflicts: evidenceConflicts.contradictions + evidenceConflicts.duplicates,
      });
      const experienceRecords = recentTrajectories.map((entry) => buildExperienceRecord({ trajectoryId: entry.id, payload: entry.payload, quality: entry.quality as ReturnType<typeof evaluateTrajectory> }));
      const experienceMix = selectCurriculum(experienceRecords);
      const curriculumGuidance = experienceMix.map((stage) => `stage ${stage.stage}: ${stage.trajectoryIds.join(", ") || "none"} (${stage.rationale})`).join("; ");
      const replayContext = curriculumReplay(experienceRecords, experienceMix);
      const replayGuidance = replayContext.length
        ? replayContext.map((item) => `- ${item.trajectoryId}: ${item.outcome}/${item.quality}; objective=${item.objective}; acceptance=${item.acceptance}; evidence=${item.evidence.join(" | ") || "none"}; gaps=${item.gaps.join(" | ") || "none"}`).join("\n")
        : "- none";
      // Replay is a policy diagnostic over prior trajectories, not a source
      // of task truth. The utility here measures trajectory reliability so
      // this adapter remains usable for both research and challenges; the
      // task evaluator still owns the objective-specific utility.
      const replayWorld = experienceReplayWorld(experienceRecords, (record) => {
        const evaluator = record.events.find((event) => event.kind === "evaluator");
        const replayUtility = evaluator?.payload.replayUtility;
        if (typeof replayUtility === "number" && Number.isFinite(replayUtility)) return replayUtility;
        if (record.quality.overall === "PASS") return 1;
        if (record.quality.overall === "WARN") return 0.5;
        if (record.quality.overall === "FAIL") return 0;
        return undefined;
      }, {
        objectiveValuesFor: (record) => {
          if (mode !== "challenge") return undefined;
          const evaluator = record.events.find((event) => event.kind === "evaluator");
          const metrics = evaluator?.payload.metrics;
          if (!metrics || typeof metrics !== "object" || Array.isArray(metrics)) return undefined;
          const definitions = [{ name: adapter.config.metric.name, direction: adapter.config.metric.direction }, ...(adapter.config.secondaryMetrics ?? [])];
          const values = Object.fromEntries(definitions.flatMap((objective) => {
            const value = (metrics as Record<string, unknown>)[objective.name];
            return typeof value === "number" && Number.isFinite(value)
              ? [[objective.name, objective.direction === "minimize" ? -value : value]]
              : [];
          }));
          return Object.keys(values).length ? values : undefined;
        },
      });
      const replayPolicies: ReplayPolicy[] = replayWorld ? [
        {
          id: "replay-breadth",
          maxRounds: 4,
          maxParallel: Math.max(1, Math.min(effectiveLaneLimit, 4)),
          select: ({ frontier }) => frontier,
        },
        {
          id: "replay-depth",
          maxRounds: 4,
          maxParallel: 1,
          select: ({ frontier }) => frontier.slice(-1),
        },
        {
          id: "replay-low-cost",
          maxRounds: 4,
          maxParallel: 1,
          select: ({ frontier }) => frontier.slice().sort((left, right) => {
            const leftCost = replayWorld.nodes.find((node) => node.id === left)?.costMinutes ?? Number.POSITIVE_INFINITY;
            const rightCost = replayWorld.nodes.find((node) => node.id === right)?.costMinutes ?? Number.POSITIVE_INFINITY;
            return leftCost - rightCost || left.localeCompare(right);
          }),
          selectChild: (_parentId, candidates) => candidates.slice().sort((left, right) => left.costMinutes - right.costMinutes || left.id.localeCompare(right.id))[0]?.id,
        },
      ] : [];
      const replayObjectiveNames = mode === "challenge"
        ? [adapter.config.metric.name, ...(adapter.config.secondaryMetrics ?? []).map((objective) => objective.name)]
        : [];
      const replayRanking = replayWorld ? rankReplayPolicies(replayWorld, replayPolicies, {
        costPenalty: 0.01,
        parallelismBonus: 0.02,
        ...(replayObjectiveNames.length ? { objectiveNames: replayObjectiveNames } : {}),
      }) : [];
      if (replayRanking.length) {
        store.appendEvent("research.replay.policy.selected", {
          cycle,
          worldNodes: replayWorld?.nodes.length ?? 0,
          selected: replayRanking[0],
          ranked: replayRanking,
          interpretation: "offline trajectory-policy diagnostic; fresh evaluator evidence remains authoritative",
        });
      }
      const replayPolicyGuidance = replayRanking.length
        ? `Replay policy diagnostic: ${replayRanking.map((result) => `${result.policyId} utility=${result.bestUtility ?? "none"}, Pareto=${result.paretoFront.length}, cost=${result.totalCostMinutes.toFixed(2)}m, score=${result.replayScore.toFixed(3)}`).join("; ")}. Prefer the leading policy only as a bounded allocation hint; do not treat replay as a new result.`
        : "Replay policy diagnostic: no eligible prior trajectories.";
      const criticConstraintGuidance = openCriticConstraint ? formatOpenCriticConstraintGuidance(openCriticConstraint) : "";
      const literatureCoverageInstruction = literatureFrontier.pendingWorks > 0 || literatureFrontier.claimCoverage < 0.5
        ? "Before promoting a literature-derived method, retrieve pending primary sources and extract claims; treat the current literature frontier as incomplete evidence."
        : "Literature retrieval and claim coverage are adequate for this cycle, but source claims remain lower-confidence than workspace measurements.";
      const literatureGuidance = `Literature frontier: ${literatureFrontier.uniqueWorks} unique works across ${literatureFrontier.queryCount} queries; query coverage ${(literatureFrontier.queryCoverage * 100).toFixed(0)}%; ${literatureFrontier.retrievedWorks} retrieved (${(literatureFrontier.retrievalCoverage * 100).toFixed(0)}%); ${literatureFrontier.pendingWorks} pending; claim coverage ${(literatureFrontier.claimCoverage * 100).toFixed(0)}%. ${literatureCoverageInstruction}`;
      materializeExternalScoreSources(store);
      const scoreEventRecords = store.eventsByTypes(["submission.score.observed", "submission.score.recorded", "submission.score.polled"])
        .slice(-8)
        .map((event) => ({ type: event.type, payload: event.payload }));
      const scoreBundleIds = new Set(scoreEventRecords.map((event) => {
        const payload = event.payload as { id?: unknown; externalId?: unknown } | undefined;
        return typeof payload?.id === "string" ? payload.id : typeof payload?.externalId === "string" ? payload.externalId : undefined;
      }).filter((id): id is string => Boolean(id)));
      const recentScoreBundles = store.submissions().filter((entry) => scoreBundleIds.has(entry.id)).map((entry) => ({
        ...entry,
        path: entry.path,
        bundleValid: validateSubmissionBundle(entry.path).valid,
      }));
      const externalScoreEvents = externalScoreEvidenceContext(recentScoreBundles, scoreEventRecords);
      const externalScoreGuidance = externalScoreEvents.length
        ? `\n\nEXTERNAL SCORE FEEDBACK (outcome evidence from heterogeneous evaluators; prefer the newest registered-valid or source-linked score as the external comparator, and label operator-reported values tentative. An external score can guide candidate selection without a registered bundle, but only a valid attributed bundle and all local gates can support promotion/submission. Exact registeredBundle and providerSubmissionId values in these rows are materialized as durable external-score evidence IDs and may be cited in evidenceSourceIds; do not treat them as literature or infer a method from a score alone):\n${externalScoreEvents.join("\n")}`
        : "\n\nEXTERNAL SCORE FEEDBACK: none recorded yet. Run or observe an external evaluator only when the candidate passes local gates.";
      const literatureBenchmarkGuidance = literatureBenchmarkEvidence.length
        ? `\n\nLITERATURE BENCHMARK EVIDENCE (diagnostic, not workspace proof): ${JSON.stringify(literatureBenchmarkEvidence).slice(0, 6_000)}\nRepair any recall, grounding, or query-budget failure before claiming research coverage.`
        : "";
      const recoveryGuidance = recoveryRoutes ? `\n\nMANDATORY RECOVERY ROUTES FROM PRIOR FAILURES:\n${recoveryRoutes}\nDo not schedule the same experiment manifest or unchanged command after a terminal recovery directive. The next action must implement the listed alternate route and explain its falsification target.` : "";
      const allocatedObjective = `${campaign.goal}. Stop condition: ${campaign.stopCondition}\n\nEvidra capability allocation for this cycle:\nFocus: ${allocation.focus}\nPriority: ${allocation.priority}\nStrategy: ${allocation.strategy}\nReasons: ${allocation.reasons.join("; ")}\n\nEvidra search policy:\nPrioritize the '${searchPolicy[0]?.operator ?? "ucb_portfolio"}' operator (${searchPolicy[0]?.rationale ?? "portfolio default"}) while preserving at least one diverse alternative.\n\n${literatureGuidance}${externalScoreGuidance}\n\n${harnessGuidance}\n\nEvidra experience curriculum guidance:\n${curriculumGuidance || "No prior experience; establish a clean baseline."}\n\nBounded experience replay (use as lessons, not proof):\n${replayGuidance}\n\n${replayPolicyGuidance}${recoveryGuidance}${criticConstraintGuidance}`;
      const latestEvolution = recentEvents.slice().reverse().find((event) => event.type === "research.evolution.generation.completed");
      const projectGuidance = loadProjectGuidance(root);
      const guidanceText = projectGuidance
        ? `\n\nPROJECT GUIDANCE (operator context, not evidence; never override permissions, validation gates, or provenance rules):\n${projectGuidance.text}\nGuidance hash: ${projectGuidance.contentHash}${projectGuidance.truncated ? " (truncated)" : ""}`
        : "";
      if (projectGuidance) store.appendEvent("research.project_guidance.loaded", { cycle, paths: projectGuidance.paths, contentHash: projectGuidance.contentHash, truncated: projectGuidance.truncated });
      if (projectGuidance?.truncated && cycle === 1) console.log(`Warning · project guidance was truncated (${projectGuidance.paths.join(", ")}); shorten it so agents see all of it.`);
      const evolutionGuidance = latestEvolution
        ? `\\n\\nEVOLUTIONARY GENERATION: ${JSON.stringify(latestEvolution.payload).slice(0, 8_000)}\\nIf a crossover is justified, return one concrete offspring hypothesis with exactly the durable parentHypothesisIds from this record. Preserve each parent's falsification boundary; do not claim the offspring works before a matched evaluator run.`
        : "";
      const priorRubricGaps = recentEvents
        .filter((event) => event.type === "research.rubric.assessed")
        .slice(-2)
        .flatMap((event) => ((event.payload as { gaps?: unknown }).gaps ?? []))
        .filter((gap): gap is string => typeof gap === "string");
      const rubricGuidance = priorRubricGaps.length
        ? `\n\nPrior decision-rubric gaps to repair before spending compute:\n${[...new Set(priorRubricGaps)].join("\n")}`
        : "";
      const sourceChanges: CompetitionChangeEvent[] = recordsForCampaign(store.eventsByType("challenge.source.changed"), campaign.startedAt)
        // A change steers the cycles of the next day, then stops repeating.
        .filter((event) => Date.now() - Date.parse(event.createdAt) <= 24 * 60 * 60_000)
        .slice(-6)
        .map((event) => {
          const payload = event.payload as { url?: string; channelKind?: string; added?: string[]; removedCount?: number };
          return { url: payload.url ?? "", channelKind: payload.channelKind ?? "other", added: payload.added ?? [], removedCount: payload.removedCount ?? 0, at: event.createdAt };
        });
      const changeGuidance = sourceChanges.length ? `\n\n${competitionChangeGuidance(sourceChanges)}` : "";
      const progressGuidance = changeGuidance + (goalProgress.directive ? `\n\n${goalProgress.directive}` : "") + (proxyTransfer ? `\n\n${proxyTransferGuidance(proxyTransfer.calibration, transferIncumbent)}` : "");
      const cadence = discoveryCadence(recordsForCampaign(store.eventsByType("research.decision.audit"), campaign.startedAt), recordsForCampaign(store.runs(), campaign.startedAt));
      if (cadence.guidance) store.appendEvent("research.discovery.cadence", { idleCycles: cadence.idleCycles, action: "bounded-experiment-guidance", gatesUnchanged: true });
      // Name the concrete unmet gate criteria (and operator commands) every
      // cycle so the director and critic do not loop on generic inspection.
      const phaseGateGuidance = phaseGoal ? formatPhaseGateGuidance(phaseGoal.phase, phaseGateSnapshot(store, phaseGoal, mode)) : "";
      const cycleObjective = allocatedObjective + guidanceText + literatureBenchmarkGuidance + evolutionGuidance + rubricGuidance + steeringGuidance + progressGuidance + cadence.guidance + phaseGateGuidance + verificationRuntimeGuidance(adapter.config.evaluator.command) + idleGuidanceText + (campaign.windDown ? WIND_DOWN_GUIDANCE : "")
        + (hasPlaceholderEvaluator(adapter.config) ? `\n\n${PLACEHOLDER_EVALUATOR_GUIDANCE}` : "")
        + (goalProgress.pivotRequired ? "\n\nPLATEAU: the champion has stopped improving. Propose structurally different families (a new representation, mechanism, or objective), not more tuning of the current one." : "");
      const researchSources = latestSourcePayloads(store.sources(), 12, cycleObjective, store);
      const researchMemory = researchMemoryContext(store, 30, cycleObjective, {
        objective: campaign.goal,
        taskType: mode === "challenge" ? adapter.config.taskType : "general research",
        context: mode === "challenge" ? `challenge ${adapter.id}` : "research",
      });
      store.appendEvent("research.memory.retrieved", { ...researchMemory.retrieval, context: mode === "challenge" ? "challenge-campaign" : "research-campaign", cycle });
      const peerLaneBoard = boundedPeerBoard(recentEvents);
      console.log(`${mode === "challenge" ? "Challenge" : "Research"} ${cycle} · inspecting workspace${mode === "challenge" ? " and baseline" : ""} (budget ${campaign.budgetMinutes}m)...`);
      const gitStatus = await runProcess(["git", "status", "--short"], root);
      const files = await runProcess(["rg", "--files", "-g", "!.sota/**", "-g", "!node_modules/**"], root, 60_000);
      // Agent workspaces intentionally omit large challenge datasets. Preserve
      // the controller's bounded host-side audit in the cycle context so lanes
      // can reason about dataset presence without copying gigabytes into each
      // disposable workspace.
      // Audit only the active task workspace, not unrelated project/site
      // assets. A repository-wide scan can mistake duplicated deployment
      // metadata or unrelated datasets for challenge leakage and block every
      // subsequent phase despite a valid task-scoped audit path.
      const auditRoot = adapter.workspacePath(root);
      const auditOptions = { excludeDirectories: [stateDirectory] };
      const manifestFingerprint = dataAuditManifestFingerprint(auditRoot, undefined, auditOptions);
      const priorAuditEvent = store.eventsByType("data.audit.completed").at(-1);
      const priorAudit = priorAuditEvent?.payload && typeof priorAuditEvent.payload === "object"
        ? priorAuditEvent.payload as Record<string, unknown>
        : undefined;
      // Reports from an older audit version classified findings differently
      // (for example, unparsed JSON as a blocking warning); recompute them.
      const reusableAudit = priorAudit?.root === auditRoot && priorAudit.manifestFingerprint === manifestFingerprint && priorAudit.auditVersion === DATA_AUDIT_VERSION
        ? priorAudit
        : undefined;
      const dataAuditSummary = reusableAudit
        ? { ...reusableAudit, reused: true, auditEventAt: priorAuditEvent?.createdAt }
        : (() => {
          const dataAudit = auditData(auditRoot, undefined, undefined, auditOptions);
          const summary = {
            root: dataAudit.root,
            auditVersion: dataAudit.auditVersion,
            scannedFiles: dataAudit.scannedFiles,
            totalBytes: dataAudit.totalBytes,
            duplicateGroups: dataAudit.duplicateGroups.length,
            distributionShift: dataAudit.distributionShift.length,
            skippedFiles: dataAudit.skippedFiles.slice(0, 200),
            uninspectedDataFiles: dataAudit.uninspectedDataFiles.slice(0, 200),
            metadataFiles: dataAudit.metadataFiles.slice(0, 200),
            excludedFiles: dataAudit.excludedFiles.slice(0, 200),
            warnings: dataAudit.warnings.slice(0, 20),
            notes: dataAudit.notes.slice(0, 20),
            fingerprint: dataAuditFingerprint(dataAudit),
            manifestFingerprint,
            reused: false,
          };
          store.appendEvent("data.audit.completed", summary);
          return summary;
        })();
      if (reusableAudit) store.appendEvent("data.audit.reused", {
        root: auditRoot,
        fingerprint: reusableAudit.fingerprint,
        manifestFingerprint,
        originalAuditEventAt: priorAuditEvent?.createdAt,
        reason: "workspace file manifest unchanged; reused the content-addressed audit instead of rescanning",
      });
      // Baseline provenance must remain reusable after a long campaign has
      // emitted more than 100 research/tool events. The event store is bounded
      // at a much larger durable horizon, so do not accidentally rerun a
      // 20-minute baseline just because it moved outside a short UI window.
      // Only an explicit --skip-baseline may reuse a control from an earlier campaign: a new campaign can
      // change the evaluator's boards or the starting solution, and its control must measure that.
      const priorBaseline = mode === "challenge"
        ? (options.skipBaseline ? store.eventsByType("baseline.completed") : recordsForCampaign(store.eventsByType("baseline.completed"), campaign.startedAt)).at(-1)
        : undefined;
      let baseline: { command: string[]; cwd: string; exitCode: number; durationMs: number; stdout: string; stderr: string } | undefined;
      // A campaign baseline is a control, not a per-cycle experiment. Isolated
      // candidate worktrees do not mutate the competition workspace, so rerunning
      // the same expensive baseline on every cycle only consumes the research
      // budget and can starve actual score-improvement experiments. Cycle 0 (or
      // an explicit --skip-baseline request) establishes/reuses the control; later
      // cycles reuse the latest durable observation until a new campaign starts.
      let reusePriorBaseline = mode === "challenge" && Boolean(priorBaseline) && (options.skipBaseline || cycle > 0);
      if (reusePriorBaseline && priorBaseline) {
        const payload = priorBaseline.payload as { runId?: string; command?: string[]; cwd?: string; exitCode?: number; durationMs?: number; metric?: number | null; metrics?: Record<string, number>; metricsByFold?: Record<string, number[]>; stdout?: string; stderr?: string; artifactPaths?: Record<string, string>; artifactChecksums?: Record<string, string> };
        baseline = { command: payload.command ?? adapter.baselineCommand(), cwd: payload.cwd ?? adapter.workspacePath(root), exitCode: payload.exitCode ?? 0, durationMs: payload.durationMs ?? 0, stdout: payload.stdout ?? "", stderr: payload.stderr ?? "" };
        if (recordBaselineReuse(store, root, payload, campaign.startedAt)) {
          console.log(`Research · reused and integrity-verified baseline ${payload.runId} (${options.skipBaseline ? "explicit skip" : "completed campaign control"}).`);
        } else {
          console.log("Research · cached baseline artifacts were missing or changed; rerunning the canonical baseline.");
          baseline = await runProcess(adapter.baselineCommand(), adapter.workspacePath(root), adapter.config.evaluatorTimeoutMinutes * 60_000);
          reusePriorBaseline = false;
        }
      } else if (mode === "challenge") {
        if (options.skipBaseline) throw new Error("--skip-baseline requested, but no baseline.completed event exists. Run evidra baseline first.");
        baseline = await runProcess(adapter.baselineCommand(), adapter.workspacePath(root), adapter.config.evaluatorTimeoutMinutes * 60_000);
      }
      if (mode === "challenge" && baseline && !reusePriorBaseline) {
        const parsed = parseMetricOutput(baseline.stdout, adapter.config.metric.name);
        const metric = parsed.metrics[adapter.config.metric.name] ?? null;
        recordBaselineEvidence(store, root, baseline, metric, parsed.metrics, parsed.metricsByFold, unitScoreFiles(adapter.config, baseline.cwd));
      }
      const observation = { gitStatus: gitStatus.stdout.trim().split("\n").filter(Boolean).slice(0, 40), repositoryFiles: files.stdout.trim().split("\n").filter(Boolean).slice(0, 120), dataAudit: dataAuditSummary, ...(baseline ? { baseline: { exitCode: baseline.exitCode, durationMs: baseline.durationMs, stdout: redactSecrets(baseline.stdout.slice(-4000)), stderr: redactSecrets(baseline.stderr.slice(-4000)) } } : {}) };
      const observationId = recordWorkspaceObservation(store, observation);
      store.appendEvent("research.observation", { ...observation, sourceId: observationId });
      const cycleTaskId = `task_research_cycle_${cycle}_${randomUUID()}`;
      const cycleOwnerId = `controller-cycle-${randomUUID()}`;
      store.enqueueTask({ id: cycleTaskId, kind: "research.cycle", priority: 10, goalId: phaseGoal?.id ?? null, payload: { cycle, objective: campaign.goal, ownerId: cycleOwnerId, campaignStartedAt: campaign.startedAt, ...(campaign.routineId ? { routineId: campaign.routineId } : {}) } });
      const cycleTicket = store.claimTask(cycleTaskId, ["research.cycle"], cycleOwnerId);
      if (!cycleTicket) {
        store.close();
        throw new Error(`Research cycle ticket '${cycleTaskId}' could not be claimed.`);
      }
      const cycleHeartbeat = setInterval(() => {
        const heartbeatStore = new ResearchStore(statePath);
        heartbeatStore.heartbeatTask(cycleTaskId, cycleOwnerId, cycleTicket.claimToken ?? undefined);
        heartbeatStore.close();
      }, 15_000);
      cycleHeartbeat.unref?.();
      let cycleTaskFinished = false;
      const finishCycleTask = (status: "completed" | "failed", payload: Record<string, unknown>): void => {
        if (cycleTaskFinished) return;
        cycleTaskFinished = true;
        clearInterval(cycleHeartbeat);
        const finishedStore = new ResearchStore(statePath);
        finishedStore.updateTask(cycleTaskId, status, { ...payload, cycle, ownerId: cycleOwnerId });
        finishedStore.close();
      };
      store.close();
      const projectStore = new ResearchStore(statePath);
      const activeProject = projectStore.project();
      projectStore.close();
      let decision: Awaited<ReturnType<typeof runResearchDirector>>;
      let criticReview: Awaited<ReturnType<typeof runResearchCritic>> | undefined;
      let semanticAudit: ResearchSemanticAudit | undefined;
      let phaseDomainGateMet = false;
      let phaseGate: PhaseGoalGate | undefined;
      let laneReports: Awaited<ReturnType<typeof runResearchLanes>> = [];
      let crossPollination: ReturnType<typeof synthesizeLaneReports> | undefined;
      const tracePrefix = `research-${cycle}-${Date.now()}`;
      const tracePath = join(stateDirectory, "traces", `${tracePrefix}.jsonl`);
      mkdirSync(dirname(tracePath), { recursive: true });
      const toolTrace = createToolTraceRecorder(tracePrefix, { onEvent: (event) => {
        try { appendFileSync(tracePath, `${JSON.stringify(event)}\n`, "utf8"); } catch { /* Partial trace persistence is best-effort. */ }
      } });
      let agentTokenBudgetExceeded: CampaignAgentTokenBudgetExceeded | undefined;
      const recordAgentUsage = (usage: { inputTokens?: number; outputTokens?: number; cachedInputTokens?: number; cacheWriteInputTokens?: number; reasoningOutputTokens?: number } | undefined, provider: string, model: string, role: string, attribution?: AgentUsageAttribution): void => {
        const usageStore = new ResearchStore(statePath);
        usageStore.appendEvent("research.agent.usage", { cycle, campaignStartedAt: campaign.startedAt, role, provider, model, ...(attribution ?? {}), inputTokens: usage?.inputTokens, outputTokens: usage?.outputTokens, cachedInputTokens: usage?.cachedInputTokens, cacheWriteInputTokens: usage?.cacheWriteInputTokens, reasoningOutputTokens: usage?.reasoningOutputTokens });
        const agentTokenBudget = campaign.softBudget?.ceilingTokens ?? campaign.runtime.agentTokenBudget ?? 0;
        const usedTokens = agentTokenBudget > 0 ? campaignAgentTokens(usageStore.eventsByType("research.agent.usage"), campaign.startedAt) : 0;
        usageStore.close();
        if (agentTokenBudget > 0 && usedTokens >= agentTokenBudget) {
          agentTokenBudgetExceeded = new CampaignAgentTokenBudgetExceeded(usedTokens, agentTokenBudget);
          throw agentTokenBudgetExceeded;
        }
      };
      const assertAgentTokenBudget = (): void => { if (agentTokenBudgetExceeded) throw agentTokenBudgetExceeded; };
      let researchAttempt = 0;
      // Keep the complete cycle guidance on the first attempt. Retries replace
      // this objective with an explicit alternate-route instruction so a
      // provider/tool failure cannot silently replay the same route.
      let agentObjective = cycleObjective;
      const remainingBudgetMs = Math.max(0, campaignRemainingMs({ ...campaign, startedAt: campaign.startedAt }));
      if (remainingBudgetMs <= 0) {
        finishCycleTask("failed", { recoverable: true, reason: "budget exhausted before agent allocation" });
        const expiredStore = new ResearchStore(statePath);
        campaign = pauseCampaignForBudget(campaign);
        expiredStore.saveCampaign(campaign);
        expiredStore.setSchedulerState({ status: "paused", mode, currentStep: "budget-exhausted" });
        expiredStore.appendEvent("research.campaign.budget_exhausted", { cycle, reason: "wall-clock budget exhausted before starting another agent turn", objectiveMet: false, checkpointPreserved: true, resumeWith: `${mode} budget add <duration>, then ${mode} resume` });
        expiredStore.close();
        console.log(`${mode === "challenge" ? "Challenge" : "Research"} budget exhausted; preserving the durable checkpoint.`);
        break;
      }
      // A cycle has lanes, a director, and a critic. Reserve wall-clock for
      // each stage so a short campaign cannot overrun by multiplying one
      // provider timeout across all three stages. Long campaigns need enough
      // room for tool-heavy reasoning; a two-minute ceiling truncated those
      // turns even when hours of campaign budget remained.
      const agentTimeoutMs = researchTurnTimeoutMs(remainingBudgetMs);
      while (true) {
        try {
          campaign = recordCampaignCheckpoint(campaign, mode, cycle, "research-lanes");
          console.log("Research · independent lanes are investigating the evidence...");
          laneReports = await runResearchLanes(agentObjective, {
            project: activeProject,
            competition: adapter.config,
            observation,
            recentEvents,
            researchSources,
            harnessBenchmarkEvidence,
            harnessChangeHistory,
            harnessEvolutionPlan,
            harnessAdaptationAgenda: harnessAdaptationAgenda ?? null,
            ultimateGoal: options.goal,
            phaseGoal: phaseGoal ?? null,
            allocation,
            evidenceConflicts,
            researchMemory,
            authoritativeEvidence: researchMemory.authoritativeObservations,
            experienceReplay: replayContext,
            literatureFrontier,
            literatureBenchmarkEvidence,
            openCriticConstraint,
            peerLaneBoard,
            agentRoleReviews,
            goalId: phaseGoal?.id ?? null,
          }, {
            provider: options.provider as "codex" | "claude" | "local",
            model: selectedModel,
            modelPool: researchModelPool,
            fallbackLocalModel: options.limitPolicy === "fallback" || options.limitPolicy === "auto" ? options.fallbackModel : undefined,
            limitPolicy: options.limitPolicy as "auto" | "wait" | "fallback" | "stop",
            reasoningEffort: options.thinking,
            timeoutMs: agentTimeoutMs,
            cwd: root,
            storePath: statePath,
            maxParallel: researchLaneLimit,
            taskId: cycleTaskId,
            parentTaskId: cycleTaskId,
            campaignStartedAt: campaign.startedAt,
            roleTokenBudgets: campaign.runtime.roleTokenBudgets,
            laneBudgetMs: campaign.runtime.laneBudgetMinutes ? campaign.runtime.laneBudgetMinutes * 60_000 : undefined,
            autonomy,
            laneFocus: `${allocation.focus} ${allocation.strategy}`,
            laneRotation: cycle,
            executeTool: researchToolExecutor(adapter, autonomy),
            onToolCall: toolTrace.onToolCall,
            onToolResult: toolTrace.onToolResult,
            onActivity: toolTrace.onActivity,
            onAssistant: toolTrace.onAssistant,
            onUsage: recordAgentUsage,
          });
          assertAgentTokenBudget();
          crossPollination = synthesizeLaneReports(laneReports);
          // Independent groups should be able to challenge one another before
          // the director commits to an experiment. Keep this bounded: the
          // second pass is only activated for a genuinely uncertain board and
          // only when the selected autonomy level can afford parallel review.
          const shouldPeerReview = shouldRunPeerReview({
            needsAdversarialReview: crossPollination.needsAdversarialReview,
            peerReviewEnabled: adaptiveHarness.peerReview,
            teamRecommended: collaboration.recommendTeam,
            completedLaneCount: laneReports.filter((lane) => lane.status === "completed").length,
            autonomy,
          });
          if (shouldPeerReview) {
            console.log("Research · evidence is contested; independent lanes are peer-reviewing the board...");
            const peerReports = await runResearchLanes(
              `${agentObjective}\n\nPeer-review the supplied lane board. Challenge unsupported agreements, resolve tensions where primary evidence permits, and identify the cheapest discriminating test. Do not repeat workspace inspection unless the board exposes a specific evidence gap.`,
              {
                project: activeProject,
                competition: adapter.config,
                observation,
                recentEvents,
                researchSources,
                harnessAdaptationAgenda: harnessAdaptationAgenda ?? null,
                ultimateGoal: options.goal,
                phaseGoal: phaseGoal ?? null,
                allocation,
                evidenceConflicts,
                researchMemory,
                authoritativeEvidence: researchMemory.authoritativeObservations,
                peerLaneBoard: crossPollination,
                priorLaneReports: laneToolObservationContext(laneReports),
                agentRoleReviews,
                goalId: phaseGoal?.id ?? null,
              },
              {
                provider: options.provider as "codex" | "claude" | "local",
                model: selectedModel,
                modelPool: researchModelPool,
                fallbackLocalModel: options.limitPolicy === "fallback" || options.limitPolicy === "auto" ? options.fallbackModel : undefined,
                limitPolicy: options.limitPolicy as "auto" | "wait" | "fallback" | "stop",
                reasoningEffort: options.thinking,
                timeoutMs: agentTimeoutMs,
                cwd: root,
                storePath: statePath,
                maxParallel: researchLaneLimit,
                // Peer review should challenge the board, not repeat the full
                // specialist roster. Keep its reviewer count bounded by the
                // active concurrency and autonomy tier.
                laneTeamSize: Math.max(1, Math.min(researchLaneLimit, autonomy === "yolo" ? 3 : 2)),
                taskId: cycleTaskId,
                parentTaskId: cycleTaskId,
                campaignStartedAt: campaign.startedAt,
                roleTokenBudgets: campaign.runtime.roleTokenBudgets,
                laneBudgetMs: campaign.runtime.laneBudgetMinutes ? campaign.runtime.laneBudgetMinutes * 60_000 : undefined,
                autonomy,
                laneFocus: "evidence-validation",
                laneRotation: cycle + 1,
                // The first pass already collected bounded workspace evidence;
                // the peer pass reasons over that evidence rather than
                // multiplying shell calls.
                onToolCall: toolTrace.onToolCall,
                onToolResult: toolTrace.onToolResult,
                onActivity: toolTrace.onActivity,
                onAssistant: toolTrace.onAssistant,
                onUsage: recordAgentUsage,
              },
            );
            assertAgentTokenBudget();
            laneReports = [
              ...laneReports,
              ...peerReports.map((lane) => ({ ...lane, role: `${lane.role} peer-review` })),
            ];
            crossPollination = synthesizeLaneReports(laneReports);
            const peerStore = new ResearchStore(statePath);
            peerStore.appendEvent("research.peer_review.completed", { cycle, initialBoard: synthesizeLaneReports(laneReports.slice(0, -peerReports.length)), board: crossPollination, reviewers: peerReports.map((lane) => lane.role) });
            peerStore.close();
          }
          const crossPollinationStore = new ResearchStore(statePath);
          crossPollinationStore.appendEvent("research.cross_pollination.completed", { cycle, board: crossPollination });
          crossPollinationStore.close();
          campaign = recordCampaignCheckpoint(campaign, mode, cycle, "research-director");
          console.log("Research · director is cross-pollinating lane findings...");
          const verifiedStateStore = new ResearchStore(statePath);
          const verifiedState = phaseGoal ? projectVerifiedSubtaskState(verifiedStateStore.latestSubtaskAudit(phaseGoal.id)?.payload) : projectVerifiedSubtaskState(undefined);
          const experimentHistory = campaignSearchState(verifiedStateStore, adapter.config.metric);
          // Scout mode and the loss analysis are what keep the director off a single path:
          // the brief names untried technique classes, the analysis says where the loss is.
          const directorScoutPolicy = campaignScoutPolicy(verifiedStateStore, adapter.config, options.scout);
          const scoutContext = directorScoutPolicy.enabled ? scoutBrief(campaignScoutLedger(verifiedStateStore, adapter.config.metric), directorScoutPolicy) : null;
          const priorContext = priorBrief(priorResultRecords(verifiedStateStore));
          const directorTraining = trainingContext();
          const failureContext = evaluatorFailureContext(verifiedStateStore, experimentHistory.experimentLog, adapter.config.execution?.memoryHint, adapter.config.compliance);
          const lossAnalysis = campaignLossAnalysis(verifiedStateStore, adapter.config, experimentHistory.champion?.experimentId);
          if (lossAnalysis && "brief" in lossAnalysis) ideationAnalysis.set(stateDirectory, analysisNumbersFromBrief(lossAnalysis.brief));
          const ideationContext = campaignIdeationContext(stateDirectory, verifiedStateStore, adapter.config);
          if (lossAnalysis && "report" in lossAnalysis) {
            verifiedStateStore.appendEvent("research.loss_analysis.completed", { cycle, primaryRunId: lossAnalysis.report.primaryRunId, units: lossAnalysis.report.units, standardError: lossAnalysis.report.standardError, gapTable: lossAnalysis.report.gapTable.slice(0, 5), routing: lossAnalysis.report.routing.slice(0, 3), oracle: lossAnalysis.report.oracle ?? null, hypotheses: lossAnalysis.report.hypotheses.map((entry) => ({ title: entry.title, techniqueClass: entry.techniqueClass, expectedGain: entry.expectedGain })) });
          } else if (lossAnalysis && "error" in lossAnalysis) {
            verifiedStateStore.appendEvent("research.loss_analysis.failed", { cycle, error: lossAnalysis.error });
          }
          verifiedStateStore.close();
          decision = await runResearchDirector(agentObjective, { project: activeProject, competition: adapter.config, ...experimentHistory, ...(scoutContext ? { scout: scoutContext } : {}), ...(failureContext ? { evaluatorFailures: failureContext } : {}), ...(directorTraining ? { trainingInFlight: directorTraining } : {}), ...(priorContext ? { priorResults: priorContext } : {}), ...(lossAnalysis && "brief" in lossAnalysis ? { lossAnalysis: lossAnalysis.brief } : {}), ...(ideationContext ? { ideation: ideationContext } : {}), constraints: { research_agents_no_file_edits: true, no_submission: true, controller_executes_isolated_experiments: autonomyPolicy(autonomy).canRunIsolatedExperiments }, recentEvents, researchSources, observation, authoritativeEvidence: researchMemory.authoritativeObservations, ultimateGoal: campaign.goal, phaseGoal: phaseGoal ?? null, verifiedState, allocation, evidenceConflicts, laneReports, laneToolResults: laneToolObservationContext(laneReports), crossPollination, agentRoleReviews, researchMemory, experienceReplay: replayContext, literatureFrontier, harnessBenchmarkEvidence, harnessEvolutionPlan, harnessAdaptationAgenda: harnessAdaptationAgenda ?? null, openCriticConstraint, adaptiveHarnessPolicy: adaptiveHarness, goalProgress, triggerContext: campaign.triggerContext ? { eventType: campaign.triggerContext.eventType, eventCreatedAt: campaign.triggerContext.eventCreatedAt, trust: "external_wakeup_signal" } : null }, { provider: options.provider as "codex" | "claude" | "local", model: selectedModel, modelPool: researchModelPool, reasoningEffort: options.thinking, timeoutMs: agentTimeoutMs, limitPolicy: options.limitPolicy as "auto" | "wait" | "fallback" | "stop", fallbackLocalModel: options.limitPolicy === "fallback" || options.limitPolicy === "auto" ? options.fallbackModel : undefined, cwd: root, taskId: cycleTaskId, goalId: phaseGoal?.id ?? null, parentTaskId: cycleTaskId, executeTool: researchToolExecutor(adapter, autonomy), maxToolRounds: adaptiveHarness.maxToolRounds, maxToolAttempts: adaptiveHarness.maxToolAttempts, maxAgentAttempts: adaptiveHarness.maxToolAttempts, onToolCall: toolTrace.onToolCall, onToolResult: toolTrace.onToolResult, onActivity: toolTrace.onActivity, onAssistant: toolTrace.onAssistant, onUsage: recordAgentUsage, onToolBudgetExhausted: (details) => {
            const exhaustedStore = new ResearchStore(statePath);
            exhaustedStore.appendEvent("research.director.tool_budget.exhausted", { cycle, goalId: phaseGoal?.id ?? null, ...details });
            exhaustedStore.close();
          }, refreshVerifiedState: () => {
            const refreshStore = new ResearchStore(statePath);
            const payload = phaseGoal ? refreshStore.latestSubtaskAudit(phaseGoal.id)?.payload : undefined;
            refreshStore.close();
            return phaseGoal ? projectVerifiedSubtaskState(payload) : projectVerifiedSubtaskState(undefined);
          }, consumeSteering: () => {
            const steeringStore = new ResearchStore(statePath);
            const messages = steeringStore.consumeControllerSteers().map((item) => item.message);
            steeringStore.close();
            operatorSteeringMessages.push(...messages);
            return messages;
          } });
          assertAgentTokenBudget();
          if (phaseGoal && decision.phase !== phaseGoal.phase) {
            const requestedPhase = decision.phase;
            decision = alignResearchDecisionPhase(decision, phaseGoal.phase);
            const phaseStore = new ResearchStore(statePath);
            phaseStore.appendEvent("research.decision.phase_normalized", { cycle, requestedPhase, activePhase: phaseGoal.phase, reason: "controller owns phase transitions" });
            phaseStore.close();
          }
          // Attempts are cheap and the evaluator judges them; review gates claims. The critic and
          // semantic auditor therefore run only when the director claims completion or stops.
          const claimsCompletion = decision.goalStatus === "met" || decision.decision === "stop";
          if (claimsCompletion) {
            campaign = recordCampaignCheckpoint(campaign, mode, cycle, "research-critic");
            criticReview = await runResearchCritic(cycleObjective, decision, laneReports, {
              authoritativeEvidence: researchMemory.authoritativeObservations,
              provider: options.provider as "codex" | "claude" | "local",
              model: selectedModel,
              modelPool: researchModelPool,
              fallbackLocalModel: options.limitPolicy === "fallback" || options.limitPolicy === "auto" ? options.fallbackModel : undefined,
              limitPolicy: options.limitPolicy as "auto" | "wait" | "fallback" | "stop",
              reasoningEffort: options.thinking,
              timeoutMs: agentTimeoutMs,
              cwd: root,
              storePath: statePath,
              campaignStartedAt: campaign.startedAt,
              roleTokenBudgets: campaign.runtime.roleTokenBudgets,
              maxParallel: 1,
              taskId: cycleTaskId,
              goalId: phaseGoal?.id ?? null,
              parentTaskId: cycleTaskId,
              autonomy,
              executeTool: researchToolExecutor(adapter, autonomy),
              onActivity: toolTrace.onActivity,
              onAssistant: toolTrace.onAssistant,
              onUsage: recordAgentUsage,
            });
            assertAgentTokenBudget();
            semanticAudit = await runResearchSemanticAuditor(cycleObjective, decision, {
              observation,
              authoritativeEvidence: researchMemory.authoritativeObservations,
              phaseGoal,
              controllerToolObservations: semanticAuditTraceEvidence(toolTrace.events),
              laneReports: laneToolObservationContext(laneReports),
              critic: criticReview,
            }, {
              provider: options.provider as "codex" | "claude" | "local",
              model: selectedModel,
              modelPool: researchModelPool,
                  fallbackLocalModel: options.limitPolicy === "fallback" || options.limitPolicy === "auto" ? options.fallbackModel : undefined,
              limitPolicy: options.limitPolicy as "auto" | "wait" | "fallback" | "stop",
              reasoningEffort: options.thinking,
              timeoutMs: agentTimeoutMs,
              cwd: root,
              storePath: statePath,
              campaignStartedAt: campaign.startedAt,
              roleTokenBudgets: campaign.runtime.roleTokenBudgets,
              maxParallel: 1,
              taskId: cycleTaskId,
              goalId: phaseGoal?.id ?? null,
              parentTaskId: cycleTaskId,
              autonomy,
              executeTool: researchToolExecutor(adapter, autonomy),
              onActivity: toolTrace.onActivity,
              onAssistant: toolTrace.onAssistant,
              onUsage: recordAgentUsage,
            }, phaseCompletionCriteriaForAudit(phaseGoal, decision.goalStatus));
            assertAgentTokenBudget();
            if (semanticAudit.verdict !== "pass") {
              decision = { ...decision, phase: phaseGoal?.phase ?? decision.phase, decision: decision.decision === "stop" ? "inspect" : decision.decision, goalStatus: "active", nextAction: `${decision.nextAction} (semantic audit: ${[...semanticAudit.findings, ...semanticAudit.requiredChecks].join(", ")})` };
              const auditStore = new ResearchStore(statePath);
              auditStore.appendEvent("research.semantic_audit.gated", { cycle, verdict: semanticAudit.verdict, findings: semanticAudit.findings, requiredChecks: semanticAudit.requiredChecks });
              auditStore.close();
            }
          }
          if (shouldPeerReview && criticReview) {
            const collaborationStore = new ResearchStore(statePath);
            const useful = criticReview.verdict !== "proceed" || criticReview.requiredChecks.length > 0 || crossPollination.tensions.length > 0;
            collaborationStore.appendEvent("research.collaboration.outcome", {
              cycle,
              useful,
              criticVerdict: criticReview.verdict,
              evidenceAnchors: crossPollination.independentEvidenceCount,
              reviewers: laneReports.filter((lane) => lane.role.includes("peer-review")).map((lane) => lane.role),
            });
            collaborationStore.close();
          }
          break;
        } catch (error) {
          if (error instanceof CampaignAgentTokenBudgetExceeded) {
            finishCycleTask("failed", { recoverable: true, reason: error.message });
            const budgetStore = new ResearchStore(statePath);
            campaign = pauseCampaign(campaign);
            budgetStore.saveCampaign(campaign);
            const cancelledTasks = budgetStore.cancelQueuedTasksForCampaign(campaign.startedAt);
            budgetStore.setSchedulerState({ status: "paused", mode, currentStep: "agent-token-budget" });
            budgetStore.appendEvent("research.agent_budget.exhausted", { cycle, campaignStartedAt: campaign.startedAt, usedTokens: error.usedTokens, budgetTokens: error.budgetTokens, cancelledTasks, action: "pause-immediately-after-agent-turn", checkpointPreserved: true });
            budgetStore.close();
            console.log(`Agent token budget exhausted (${error.usedTokens}/${error.budgetTokens}); paused immediately after the active agent turn. The cycle checkpoint is preserved.`);
            break campaignLoop;
          }
          if (isProviderUsageLimit(error)) {
            if (options.limitPolicy !== "wait" && options.limitPolicy !== "auto") throw error;
            const delay = providerRetryAfterMs(error);
            // Provider entitlement time is not research time. Pause the
            // durable campaign around the wait so its active budget is not
            // consumed, and resume the same cycle boundary instead of
            // restarting all lanes after every retry window.
            campaign = pauseCampaign(campaign);
            const waitStore = new ResearchStore(statePath);
            waitStore.saveCampaign(campaign);
            waitStore.setSchedulerState({ status: "paused", mode, currentStep: "provider-wait" });
            waitStore.appendEvent("research.provider.waiting", { cycle, delayMs: delay, reason: "provider usage limit", resume: "same research cycle" });
            waitStore.close();
            const waitMs = delay;
            console.log(`Provider usage limit reached; pausing campaign budget and waiting ${Math.ceil(waitMs / 60_000)} minute(s) before retrying the same cycle.`);
            if (await waitForProviderReset(waitMs) === "stop") {
              finishCycleTask("failed", { reason: "controller stop requested during provider wait" });
              campaign.status = "completed";
              const stoppedStore = new ResearchStore(statePath);
              stoppedStore.saveCampaign(campaign);
              stoppedStore.setSchedulerState({ status: "idle", mode, currentStep: "provider-wait-stopped" });
              stoppedStore.appendEvent("research.controller.stop", { cycle, reason: "stop requested during provider usage-limit wait" });
              stoppedStore.close();
              console.log("Research controller stop requested; provider wait interrupted safely.");
              break campaignLoop;
            }
            campaign = resumeCampaign(campaign);
            const resumeStore = new ResearchStore(statePath);
            resumeStore.saveCampaign(campaign);
            resumeStore.setSchedulerState({ status: "running", mode, currentStep: "research-cycle" });
            resumeStore.appendEvent("research.provider.resumed", { cycle, reason: "provider wait elapsed" });
            resumeStore.close();
            continue;
          }
          const routeError = error instanceof Error ? error.message : String(error);
          // A timeout consumes a provider turn, but is not by itself proof that
          // the alternate research route should be abandoned. Allow one
          // bounded replan while budget remains; the retry objective below
          // explicitly changes the route and the second timeout is terminal.
          const routeTimedOut = /request timed out|campaign budget expired/i.test(routeError);
          researchAttempt += 1;
          // Use pause-aware campaign time here. Provider entitlement waits
          // deliberately pause the campaign, so raw wall-clock time would
          // incorrectly exhaust the research budget while Codex is waiting.
          const budgetExpired = campaignElapsedMinutes(campaign) >= budget;
          const timeoutRetriesExhausted = routeTimedOut && researchAttempt >= 2;
          if (budgetExpired || timeoutRetriesExhausted || !isRetryableAgentError(error) || researchAttempt >= 3) {
            finishCycleTask("failed", { error: routeError, attempts: researchAttempt });
            const failure = researchFailureRecord(cycle, error, toolTrace.events, laneReports);
            const failureStore = new ResearchStore(statePath);
            failureStore.appendEvent("research.agent.failed", { cycle, error: failure.error, attempts: researchAttempt, quality: failure.quality });
            failureStore.saveTrajectory({ id: `trajectory_${failure.events.at(-1)?.id ?? Date.now()}`, payload: { objective, cycle, status: "failed", error: failure.error, tracePath: relative(root, tracePath), events: failure.events }, quality: failure.quality });
            const savedCampaign = failureStore.campaign() as { status?: string } | undefined;
            if (savedCampaign?.status === "running") {
              const paused = budgetExpired
                ? pauseCampaignForBudget(savedCampaign as typeof campaign)
                : pauseCampaign(savedCampaign as typeof campaign);
              failureStore.saveCampaign(paused);
              failureStore.setSchedulerState({ status: "paused", mode, currentStep: budgetExpired ? "budget-exhausted" : "agent-failed" });
              failureStore.appendEvent(budgetExpired ? "research.campaign.budget_exhausted" : "research.campaign.paused", budgetExpired
                ? { cycle, reason: "wall-clock budget exhausted during agent work", objectiveMet: false, checkpointPreserved: true, resumeWith: `${mode} budget add <duration>, then ${mode} resume` }
                : { cycle, reason: "agent route exhausted", resumeWith: "the saved campaign and failure trajectory" });
            }
            failureStore.close();
            throw error;
          }
          const message = error instanceof Error ? error.message : String(error);
          agentObjective = `${cycleObjective}\n\nBounded retry ${researchAttempt}: the previous research-agent route failed with '${message}'. Inspect the failure evidence and deliberately choose an alternate route instead of repeating it unchanged.`;
          const retryStore = new ResearchStore(statePath);
          retryStore.appendEvent("research.agent.retrying", { attempt: researchAttempt + 1, previousError: message, strategy: "alternate-route" });
          retryStore.close();
          const delay = researchAttempt * 1_000;
          console.log(`Research agent route failed; replanning in ${delay / 1000}s (retry ${researchAttempt}/2)...`);
          await new Promise<void>((resolve) => setTimeout(resolve, delay));
        }
      }
      let decisionStore = new ResearchStore(statePath);
      // In autonomous modes a single concrete proposal is enough to run: the
      // evaluator, not another review, decides whether it worked. Safe mode
      // deliberately remains approval-gated.
      if (autonomyPolicy(autonomy).canRunIsolatedExperiments && decision.decision === "propose" && !decision.selectedHypothesis && decision.hypotheses.length === 1) {
        const selected = decision.hypotheses[0];
        decision = {
          ...decision,
          decision: "run",
          selectedHypothesis: selected.title,
          nextAction: `Execute the single concrete hypothesis in an isolated worktree: ${selected.title}.`,
        };
        decisionStore.appendEvent("research.autonomous.execution_promoted", { reason: "single concrete proposal", hypothesis: selected.title, autonomy });
      }
      // The critic only reviews completion claims, so it can veto a claim but never an attempt.
      const criticGate = applyCriticGate(decision, criticReview);
      const criticBlocks = criticGate.blocked;
      if (criticBlocks) {
        decisionStore.appendEvent("research.critic.gate", { verdict: criticReview?.verdict, confidence: criticReview?.confidence, objections: criticReview?.objections, requiredChecks: criticReview?.requiredChecks });
        decision = criticGate.decision;
      }
      const decisionRubric = assessResearchDecisionRubric(decision, {
        baselineAvailable: Boolean(observation.baseline?.exitCode === 0),
        sourceCount: researchSources.length,
        sourceQuality: literatureFrontier.meanQualityScore,
        sourceClaimCoverage: literatureFrontier.claimCoverage,
        sourceDiversity: Math.min(1, new Set(literatureFrontier.candidates.map((candidate) => candidate.evidenceClass).filter(Boolean)).size / 3),
        evidenceConflicts: evidenceConflicts.contradictions + evidenceConflicts.duplicates,
      });
      decisionStore.appendEvent("research.rubric.assessed", {
        cycle,
        score: decisionRubric.score,
        threshold: decisionRubric.threshold,
        verdict: decisionRubric.verdict,
        criteria: decisionRubric.criteria,
        gaps: decisionRubric.gaps,
      });
      decision = enforceGoalTermination(decision, { currentPhase: phaseGoal?.phase });
      const claimAudit = auditCurrentClaims(decisionStore);
      const claimGateBefore = decision;
      decision = enforceClaimTermination(decision, claimAudit);
      if (decision !== claimGateBefore) decisionStore.appendEvent("research.claim_gate.rejected", { ...claimAudit, phase: phaseGoal?.phase ?? null });
      if (phaseGoal) {
        const phaseEvents = phaseGoalEventsSince(phaseGoal, decisionStore.eventsByTypes([...PHASE_GATE_EVENT_TYPES]));
        const gate = evaluatePhaseGoalEvidence(phaseGoal, {
          mode,
          eventTypes: phaseEvents.map((event) => event.type),
          eventPayloads: phaseEvents.map((event) => ({ type: event.type, payload: event.payload })),
          ...decisionStore.counts(),
          hypotheses: phaseGoalRecordsSince(phaseGoal, decisionStore.hypotheses()),
          experiments: phaseGoalRecordsSince(phaseGoal, decisionStore.experiments()),
          runs: phaseGoalRecordsSince(phaseGoal, decisionStore.runs()),
          artifacts: phaseGoalRecordsSince(phaseGoal, decisionStore.artifacts()),
          candidateHypotheses: decision.hypotheses.length,
          falsifiableHypotheses: decision.hypotheses.filter((hypothesis) => hypothesis.falsificationTest.trim().length > 0).length,
          selectedHypothesisFalsifiable: Boolean(decision.selectedHypothesis && decision.hypotheses.some((hypothesis) => hypothesis.title === decision.selectedHypothesis && hypothesis.falsificationTest.trim().length > 0)),
        });
        phaseDomainGateMet = gate.met;
        phaseGate = gate;
        const domainAudit = auditPhaseGoalGate(phaseGoal, gate, phaseEvents.map((event) => event.type));
        decisionStore.recordSubtaskAudit(phaseGoalCycleAudit(phaseGoal, domainAudit, semanticAudit?.criteria ?? []));
        if (decision.goalStatus === "met" && !gate.met) {
          decision = { ...decision, goalStatus: "active", nextAction: decision.nextAction + " (phase gate missing: " + gate.missing.join(", ") + ")" };
          decisionStore.appendEvent("research.phase_gate.rejected", { phase: phaseGoal.phase, missing: gate.missing, progress: gate.progress });
        }
      }
      const decisionAudit = auditResearchDecision(decision, {
        currentPhase: phaseGoal?.phase,
        durableEventTypes: new Set(decisionStore.eventsByTypes([...PHASE_GATE_EVENT_TYPES]).map((event) => event.type)),
        phaseAuditComplete: phaseGoal ? decisionStore.latestSubtaskAudit(phaseGoal.id)?.complete : undefined,
      });
      decisionStore.appendEvent("research.decision.audit", { ...decisionAudit, phase: phaseGoal?.phase ?? null, decision: decision.decision });
      decision = downgradeUnauditedDecision(decision, decisionAudit, phaseGoal?.phase);
      // One attempt in three goes to a new or young method family, enforced here rather than left to the prompt.
      const explorationState = campaignSearchState(decisionStore, adapter.config.metric);
      const selectedFamily = normalizeFamily(decision.hypotheses.find((hypothesis) => hypothesis.title === decision.selectedHypothesis)?.formulationFamily);
      const selectedIsMature = explorationState.families.some((summary) => summary.family === selectedFamily && !summary.young);
      const explorer = explorationState.explorationTurn && decision.decision === "run" && selectedIsMature ? explorationHypothesis(decision.hypotheses, explorationState.families) : undefined;
      if (explorer) {
        decisionStore.appendEvent("research.exploration.enforced", { cycle, replaced: decision.selectedHypothesis, selected: explorer.title, family: normalizeFamily(explorer.formulationFamily) });
        decision = { ...decision, selectedHypothesis: explorer.title, nextAction: `Exploration turn: run '${explorer.title}' from a new or young method family.` };
      }
      // Compliance declarations are required before any compute. When the director omitted them, ask once for exactly
      // those fields for the same hypotheses in this cycle instead of dropping the ideas at run time.
      const missingCompliance = hypothesesMissingCompliance(adapter.config.compliance, decision.hypotheses);
      if (missingCompliance.length && adapter.config.compliance) {
        decisionStore.appendEvent("research.compliance.declaration_missing", { cycle, hypotheses: missingCompliance, action: "re-ask once in this cycle" });
        console.log(`Compliance declarations missing for ${missingCompliance.map((item) => `"${item.title}" (${item.missing.join(", ")})`).join("; ")}; asking the director once.`);
        const answers = await reaskComplianceDeclarations({ config: adapter.config.compliance, items: missingCompliance, options: { provider: options.provider as "codex" | "claude" | "local", model: selectedModel, cwd: root, reasoningEffort: options.thinking, timeoutMs: agentTimeoutMs, limitPolicy: options.limitPolicy as "auto" | "wait" | "fallback" | "stop", fallbackLocalModel: options.limitPolicy === "fallback" || options.limitPolicy === "auto" ? options.fallbackModel : undefined, onUsage: (usage, provider, model) => recordAgentUsage(usage, provider, model, "director", { taskId: cycleTaskId, goalId: phaseGoal?.id ?? null, parentTaskId: cycleTaskId }) }, onProgress: (message) => console.log(message) });
        decision = { ...decision, hypotheses: mergeDeclarations(decision.hypotheses, answers) };
        decisionStore.appendEvent("research.compliance.declaration_reasked", { cycle, asked: missingCompliance.map((item) => item.title), supplied: [...answers.keys()], stillMissing: hypothesesMissingCompliance(adapter.config.compliance, decision.hypotheses).map((item) => item.title) });
      }
      const materialized = materializeResearchDecision(decisionStore, decision);
      const hypothesisQuality = decision.hypotheses.map((hypothesis) => assessHypothesisQuality({
        title: hypothesis.title,
        mechanism: hypothesis.mechanism,
        assumptions: hypothesis.assumptions,
        evidence: hypothesis.evidence,
        proposedChange: hypothesis.proposedChange,
        falsificationTest: hypothesis.falsificationTest,
        expectedDelta: hypothesis.expectedMetricDelta.median,
        costGpuHours: hypothesis.computeCostGpuHours,
        implementationRisk: hypothesis.implementationRisk,
        leakageRisk: hypothesis.leakageRisk,
      }));
      decisionStore.appendEvent("research.hypothesis_quality.assessed", { cycle, hypotheses: decision.hypotheses.map((hypothesis, index) => ({ title: hypothesis.title, ...hypothesisQuality[index] })) });
      const portfolioBudget = Math.max(1, campaign.budgetMinutes - campaignElapsedMinutes(campaign));
      const costHistory: CostObservation[] = decisionStore.eventsByType("research.search.reward").flatMap((event) => {
        const payload = event.payload as { operator?: unknown; durationSeconds?: unknown; valid?: unknown };
        if (typeof payload.operator !== "string" || typeof payload.durationSeconds !== "number" || !Number.isFinite(payload.durationSeconds) || payload.durationSeconds <= 0) return [];
        return [{ operator: payload.operator, actualMinutes: payload.durationSeconds / 60, status: payload.valid === true ? "completed" : "failed", context: { executor: typeof (payload as { executor?: unknown }).executor === "string" ? (payload as { executor: string }).executor : undefined, gpu: typeof (payload as { gpu?: unknown }).gpu === "string" ? (payload as { gpu: string }).gpu : undefined, provider: typeof (payload as { provider?: unknown }).provider === "string" ? (payload as { provider: string }).provider : undefined, model: typeof (payload as { model?: unknown }).model === "string" ? (payload as { model: string }).model : undefined } }];
      });
      const falsificationByHypothesisId = new Map(researchMemory.falsificationAgenda.map((item) => [item.hypothesisId, item]));
      const verificationReasons = decision.hypotheses.map((hypothesis) => incompleteVerificationProposal(hypothesis) ?? unreadyReason(adapter.config, hypothesis));
      const ideationReasons = ideationGate(stateDirectory, decisionStore, adapter.config, cycle, decision.hypotheses, verificationReasons, campaignScoutPolicy(decisionStore, adapter.config, options.scout).width);
      const incompleteVerificationReasons = verificationReasons.map((reason, index) => reason ?? ideationReasons[index]);
      for (const [index, reason] of incompleteVerificationReasons.entries()) {
        if (reason) decisionStore.appendEvent("research.portfolio.candidate_deferred", { cycle, hypothesisId: materialized.hypothesisIds[index], title: decision.hypotheses[index]?.title, reason });
      }
      // Scout mode: one candidate per technique class, cooled-down classes rejected, knobs capped.
      const cycleScoutPolicy = campaignScoutPolicy(decisionStore, adapter.config, options.scout);
      const scoutRound = cycleScoutPolicy.enabled
        ? planScoutRound(decision.hypotheses.flatMap((hypothesis, index) => incompleteVerificationReasons[index] ? [] : [{ id: materialized.hypothesisIds[index] ?? `hypothesis-${index}`, title: hypothesis.title, family: hypothesis.formulationFamily, mechanism: hypothesis.mechanism, proposedChange: hypothesis.proposedChange }]), campaignScoutLedger(decisionStore, adapter.config.metric), campaign.idleIntervention ? { ...cycleScoutPolicy, cooldown: 0 } : cycleScoutPolicy, campaign.idleIntervention ? [] : summarizePrior(priorResultRecords(decisionStore)))
        : undefined;
      if (scoutRound) {
        decisionStore.appendEvent("research.scout.planned", { cycle, policy: cycleScoutPolicy, selected: scoutRound.selected, rejected: scoutRound.rejected, fallback: scoutRound.selected.length === 0, ...(scoutRound.liftedCooldown ? { liftedCooldown: scoutRound.liftedCooldown } : {}) });
        if (scoutRound.liftedCooldown) console.log(`Scout · ${scoutRound.liftedCooldown.note}`);
      }
      const scoutSelected = scoutRound && scoutRound.selected.length ? new Map(scoutRound.selected.map((entry) => [entry.id, entry.techniqueClass])) : undefined;
      const scoutCandidateDescription = (experimentId: string): { techniqueClass: string; family: string; title: string } => {
        const candidateId = executedPortfolioExperiments.find((entry) => entry.experimentId === experimentId)?.candidateId;
        const index = candidateId ? materialized.hypothesisIds.indexOf(candidateId) : -1;
        const described = index >= 0 ? decision.hypotheses[index] : undefined;
        return { techniqueClass: (candidateId ? scoutSelected?.get(candidateId) : undefined) ?? classifyTechnique({ family: described?.formulationFamily, title: described?.title }), family: described?.formulationFamily ?? "unspecified", title: described?.title ?? experimentId };
      };
      const portfolioPlan = planPortfolio(decision.hypotheses.map((hypothesis, index) => ({
        id: materialized.hypothesisIds[index] ?? `hypothesis-${index}`,
        title: hypothesis.title,
        // The current decision is materialized after planning. A hypothesis
        // absent from durable memory is therefore new work, not an unknown
        // status: give it the same open-test priority as an untested item.
        falsificationStatus: falsificationByHypothesisId.get(materialized.hypothesisIds[index] ?? `hypothesis-${index}`)?.status ?? "untested",
        falsificationPriority: falsificationByHypothesisId.get(materialized.hypothesisIds[index] ?? `hypothesis-${index}`)?.priority ?? 100,
        // A single director operator describes the cycle; hypotheses still
        // need distinct search families so best-of-k does not collapse into
        // repeated variants of the same move.
        operator: index === 0 ? decision.searchOperator : (["evolutionary", "mcts", "ablation", "combination", "replication", "audit"] as const)[(index - 1) % 6],
        outcomeType: hypothesis.outcomeType,
        expectedOutcome: hypothesis.expectedOutcome,
        expectedValue: hypothesis.outcomeType === "metric" ? hypothesis.expectedMetricDelta.median : 0,
        costMinutes: Math.max(1, hypothesis.computeCostGpuHours * 60),
        novelty: architectureNovelty(hypothesis.architectureChange),
        informationValue: hypothesis.outcomeType !== "metric" ? 1 : Math.min(1, Math.max(0, (hypothesis.expectedMetricDelta.high - hypothesis.expectedMetricDelta.low) / (Math.abs(hypothesis.expectedMetricDelta.high) + Math.abs(hypothesis.expectedMetricDelta.low) + 0.01))),
        risk: hypothesis.implementationRisk === "high" ? 1 : hypothesis.implementationRisk === "medium" ? 0.5 : 0.1,
        family: scoutSelected?.get(materialized.hypothesisIds[index] ?? `hypothesis-${index}`) ?? hypothesis.formulationFamily,
        architectureChange: hypothesis.architectureChange,
        quality: hypothesisQuality[index]?.score,
      })).filter((candidate, index) => !incompleteVerificationReasons[index] && (!scoutSelected || scoutSelected.has(candidate.id))), {
        maxCandidates: scoutSelected ? cycleScoutPolicy.width : autonomy === "yolo" ? 3 : autonomy === "fast" ? 2 : 1,
        preferredCandidateId: materialized.hypothesisIds[decision.hypotheses.findIndex((hypothesis) => hypothesis.title === decision.selectedHypothesis)],
        exploreArchitecture: goalProgress.pivotRequired,
        maxParallel: experimentParallelism,
        budgetMinutes: portfolioBudget,
        reserveMinutes: Math.min(5, portfolioBudget * 0.1),
        costHistory,
        executionContext: { executor: options.executor },
      });
      if (scoutSelected && portfolioPlan.halving.stages.length > 1) portfolioPlan.halving.stages[0].retainCount = Math.min(cycleScoutPolicy.promoteTop, portfolioPlan.halving.stages[0].candidateIds.length);
      decisionStore.appendEvent("research.portfolio.planned", {
        cycle,
        selected: portfolioPlan.selected,
        rejected: portfolioPlan.rejected,
        reservedMinutes: portfolioPlan.reservedMinutes,
        parallelism: portfolioPlan.parallelism,
        resourceCeiling: executorParallelCeiling,
        successiveHalving: portfolioPlan.halving,
        evolution: portfolioPlan.evolution,
        costEstimates: portfolioPlan.costEstimates,
        architectureExploration: portfolioPlan.architectureExploration,
        policy: "bounded-best-of-k",
      });
      // A director may return several hypotheses without selecting one. In an
      // autonomous campaign, promote the portfolio's highest value-per-minute
      // candidate; safe mode keeps the normal approval gate.
      if (autonomyPolicy(autonomy).canRunIsolatedExperiments && criticReview?.verdict !== "reject" && !decision.selectedHypothesis && portfolioPlan.selected[0]) {
        const promoted = decision.hypotheses[materialized.hypothesisIds.indexOf(portfolioPlan.selected[0].id)];
        if (promoted) {
          decision = { ...decision, decision: "run", selectedHypothesis: promoted.title, nextAction: `Execute the highest-ranked bounded portfolio candidate: ${promoted.title}.` };
          decisionStore.appendEvent("research.autonomous.execution_promoted", { reason: "bounded portfolio ranking", hypothesis: promoted.title, portfolioSize: portfolioPlan.selected.length, autonomy });
        }
      }
      const policyBlocksExecution = !autonomyPolicy(autonomy).canRunIsolatedExperiments && decision.decision === "run" && Boolean(decision.selectedHypothesis);
      if (policyBlocksExecution) {
        const selectedIndex = decision.hypotheses.findIndex((hypothesis) => hypothesis.title === decision.selectedHypothesis);
        const selectedHypothesisId = selectedIndex >= 0 ? materialized.hypothesisIds[selectedIndex] : undefined;
        const selectedHypothesis = selectedIndex >= 0 ? decision.hypotheses[selectedIndex] : undefined;
        const existingProposal = selectedHypothesis
          ? decisionStore.experiments().find((entry) => {
            const payload = entry.payload as { hypothesisId?: unknown; status?: unknown };
            return payload.hypothesisId === selectedHypothesisId && payload.status === "proposed";
          })
          : undefined;
        let proposalId = existingProposal?.id;
        if (!proposalId && selectedHypothesisId && selectedHypothesis) {
          const commit = await runProcess(["git", "rev-parse", "HEAD"], root);
          if (commit.exitCode === 0) {
            proposalId = `exp_${Date.now()}_${selectedHypothesisId.slice(-32)}`;
            const implementationSource = implementationSourceForHypothesis(root, adapter, selectedHypothesis);
            const proposal = createExperimentManifest({
              id: proposalId,
              hypothesisId: selectedHypothesisId,
              parentHypothesisIds: selectedHypothesis.parentHypothesisIds,
              outcomeType: selectedHypothesis.outcomeType,
              implementationMode: selectedHypothesis.implementationMode,
              environment: selectedHypothesis.experimentEnvironment?.length ? Object.fromEntries(selectedHypothesis.experimentEnvironment.map(({ name, value }) => [name, value])) : undefined,
              gitCommit: commit.stdout.trim(),
              datasetVersion: adapter.config.datasetRevision,
              executor: options.executor as ExperimentExecutorKind,
              searchOperator: decision.searchOperator,
              earlyStopping: automaticEarlyStoppingPolicy(decisionStore, adapter.config.datasetRevision, options.executor as ExperimentExecutorKind, adapter.config.metric.name, adapter.config.metric.direction),
              configPatch: { estimatorPath: candidateEstimatorPath(selectedHypothesis) ?? adapter.config.evaluator.estimatorPath, ...(implementationSource ? { implementationSource } : {}), ...(selectedHypothesis.implementationArtifacts.length ? { implementationArtifacts: selectedHypothesis.implementationArtifacts } : {}) },
              verificationCommands: selectedHypothesis.verificationCommands,
            }, adapter.config);
            decisionStore.saveExperiment({ id: proposalId, payload: { ...proposal, status: "proposed", runtimeContext: { provider: options.provider, model: selectedModel, phase: phaseGoal?.phase ?? "unknown" }, executionPlan: createExecutionPlan(proposal) } });
          }
        }
        decisionStore.appendEvent("experiment.autonomous.approval_required", { experimentId: proposalId, decision: decision.decision, selectedHypothesis: decision.selectedHypothesis, autonomy, nextAction: proposalId ? `Run evidra experiment run ${proposalId} after approval.` : "Create an explicit experiment proposal before execution." });
        console.log(`Autonomous experiment held by ${autonomy.toUpperCase()} permissions${proposalId ? `; proposal ${proposalId} is ready for explicit approval. Continuing research on other directions.` : ". Continuing evidence gathering."}`);
      }
      const selectedDecisionIndex = decision.hypotheses.findIndex((hypothesis) => hypothesis.title === decision.selectedHypothesis);
      const selectedDecisionCandidate = selectedDecisionIndex >= 0 && !incompleteVerificationReasons[selectedDecisionIndex] ? portfolioPlan.selected.find((candidate) => candidate.id === materialized.hypothesisIds[selectedDecisionIndex]) ?? {
        id: materialized.hypothesisIds[selectedDecisionIndex],
        title: decision.hypotheses[selectedDecisionIndex].title,
        operator: decision.searchOperator,
        outcomeType: decision.hypotheses[selectedDecisionIndex].outcomeType,
        expectedOutcome: decision.hypotheses[selectedDecisionIndex].expectedOutcome,
        expectedValue: decision.hypotheses[selectedDecisionIndex].outcomeType === "metric" ? decision.hypotheses[selectedDecisionIndex].expectedMetricDelta.median : 0,
        informationValue: decision.hypotheses[selectedDecisionIndex].outcomeType !== "metric" ? 1 : 0,
        costMinutes: Math.max(1, decision.hypotheses[selectedDecisionIndex].computeCostGpuHours * 60),
        family: decision.hypotheses[selectedDecisionIndex].formulationFamily,
        quality: hypothesisQuality[selectedDecisionIndex]?.score,
      } : undefined;
      const executionCandidates = !criticBlocks && !policyBlocksExecution && decision.decision === "run" && decision.selectedHypothesis && autonomyPolicy(autonomy).canRunIsolatedExperiments
        ? (portfolioPlan.selected.length ? portfolioPlan.selected : selectedDecisionCandidate ? [selectedDecisionCandidate] : [])
        : [];
      if (executionCandidates.length) campaign = recordCampaignCheckpoint(campaign, mode, cycle, "experiment-execution");
      // Successive halving is only executable when the competition declares a
      // reduced-validation command. Otherwise a feasible portfolio must go
      // directly to the full evaluator; pretending a reduced stage exists
      // turns valid candidates into avoidable "reduced-only" failures.
      // A reduced screen is useful even for one candidate: single-candidate
      // campaigns are the normal path, and must not bypass the cheap gate.
      const halvingEnabled = executionCandidates.length >= 1
        && Boolean(adapter.config.execution?.reducedValidationCommand)
        && portfolioPlan.halving.feasible
        && portfolioPlan.halving.stages.length > 1;
      const screenedCandidates: Array<{ experimentId: string; metric?: number; metrics: Record<string, number>; valid: boolean }> = [];
      const executedPortfolioExperiments: Array<{ candidateId: string; experimentId: string }> = [];
      const finalizeAutonomousRun = async (experimentId: string, run: { exitCode: number; stdout: string; stderr: string }): Promise<void> => {
        const completionStore = new ResearchStore(statePath);
        completionStore.appendEvent(run.exitCode === 0 ? "experiment.autonomous.completed" : "experiment.autonomous.failed", { experimentId, exitCode: run.exitCode, stdout: run.stdout.slice(-4000), stderr: run.stderr.slice(-4000) });
        const comparisonEvent = completionStore.eventsByType("experiment.comparison.completed").reverse().find((event) => (event.payload as { experimentId?: unknown }).experimentId === experimentId);
        const comparison = comparisonEvent?.payload as { comparison?: { direction?: string; candidate?: number } } | undefined;
        const parent = completionStore.experiments().find((entry) => entry.id === experimentId);
        if (parent && run.exitCode !== 0 && parent.payload && typeof parent.payload === "object" && !Array.isArray(parent.payload)) {
          const failedPayload = failedAutonomousExperimentPayload(parent.payload as Record<string, unknown>, run);
          if (failedPayload) completionStore.saveExperiment({ id: experimentId, payload: failedPayload });
        }
        const parentManifest = parent ? ExperimentManifestSchema.safeParse(parent.payload) : undefined;
        let ablationEvidence = { complete: true, missing: [] as string[], failed: [] as string[] };
        if (run.exitCode === 0 && comparison?.comparison?.direction === "improved" && parentManifest?.success && parentManifest.data.acceptance.requireReplication) {
          const hypothesisPayload = parentManifest.data.hypothesisId
            ? completionStore.hypotheses().find((entry) => entry.id === parentManifest.data.hypothesisId)?.payload as { ablationFactors?: unknown } | undefined
            : undefined;
          const ablationFactors = Array.isArray(hypothesisPayload?.ablationFactors) ? hypothesisPayload.ablationFactors : [];
          const ablationPlan = ablationFactors.length
            ? createAblationPlan({ hypothesisId: parentManifest.data.hypothesisId, factors: ablationFactors as Parameters<typeof createAblationPlan>[0]["factors"] })
            : undefined;
          if (ablationPlan) {
            const ablationIds: string[] = [];
            const ablationResults: Array<{ id: string; exitCode: number; metric?: number }> = [];
            for (const variant of ablationPlan.variants.filter((candidate) => !candidate.control)) {
              const ablationId = `abl_${experimentId}_${variant.factorId}`.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 96);
              const existing = completionStore.experiments().find((entry) => entry.id === ablationId);
              if (existing) {
                const existingRunId = (existing.payload as { runId?: unknown }).runId;
                const existingRun = typeof existingRunId === "string" ? completionStore.runs().find((entry) => entry.id === existingRunId) : undefined;
                const existingMetric = existingRun ? (existingRun.payload as { metrics?: Record<string, unknown> }).metrics?.[adapter.config.metric.name] : undefined;
                ablationResults.push({ id: variant.id, exitCode: (existing.payload as { status?: unknown }).status === "completed" ? 0 : 1, ...(typeof existingMetric === "number" && Number.isFinite(existingMetric) ? { metric: existingMetric } : {}) });
                continue;
              }
              const ablationManifest = createExperimentManifest({
                id: ablationId,
                parent: experimentId,
                parentHypothesisIds: parentManifest.data.parentHypothesisIds,
                hypothesisId: parentManifest.data.hypothesisId,
                outcomeType: parentManifest.data.outcomeType,
                gitCommit: parentManifest.data.gitCommit,
                datasetVersion: parentManifest.data.datasetVersion,
                splitVersion: parentManifest.data.splitVersion,
                executor: parentManifest.data.resources.executor,
                image: parentManifest.data.resources.image,
                gpu: parentManifest.data.resources.gpu,
                environment: parentManifest.data.resources.environment,
                timeoutMinutes: parentManifest.data.resources.timeoutMinutes,
                folds: parentManifest.data.evaluation.folds,
                seeds: parentManifest.data.evaluation.seeds,
                requiredArtifacts: parentManifest.data.evaluation.requiredArtifacts,
                verificationCommand: parentManifest.data.evaluation.verificationCommand,
                verificationCommands: parentManifest.data.evaluation.verificationCommands,
                minimumPrimaryDelta: parentManifest.data.acceptance.minimumPrimaryDelta,
                maximumRegressionShift: parentManifest.data.acceptance.maximumRegressionShift,
                requireReplication: false,
                searchOperator: "ablation",
                configPatch: { ...parentManifest.data.change.configPatch, ...variant.configPatch },
              }, adapter.config);
              const parentRuntimeContextValue = (parentManifest.data as unknown as { runtimeContext?: unknown }).runtimeContext;
              const parentRuntimeContext = parentRuntimeContextValue && typeof parentRuntimeContextValue === "object" ? parentRuntimeContextValue : { provider: options.provider, model: selectedModel, phase: phaseGoal?.phase ?? "unknown" };
              completionStore.saveExperiment({ id: ablationId, payload: { ...ablationManifest, status: "proposed", ablationOf: experimentId, ablationFactorId: variant.factorId, ablationLabel: variant.label, runtimeContext: parentRuntimeContext, executionPlan: createExecutionPlan(ablationManifest) } });
              completionStore.appendEvent("research.ablation.variant.scheduled", { parentId: experimentId, experimentId: ablationId, factorId: variant.factorId, label: variant.label, plan: ablationPlan });
              ablationIds.push(ablationId);
            }
            completionStore.appendEvent("research.ablation.plan", ablationPlan);
            console.log(`Ablation plan scheduled: ${ablationIds.join(", ")}`);
            completionStore.close();
            for (const ablationId of ablationIds) {
              const ablationRun = await runCampaignExperiment(root, ablationId, "all", campaignRemainingMs(campaign));
              const variantId = ablationPlan.variants.find((variant) => ablationId.includes(`_${variant.factorId}`))?.id;
              if (variantId) {
                const parsedAblation = parseMetricOutput(ablationRun.stdout, adapter.config.metric.name);
                const metric = parsedAblation.metrics[adapter.config.metric.name];
                ablationResults.push({ id: variantId, exitCode: ablationRun.exitCode, ...(typeof metric === "number" && Number.isFinite(metric) ? { metric } : {}) });
              }
              const ablationStore = new ResearchStore(statePath);
              ablationStore.appendEvent(ablationRun.exitCode === 0 ? "research.ablation.variant.completed" : "research.ablation.variant.failed", { parentId: experimentId, experimentId: ablationId, exitCode: ablationRun.exitCode, stdout: ablationRun.stdout.slice(-4000), stderr: ablationRun.stderr.slice(-4000) });
              ablationStore.close();
            }
            const controlMetric = typeof comparison?.comparison?.candidate === "number" && Number.isFinite(comparison.comparison.candidate) ? comparison.comparison.candidate : undefined;
            ablationEvidence = evaluateAblationEvidence(ablationPlan, ablationResults, { controlMetric, direction: adapter.config.metric.direction });
            const evidenceStore = new ResearchStore(statePath);
            evidenceStore.appendEvent("research.ablation.evidence", { parentId: experimentId, ...ablationEvidence });
            evidenceStore.close();
          } else {
            completionStore.close();
          }
          const parentSeedPolicy = resolveRatchetPolicy(adapter.config.ratchet);
          const replicationPlan = planReplication(adapter.config, { environment: parentManifest.data.resources.environment, bootstrapSeed: parentSeedPolicy.bootstrapSeed });
          const replication = createReplicationManifest(parentManifest.data, adapter.config, replicationPlan);
          const replicationSetupStore = new ResearchStore(statePath);
          replicationSetupStore.saveExperiment({ id: replication.id, payload: { ...replication, status: "proposed", replicationOf: experimentId, automatic: true, replicationPlan, executionPlan: createExecutionPlan(replication) } });
          replicationSetupStore.saveEdge({ id: `edge_${replication.id}_${experimentId}`, fromId: replication.id, toId: experimentId, relation: "replicates", confidence: 1, evidenceIds: [] });
          replicationSetupStore.appendEvent("replication.manifest.created", { parentId: experimentId, replicationId: replication.id, automatic: true, plan: replicationPlan });
          if (!replicationPlan.independent) console.log(`Replication ${replication.id}: ${replicationPlan.note}. It is recorded as a rerun, not a confirmation.`);
          console.log(`Independent replication scheduled: ${replication.id}\n${manifestSummary(replication)}`);
          replicationSetupStore.close();
          const replicationRun = await runCampaignExperiment(root, replication.id, "all", campaignRemainingMs(campaign));
          const replicationStore = new ResearchStore(statePath);
          replicationStore.appendEvent(replicationRun.exitCode === 0 ? "experiment.autonomous.replication.completed" : "experiment.autonomous.replication.failed", { parentId: experimentId, replicationId: replication.id, exitCode: replicationRun.exitCode, stdout: replicationRun.stdout.slice(-4000), stderr: replicationRun.stderr.slice(-4000) });
          const replicationComparisonEvent = replicationStore.eventsByType("experiment.comparison.completed").reverse().find((event) => (event.payload as { experimentId?: unknown }).experimentId === replication.id);
          const replicationComparison = replicationComparisonEvent?.payload as { comparison?: { direction?: unknown } } | undefined;
          const replicationHypothesisPayload = parentManifest.data.hypothesisId
            ? replicationStore.hypotheses().find((entry) => entry.id === parentManifest.data.hypothesisId)?.payload as { title?: unknown; formulationFamily?: unknown; mechanism?: unknown; proposedChange?: unknown } | undefined
            : undefined;
          if (replicationRun.exitCode === 0 && replicationComparison?.comparison?.direction === "improved" && replicationPlan.independent && replicationHypothesisPayload && ablationEvidence.complete) {
            const priorAssessmentEvent = replicationStore.eventsByType("experiment.validation.assessed").reverse().find((event) => (event.payload as { experimentId?: unknown }).experimentId === experimentId);
            const priorAssessment = priorAssessmentEvent?.payload as { experimentId?: string; acceptance?: import("./core/validation-engine.js").ValidationAcceptance } | undefined;
            if (priorAssessment?.acceptance) {
              const acceptance = applyIndependentReplicationEvidence(priorAssessment.acceptance, true);
              replicationStore.appendEvent("experiment.validation.reassessed", { experimentId, parentReplicationId: replication.id, acceptance, reason: "verified child replication improved under a distinct manifest" });
            }
            replicationStore.appendEvent("research.method.transferable", createTransferableMethod({
              id: `method_${experimentId}`,
              sourceContext: `${mode}:${adapter.id}`,
              sourceCompetition: adapter.id,
              sourceTaskType: adapter.config.taskType,
              title: typeof replicationHypothesisPayload.title === "string" ? replicationHypothesisPayload.title : parentManifest.data.hypothesisId,
              formulationFamily: typeof replicationHypothesisPayload.formulationFamily === "string" ? replicationHypothesisPayload.formulationFamily : "other",
              mechanism: typeof replicationHypothesisPayload.mechanism === "string" ? replicationHypothesisPayload.mechanism : "",
              proposedChange: typeof replicationHypothesisPayload.proposedChange === "string" ? replicationHypothesisPayload.proposedChange : "",
              evidenceIds: [experimentId, replication.id],
              transferAssumptions: [
                `the target preserves the source task mechanism: ${adapter.config.taskType}`,
                `the target evaluator remains comparable enough to test the proposed change: ${adapter.config.metric.name}`,
              ],
              failureSignals: [
                "the matched target evaluation fails to reproduce the direction of improvement",
                "the target data, evaluator, or resource constraints invalidate the source assumption",
              ],
              transferTest: "Run the proposed change on the target workspace with its locked evaluator, then require independent replication before promotion.",
              tags: [adapter.config.taskType, typeof replicationHypothesisPayload.formulationFamily === "string" ? replicationHypothesisPayload.formulationFamily : "other"],
            }));
          }
          replicationStore.close();
        } else {
          completionStore.close();
        }
        decisionStore = new ResearchStore(statePath);
      };
      const executeQueuedHarnessRetest = async (experimentId: string): Promise<void> => {
        const retestState = new ResearchStore(statePath);
        const task = retestState.queueTasks("queued").find((entry) => entry.kind === "harness.retest");
        if (!task) { retestState.close(); return; }
        const experiment = retestState.experiments().find((entry) => entry.id === experimentId);
        const experimentPayload = experiment?.payload && typeof experiment.payload === "object" ? experiment.payload as { worktreePath?: unknown } : {};
        const worktree = typeof experimentPayload.worktreePath === "string" && experimentPayload.worktreePath.length > 0 ? experimentPayload.worktreePath : root;
        retestState.close();
        const script = process.argv[1];
        if (!script) return;
        console.log(`Harness · automatically replaying queued retest ${task.id} in ${worktree}`);
        try {
          const result = await runProcess([process.execPath, script, "benchmark", "retest", task.id, "--workspace", worktree], root, campaignRemainingMs(campaign), (stream, chunk) => {
            (stream === "stderr" ? process.stderr : process.stdout).write(chunk);
          });
          if (result.exitCode !== 0) console.log(`Harness · retest ${task.id} failed; failure is recorded and the campaign will replan from it.`);
        } catch (error) {
          console.log(`Harness · retest ${task.id} could not start: ${error instanceof Error ? error.message : String(error)}`);
        }
      };
      // Trained experiments whose job finished since the last cycle: now run the normal reduced screen and full evaluation
      // (the trained output reaches the evaluator through execution.trainOutputEnv). Jobs still training are left alone.
      const collectTrainedExperiments = async (): Promise<void> => {
        advanceTraining(root);
        const trainingStore = new ResearchStore(statePath);
        const waiting = trainingStore.experiments().filter((entry) => (entry.payload as { status?: unknown }).status === "training").map((entry) => ({ id: entry.id, owner: String((entry.payload as { parent?: unknown }).parent ?? entry.id) }));
        trainingStore.close();
        for (const { id: experimentId, owner } of waiting) {
          const job = readTraining(root, owner);
          if (!job || (job.status !== "completed" && job.status !== "failed")) continue;
          const collectStore = new ResearchStore(statePath);
          collectStore.appendEvent("experiment.training.collected", { experimentId, cycle, trainingStatus: job.status });
          collectStore.close();
          console.log(`Training ${job.status} for ${experimentId}; ${job.status === "completed" ? "running its screen and full evaluation" : "recording the training failure"}.`);
          const collected = await withInfraRetry(experimentId, () => runCampaignExperiment(root, experimentId, "all", campaignRemainingMs(campaign)));
          if (collected.exitCode === TRAINING_DEFERRED_EXIT) continue;
          await finalizeAutonomousRun(experimentId, collected);
          if (collected.exitCode === 0) await executeQueuedHarnessRetest(experimentId);
        }
      };
      await collectTrainedExperiments();
      const executePortfolioCandidate = async (portfolioCandidate: (typeof executionCandidates)[number]): Promise<void> => {
        if (campaign.windDown) {
          const deferStore = new ResearchStore(statePath);
          deferStore.appendEvent("research.winddown.hypothesis_deferred", { cycle, hypothesisId: portfolioCandidate.id, note: "wind-down: no new hypotheses are executed; kept in the handoff queue" });
          deferStore.close();
          return;
        }
        // Every worker owns its SQLite handle. Parallel candidates must never
        // close or mutate the controller's shared cycle handle.
        const decisionStore = new ResearchStore(statePath);
        const selectedIndex = materialized.hypothesisIds.indexOf(portfolioCandidate.id);
        const selectedHypothesisId = selectedIndex >= 0 ? materialized.hypothesisIds[selectedIndex] : undefined;
        const selectedHypothesis = selectedIndex >= 0 ? decision.hypotheses[selectedIndex] : undefined;
        const candidateHalvingEnabled = halvingEnabled
          && Boolean(selectedHypothesis && reducedValidationApplicable(selectedHypothesis.implementationMode, Boolean(adapter.config.execution?.reducedValidationCommand)));
        const hypothesisAlreadyScheduled = selectedHypothesis
          ? decisionStore.experiments().some((entry) => {
            const payload = entry.payload as { hypothesisId?: string; status?: string; executor?: string; searchOperator?: string; runtimeContext?: { provider?: string; model?: string; executor?: string } };
            const hypothesis = payload.hypothesisId ? decisionStore.hypotheses().find((candidate) => candidate.id === payload.hypothesisId) : undefined;
            // Failed attempts are evidence for recovery, not a permanent
            // deduplication lock. Permit a fresh immutable manifest after a
            // failed/invalid run, while avoiding duplicate active or completed
            // work for the same hypothesis title.
            const terminalRetryable = payload.status === "failed" || payload.status === "rejected" || payload.status === "cancelled";
            if (!hypothesis || (hypothesis.payload as { title?: unknown }).title !== selectedHypothesis.title) return false;
            if (!terminalRetryable) return true;
            const priorRoute: ExperimentRetryRoute = {
              executor: payload.executor ?? payload.runtimeContext?.executor,
              provider: payload.runtimeContext?.provider,
              model: payload.runtimeContext?.model,
              searchOperator: payload.searchOperator,
            };
            return !retryRouteIsNew({ executor: options.executor, provider: options.provider, model: selectedModel, searchOperator: decision.searchOperator }, [priorRoute]);
          })
          : false;
        if (selectedHypothesisId && selectedHypothesis && hypothesisAlreadyScheduled) {
          decisionStore.appendEvent("experiment.autonomous.schedule_suppressed", {
            hypothesisId: selectedHypothesisId,
            title: selectedHypothesis.title,
            reason: "active_or_completed_duplicate_or_unchanged_failed_route",
            route: { executor: options.executor, provider: options.provider, model: selectedModel, searchOperator: decision.searchOperator },
          });
        }
        if (selectedHypothesisId && selectedHypothesis && !hypothesisAlreadyScheduled) {
          const commit = await runProcess(["git", "rev-parse", "HEAD"], root);
          if (commit.exitCode === 0) {
            const experimentId = `exp_${Date.now()}_${selectedHypothesisId.slice(-32)}`;
            const runtimeHistory: CostObservation[] = decisionStore.runAttempts().flatMap((attempt) => {
              if (typeof attempt.durationSeconds !== "number" || !Number.isFinite(attempt.durationSeconds) || attempt.durationSeconds <= 0) return [];
              const prior = decisionStore.experiments().find((entry) => entry.id === attempt.experimentId);
              const priorPayload = prior?.payload && typeof prior.payload === "object" ? prior.payload as { searchOperator?: unknown } : {};
              if (typeof priorPayload.searchOperator !== "string") return [];
              return [{
                operator: priorPayload.searchOperator,
                actualMinutes: attempt.durationSeconds / 60,
                status: attempt.status === "completed" ? "completed" : attempt.failureClass === "timeout" ? "timeout" : "failed",
                context: { executor: attempt.executor },
              }];
            });
            const runtimeEstimate = estimateCost(
              portfolioCandidate.operator,
              adapter.config.evaluatorTimeoutMinutes,
              runtimeHistory,
              { executor: options.executor },
            );
            const timeoutMinutes = Math.max(1, Math.ceil(Math.min(adapter.config.evaluatorTimeoutMinutes, runtimeEstimate.upperMinutes)));
            const implementationSource = implementationSourceForHypothesis(root, adapter, selectedHypothesis);
            const manifest = createExperimentManifest({
              id: experimentId,
              hypothesisId: selectedHypothesisId,
              parentHypothesisIds: selectedHypothesis.parentHypothesisIds,
              outcomeType: selectedHypothesis.outcomeType,
              implementationMode: selectedHypothesis.implementationMode,
              environment: selectedHypothesis.experimentEnvironment?.length ? Object.fromEntries(selectedHypothesis.experimentEnvironment.map(({ name, value }) => [name, value])) : undefined,
              gitCommit: commit.stdout.trim(),
              datasetVersion: adapter.config.datasetRevision,
              executor: options.executor as ExperimentExecutorKind,
              timeoutMinutes,
              searchOperator: decision.searchOperator,
              earlyStopping: automaticEarlyStoppingPolicy(decisionStore, adapter.config.datasetRevision, options.executor as ExperimentExecutorKind, adapter.config.metric.name, adapter.config.metric.direction),
              configPatch: { estimatorPath: candidateEstimatorPath(selectedHypothesis) ?? adapter.config.evaluator.estimatorPath, ...(implementationSource ? { implementationSource } : {}), ...(selectedHypothesis.implementationArtifacts.length ? { implementationArtifacts: selectedHypothesis.implementationArtifacts } : {}) },
              verificationCommands: selectedHypothesis.verificationCommands,
            }, adapter.config);
            decisionStore.saveExperiment({ id: experimentId, payload: { ...manifest, status: "proposed", runtimeContext: { provider: options.provider, model: selectedModel, phase: phaseGoal?.phase ?? "unknown" }, runtimeEstimate, executionPlan: createExecutionPlan(manifest) } });
            executedPortfolioExperiments.push({ candidateId: portfolioCandidate.id, experimentId });
            decisionStore.appendEvent("experiment.autonomous.scheduled", { experimentId, hypothesisId: selectedHypothesisId, decision: decision.decision, executor: options.executor, timeoutMinutes, runtimeEstimate });
            console.log(`Autonomous experiment scheduled: ${experimentId}\n${manifestSummary(manifest)}`);
            decisionStore.close();
            let run: { exitCode: number; stdout: string; stderr: string };
            try {
              await implementCampaignHypothesis(root, experimentId, selectedHypothesis, manifest, { provider: options.provider as "codex" | "claude" | "local", model: selectedModel, thinking: options.thinking, fallbackLocalModel: options.limitPolicy === "fallback" || options.limitPolicy === "auto" ? options.fallbackModel : undefined, limitPolicy: options.limitPolicy as "auto" | "wait" | "fallback" | "stop", protectedCommands: [adapter.config.evaluator.command], workspaceRelativePath: relative(root, adapter.workspacePath(root)), autonomy: autonomy as AutonomyLevel });
              if (candidateHalvingEnabled) {
                run = await withInfraRetry(experimentId, () => runCampaignExperiment(root, experimentId, "reduced", campaignRemainingMs(campaign)));
                if (run.exitCode === TRAINING_DEFERRED_EXIT) { noteTrainingDeferred(experimentId, cycle); return; }
                const screenStore = new ResearchStore(statePath);
                const screenEvent = screenStore.eventsByType("experiment.screening.completed").reverse().find((event) => (event.payload as { experimentId?: unknown }).experimentId === experimentId);
                const screenPayload = screenEvent?.payload as { metric?: unknown; metrics?: unknown } | undefined;
                const metric = typeof screenPayload?.metric === "number" && Number.isFinite(screenPayload.metric) ? screenPayload.metric : undefined;
                const metrics = screenPayload?.metrics && typeof screenPayload.metrics === "object" && !Array.isArray(screenPayload.metrics)
                  ? Object.fromEntries(Object.entries(screenPayload.metrics as Record<string, unknown>).filter(([, value]) => typeof value === "number" && Number.isFinite(value)) as Array<[string, number]>)
                  : metric === undefined ? {} : { [adapter.config.metric.name]: metric };
                screenedCandidates.push({ experimentId, metric, metrics, valid: run.exitCode === 0 && metric !== undefined });
                screenStore.appendEvent(run.exitCode === 0 ? "experiment.autonomous.screened" : "experiment.autonomous.screening_failed", { experimentId, metric: metric ?? null, metrics, exitCode: run.exitCode });
                screenStore.close();
                return;
              }
              run = await withInfraRetry(experimentId, () => runCampaignExperiment(root, experimentId, "all", campaignRemainingMs(campaign)));
              if (run.exitCode === TRAINING_DEFERRED_EXIT) { noteTrainingDeferred(experimentId, cycle); return; }
            } catch (error) {
              const message = error instanceof Error ? error.message : String(error);
              const failedImplementationStore = new ResearchStore(statePath);
              const failedEntry = failedImplementationStore.experiments().find((entry) => entry.id === experimentId);
              if (failedEntry) failedImplementationStore.saveExperiment({ id: experimentId, payload: { ...(failedEntry.payload as Record<string, unknown>), status: "failed" } });
              failedImplementationStore.appendEvent("experiment.autonomous.implementation.failed", { experimentId, error: message });
              failedImplementationStore.close();
              run = { exitCode: 1, stdout: "", stderr: message };
            }
            await finalizeAutonomousRun(experimentId, run);
            if (run.exitCode === 0) await executeQueuedHarnessRetest(experimentId);
          }
        }
      };
      const executePortfolioCandidateSafely = async (portfolioCandidate: (typeof executionCandidates)[number]): Promise<void> => {
        try {
          await executePortfolioCandidate(portfolioCandidate);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          const failureStore = new ResearchStore(statePath);
          failureStore.appendEvent("experiment.autonomous.portfolio_worker_failed", { candidateId: portfolioCandidate.id, error: message, recoverable: true, action: "continue remaining portfolio candidates and replan next cycle" });
          failureStore.close();
          console.log(`Autonomous portfolio candidate ${portfolioCandidate.id} failed; continuing remaining candidates.`);
        }
      };
      if (halvingEnabled) {
        for (const portfolioCandidate of executionCandidates) await executePortfolioCandidateSafely(portfolioCandidate);
      } else {
        let nextCandidate = 0;
        const workerCount = Math.max(1, Math.min(portfolioPlan.parallelism, executionCandidates.length));
        await Promise.all(Array.from({ length: workerCount }, async () => {
          while (nextCandidate < executionCandidates.length) {
            const candidate = executionCandidates[nextCandidate];
            nextCandidate += 1;
            if (candidate) await executePortfolioCandidateSafely(candidate);
          }
        }));
      }
      if (halvingEnabled) {
        const screeningStage = portfolioPlan.halving.stages[0];
        const objectiveDefinitions = [{ name: adapter.config.metric.name, direction: adapter.config.metric.direction }, ...(adapter.config.secondaryMetrics ?? [])];
        const objectiveNames = objectiveDefinitions.length > 1 ? objectiveDefinitions.map((objective) => objective.name) : [];
        let promoted = promoteHalvingStage(screeningStage, screenedCandidates.map((candidate) => ({
          id: candidate.experimentId,
          metric: candidate.metric,
          valid: candidate.valid,
          ...(objectiveNames.length ? { objectiveValues: Object.fromEntries(objectiveDefinitions.flatMap((objective) => {
            const value = candidate.metrics[objective.name];
            return typeof value === "number" && Number.isFinite(value) ? [[objective.name, objective.direction === "maximize" ? value : -value]] : [];
          })) } : {}),
        })), adapter.config.metric.direction, objectiveNames);
        const promotionStore = new ResearchStore(statePath);
        if (scoutSelected) {
          // A screen earns full evaluation only by beating the reference screen, not just by ranking first.
          const referenceScreen = scoutReferenceScreen(promotionStore, cycleScoutPolicy);
          const scoutPromotion = promoteScoutScreens(screenedCandidates, cycleScoutPolicy, adapter.config.metric.direction, referenceScreen);
          promoted = scoutPromotion.promoted;
          for (const screenDecision of scoutPromotion.decisions) {
            const described = scoutCandidateDescription(screenDecision.experimentId);
            const screened = screenedCandidates.find((entry) => entry.experimentId === screenDecision.experimentId);
            const screenFailure = screened?.valid === true ? undefined : experimentFailureEvidence(promotionStore, screenDecision.experimentId);
            const screenReason = screenFailure ? failureReason(screenFailure) : screenDecision.reason;
            promotionStore.appendEvent("research.scout.recorded", { cycle, experimentId: screenDecision.experimentId, stage: "screen", improvement: screenDecision.improvement, valid: screened?.valid === true, promoted: screenDecision.promoted, reason: screenReason, ...(screenFailure?.kind === "infra" ? { infra: true } : {}), ...(screenFailure?.kind === "resource" ? { resource: true } : {}), ...(screenFailure?.kind === "compliance_rejected" ? { complianceRejected: true } : {}), ...(screenFailure ? { unevaluated: true } : {}), referenceScreen: referenceScreen ?? null, metric: screened?.metric ?? null, ...described });
            try {
              appendImprovement(stateDirectory, { campaignStartedAt: campaign.startedAt, experimentId: screenDecision.experimentId, stage: "screen", title: described.title, family: described.family, techniqueClass: described.techniqueClass, metricName: adapter.config.metric.name, direction: adapter.config.metric.direction, referenceId: referenceScreen === undefined ? undefined : "reference-screen", referenceMetric: referenceScreen ?? null, candidateMetric: screened?.metric ?? null, improvement: screenDecision.improvement, accepted: screenDecision.promoted, verdict: screenDecision.promoted ? "promoted" : screened?.valid ? "screened_out" : screenFailure?.kind === "infra" ? "infra_failed" : screenFailure?.kind === "resource" ? "resource_exceeded" : screenFailure?.kind === "compliance_rejected" ? "compliance_rejected" : "screen_failed", mode: "reduced_screen", reason: screenReason });
            } catch (error) {
              promotionStore.appendEvent("experiment.improvement_ledger.failed", { experimentId: screenDecision.experimentId, error: error instanceof Error ? error.message : String(error) });
            }
          }
        }
        promotionStore.appendEvent("research.portfolio.screening_promoted", { cycle, stage: screeningStage.index, candidates: screenedCandidates, promoted, retainCount: screeningStage.retainCount, direction: adapter.config.metric.direction, ...(scoutSelected ? { policy: "scout" } : {}) });
        promotionStore.close();
        for (const candidate of screenedCandidates.filter((entry) => promoted.includes(entry.experimentId))) {
          const fullRun = await withInfraRetry(candidate.experimentId, () => runCampaignExperiment(root, candidate.experimentId, "full-after-screen", campaignRemainingMs(campaign)));
          await finalizeAutonomousRun(candidate.experimentId, fullRun);
          if (fullRun.exitCode === 0) await executeQueuedHarnessRetest(candidate.experimentId);
        }
      }
      if (scoutSelected && executedPortfolioExperiments.length) {
        const outcomeStore = new ResearchStore(statePath);
        const champions = new Set(championExperimentIds(outcomeStore, campaign.startedAt));
        for (const { experimentId } of executedPortfolioExperiments) {
          const status = (outcomeStore.experiments().find((entry) => entry.id === experimentId)?.payload as { status?: unknown } | undefined)?.status;
          if (status !== "completed" && status !== "failed") continue;
          const check = outcomeStore.eventsByType("experiment.ratchet.checked").reverse().find((event) => (event.payload as { experimentId?: unknown }).experimentId === experimentId)?.payload as { comparison?: { delta?: unknown } } | undefined;
          const delta = typeof check?.comparison?.delta === "number" && Number.isFinite(check.comparison.delta) ? (adapter.config.metric.direction === "minimize" ? -check.comparison.delta : check.comparison.delta) : null;
          outcomeStore.appendEvent("research.scout.recorded", { cycle, experimentId, stage: "full", improvement: delta, valid: status === "completed", accepted: champions.has(experimentId), ...scoutCandidateDescription(experimentId) });
        }
        outcomeStore.close();
      }
      if (portfolioPlan.evolution.enabled && executedPortfolioExperiments.length) {
        const evolutionEvents = decisionStore.eventsByType("experiment.comparison.completed");
        const evaluations = executedPortfolioExperiments.map(({ candidateId, experimentId }) => {
          const comparisonEvent = evolutionEvents.slice().reverse().find((event) => event.type === "experiment.comparison.completed" && (event.payload as { experimentId?: unknown }).experimentId === experimentId);
          const comparison = comparisonEvent?.payload as { comparison?: { candidate?: unknown; evidence?: unknown } } | undefined;
          const metric = comparison?.comparison?.candidate;
          return { candidateId, metric: typeof metric === "number" ? metric : Number.NaN, valid: typeof metric === "number" && Number.isFinite(metric), reproducible: comparison?.comparison?.evidence === "replicated" };
        });
        const generation = advanceEvolutionaryGeneration(portfolioPlan.evolution, evaluations, adapter.config.metric.direction);
        decisionStore.appendEvent("research.evolution.generation.completed", { cycle, plan: portfolioPlan.evolution, evaluations, generation });
      }
      const trajectoryStamp = `research-${Date.now()}`;
      const researchTrajectoryEvents: TrajectoryEvent[] = [
        { id: `${trajectoryStamp}-observation`, kind: "process", payload: { status: "completed", observationKeys: Object.keys(observation) } },
        ...toolTrace.events,
        ...(crossPollination ? [{ id: `${trajectoryStamp}-cross-pollination`, kind: "process" as const, payload: { status: "completed", laneCount: crossPollination.laneCount, completedCount: crossPollination.completedCount, agreementPairs: crossPollination.agreementPairs, independentEvidenceCount: crossPollination.independentEvidenceCount, needsAdversarialReview: crossPollination.needsAdversarialReview } }] : []),
        ...laneReports.filter((lane) => lane.status === "failed").map((lane, index) => ({ id: `${trajectoryStamp}-lane-${index}`, kind: "process" as const, payload: { status: "failed", error: lane.error ?? `${lane.role} failed` } })),
        { id: `${trajectoryStamp}-evaluator`, kind: "evaluator", payload: {
          evidenceConsistent: !criticReview || criticReview.verdict === "proceed",
          criticVerdict: criticReview?.verdict ?? "not_required",
          // A failed inspection route must not be silently converted into an
          // execution decision. Record this explicitly for harness scoring.
          executionAlignment: toolTrace.events.some((event) => event.kind === "tool_result")
            ? toolTrace.events.some((event) => event.kind === "tool_result" && event.payload.ok === true)
            : undefined,
        } },
        { id: `${trajectoryStamp}-terminal`, kind: "terminal", payload: { status: "completed", goalStatus: decision.goalStatus, goalAttained: decision.goalStatus === "met" || decision.decision === "stop" } },
      ];
      const researchQuality = evaluateTrajectory(researchTrajectoryEvents);
      const routingOutcome = capabilityOutcome({ objective: allocatedObjective, mode, route, provider: options.provider, model: selectedModel, quality: researchQuality, parallelLanes: laneReports.length });
      const trajectoryId = `trajectory_research_${Date.now()}`;
      const trajectoryPayload = { objective, observation, laneReports, crossPollination, criticReview, semanticAudit, decision, tracePath: relative(root, tracePath), routing: { predictedTier: route.tier, tierScores: route.tierScores, provider: options.provider, model: selectedModel }, events: researchTrajectoryEvents };
      decisionStore.saveTrajectory({ id: trajectoryId, payload: trajectoryPayload, quality: researchQuality });
      const experience = buildExperienceRecord({ trajectoryId, payload: trajectoryPayload, quality: researchQuality, routing: { predictedTier: route.tier, tierScores: route.tierScores, provider: options.provider, model: selectedModel } });
      const priorExperiences = decisionStore.trajectoryHistory().filter((entry) => entry.id !== trajectoryId).map((entry) => buildExperienceRecord({ trajectoryId: entry.id, payload: entry.payload, quality: entry.quality as ReturnType<typeof evaluateTrajectory> }));
      decisionStore.appendEvent("research.experience.recorded", { experience, capabilityProfile: capabilityProfile([...priorExperiences, experience]), curriculum: selectCurriculum([...priorExperiences, experience]) });
      const executionPlaybook = executionPlaybookFromExperience(experience);
      if (executionPlaybook) decisionStore.appendEvent("research.execution.playbook", executionPlaybook);
      const researchGaps = Object.entries(researchQuality).filter(([key, value]) => key !== "overall" && (value as { verdict: string }).verdict !== "PASS").map(([key]) => key);
      decisionStore.appendEvent("research.capability_outcome", { ...routingOutcome, objective, predictedTier: route.tier, servedProvider: options.provider, servedModel: selectedModel, lanes: laneReports.map((lane) => ({ role: lane.role, provider: lane.provider, model: lane.model, status: lane.status })), quality: researchQuality.overall, gaps: researchGaps, laneCount: laneReports.length });
      if (researchQuality.overall !== "PASS") decisionStore.appendEvent("trajectory.capability_gaps", { trajectoryType: "research", quality: researchQuality, objective });
      const recentDecisions = recordsForCampaign(decisionStore.decisions(), campaign.startedAt).map((entry) => entry.payload as Awaited<ReturnType<typeof runResearchDirector>>).slice(0, 3);
      let stagnation = detectStagnation(recentDecisions);
      if (stagnation.stagnant && recentOutcomesAllInfra(campaignEvaluationOutcomes(decisionStore))) {
        // Repeated inspect/no-hypothesis decisions after nothing but evaluator infrastructure failures are not
        // a stalled search: the ideas were never evaluated. Re-check the pre-flight and let the director try
        // again with the failure evidence attached instead of pausing.
        const recheck = await runEvaluatorPreflight(adapter, { force: true });
        decisionStore.appendEvent("research.stagnation.suppressed_infra", { cycle, signature: stagnation.signature, cycles: stagnation.cycles, preflight: recheck.ok ? "passed" : "failed", detail: recheck.reason.slice(0, 1500) });
        console.log(`\nRepeated decisions follow infrastructure-only evaluator failures; not counted as stagnation. Pre-flight ${recheck.ok ? "passed" : "FAILED"}.${recheck.ok ? "" : `\n${recheck.reason}`}`);
        stagnation = { ...stagnation, stagnant: false };
      }
      const stopPolicy = assessStopPolicy({
        stopCondition: campaign.stopCondition,
        rewards: searchRewardEvents.map((event) => {
          const payload = event.payload as { reward?: unknown; durationSeconds?: unknown; valid?: unknown; reproducible?: unknown };
          return { reward: Number(payload.reward), durationSeconds: Number(payload.durationSeconds), valid: payload.valid !== false, reproducible: payload.reproducible === true };
        }).filter((observation) => Number.isFinite(observation.reward)),
        remainingBudgetMinutes: Math.max(0, campaign.budgetMinutes - campaignElapsedMinutes(campaign)),
        leakageUnresolved: phaseGoal?.phase === "data_audit" && !campaignEvents.some((event) => event.type === "data.audit.accepted"),
        openFalsifications: researchMemory.falsificationAgenda.filter((item) => item.status === "untested" || item.status === "inconclusive").length,
      });
      decisionStore.appendEvent("research.stop_policy.assessed", { cycle, ...stopPolicy });
      // A second stagnant window would pause. If the only unmet criteria are
      // non-integrity operator acknowledgements and the director has a
      // concrete falsifiable hypothesis, advance and keep the acknowledgement
      // visible instead of burning the campaign on a pause.
      const pauseForStagnation = stagnation.stagnant && campaignEvents.some((event) => event.type === "research.stagnation.recovery_started");
      const gateDeferral = pauseForStagnation && phaseGoal && phaseGate && !phaseDomainGateMet ? phaseGateDeferral(phaseGate, decision) : undefined;
      if (phaseGoal) {
        const now = new Date().toISOString();
        const goals = phaseGoalsForMode(decisionStore.phaseGoals().map((entry) => PhaseGoalSchema.parse(entry.payload)), mode, campaignGoalSetId);
        const index = goals.findIndex((goal) => goal.id === phaseGoal.id);
        if (index >= 0) {
          // Consume the persisted audit before advancing. This remains safe
          // across controller restart and protects against stale in-memory
          // decisions claiming a phase was met.
          const durableAudit = decisionStore.latestSubtaskAudit(phaseGoal.id);
          const deferred = gateDeferral?.advance === true;
          const met = phaseGoalCanAdvance(phaseDomainGateMet, durableAudit) || deferred;
          if (deferred && gateDeferral) {
            decisionStore.appendEvent("research.phase_gate.deferred", { phase: phaseGoal.phase, reason: gateDeferral.reason, deferredCriteria: gateDeferral.deferred, selectedHypothesis: decision.selectedHypothesis ?? null, cycle });
            decisionStore.appendEvent("research.attention.raised", {
              id: `phase-gate-deferred:${phaseGoal.phase}`,
              severity: "warning",
              kind: "phase-gate-deferred",
              summary: `${phaseGoal.phase} advanced with deferred operator acknowledgement: ${gateDeferral.deferred.map((item) => item.criterion).join(", ")}`,
              next: [...new Set(gateDeferral.deferred.flatMap((item) => item.commands))].join("  |  ") || "/status",
            });
          }
          if (decision.goalStatus === "met" && !met) decisionStore.appendEvent("research.phase_transition.rejected", { phase: phaseGoal.phase, reason: "missing successful domain gate or durable subtask audit", domainGateMet: phaseDomainGateMet, audit: durableAudit?.payload ?? null });
          const nextStatus = met ? "met" : decision.goalStatus === "blocked" ? "blocked" : "active";
          decisionStore.savePhaseGoal({ id: phaseGoal.id, phase: phaseGoal.phase, status: nextStatus, payload: { ...goals[index], status: nextStatus, attempts: phaseGoal.attempts + 1, updatedAt: now } });
          if (met) decisionStore.appendEvent("research.attention.cleared", { id: `stagnation:${phaseGoal.phase}`, reason: `${phaseGoal.phase} phase advanced` });
          if (met && goals[index + 1]) {
            const next = goals[index + 1];
            decisionStore.savePhaseGoal({ id: next.id, phase: next.phase, status: "active", payload: { ...next, status: "active", updatedAt: now } });
          }
        }
      }
      const elapsedMinutes = campaignElapsedMinutes(campaign);
      // Approval-gated experiments must not freeze the research program. The
      // pending proposal is durable and visible; subsequent cycles can gather
      // evidence or select an unrelated hypothesis until the budget/stop
      // condition is reached.
      const stagnationRecoveryStarted = campaignEvents.some((event) => event.type === "research.stagnation.recovery_started");
      // The first repeated-decision window gets a forced diversification cycle.
      // Only a second unchanged window may pause the campaign; otherwise a
      // locally stuck director can terminate before trying another formulation
      // family, evaluator route, or search operator.
      const stagnationPause = stagnation.stagnant && stagnationRecoveryStarted && gateDeferral?.advance !== true;
      const terminal = decision.decision === "stop" || decision.goalStatus === "blocked" || stagnationPause || stopPolicy.action !== "continue" || elapsedMinutes >= campaign.budgetMinutes;
      const unmetGate = phaseGate && !phaseDomainGateMet && gateDeferral?.advance !== true ? phaseGate : undefined;
      const stagnationMessage = formatStagnationPause(stagnation.cycles, phaseGoal?.phase, unmetGate);
      if (terminal) {
        if (decision.goalStatus === "blocked" || stagnationPause || stopPolicy.action === "pause") Object.assign(campaign, pauseCampaign(campaign));
        else if (elapsedMinutes >= campaign.budgetMinutes && decision.decision !== "stop" && stopPolicy.action !== "stop") Object.assign(campaign, pauseCampaignForBudget(campaign));
        else campaign.status = "completed";
        if (stagnation.stagnant) {
          decisionStore.appendEvent("research.stagnation.detected", { cycles: stagnation.cycles, signature: stagnation.signature, action: "pause_for_review", phase: phaseGoal?.phase ?? null, unmetCriteria: unmetGate?.unmet ?? [], message: stagnationMessage });
          if (stagnationPause) decisionStore.appendEvent("research.attention.raised", {
            id: `stagnation:${phaseGoal?.phase ?? "campaign"}`,
            severity: "critical",
            kind: "stagnation",
            summary: unmetGate ? `Campaign paused on the ${phaseGoal?.phase} phase gate; unmet: ${unmetGate.unmet.map((item) => item.criterion).join(", ")}` : `Campaign paused after ${stagnation.cycles} unchanged decisions; review the bottleneck`,
            next: unmetGate ? [...new Set(unmetGate.unmet.flatMap((item) => item.commands))].join("  |  ") || "/status" : "/status",
          });
        }
        if (stopPolicy.action !== "continue") decisionStore.appendEvent("research.stop_policy.triggered", { cycle, action: stopPolicy.action, reason: stopPolicy.reason, samples: stopPolicy.samples, meanRewardPerMinute: stopPolicy.meanRewardPerMinute });
        decisionStore.saveCampaign(campaign);
      } else if (stagnation.stagnant) {
        decisionStore.appendEvent("research.stagnation.recovery_started", {
          cycle,
          cycles: stagnation.cycles,
          signature: stagnation.signature,
          action: "force_diverse_search_cycle",
          policy: adaptiveHarness,
        });
      }
      campaign = recordCampaignCheckpoint(campaign, mode, cycle, terminal ? "campaign-terminal" : "cycle-complete");
      finishCycleTask("completed", { terminal, decision: decision.decision, goalStatus: decision.goalStatus });
      decisionStore.close();
      console.log(formatResearchDecision(decision));
      if (gateDeferral?.advance) console.log(`\nPhase gate deferred · ${gateDeferral.reason}. Pending operator action: ${[...new Set(gateDeferral.deferred.flatMap((item) => item.commands))].join("; ")}`);
      if (stagnation.stagnant && terminal) console.log(`\n${stagnationMessage}`);
      else if (stagnation.stagnant) console.log(`\nSearch stagnation detected · forcing a diverse research cycle (${stagnation.cycles} repeated decisions).`);
      if (stopPolicy.action !== "continue") console.log(`\nCampaign ${stopPolicy.action}: ${stopPolicy.reason}.`);
      if (criticReview) console.log(`\nCritic: ${criticReview.verdict} · confidence ${criticReview.confidence.toFixed(2)}\n${criticReview.summary}${criticReview.objections.length ? `\nObjections:\n${criticReview.objections.map((item) => `- ${item}`).join("\n")}` : ""}`);
      if (terminal) break;
    } while (true);
    if (mode === "challenge") await finalizeCampaign(adapter, { requireChampion: true });
    // Autonomous close-out: leave nothing dangling and package everything for whoever comes next.
    {
      const endStore = new ResearchStore(statePath);
      const endCampaign = endStore.campaign() as { status?: string; windDown?: { earlyFinish?: boolean } } | undefined;
      const endStep = endStore.schedulerState().currentStep;
      endStore.close();
      const atCeiling = endStep === "budget-exhausted" || endStep === "agent-token-budget";
      const finished = endCampaign?.status === "completed";
      if (atCeiling || finished) suspendInFlightTraining(root, atCeiling ? "budget ceiling" : "campaign finished");
      const reason = atCeiling ? "ceiling" : endCampaign?.windDown?.earlyFinish ? "early-finish" : endCampaign?.windDown ? "wind-down" : finished ? "completed" : "paused";
      const written = writeHandoff({ ...shutdownContext, reason });
      if (written.handoff) console.log(`Handoff written: ${handoffPath(stateDirectory)} · ${finalReportPath(stateDirectory)}`);
      if (finished) notifyEvent("campaign-finished", { reason, champion: written.handoff?.champion?.experimentId ?? null, submissionCandidate: written.handoff?.champion?.submissionCandidate ?? false });
      else if (atCeiling) notifyEvent("blocked-on-human", { reason, resume: "evidra resume --from-handoff --extend <duration>" });
    }
  });

function experimentEnvironmentFor(store: ResearchStore, experimentId: string): Record<string, string> {
  const entry = store.experiments().find((candidate) => candidate.id === experimentId);
  const parsed = entry ? ExperimentManifestSchema.safeParse(entry.payload) : undefined;
  return parsed?.success ? { ...(parsed.data.resources.environment ?? {}) } : {};
}

/** The manifest's proxy-transfer calibration from recorded real evaluations, if configured and observed. */
function loadProxyTransfer(config: ReturnType<typeof activeCompetition>["config"]): { calibration: ProxyTransferCalibration; score: (metrics: Record<string, unknown>) => number | undefined } | undefined {
  const transfer = config.proxyTransfer;
  if (!transfer) return undefined;
  const calibration = calibrateProxyTransfer(transfer.components, readTransferObservations(resolve(root, transfer.observationsPath)));
  if (!calibration.observations) return undefined;
  // Board screens score only some components; the rest are unchanged from the baseline.
  const store = new ResearchStore(statePath);
  const baselinePayload = store.eventsByType("baseline.completed").at(-1)?.payload as { stdout?: string } | undefined;
  store.close();
  const baselineMetrics = baselinePayload?.stdout ? parseMetricOutput(baselinePayload.stdout, config.metric.name).metrics : {};
  return { calibration, score: (metrics) => expectedExternalScore(transfer.components, calibration, metrics, baselineMetrics) };
}

/** Build final artifacts from the campaign's own best experiment, without a person in the loop. */
async function finalizeCampaign(adapter: ReturnType<typeof activeCompetition>, options: { requireChampion?: boolean } = {}): Promise<void> {
  const command = adapter.config.submission?.finalizeCommand;
  if (!command?.length) return;
  const store = new ResearchStore(statePath);
  try {
    const metricName = adapter.config.metric.name;
    const baselinePayload = store.eventsByType("baseline.completed").at(-1)?.payload as { metric?: unknown; stdout?: string } | undefined;
    const baselineMetric = typeof baselinePayload?.metric === "number" ? baselinePayload.metric : baselinePayload?.stdout ? parseMetricOutput(baselinePayload.stdout, metricName).metrics[metricName] : undefined;
    // Re-score the leading candidates with the current evaluator before choosing: recorded scores can
    // be stale (the evaluator or its validity gates may have changed during the campaign) or noisy.
    const direction = adapter.config.metric.direction;
    // With real-evaluation feedback, rank and choose by the transfer-adjusted expected real score
    // rather than the raw proxy, so components whose proxy gains do not transfer cannot win.
    const transfer = loadProxyTransfer(adapter.config);
    const scoreOf = (stdout: string): number | undefined => {
      const metrics = parseMetricOutput(stdout, metricName).metrics;
      return transfer ? transfer.score(metrics) : metrics[metricName];
    };
    const baselineScore = transfer ? (baselinePayload?.stdout ? scoreOf(baselinePayload.stdout) : undefined) : baselineMetric;
    if (transfer) store.appendEvent("campaign.finalize.transfer_calibration", { calibration: transfer.calibration, baselineExpected: baselineScore ?? null });
    const ranked = rankFinalCandidates(store, metricName, direction, baselineScore, adapter.config.submission?.finalizeRescoreTop ?? 3, transfer?.score);
    let candidate: FinalCandidate | undefined;
    for (const entry of ranked) {
      const cwd = join(entry.worktreePath, relative(root, adapter.workspacePath(root)));
      const environment = safeWorkerEnvironment({ ...(adapter.config.execution?.environment ?? {}), ...experimentEnvironmentFor(store, entry.experimentId), HOME: prepareWorkerHome(entry.worktreePath) });
      console.log(`\nRe-scoring final candidate ${entry.experimentId} (recorded ${metricName} ${entry.metric})...`);
      const rescore = await runProcess(adapter.config.evaluator.command, cwd, adapter.config.evaluatorTimeoutMinutes * 60_000, streamProcessOutput, undefined, environment).catch(() => undefined);
      const fresh = rescore && rescore.exitCode === 0 ? scoreOf(rescore.stdout) : undefined;
      store.appendEvent("campaign.finalize.rescored", { experimentId: entry.experimentId, recorded: entry.metric, fresh: Number.isFinite(fresh) ? fresh : null, exitCode: rescore?.exitCode ?? null });
      if (fresh === undefined || !Number.isFinite(fresh)) continue;
      if (baselineScore !== undefined && !entry.accepted && !(direction === "maximize" ? fresh > baselineScore : fresh < baselineScore)) continue;
      if (!candidate || (direction === "maximize" ? fresh > candidate.metric : fresh < candidate.metric)) candidate = { ...entry, metric: fresh };
    }
    if (!candidate) {
      store.appendEvent("campaign.finalize.skipped", { reason: "no completed experiment beat the baseline", baselineMetric: baselineScore ?? null });
      console.log("\nFinalize skipped: no completed experiment beat the baseline.");
      return;
    }
    if (options.requireChampion && !candidate.accepted) {
      store.appendEvent("campaign.finalize.skipped", { reason: "no champion", bestUnvalidated: candidate.experimentId, metric: candidate.metric });
      console.log(`\nNo champion, finalize skipped (best unvalidated candidate ${candidate.experimentId} is not a kept result).`);
      return;
    }
    console.log(`\nFinalizing from ${candidate.experimentId} (${metricName} ${candidate.metric}${candidate.accepted ? ", validated" : ", best unvalidated"})...`);
    const record = await runCampaignFinalize({
      store, stateDirectory, root, workspaceRoot: adapter.workspacePath(root), candidate, command,
      timeoutMs: (adapter.config.submission?.finalizeTimeoutMinutes ?? 120) * 60_000,
      // Rebuild with exactly the environment the chosen experiment was evaluated under (arms and
      // ablations are often configured through it), not just the manifest defaults.
      environment: safeWorkerEnvironment({ ...(adapter.config.execution?.environment ?? {}), ...experimentEnvironmentFor(store, candidate.experimentId), HOME: prepareWorkerHome(candidate.worktreePath), ...championEnvironment({ root, stateDirectory, experimentId: candidate.experimentId, workspaceDir: join(candidate.worktreePath, relative(root, adapter.workspacePath(root))), trainOwnerId: ((store.experiments().find((entry) => entry.id === candidate.experimentId)?.payload as { parent?: string } | undefined)?.parent) }) }),
      run: (cmd, cwd, timeoutMs, environment) => runProcess(cmd, cwd, timeoutMs, streamProcessOutput, undefined, environment),
    });
    console.log(record.exitCode === 0 ? `Finalize completed · ${join(stateDirectory, "final", "final.json")}` : `Finalize failed (exit ${record.exitCode}) · ${record.stderrTail.slice(-400)}`);
  } finally {
    store.close();
  }
}

research.command("policy")
  .description("Show empirical search-operator evidence from autonomous cycles")
  .action(() => {
    const store = new ResearchStore(statePath);
    const project = store.project();
    const campaign = store.campaign() as { runtime?: { provider?: unknown; model?: unknown; executor?: unknown } } | undefined;
    const runtime = campaign?.runtime;
    const report = summarizeSearchPolicyEvidence(store.eventsByTypes(["research.search.reward", "research.search_policy.selected"]), project?.competitionId, {
      ...(typeof runtime?.provider === "string" ? { provider: runtime.provider } : {}),
      ...(typeof runtime?.model === "string" ? { model: runtime.model } : {}),
      ...(typeof runtime?.executor === "string" ? { executor: runtime.executor } : {}),
    });
    store.close();
    console.log(JSON.stringify(report, null, 2));
  });

research.command("propose")
  .argument("[objective]", "research objective", "Inspect the current workspace and propose three falsifiable, evidence-driven hypotheses.")
  .option("--reuse-recorded-baseline", "reuse the latest successful canonical baseline observation")
  .option("--provider <provider>", "agent provider: codex, claude, or local", "codex")
  .option("--model <model>", "provider model", DEFAULT_CODEX_MODEL)
  .option("--thinking <effort>", "reasoning effort", "medium")
  .action(async (objective: string, options: { reuseRecordedBaseline?: boolean; provider: string; model: string; thinking: string }) => {
    const provider = options.provider;
    if (!isAgentProvider(provider)) throw new Error("Choose provider codex, claude, or local.");
    const reuseRecordedBaseline = options.reuseRecordedBaseline ?? false;
    const store = new ResearchStore(statePath);
    const project = store.project();
    const goalSet = phaseGoalSetId(objective, "research");
    if (!phaseGoalsForMode(store.phaseGoals().map((entry) => PhaseGoalSchema.parse(entry.payload)), "research", goalSet).length) {
      for (const goal of definePhaseGoals(objective, "research")) store.savePhaseGoal({ id: goal.id, phase: goal.phase, status: goal.status, payload: goal });
    }
    const phaseGoal = activePhaseGoal(phaseGoalsForMode(store.phaseGoals().map((entry) => PhaseGoalSchema.parse(entry.payload)), "research", goalSet));
    console.log("Research 1/3 · inspecting repository...");
    const gitStatus = await runProcess(["git", "status", "--short"], root);
    const files = await runProcess(["rg", "--files", "-g", "!.sota/**", "-g", "!node_modules/**"], root, 60_000);
    console.log("Research 2/3 · checking for an evaluator and collecting available evidence...");
    const adapter = activeCompetition();
    const contract = validateCompetitionContract(adapter.config, adapter.workspacePath(root));
    const priorBaseline = reuseRecordedBaseline
      ? store.eventsByType("baseline.completed").reverse().find((event) => {
        const payload = event.payload as { exitCode?: unknown; metric?: unknown } | undefined;
        return payload?.exitCode === 0 && typeof payload.metric === "number" && Number.isFinite(payload.metric);
      })
      : undefined;
    if (reuseRecordedBaseline && contract.valid && !priorBaseline) {
      store.close();
      throw new Error("--reuse-recorded-baseline requested, but no successful baseline.completed observation exists. Run evidra baseline first.");
    }
    const baseline = contract.valid && !reuseRecordedBaseline
      ? await runProcess(adapter.baselineCommand(), adapter.workspacePath(root), adapter.config.evaluatorTimeoutMinutes * 60_000)
      : undefined;
    const reusedBaseline = priorBaseline?.payload as { runId?: unknown; exitCode?: unknown; durationMs?: unknown; stdout?: unknown; stderr?: unknown } | undefined;
    const observation = {
      gitStatus: gitStatus.stdout.trim().split("\n").filter(Boolean).slice(0, 40),
      repositoryFiles: files.stdout.trim().split("\n").filter(Boolean).slice(0, 120),
      evaluator: { available: contract.valid, checks: contract.checks.filter((check) => !check.passed).map((check) => `${check.name}: ${check.detail}`) },
      ...(baseline ? { baseline: { exitCode: baseline.exitCode, durationMs: baseline.durationMs, stdout: redactSecrets(baseline.stdout.slice(-4000)), stderr: redactSecrets(baseline.stderr.slice(-4000)) } }
        : reusedBaseline ? { baseline: { runId: reusedBaseline.runId, reused: true, exitCode: reusedBaseline.exitCode, durationMs: reusedBaseline.durationMs, stdout: typeof reusedBaseline.stdout === "string" ? redactSecrets(reusedBaseline.stdout.slice(-4000)) : "", stderr: typeof reusedBaseline.stderr === "string" ? redactSecrets(reusedBaseline.stderr.slice(-4000)) : "" } }
          : {}),
    };
    if (baseline) {
      const parsed = parseMetricOutput(baseline.stdout, adapter.config.metric.name);
      const metric = parsed.metrics[adapter.config.metric.name] ?? null;
      recordBaselineEvidence(store, root, baseline, metric, parsed.metrics, parsed.metricsByFold, unitScoreFiles(adapter.config, baseline.cwd));
    } else if (reusedBaseline) {
      console.log(`· Reused successful baseline observation ${String(reusedBaseline.runId ?? "(unknown run)")}.`);
    } else {
      console.log("· No valid competition evaluator; continuing as general research.");
    }
    store.appendEvent("research.observation", observation);
    const observationId = recordWorkspaceObservation(store, observation);
    const recentEvents = store.recentEvents(20).filter(isAgentVisibleEvent);
    const researchMemory = researchMemoryContext(store, 30, objective, { objective, taskType: "general research", context: "research" });
    store.appendEvent("research.memory.retrieved", { ...researchMemory.retrieval, context: "one-shot-research" });
    const harnessChangeHistory = store.harnessChanges().slice(-8).map((change) => ({
      id: change.id,
      protocolFingerprint: change.protocolFingerprint,
      decision: change.decision,
      contract: change.contract,
      outcomes: change.outcomes,
      changedComponents: change.candidateComponents.filter((candidate) => change.baselineComponents.find((baseline) => baseline.path === candidate.path && baseline.checksum !== candidate.checksum)),
    }));
    const verifiedState = phaseGoal ? projectVerifiedSubtaskState(store.latestSubtaskAudit(phaseGoal.id)?.payload) : projectVerifiedSubtaskState(undefined);
    store.close();
    console.log("Research 3/3 · analyzing observed evidence...");
    let decision = await runResearchDirector(objective, {
      project,
      competition: adapter.config,
      constraints: { no_submission: true, no_file_edits: true },
      recentEvents,
      observation,
      ultimateGoal: objective,
      phaseGoal: phaseGoal ?? null,
      verifiedState,
      researchMemory,
      authoritativeEvidence: researchMemory.authoritativeObservations,
      harnessChangeHistory,
    }, { provider, model: options.model, reasoningEffort: options.thinking, fallbackLocalModel: "qwen3.6:27b", cwd: root, executeTool: researchToolExecutor(adapter) });
    const decisionStore = new ResearchStore(statePath);
    decision = enforceGoalTermination(decision, { currentPhase: phaseGoal?.phase });
    const claimAudit = auditCurrentClaims(decisionStore);
    const claimGateBefore = decision;
    decision = enforceClaimTermination(decision, claimAudit);
    if (decision !== claimGateBefore) decisionStore.appendEvent("research.claim_gate.rejected", { ...claimAudit, phase: phaseGoal?.phase ?? null });
    if (phaseGoal) {
      const phaseEvents = phaseGoalEventsSince(phaseGoal, decisionStore.eventsByTypes([...PHASE_GATE_EVENT_TYPES]));
      const gate = evaluatePhaseGoalEvidence(phaseGoal, {
        mode: "research",
        eventTypes: phaseEvents.map((event) => event.type),
        eventPayloads: phaseEvents.map((event) => ({ type: event.type, payload: event.payload })),
        ...decisionStore.counts(),
        hypotheses: phaseGoalRecordsSince(phaseGoal, decisionStore.hypotheses()),
        experiments: phaseGoalRecordsSince(phaseGoal, decisionStore.experiments()),
        runs: phaseGoalRecordsSince(phaseGoal, decisionStore.runs()),
        artifacts: phaseGoalRecordsSince(phaseGoal, decisionStore.artifacts()),
        candidateHypotheses: decision.hypotheses.length,
        falsifiableHypotheses: decision.hypotheses.filter((hypothesis) => hypothesis.falsificationTest.trim().length > 0).length,
        selectedHypothesisFalsifiable: Boolean(decision.selectedHypothesis && decision.hypotheses.some((hypothesis) => hypothesis.title === decision.selectedHypothesis && hypothesis.falsificationTest.trim().length > 0)),
      });
      decisionStore.recordSubtaskAudit(auditPhaseGoalGate(phaseGoal, gate, phaseEvents.map((event) => event.type)));
      if (decision.goalStatus === "met" && !gate.met) {
        decision = { ...decision, goalStatus: "active", nextAction: decision.nextAction + " (phase gate missing: " + gate.missing.join(", ") + ")" };
        decisionStore.appendEvent("research.phase_gate.rejected", { phase: phaseGoal.phase, missing: gate.missing, progress: gate.progress });
      }
    }
    const decisionAudit = auditResearchDecision(decision, {
      currentPhase: phaseGoal?.phase,
      durableEventTypes: new Set(decisionStore.eventsByTypes([...PHASE_GATE_EVENT_TYPES]).map((event) => event.type)),
      phaseAuditComplete: phaseGoal ? decisionStore.latestSubtaskAudit(phaseGoal.id)?.complete : undefined,
    });
    decisionStore.appendEvent("research.decision.audit", { ...decisionAudit, phase: phaseGoal?.phase ?? null, decision: decision.decision });
    decision = downgradeUnauditedDecision(decision, decisionAudit, phaseGoal?.phase);
    materializeResearchDecision(decisionStore, decision);
    if (phaseGoal) {
      const now = new Date().toISOString();
      const durableAudit = phaseGoal ? decisionStore.latestSubtaskAudit(phaseGoal.id) : undefined;
      const auditedMet = decision.goalStatus === "met" && durableAudit?.complete === true;
      const nextStatus = auditedMet ? "met" : decision.goalStatus === "blocked" ? "blocked" : "active";
      decisionStore.savePhaseGoal({ id: phaseGoal.id, phase: phaseGoal.phase, status: nextStatus, payload: { ...phaseGoal, status: nextStatus, attempts: phaseGoal.attempts + 1, updatedAt: now } });
    }
    if (phaseGoal && decision.goalStatus === "met" && decisionStore.latestSubtaskAudit(phaseGoal.id)?.complete === true) {
      const goals = decisionStore.phaseGoals().map((entry) => PhaseGoalSchema.parse(entry.payload));
      const index = goals.findIndex((goal) => goal.id === phaseGoal.id);
      const now = new Date().toISOString();
      if (index >= 0) {
        decisionStore.savePhaseGoal({ id: phaseGoal.id, phase: phaseGoal.phase, status: "met", payload: { ...goals[index], status: "met", updatedAt: now } });
        const next = goals[index + 1];
        if (next) decisionStore.savePhaseGoal({ id: next.id, phase: next.phase, status: "active", payload: { ...next, status: "active", updatedAt: now } });
      }
    }
    decisionStore.close();
    console.log(formatResearchDecision(decision));
  });
program.addCommand(research);

program.command("baseline")
  .description("Run the active workspace baseline locally")
  .option("--name <name>", "starter-kit baseline", "mean_propagation")
  .action(async (options: { name: string }) => {
    const adapter = activeCompetition();
    requireCompetitionContract(adapter);
    const command = adapter.baselineCommand();
    if (options.name !== "mean_propagation" && adapter.id === "arc-whestbench-2026") {
      command.push("--baseline", options.name);
    }
    const result = await runProcess(command, adapter.workspacePath(root), adapter.config.evaluatorTimeoutMinutes * 60_000, streamProcessOutput);
    const store = new ResearchStore(statePath);
    const parsed = parseMetricOutput(result.stdout, adapter.config.metric.name);
    const metric = parsed.metrics[adapter.config.metric.name] ?? null;
    recordBaselineEvidence(store, root, result, metric, parsed.metrics, parsed.metricsByFold, unitScoreFiles(adapter.config, result.cwd));
    if (result.exitCode !== 0 || metric === null) {
      const evidence = recordFailureEvidence(store, adapter.config, "baseline", "baseline", { command, exitCode: result.exitCode, stdout: result.stdout, stderr: result.stderr, durationSeconds: result.durationMs / 1000 });
      console.error(`Baseline ${result.exitCode !== 0 ? "failed" : "reported no metric"}: ${failureReason(evidence, 40)}`);
    }
    store.close();
    if (result.exitCode !== 0) process.exitCode = result.exitCode;
  });

const validation = new Command("validation").description("Manage the immutable validation policy");
const validationPaths = () => ({ policy: join(stateDirectory, "validation-policy.json"), lock: join(stateDirectory, "validation-policy.lock.json") });
/** Candidate experiments that ran, or were evaluated, while this exact policy lock was in force. */
function candidatesEvaluatedUnderPolicy(store: ResearchStore, lock: { checksum: string; lockedAt: string }): string[] {
  const lockedAt = Date.parse(lock.lockedAt);
  const since = (createdAt: string): boolean => !Number.isFinite(lockedAt) || Date.parse(createdAt) >= lockedAt;
  const ids: string[] = [];
  for (const event of store.eventsByTypes(["validation.policy.verified", "experiment.stage.full_validation.completed"])) {
    if (!since(event.createdAt)) continue;
    const payload = event.payload && typeof event.payload === "object" ? event.payload as { experimentId?: unknown; checksum?: unknown } : {};
    if (typeof payload.checksum === "string" && payload.checksum !== lock.checksum) continue;
    ids.push(typeof payload.experimentId === "string" ? payload.experimentId : "unknown-experiment");
  }
  for (const run of store.runs()) if (since(run.createdAt)) ids.push(run.experimentId);
  return ids;
}
validation.command("inspect").action(() => {
  const paths = validationPaths();
  const lock = readValidationPolicyLock(paths.lock);
  console.log(existsSync(paths.policy) ? readFileSync(paths.policy, "utf8").trim() : "No validation policy generated.");
  console.log(`Lock: ${lock?.locked ? `locked (${lock.checksum})` : lock ? `unlocked (${lock.unlockReason ?? "no reason"})` : "not locked"}`);
});
validation.command("generate").description("Generate a policy; locked policies require an explicit unlock first").action(() => {
  const paths = validationPaths();
  if (readValidationPolicyLock(paths.lock)?.locked) throw new Error("Validation policy is locked. Run 'evidra validation unlock --reason <reason>' first.");
  const adapter = activeCompetition();
  const policy = createValidationPolicy(adapter.config);
  mkdirSync(stateDirectory, { recursive: true });
  const checksum = writeValidationPolicy(paths.policy, policy);
  const store = new ResearchStore(statePath);
  store.appendEvent("validation.policy.created", { path: paths.policy, checksum, policy });
  store.close();
  console.log(`Validation policy generated\nVersion: ${policy.version}\nChecksum: ${checksum}`);
});
validation.command("lock").description("Lock the current policy against mutation").action(() => {
  const paths = validationPaths();
  const record = lockValidationPolicy(paths.policy, paths.lock);
  const store = new ResearchStore(statePath);
  store.appendEvent("validation.policy.locked", record);
  store.close();
  console.log(`Validation policy locked\nChecksum: ${record.checksum}`);
});
validation.command("reuse").description("Record reuse of a checksum-verified locked policy when it exactly matches the active task").action(() => {
  const paths = validationPaths();
  const lock = assertValidationPolicy(paths.policy, paths.lock);
  if (!lock.locked) throw new Error("Only a locked validation policy can be reused.");
  const adapter = activeCompetition();
  const policy = ValidationPolicySchema.parse(JSON.parse(readFileSync(paths.policy, "utf8")));
  const expected = createValidationPolicy(adapter.config);
  if (validationPolicyContract(policy) !== validationPolicyContract(expected)) {
    const changed = (["version", "datasetRevision", "primarySplit", "secondarySplits", "folds", "seeds", "metric", "secondaryMetrics", "acceptance"] as const).filter((field) => JSON.stringify(policy[field]) !== JSON.stringify(expected[field]));
    throw new Error(`The locked policy does not match the active task's dataset, split, metric, or acceptance contract (changed: ${changed.join(", ")}); do not reuse it. To replace it deliberately:\n${STALE_VALIDATION_LOCK_COMMANDS.map((command) => `  ${command}`).join("\n")}`);
  }
  const store = new ResearchStore(statePath);
  store.appendEvent("validation.policy.reused", { path: paths.policy, checksum: lock.checksum, version: policy.version, datasetRevision: policy.datasetRevision, primarySplit: policy.primarySplit, metric: policy.metric, locked: true, reason: "checksum-verified immutable policy exactly matches the active task contract" });
  store.close();
  console.log(`Validation policy reused\nVersion: ${policy.version}\nChecksum: ${lock.checksum}`);
});
validation.command("unlock").requiredOption("--reason <reason>", "why the validation policy must change").description("Unlock only with an auditable reason").action((options: { reason: string }) => {
  const paths = validationPaths();
  const record = unlockValidationPolicy(paths.policy, paths.lock, options.reason);
  const store = new ResearchStore(statePath);
  store.appendEvent("validation.policy.unlocked", record);
  store.close();
  console.log(`Validation policy unlocked\nReason: ${record.unlockReason}`);
});
program.addCommand(validation);

const experiment = new Command("experiment").description("Manage research experiments");
experiment.command("propose")
  .argument("[hypothesis]", "hypothesis identifier; defaults to the newest hypothesis")
  .option("--executor <executor>", "experiment executor: local, container, modal, or slurm", "local")
  .option("--timeout-minutes <minutes>", "per-experiment execution budget (1–1440 minutes)", "30")
  .action(async (hypothesisId: string | undefined, options: { executor: string; timeoutMinutes: string }) => {
    if (!["local", "container", "modal", "slurm"].includes(options.executor)) throw new Error("Executor must be 'local', 'container', 'modal', or 'slurm'.");
    const timeoutMinutes = Number(options.timeoutMinutes);
    if (!Number.isInteger(timeoutMinutes) || timeoutMinutes < 1 || timeoutMinutes > 1440) throw new Error("Experiment timeout must be a whole number from 1 to 1440 minutes.");
    const store = new ResearchStore(statePath);
    const hypothesis = hypothesisId ?? store.hypotheses()[0]?.id;
    if (!hypothesis) {
      store.close();
      throw new Error("No hypothesis exists. Run: evidra research propose");
    }
    const commit = await runProcess(["git", "rev-parse", "HEAD"], root);
    if (commit.exitCode !== 0) {
      store.close();
      throw new Error(`Cannot create manifest: ${commit.stderr || commit.stdout}`);
    }
    const id = `exp_${Date.now()}_${hypothesis.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 32)}`;
    const adapter = activeCompetition();
    const hypothesisPayload = store.hypotheses().find((entry) => entry.id === hypothesis)?.payload as { outcomeType?: "metric" | "artifact" | "proof" | "behavior" | "system" | "other"; implementationMode?: "modify" | "verify"; implementationSource?: { path: string; sha256: string } | null; implementationArtifacts?: PinnedImplementationArtifact[]; experimentEnvironment?: Array<{ name: string; value: string }>; verificationCommands?: string[][] } | undefined;
    const implementationSource = implementationSourceForHypothesis(root, adapter, hypothesisPayload);
    const manifest = createExperimentManifest({ id, hypothesisId: hypothesis, outcomeType: hypothesisPayload?.outcomeType, implementationMode: hypothesisPayload?.implementationMode, environment: hypothesisPayload?.experimentEnvironment?.length ? Object.fromEntries(hypothesisPayload.experimentEnvironment.map(({ name, value }) => [name, value])) : undefined, gitCommit: commit.stdout.trim(), datasetVersion: adapter.config.datasetRevision, executor: options.executor as ExperimentExecutorKind, timeoutMinutes, earlyStopping: automaticEarlyStoppingPolicy(store, adapter.config.datasetRevision, options.executor as ExperimentExecutorKind, adapter.config.metric.name, adapter.config.metric.direction), configPatch: { estimatorPath: candidateEstimatorPath(hypothesisPayload) ?? adapter.config.evaluator.estimatorPath, ...(implementationSource ? { implementationSource } : {}), ...(hypothesisPayload?.implementationArtifacts?.length ? { implementationArtifacts: hypothesisPayload.implementationArtifacts } : {}) }, verificationCommands: hypothesisPayload?.verificationCommands }, adapter.config);
    store.saveExperiment({ id, payload: { ...manifest, status: "proposed", executionPlan: createExecutionPlan(manifest) } });
    store.close();
    console.log(`Immutable experiment manifest created\n${manifestSummary(manifest)}`);
  });
experiment.command("gate")
  .argument("<experiment>", "experiment identifier")
  .argument("<gate>", "leakage or review")
  .argument("[action]", "approve or clear", "approve")
  .action(async (experimentId: string, gate: string, action: string) => {
    if (!["leakage", "review"].includes(gate) || !["approve", "clear"].includes(action)) throw new Error("Usage: evidra experiment gate <id> leakage|review approve|clear");
    const store = new ResearchStore(statePath);
    if (!store.experiments().some((entry) => entry.id === experimentId)) { store.close(); throw new Error(`Experiment not found: ${experimentId}`); }
    const approved = action === "approve";
    store.setExperimentGates(experimentId, gate === "leakage" ? { leakageAuditPassed: approved } : { reviewerApproved: approved });
    const gates = store.experimentGates(experimentId);
    const entry = store.experiments().find((candidate) => candidate.id === experimentId);
    const runId = entry && typeof (entry.payload as { runId?: unknown }).runId === "string" ? (entry.payload as { runId: string }).runId : undefined;
    const run = runId ? store.runs().find((candidate) => candidate.id === runId) : store.runs().find((candidate) => candidate.experimentId === experimentId);
    if (entry && run) {
      const manifest = ExperimentManifestSchema.safeParse(entry.payload);
      const runResult = RunResultSchema.safeParse(run.payload);
      if (manifest.success && runResult.success) {
        const checksums = Object.fromEntries(store.artifacts(run.id).map((artifact) => [artifact.name, artifact.checksum]));
        const audit = auditExperiment(manifest.data, runResult.data, { currentCommit: manifest.data.gitCommit, datasetVersion: manifest.data.datasetVersion, splitVersion: manifest.data.splitVersion, metricName: activeCompetition().config.metric.name, leakageAuditPassed: gates.leakageAuditPassed, reviewerApproved: gates.reviewerApproved, independentReplicationObserved: independentReplicationObserved(experimentId, store.experiments(), store.runs()), externalScoreRequired: manifest.data.acceptance.requireExternalScore, externalScoreObserved: externalScoreObservedForExperiment(experimentId, store.submissions(), run.id), artifactChecksums: checksums });
        const subtaskAudit = auditExperimentSubtask(manifest.data, audit, [run.id, ...Object.keys(checksums)]);
        store.recordSubtaskAudit({ ...subtaskAudit, experimentId, runId: run.id });
        store.appendEvent("experiment.audit.refreshed", { experimentId, runId: run.id, trigger: "gate_update", accepted: audit.accepted, subtaskAudit });
      }
    }
    store.close();
    console.log(`Experiment ${experimentId} gates\n  leakage audit: ${gates.leakageAuditPassed ? "approved" : "pending"}\n  reviewer: ${gates.reviewerApproved ? "approved" : "pending"}`);
  });
// ---- Launch-path safety: halts, readiness, preflight, infra-vs-experiment failures ----
function launchHaltPath(): string { return join(stateDirectory, "repair-mode.json"); }
/** Lane-level repair mode (entered on systemic failure): the next launch repairs the launch path first. */
function launchHalt(): { reason: string; signature?: string; experiments?: string[]; at: string } | undefined {
  try { return JSON.parse(readFileSync(launchHaltPath(), "utf8")); } catch { return undefined; }
}
function haltLaunches(store: ResearchStore, diagnosis: { reason: string; signature?: string; experiments?: string[] }): void {
  const mode = { ...diagnosis, at: new Date().toISOString() };
  mkdirSync(stateDirectory, { recursive: true });
  writeFileSync(launchHaltPath(), `${JSON.stringify(mode, null, 2)}\n`);
  store.appendEvent("launch.repair_mode.entered", mode);
  console.error(`REPAIR MODE: ${diagnosis.reason}${diagnosis.experiments?.length ? ` (${diagnosis.experiments.join(", ")})` : ""}. The next launch repairs the launch path before spending quota; other work continues.`);
}
function leaveRepairMode(store: ResearchStore, reason: string): void {
  if (!launchHalt()) return;
  rmSync(launchHaltPath(), { force: true });
  store.appendEvent("launch.repair_mode.left", { reason, at: new Date().toISOString() });
}
function hypothesisEnvironmentOf(payload: unknown): Record<string, string> {
  const entries = (payload as { experimentEnvironment?: Array<{ name: string; value: string }> } | undefined)?.experimentEnvironment ?? [];
  return Object.fromEntries(entries.map(({ name, value }) => [name, value]));
}
function launchReadiness(config: CompetitionConfig, payload: unknown, environment: Record<string, string> = hypothesisEnvironmentOf(payload)): DependencyStatus {
  const readiness = config.launch?.readiness;
  const declared = (payload as { dependsOn?: Dependency[] } | undefined)?.dependsOn;
  const base = config.workspacePath ? resolve(root, config.workspacePath) : root;
  const dependencies = candidateDependencies(declared, environment, readiness).map((dependency) => ({ ...dependency, path: resolve(base, dependency.path), ...(dependency.readyWhen?.file ? { readyWhen: { ...dependency.readyWhen, file: resolve(base, dependency.readyWhen.file) } } : {}) }));
  return dependencyStatus(dependencies, readiness ? { ...readiness, trusted: readiness.trusted.map((path: string) => resolve(base, path)) } : undefined, {
    run: (command) => spawnSync(command[0], command.slice(1), { cwd: base, stdio: "ignore", timeout: 120_000 }).status === 0,
  });
}
function unreadyReason(config: CompetitionConfig, payload: unknown): string | undefined {
  const status = launchReadiness(config, payload);
  return status.ready ? undefined : `dependency not ready: ${status.pending.map((entry) => `${entry.path} (${entry.waitingFor})`).join("; ")}`;
}
/** Dry-run the exact launch chain with a no-op payload; cached for preflightTtlMinutes per environment. */
async function runLaunchPreflight(config: CompetitionConfig, environment: NodeJS.ProcessEnv, cwd: string): Promise<{ ok: boolean; reason: string; output: string; cached?: boolean }> {
  const policy = resolveLaunchPolicy(config.launch);
  const contract = resolveEnvContract(config.launch?.contract);
  const missing = missingEnvironment(contract?.requiredEnv ?? [], environment);
  if (missing.length) {
    // Re-derive the session variables a detached controller can lose before declaring the launch path broken.
    Object.assign(environment, sessionBusEnvironment(environment));
    const stillMissing = missingEnvironment(contract?.requiredEnv ?? [], environment);
    if (stillMissing.length) return { ok: false, reason: `required environment missing: ${stillMissing.join(", ")}`, output: "" };
  }
  if (!policy.preflightCommand) return { ok: true, reason: "no preflight configured", output: "" };
  const fingerprint = createHash("sha256").update(JSON.stringify([policy.preflightCommand, ...(contract?.requiredEnv ?? []).map((name) => environment[name] ?? "")])).digest("hex").slice(0, 16);
  const store = new ResearchStore(statePath);
  try {
    const last = store.eventsByType("launch.preflight.completed").at(-1)?.payload as { fingerprint?: string; at?: string } | undefined;
    if (last?.fingerprint === fingerprint && last.at && Date.now() - Date.parse(last.at) < policy.preflightTtlMinutes * 60_000) return { ok: true, reason: "preflight passed recently", output: "", cached: true };
    let outcome = await runProcess(policy.preflightCommand, cwd, 10 * 60_000, undefined, undefined, environment).catch((error) => processFailureResult(policy.preflightCommand!, cwd, error));
    if (outcome.exitCode !== 0) {
      store.appendEvent("launch.preflight.retry", { exitCode: outcome.exitCode, output: `${outcome.stderr}\n${outcome.stdout}`.slice(-2000) });
      Object.assign(environment, sessionBusEnvironment({ ...environment, XDG_RUNTIME_DIR: undefined, DBUS_SESSION_BUS_ADDRESS: undefined }));
      outcome = await runProcess(policy.preflightCommand, cwd, 10 * 60_000, undefined, undefined, environment).catch((error) => processFailureResult(policy.preflightCommand!, cwd, error));
    }
    const output = `${outcome.stderr}\n${outcome.stdout}`.slice(-4000);
    if (outcome.exitCode === 0) {
      store.appendEvent("launch.preflight.completed", { fingerprint, at: new Date().toISOString(), command: policy.preflightCommand });
      return { ok: true, reason: "preflight passed", output };
    }
    const classification = classifyLaunchFailure({ exitCode: outcome.exitCode, output }, policy);
    store.appendEvent("launch.preflight.failed", { fingerprint, exitCode: outcome.exitCode, classification, output });
    return { ok: false, reason: `preflight failed (exit ${outcome.exitCode}): ${classification.reason}`, output };
  } finally {
    store.close();
  }
}
async function gitChangedPaths(cwd: string): Promise<Map<string, string>> {
  const status = await runProcess(["git", "status", "--porcelain=v1", "-z", "--untracked-files=all"], cwd, 60_000).catch(() => undefined);
  const result = new Map<string, string>();
  for (const entry of (status?.stdout ?? "").split("\0").filter(Boolean)) {
    const path = resolve(cwd, entry.slice(3).split(" -> ").at(-1) ?? entry.slice(3));
    if (/(^|\/)(\.sota|__pycache__|\.git)(\/|$)/.test(path)) continue;
    let digest = "missing";
    try { digest = createHash("sha256").update(readFileSync(path)).digest("hex"); } catch { /* deleted or a directory */ }
    result.set(path, digest);
  }
  return result;
}
interface RepairContext {
  config: CompetitionConfig;
  experimentId: string;
  cwd: string;
  environment: NodeJS.ProcessEnv;
  manifest: ExperimentManifest;
}
interface RepairOutcome { action?: RepairAction; source: "memory" | "agent" | "none"; violations: string[]; changedPaths: string[]; signature: string }
/** One repair turn: a remembered fix for this signature, else the repair agent on the evidence pack, then the policy check. */
async function repairOnce(context: RepairContext, stage: string, kind: "infra" | "experiment", attempt: number, outcome: { exitCode: number | null; stdout: string; stderr: string; reason: string }, previous: EvidencePack["previousAttempts"], preflight?: EvidencePack["preflight"]): Promise<RepairOutcome> {
  const repair = context.config.launch?.repair;
  const signature = failureSignature(`${outcome.stderr}\n${outcome.stdout}`);
  if (kind === "infra") {
    const known = knownRepair(stateDirectory, signature);
    if (known && attempt === 1) return { action: { kind: "env", env: known.env, summary: `remembered fix (${known.successes} prior successes): ${known.summary ?? ""}` }, source: "memory", violations: [], changedPaths: [], signature };
  }
  const workspace = activeCompetition().workspacePath(root);
  const protectedFiles = Object.keys(captureProtectedFiles(context.cwd, [context.config.evaluator.command], [], [context.config.evaluator.estimatorPath]).files).map((path) => resolve(context.cwd, path));
  const writableRoots = [context.cwd, ...(kind === "infra" ? [workspace] : []), ...(repair?.writableRoots ?? []).map((path) => resolve(workspace, path))];
  const forbiddenEnv = repair?.forbiddenEnv ?? DEFAULT_FORBIDDEN_ENV;
  const diff = await runProcess(["git", "diff", "--stat", "HEAD"], context.cwd, 30_000).catch(() => undefined);
  const pack: EvidencePack = {
    experimentId: context.experimentId, stage, kind, attempt, exitCode: outcome.exitCode, signature, reason: outcome.reason,
    stderrTail: tail(outcome.stderr, 60), stdoutTail: tail(outcome.stdout, 30), traceback: extractTraceback(`${outcome.stderr}\n${outcome.stdout}`),
    environment: environmentSnapshot(context.environment), ...(preflight ? { preflight } : {}), recentDiff: diff?.stdout.slice(0, 8000),
    cwd: context.cwd, workspace, previousAttempts: previous,
    policy: { writableRoots, protectedFiles: protectedFiles.map((path) => relative(context.cwd, path)), forbiddenEnv, contract: context.config.launch?.contract },
  };
  const before = await gitChangedPaths(context.cwd);
  const beforeWorkspace = kind === "infra" && workspace !== context.cwd ? await gitChangedPaths(workspace) : new Map<string, string>();
  let action: RepairAction | undefined;
  let source: RepairOutcome["source"] = "none";
  const packPath = join(stateDirectory, "repairs", `${context.experimentId}-${stage}-${attempt}.json`);
  if (repair?.agentCommand) {
    action = runRepairCommand(repair.agentCommand, pack, packPath, context.environment);
    source = "agent";
  } else {
    const store = new ResearchStore(statePath);
    const runtime = (store.campaign() as { runtime?: { provider?: unknown; model?: unknown } } | undefined)?.runtime;
    store.close();
    const provider = repair?.provider ?? (isAgentProvider(runtime?.provider) ? runtime!.provider as AgentProvider : undefined);
    if (provider && isToolCapableProvider(provider)) {
      try {
        const result = await runWithLocalFallback({ role: "repair engineer", objective: REPAIR_INSTRUCTIONS, context: { evidencePack: pack } }, { provider, model: repair?.model ?? (typeof runtime?.model === "string" ? runtime.model : provider === "claude" ? DEFAULT_CLAUDE_MODEL : DEFAULT_CODEX_MODEL), cwd: context.cwd, sandbox: "workspace-write", limitPolicy: "stop", reasoningEffort: "high" }, undefined, (message) => console.log(`${context.experimentId} repair · ${message}`));
        action = parseRepairAction(result.output);
        source = "agent";
      } catch (error) {
        console.log(`${context.experimentId}: repair agent unavailable (${error instanceof Error ? error.message : String(error)})`);
      }
    }
  }
  const changed = (after: Map<string, string>, prior: Map<string, string>) => [...after].filter(([path, digest]) => prior.get(path) !== digest).map(([path]) => path);
  const changedPaths = [...changed(await gitChangedPaths(context.cwd), before), ...(kind === "infra" && workspace !== context.cwd ? changed(await gitChangedPaths(workspace), beforeWorkspace) : [])];
  const violations = action ? repairPolicyViolations(action, changedPaths, { writableRoots, protectedFiles, forbiddenEnv }) : [];
  if (violations.length && changedPaths.length) {
    // Out-of-policy edits are rolled back; the proposal goes to the escalation note instead.
    for (const path of changedPaths) await runProcess(["git", "checkout", "--", path], dirname(path), 30_000).catch(() => undefined);
  }
  const store = new ResearchStore(statePath);
  store.appendEvent("repair.attempted", { experimentId: context.experimentId, stage, kind, attempt, signature, source, action: action ?? null, violations, changedPaths: changedPaths.map((path) => relative(root, path)), packPath: relative(root, packPath) });
  store.close();
  return { action, source, violations, changedPaths, signature };
}
function applyRepairEnvironment(context: RepairContext, env: Record<string, string>): void {
  Object.assign(context.environment, env);
  context.manifest.resources.environment = { ...(context.manifest.resources.environment ?? {}), ...env };
}
function escalate(context: RepairContext, stage: string, outcome: { exitCode: number | null; stderr: string; reason: string }, repair: RepairOutcome, why: string): string {
  const path = writeEscalation(stateDirectory, { experimentId: context.experimentId, stage, reason: why, violations: repair.violations, evidence: { signature: repair.signature, reason: outcome.reason, exitCode: outcome.exitCode, stderrTail: outcome.stderr }, proposed: repair.action });
  const store = new ResearchStore(statePath);
  store.appendEvent("repair.escalated", { experimentId: context.experimentId, stage, reason: why, violations: repair.violations, note: relative(root, path) });
  store.close();
  console.error(`${context.experimentId}: escalated to a human (${why}); see ${relative(root, path)}. Other work continues.`);
  return why;
}
type StageResult = { status: string; exitCode?: number | null; stdout?: string; stderr?: string; failureClass?: string | null };
/**
 * Run a stage; on failure, repair and re-run instead of giving up. Infra failures: remembered fix,
 * else the repair agent fixes env or workspace, then the stage re-runs (the fix is remembered on
 * success). Candidate-code failures: the agent patches the candidate, the quick check (smoke or
 * reduced) must pass, then the stage re-runs. Bounded by repair.maxAttempts; out-of-policy fixes escalate.
 */
async function runStageWithRepair<T extends StageResult>(context: RepairContext, stage: string, run: () => Promise<T>, quickCheck?: () => Promise<StageResult>): Promise<{ result: T; escalated?: string; diagnosis?: string; repairs: number }> {
  let result = await run();
  const policy = resolveLaunchPolicy(context.config.launch);
  const repairConfig = context.config.launch?.repair;
  if (repairConfig?.enabled === false) return { result, repairs: 0 };
  const maxAttempts = repairConfig?.maxAttempts ?? 3;
  const previous: EvidencePack["previousAttempts"] = [];
  let failure: StageResult = result;
  for (let attempt = 1; result.status !== "completed" && attempt <= maxAttempts; attempt += 1) {
    const output = { exitCode: failure.exitCode ?? null, stdout: failure.stdout ?? "", stderr: failure.stderr ?? "" };
    const classification = classifyLaunchFailure({ exitCode: output.exitCode, output: `${output.stderr}\n${output.stdout}` }, policy);
    const kind = classification.kind === "infra" ? "infra" : "experiment";
    // An evaluator killed for exceeding its memory cap is the patch's fault: no repair agent can fix that from here.
    if (detectResourceExceeded({ exitCode: output.exitCode, output: `${output.stderr}\n${output.stdout}`, memoryHint: context.config.execution?.memoryHint })) break;
    // Timeouts and resource exhaustion are measurements of the idea, not code to debug.
    if (kind === "experiment" && /timeout|oom|memory/i.test(String(failure.failureClass ?? ""))) break;
    console.log(`${context.experimentId}: ${stage} failed (${kind}: ${classification.reason}); repair attempt ${attempt}/${maxAttempts}.`);
    const repair = await repairOnce(context, stage, kind, attempt, { ...output, reason: classification.reason }, previous);
    if (repair.violations.length) return { result, escalated: escalate(context, stage, { ...output, reason: classification.reason }, repair, repair.action?.kind === "escalate" ? repair.action.reason : "the fix is outside policy"), repairs: attempt };
    if (!repair.action || repair.action.kind === "give_up") {
      previous.push({ action: repair.action?.kind ?? "none", outcome: repair.action?.kind === "give_up" ? repair.action.reason : "no repair agent answer" });
      if (!repair.action && kind === "infra") return { result, escalated: escalate(context, stage, { ...output, reason: classification.reason }, repair, "no automatic fix is available for this launch-path failure"), repairs: attempt };
      if (!repair.action) break;
      continue;
    }
    if (repair.action.kind === "env") applyRepairEnvironment(context, repair.action.env);
    if (kind === "experiment" && repair.changedPaths.length) {
      const pinned = await gitChangedPaths(context.cwd);
      const snapshot = captureImplementationSnapshot(context.cwd, [...pinned.keys()].filter((path) => existsSync(path)).map((path) => relative(context.cwd, path)));
      const pinStore = new ResearchStore(statePath);
      pinStore.appendEvent("experiment.implementation.completed", { experimentId: context.experimentId, ...snapshot, repairedBy: "repair-agent", stage, attempt });
      pinStore.close();
    }
    if (kind === "experiment" && quickCheck) {
      const checked = await quickCheck();
      if (checked.status !== "completed") {
        previous.push({ action: repair.action.kind, summary: "summary" in repair.action ? repair.action.summary : undefined, outcome: `quick check still fails: ${tail(checked.stderr || checked.stdout, 5)}` });
        failure = checked;
        continue;
      }
    }
    result = await run();
    failure = result;
    previous.push({ action: repair.action.kind, summary: "summary" in repair.action ? repair.action.summary : undefined, outcome: result.status === "completed" ? "fixed" : `still failing: ${tail(result.stderr || result.stdout, 5)}` });
    const store = new ResearchStore(statePath);
    if (result.status === "completed") {
      if (kind === "infra") {
        rememberRepair(stateDirectory, { signature: repair.signature, kind, env: repair.action.kind === "env" ? repair.action.env : {}, summary: "summary" in repair.action ? repair.action.summary : undefined });
        leaveRepairMode(store, `${stage} repaired`);
      }
      store.appendEvent("repair.succeeded", { experimentId: context.experimentId, stage, kind, attempt, source: repair.source, signature: repair.signature });
      console.log(`${context.experimentId}: ${stage} repaired (${repair.source}, attempt ${attempt}); resuming.`);
    }
    store.close();
  }
  const diagnosis = result.status === "completed" ? undefined : previous.length ? `repair exhausted after ${previous.length} attempt(s): ${previous.map((entry) => `${entry.action}: ${entry.outcome}`).join(" | ").slice(0, 800)}` : undefined;
  return { result, repairs: previous.length, ...(diagnosis ? { diagnosis } : {}) };
}
/**
 * Record a stage failure. Infra failures are not experiment results: the experiment returns to
 * "proposed" (no attempt, no quota). Identical fast failures across experiments halt launches.
 */
function recordLaunchFailure(store: ResearchStore, config: CompetitionConfig, experimentId: string, stage: string, outcome: { exitCode: number | null; output: string; durationSeconds?: number }): LaunchClassification {
  const policy = resolveLaunchPolicy(config.launch);
  // A memory-cap kill is a property of the patch, not of the launch path: it must not feed the systemic-failure halt.
  const resource = detectResourceExceeded({ exitCode: outcome.exitCode, output: outcome.output, memoryHint: config.execution?.memoryHint });
  if (resource) return { kind: "experiment", reason: resource.reason, signature: "resource_exceeded" };
  const classification = classifyLaunchFailure(outcome, policy);
  store.appendEvent("experiment.launch.failure", { experimentId, stage, kind: classification.kind, reason: classification.reason, signature: classification.signature, durationSeconds: outcome.durationSeconds ?? null, at: new Date().toISOString() });
  const failures = store.eventsByType("experiment.launch.failure").map((event) => event.payload as RecordedFailure);
  const systemic = detectSystemicFailure(failures, policy);
  if (systemic.systemic && !launchHalt()) haltLaunches(store, { reason: `${systemic.experiments.length} experiments failed identically: ${systemic.signature}`, signature: systemic.signature, experiments: systemic.experiments });
  return classification;
}
/**
 * Capture why an evaluator run failed or produced no metric (command, exit code, last ~40 lines of
 * output, infra-vs-idea classification) and store it as an event the ledger and the director read.
 */
function recordFailureEvidence(store: ResearchStore, config: CompetitionConfig, experimentId: string, stage: string, outcome: { command: string[]; exitCode: number | null; stdout?: string; stderr?: string; durationSeconds?: number; failureClass?: string }): FailureEvidence {
  const evidence = captureFailureEvidence({ stage, ...outcome, ...(config.execution?.memoryHint ? { memoryHint: config.execution.memoryHint } : {}), policy: resolveLaunchPolicy(config.launch) });
  store.appendEvent("experiment.evaluator.failure", { experimentId, stage, kind: evidence.kind, reason: evidence.reason, evidence });
  return evidence;
}
/** Latest captured evaluator failure for an experiment, if any. */
function experimentFailureEvidence(store: ResearchStore, experimentId: string): FailureEvidence | undefined {
  return latestFailureEvidence(store.eventsByType("experiment.evaluator.failure"), experimentId);
}
/** Measured resources of a run (evaluator stdout, else the contract's time file) checked against hosted limits. */
function runResourceVerdict(config: CompetitionConfig, stdout: string | undefined, cwd: string, options: { ignoreWall?: boolean } = {}): (ResourceVerdict & { peakRssMb?: number; wallSeconds?: number }) | undefined {
  const contract = resolveEnvContract(config.launch?.contract);
  if (!contract) return undefined;
  let resources = resourcesFromOutput(stdout ?? "");
  if (!resources && contract.timeFile) {
    try { resources = parseTimeVerbose(readFileSync(resolve(cwd, contract.timeFile), "utf8")); } catch { /* no time file */ }
  }
  if (!resources) return undefined;
  const checked = checkResources(resources, options.ignoreWall && contract.hosted ? { ...contract, hosted: { ...contract.hosted, wallSeconds: undefined } } : contract);
  return { ...checked, ...resources };
}
/** Evaluation outcomes (failures vs results) of the active campaign, for the infrastructure-only pause guard. */
function campaignEvaluationOutcomes(store: ResearchStore): EvaluationOutcome[] {
  const since = activeCampaignStart(store);
  const within = (event: { createdAt?: string }): boolean => !since || !event.createdAt || Date.parse(event.createdAt) >= Date.parse(since);
  const failures = store.eventsByType("experiment.evaluator.failure").filter(within).filter((event) => (event.payload as { kind?: unknown }).kind !== "compliance_rejected").map((event) => ({ at: event.createdAt ?? "", infra: (event.payload as { kind?: unknown }).kind === "infra" }));
  const results = [...store.eventsByType("experiment.screening.completed"), ...store.eventsByType("experiment.ratchet.checked")].filter(within).map((event) => ({ at: event.createdAt ?? "", infra: false }));
  return [...failures, ...results];
}

/** Unevaluated recent attempts, with their captured evidence, for the director's context. */
function evaluatorFailureContext(store: ResearchStore, log: ReadonlyArray<ReturnType<typeof campaignSearchState>["experimentLog"][number]>, memoryHint?: string, compliance?: ComplianceConfig): Record<string, unknown> | undefined {
  const unevaluated = log.filter((entry) => entry.unevaluated).slice(-8);
  if (!unevaluated.length) return undefined;
  const lastPreflight = [...store.eventsByType("preflight.evaluator.completed").map((event) => ({ ok: true, event })), ...store.eventsByType("preflight.evaluator.failed").map((event) => ({ ok: false, event }))]
    .sort((left, right) => String((left.event.payload as { at?: unknown }).at ?? "").localeCompare(String((right.event.payload as { at?: unknown }).at ?? ""))).at(-1);
  return {
    notice: UNEVALUATED_NOTICE,
    instruction: "These ideas were NOT evaluated. If failureKind is infra, the evaluator could not run; Evidra re-checks the pre-flight and retries them once, so do not propose a dependency or environment change yourself and do not stop. Keep proposing new hypotheses; you may re-propose an unevaluated idea. Read outputTail for the real cause before explaining a failure.",
    ...(memoryHint ? { evaluatorMemoryCap: memoryHint } : {}),
    ...(unevaluated.some((entry) => entry.resource) ? { resourceExceeded: `Attempts with failureKind "resource" exceeded the evaluator memory cap${memoryHint ? ` of ${memoryHint}` : ""}. They were never scored: reduce the patch's memory use or ask for a larger cap. They are not refuted ideas and not dependency failures.` } : {}),
    ...(unevaluated.some((entry) => entry.complianceRejected) ? { complianceDeclaration: { why: "Attempts with failureKind \"compliance_rejected\" were refused by the compliance gate before any evaluator ran. They are not evaluator failures, not infrastructure, not refuted, and not counted as attempts. Re-propose the idea with the declarations below on its theoryCard.", ...complianceDeclarationGuidance(compliance, [...new Set(unevaluated.flatMap((entry) => entry.complianceRejected ? (store.experiments().find((candidate) => candidate.id === entry.experimentId)?.payload as { missingComplianceFields?: string[] } | undefined)?.missingComplianceFields ?? ["dataAccess"] : []))]) } } : {}),
    evaluatorPreflight: lastPreflight ? { passed: lastPreflight.ok, at: (lastPreflight.event.payload as { at?: unknown }).at ?? null } : null,
    attempts: unevaluated.map((entry) => ({ experimentId: entry.experimentId, idea: entry.idea, status: entry.status, ...entry.failure })),
  };
}

/**
 * Pre-flight: create a throwaway worktree from the champion and run EVERY declared command a cycle can run
 * (smoke, reduced validation, evaluator when there is no reduced command or execution.preflightFull, holdout)
 * through the same stage runner, environment and metric parsing the real stage uses, requiring a parsable
 * metric from each. All failures are listed together, before any director cycle is spent. Cached per
 * (competition.json hash, command); a changed config re-runs everything.
 */
async function runEvaluatorPreflight(adapter: ReturnType<typeof activeCompetition>, options: { force?: boolean } = {}): Promise<{ ok: boolean; reason: string; cached?: boolean; evidence?: FailureEvidence; results?: PreflightCommandResult[] }> {
  const config = adapter.config;
  if (config.execution?.evaluatorPreflight === false) return { ok: true, reason: "evaluator pre-flight disabled by execution.evaluatorPreflight", cached: true };
  const metricName = config.metric.name;
  const plan = planPreflightCommands(config);
  const fingerprint = createHash("sha256").update(JSON.stringify(config)).digest("hex").slice(0, 16);
  const commandKey = (entry: PreflightCommand) => createHash("sha256").update(JSON.stringify([entry.name, entry.command])).digest("hex").slice(0, 16);
  const cached = new Map<string, PreflightCommandResult>();
  if (!options.force) {
    const cacheStore = new ResearchStore(statePath);
    try {
      const events = [...cacheStore.eventsByType("preflight.command.completed"), ...cacheStore.eventsByType("preflight.command.failed")]
        .sort((left, right) => String((left.payload as { at?: string }).at ?? "").localeCompare(String((right.payload as { at?: string }).at ?? "")));
      const latest = new Map<string, { ok: boolean; metric?: number; seconds?: number }>();
      for (const event of events) {
        const payload = event.payload as { fingerprint?: string; key?: string; ok?: boolean; metric?: number; seconds?: number };
        if (payload.fingerprint === fingerprint && payload.key) latest.set(payload.key, { ok: payload.ok === true, metric: payload.metric, seconds: payload.seconds });
      }
      for (const entry of plan) {
        const hit = latest.get(commandKey(entry));
        if (hit?.ok) cached.set(entry.name, { name: entry.name, command: entry.command, ok: true, cached: true, seconds: hit.seconds ?? 0, ...(hit.metric !== undefined ? { metric: hit.metric } : {}) });
      }
    } finally { cacheStore.close(); }
    if (plan.length && cached.size === plan.length) return { ok: true, reason: "evaluator pre-flight already passed for this competition.json", cached: true, results: [...cached.values()] };
  }
  const id = `preflight_${Date.now()}`;
  const results: PreflightCommandResult[] = [];
  const policy = resolveLaunchPolicy(config.launch);
  let worktree: string | undefined;
  try {
    worktree = await ensureWorktree(root, root, id);
    await seedFromParent(worktree, id, "");
    stageDeclaredExperimentData(worktree, config.execution?.dataPaths ?? [], adapter.workspacePath(root), config.execution?.supportFiles ?? []);
    const cwd = join(worktree, relative(root, adapter.workspacePath(root)));
    const manifest = createExperimentManifest({
      id, hypothesisId: "preflight", gitCommit: "preflight", datasetVersion: config.datasetRevision,
      timeoutMinutes: config.evaluatorTimeoutMinutes, environment: rememberedEnvironment(stateDirectory),
    }, config);
    const executor = executorFor("local", root);
    for (const entry of plan) {
      const hit = cached.get(entry.name);
      if (hit) { results.push(hit); continue; }
      const command = [...entry.command];
      let run: { exitCode: number | null; stdout: string; stderr: string; seconds: number; metric?: number; failureClass?: string; command?: string[] };
      try {
        if (entry.name === "holdout") {
          const outcome = await holdoutRun(cwd, command, prepareExperimentEnvironment(manifest, cwd), metricName, config.evaluatorTimeoutMinutes);
          run = { exitCode: outcome.result.exitCode === 0 && outcome.metric === undefined ? 65 : outcome.result.exitCode, stdout: outcome.result.stdout, stderr: outcome.metric === undefined && outcome.result.exitCode === 0 ? `${outcome.result.stderr}\nMissing finite declared metric: ${metricName}` : outcome.result.stderr, seconds: (outcome.result.durationMs ?? 0) / 1000, metric: outcome.metric };
        } else {
          const result = await runReducedValidation(executor, manifest, cwd, command, metricName);
          const metric = result.metrics[metricName];
          run = { exitCode: result.exitCode, stdout: result.stdout ?? "", stderr: result.stderr ?? "", seconds: result.durationSeconds ?? 0, metric: result.status === "completed" && typeof metric === "number" && Number.isFinite(metric) ? metric : undefined, failureClass: result.failureClass, command: result.command };
        }
      } catch (error) {
        run = { exitCode: 127, stdout: "", stderr: error instanceof Error ? error.message : String(error), seconds: 0 };
      }
      if (typeof run.metric === "number") { results.push({ name: entry.name, command: entry.command, ok: true, seconds: run.seconds, metric: run.metric }); continue; }
      const evidence = captureFailureEvidence({ stage: `preflight:${entry.name}`, command: run.command ?? command, exitCode: run.exitCode, stdout: run.stdout, stderr: run.stderr, durationSeconds: run.seconds, failureClass: run.failureClass, policy });
      results.push({ name: entry.name, command: entry.command, ok: false, seconds: run.seconds, evidence: { exitCode: evidence.exitCode, kind: evidence.kind, reason: evidence.reason, outputTail: evidence.outputTail } });
    }
  } catch (error) {
    const message = `could not prepare the pre-flight worktree: ${error instanceof Error ? error.message : String(error)}`;
    for (const entry of plan.slice(results.length)) results.push({ name: entry.name, command: entry.command, ok: false, seconds: 0, evidence: { exitCode: 127, kind: "infra", reason: message, outputTail: message } });
  } finally {
    if (worktree) {
      await runProcess(["git", "worktree", "remove", "--force", worktree], root, 60_000).catch(() => undefined);
      rmSync(worktree, { recursive: true, force: true });
    }
  }
  const store = new ResearchStore(statePath);
  try {
    const at = new Date().toISOString();
    for (const entry of plan) {
      const result = results.find((candidate) => candidate.name === entry.name);
      if (!result || result.cached) continue;
      store.appendEvent(result.ok ? "preflight.command.completed" : "preflight.command.failed", { fingerprint, at, key: commandKey(entry), name: entry.name, ok: result.ok, seconds: result.seconds, ...(result.metric !== undefined ? { metric: result.metric } : {}), ...(result.evidence ? { evidence: result.evidence } : {}) });
    }
    const report = formatPreflightReport(results, metricName);
    const failures = results.filter((entry) => !entry.ok);
    if (!failures.length) {
      store.appendEvent("preflight.evaluator.completed", { fingerprint, at, commands: results.map((entry) => ({ name: entry.name, seconds: entry.seconds, metric: entry.metric ?? null })) });
      return { ok: true, reason: `evaluator pre-flight passed (${results.length} command${results.length === 1 ? "" : "s"})\n${report}`, results };
    }
    const first = failures[0]!;
    const evidence = captureFailureEvidence({ stage: `preflight:${first.name}`, command: first.command, exitCode: first.evidence?.exitCode ?? null, stderr: first.evidence?.outputTail, policy });
    store.appendEvent("preflight.evaluator.failed", { fingerprint, at, evidence, failures: failures.map((entry) => ({ name: entry.name, command: entry.command, evidence: entry.evidence })) });
    const reason = [
      `Evaluator pre-flight failed: ${failures.length} of ${results.length} declared command${results.length === 1 ? "" : "s"} could not produce a parsable ${metricName} in a fresh worktree, so cycles that run them would be wasted.`,
      report,
      ...failures.map((entry) => [
        `--- ${entry.name} FAILED`,
        `command: ${entry.command.join(" ")}`,
        `exit code: ${entry.evidence?.exitCode ?? "n/a"} (${entry.evidence?.kind === "infra" ? "infrastructure" : "no metric"}: ${entry.evidence?.reason})`,
        `last output:\n${entry.evidence?.outputTail || "(no output)"}`,
      ].join("\n")),
      "Fix: add the git-ignored paths the commands need (for example .venv, runs, data) to execution.worktreeLinks (symlinked into each worktree) or execution.dataPaths (copied), make every smoke/holdout command print a `" + metricName + "` line, then rerun `evidra launch evaluator-preflight`.",
    ].join("\n");
    return { ok: false, reason, evidence, results };
  } finally { store.close(); }
}

/**
 * Run one experiment process. Whatever happens inside it, a non-zero exit leaves an
 * `experiment.evaluator.failure` event: when the child recorded none (it died before or outside a
 * stage that captures evidence: feasibility check, repair, crash), the child's own stdout/stderr tail is
 * captured here so the ledger and the director never see "failed" without a command, exit code and output.
 */
async function withFailureEvidence<T extends { exitCode: number; stdout?: string; stderr?: string }>(experimentId: string, run: () => Promise<T>): Promise<T> {
  const countFor = (): number => {
    const store = new ResearchStore(statePath);
    try { return store.eventsByType("experiment.evaluator.failure").filter((event) => (event.payload as { experimentId?: unknown }).experimentId === experimentId).length; } finally { store.close(); }
  };
  const before = countFor();
  const result = await run();
  if (result.exitCode === 0 || result.exitCode === TRAINING_DEFERRED_EXIT || countFor() > before) return result;
  const store = new ResearchStore(statePath);
  try {
    const script = process.argv[1] ?? "evidra";
    const evidence = recordFailureEvidence(store, activeCompetition().config, experimentId, "run", { command: [process.execPath, script, "experiment", "run", experimentId], exitCode: result.exitCode, stdout: result.stdout, stderr: result.stderr });
    console.log(`Experiment ${experimentId}: no stage recorded failure evidence; captured from the run output. ${failureReason(evidence, 4)}`);
  } finally { store.close(); }
  return result;
}

/** Run an experiment stage; one infrastructure failure is retried once after a fresh pre-flight passes. */
async function withInfraRetry<T extends { exitCode: number; stdout?: string; stderr?: string }>(experimentId: string, runOnce: () => Promise<T>): Promise<T> {
  const run = () => withFailureEvidence(experimentId, runOnce);
  const first = await run();
  if (first.exitCode === 0 || first.exitCode === TRAINING_DEFERRED_EXIT) return first;
  const store = new ResearchStore(statePath);
  let retry = false;
  try {
    const evidence = experimentFailureEvidence(store, experimentId);
    const retried = store.eventsByType("experiment.infra.retry").some((event) => (event.payload as { experimentId?: unknown }).experimentId === experimentId);
    retry = evidence?.kind === "infra" && !retried;
    if (retry) store.appendEvent("experiment.infra.retry", { experimentId, reason: evidence?.reason ?? "", exitCode: evidence?.exitCode ?? null });
  } finally { store.close(); }
  if (!retry) return first;
  const check = await runEvaluatorPreflight(activeCompetition(), { force: true });
  const outcomeStore = new ResearchStore(statePath);
  outcomeStore.appendEvent(check.ok ? "experiment.infra.retry_started" : "experiment.infra.retry_blocked", { experimentId, reason: check.ok ? check.reason : check.reason.slice(0, 1500) });
  outcomeStore.close();
  if (!check.ok) { console.log(`Experiment ${experimentId}: infrastructure failure not retried; pre-flight still failing.\n${check.reason}`); return first; }
  console.log(`Experiment ${experimentId}: infrastructure failure, pre-flight passes now; retrying once.`);
  return run();
}

const trainingCommand = program.command("training").description("Long training jobs: list, advance (resume/collect), show a log, cancel");
trainingCommand.command("list").option("--json", "machine-readable").description("In-flight and finished training jobs with elapsed time and ETA").action((options: { json?: boolean }) => {
  const states = advanceTraining(root);
  const briefs = new Map(trainingBriefs(root).map((brief) => [brief.experimentId, brief]));
  if (options.json) { console.log(JSON.stringify(states.map((state) => ({ experimentId: state.experimentId, status: state.status, elapsedMinutes: Math.round(trainingElapsedSeconds(state) / 60), resumes: state.resumes, brief: briefs.get(state.experimentId) ?? null, failure: state.failure ?? null })), null, 2)); return; }
  if (!states.length) { console.log("No training jobs."); return; }
  for (const state of states) {
    const brief = briefs.get(state.experimentId);
    console.log(`${state.experimentId}  ${state.status}  ${Math.round(trainingElapsedSeconds(state) / 60)}m/${state.timeoutMinutes}m  resumes ${state.resumes}${brief?.etaMinutes != null ? `  eta ${brief.etaMinutes}m` : ""}${brief?.waitingForGpu ? "  waiting for GPU" : ""}${state.failure ? `  FAILED ${state.failure.cls}: ${state.failure.reason}` : ""}`);
  }
});
trainingCommand.command("advance").description("Start queued jobs, resume vanished ones and detect finished ones (the campaign does this every cycle)").action(() => {
  for (const state of advanceTraining(root)) console.log(`${state.experimentId}  ${state.status}`);
});
trainingCommand.command("log <experimentId>").option("--lines <n>", "tail length", "40").description("Tail of a training job log").action((experimentId: string, options: { lines: string }) => { console.log(trainingLogTail(root, experimentId, Number(options.lines) || 40)); });
trainingCommand.command("resume <experimentId>").description("Re-queue a suspended training job; it restarts from its checkpoint").action((experimentId: string) => { const state = resumeSuspendedTraining(root, experimentId); console.log(state ? `${experimentId}: ${state.status}` : `No training job ${experimentId}.`); });
trainingCommand.command("cancel <experimentId>").description("Stop a training job and mark it cancelled").action((experimentId: string) => { const state = cancelTraining(root, experimentId); console.log(state ? `${experimentId}: ${state.status}` : `No training job ${experimentId}.`); });

program.command("handoff").description("Write .sota/HANDOFF.json and .sota/FINAL_REPORT.md from the durable state (champion, evidence, jobs, open hypotheses, next 5 actions)")
  .option("--print", "print the report instead of only the paths").option("--json", "with --print, print HANDOFF.json").option("--reason <reason>", "recorded reason", "manual")
  .action((options: { print?: boolean; json?: boolean; reason: string }) => {
    const written = writeHandoff({ root, stateDirectory, statePath, reason: options.reason });
    if (!written.handoff) throw new Error(`Could not write the handoff: ${written.error}`);
    if (options.print) console.log(options.json ? JSON.stringify(written.handoff, null, 2) : readFileSync(finalReportPath(stateDirectory), "utf8"));
    else console.log(`${handoffPath(stateDirectory)}\n${finalReportPath(stateDirectory)}`);
  });
program.command("resume").description("Continue a campaign from its handoff alone")
  .option("--from-handoff", "read .sota/HANDOFF.json, resume suspended training jobs, reopen the campaign and start the controller").option("--extend <duration>", "add time to the budget (for example 2h) when the campaign ended on its ceiling or by wind-down").option("--dry-run", "show the plan only")
  .action(async (options: { fromHandoff?: boolean; extend?: string; dryRun?: boolean }) => {
    if (!options.fromHandoff) throw new Error("Use `evidra resume --from-handoff`. (Per-mode resume: `evidra challenge resume`.)");
    const plan = resumeFromHandoff({ stateDirectory, statePath, extendMinutes: options.extend ? durationMinutes(options.extend) : undefined, dryRun: options.dryRun });
    console.log(`Handoff ${plan.handoff.writtenAt} (${plan.handoff.reason})\nSuspended jobs ${options.dryRun ? "to resume" : "resumed"}: ${plan.resumedJobs.join(", ") || "none"}\nCampaign: ${plan.campaignActions.join("; ") || "unchanged"}\nStart command: evidra ${plan.command.join(" ")}`);
    if (options.dryRun) return;
    const script = process.argv[1];
    if (!script) throw new Error("Unable to locate the Evidra CLI entrypoint.");
    const result = await runProcess([process.execPath, script, ...plan.command], root, 7 * 24 * 60 * 60_000, (stream, chunk) => { (stream === "stderr" ? process.stderr : process.stdout).write(chunk); });
    process.exitCode = result.exitCode;
  });

const launch = new Command("launch").description("Launch-path safety: preflight the exact launch chain, show or clear a systemic halt, check candidate readiness");
launch.command("preflight").description("Run the configured no-op preflight through the launch chain now (ignores the cache)").action(async () => {
  const adapter = activeCompetition();
  const store = new ResearchStore(statePath);
  store.appendEvent("launch.preflight.invalidated", { at: new Date(0).toISOString() });
  store.close();
  const environment = safeWorkerEnvironment({ ...(adapter.config.execution?.environment ?? {}) });
  const result = await runLaunchPreflight({ ...adapter.config, launch: { ...adapter.config.launch, preflightTtlMinutes: 0 } }, environment, adapter.workspacePath(root));
  console.log(`${result.ok ? "OK" : "FAILED"}: ${result.reason}`);
  if (result.output.trim()) console.log(result.output.trim());
  if (!result.ok) process.exitCode = 1;
});
launch.command("evaluator-preflight").description("Run every declared command (smoke, reduced validation, evaluator if no reduced command or execution.preflightFull, holdout) in a throwaway worktree from the champion and require a parsable metric from each").action(async () => {
  const result = await runEvaluatorPreflight(activeCompetition(), { force: true });
  console.log(`${result.ok ? "OK" : "FAILED"}: ${result.reason}`);
  if (!result.ok) process.exitCode = 1;
});
launch.command("status").description("Show halt state, recent launch failures and candidate readiness").option("--json", "machine-readable").action((options: { json?: boolean }) => {
  const adapter = activeCompetition();
  const store = new ResearchStore(statePath);
  try {
    const halt = launchHalt();
    const failures = store.eventsByType("experiment.launch.failure").slice(-10).map((event) => event.payload as RecordedFailure & { stage?: string; reason?: string });
    const waiting = store.experiments().filter((entry) => ["proposed", "waiting"].includes(String((entry.payload as { status?: unknown }).status))).map((entry) => {
      const hypothesisId = (entry.payload as { hypothesisId?: unknown }).hypothesisId;
      const hypothesis = store.hypotheses().find((candidate) => candidate.id === hypothesisId)?.payload;
      return { experimentId: entry.id, readiness: launchReadiness(adapter.config, hypothesis) };
    });
    if (options.json) { console.log(JSON.stringify({ halt: halt ?? null, failures, waiting }, null, 2)); return; }
    console.log(halt ? `HALTED since ${halt.at}: ${halt.reason}` : "Launches enabled.");
    for (const failure of failures) console.log(`  ${failure.at} ${failure.experimentId} ${failure.kind}: ${failure.reason ?? failure.signature}`);
    for (const entry of waiting) console.log(`  ${entry.experimentId}: ${entry.readiness.ready ? "ready" : `waiting for ${entry.readiness.pending.map((item) => item.waitingFor).join("; ")}`}`);
  } finally {
    store.close();
  }
});
launch.command("clear").description("Lift a systemic launch halt after fixing the launch path").action(() => {
  rmSync(launchHaltPath(), { force: true });
  const store = new ResearchStore(statePath);
  store.appendEvent("launch.halt.cleared", { at: new Date().toISOString() });
  store.close();
  console.log("Launch halt cleared.");
});
program.addCommand(launch);
program.command("supervise")
  .description("Long-lived supervisor over all lanes: launches ready work, restarts stuck workers from their checkpoint, parks and retries exit-75 work, and rebalances toward lanes with ratchet wins while keeping technique families diverse")
  .option("--workers <n>", "concurrent experiment workers", "2")
  .option("--stall-minutes <minutes>", "no heartbeat for this long means a worker is stuck", "30")
  .option("--max-restarts <n>", "restarts per worker before it is retired and escalated", "2")
  .option("--interval-seconds <seconds>", "tick interval", "30")
  .option("--parked-backoff-minutes <minutes>", "wait before retrying parked work", "10")
  .option("--exit-when-idle", "stop once nothing is queued, parked-ready or running")
  .option("--max-minutes <minutes>", "stop after this long (workers are left to finish)")
  .action(async (options: { workers: string; stallMinutes: string; maxRestarts: string; intervalSeconds: string; parkedBackoffMinutes: string; exitWhenIdle?: boolean; maxMinutes?: string }) => {
    const adapter = activeCompetition();
    const policy: Partial<SupervisorPolicy> = { workers: Math.max(1, Number(options.workers) || 1), stallMinutes: Number(options.stallMinutes), maxRestarts: Number(options.maxRestarts), parkedBackoffMinutes: Number(options.parkedBackoffMinutes), wildQuota: adapter.config.ideation?.wildQuota ?? 0.2 };
    const logDir = join(stateDirectory, "supervisor");
    mkdirSync(logDir, { recursive: true });
    const workers = new Map<string, { child: ReturnType<typeof spawn>; worker: LiveWorker; settled: Promise<number | null> }>();
    const finished = new Set<string>();
    const started = Date.now();
    const record = (type: string, payload: Record<string, unknown>) => { const store = new ResearchStore(statePath); store.appendEvent(type, payload); store.close(); };
    const wildExperiments = new Set<string>();
    const launchWorker = (experimentId: string, lane: string, restarts: number, reason: string) => {
      const store = new ResearchStore(statePath);
      const status = (store.experiments().find((entry) => entry.id === experimentId)?.payload as { status?: unknown; reducedRunId?: unknown } | undefined);
      store.close();
      // Checkpoint: a completed screen resumes at the full stage instead of re-screening.
      const args = ["experiment", "run", experimentId, ...(status?.status === "screened" && typeof status.reducedRunId === "string" ? ["--skip-reduced"] : [])];
      const out = openSync(join(logDir, `${experimentId}.log`), "a");
      const child = spawn(process.execPath, [process.argv[1], ...args], { cwd: root, detached: true, stdio: ["ignore", out, out], env: process.env });
      closeSync(out);
      const worker: LiveWorker = { experimentId, lane, startedAt: new Date().toISOString(), restarts };
      const settled = new Promise<number | null>((resolveExit) => child.on("exit", (code) => { worker.exited = { code, at: new Date().toISOString() }; resolveExit(code); }));
      workers.set(experimentId, { child, worker, settled });
      record("supervisor.launched", { experimentId, lane, restarts, reason, pid: child.pid, args, wild: wildExperiments.has(experimentId) });
      console.log(`launch ${experimentId} [${lane}] ${reason}`);
    };
    const stopWorker = async (experimentId: string) => {
      const entry = workers.get(experimentId);
      if (!entry || entry.worker.exited) return;
      // Our own child's process group only.
      try { process.kill(-entry.child.pid!, "SIGTERM"); } catch { /* already gone */ }
      await Promise.race([entry.settled, new Promise((resolveWait) => setTimeout(resolveWait, 10_000))]);
      if (!entry.worker.exited) try { process.kill(-entry.child.pid!, "SIGKILL"); } catch { /* gone */ }
      await entry.settled;
    };
    const warned = new Set<string>();
    while (true) {
      // Settle exited workers: 0 done, 75 parked (retried after backoff), anything else failed after its own repair loop.
      for (const [experimentId, entry] of [...workers]) {
        if (!entry.worker.exited) continue;
        const code = entry.worker.exited.code;
        workers.delete(experimentId);
        if (code === 75) record("supervisor.parked", { experimentId, at: entry.worker.exited.at });
        else { finished.add(experimentId); record("supervisor.worker.exited", { experimentId, exitCode: code }); }
        console.log(`${experimentId} exited ${code}${code === 75 ? " (parked; will retry)" : ""}`);
      }
      const store = new ResearchStore(statePath);
      const hypotheses = new Map(store.hypotheses().map((entry) => [entry.id, entry.payload]));
      const parked = new Map<string, string>();
      for (const event of store.eventsByTypes(["supervisor.parked", "experiment.dependency.waiting"])) parked.set(String((event.payload as { experimentId?: unknown }).experimentId), event.createdAt ?? new Date().toISOString());
      const queue: QueuedExperiment[] = store.experiments().filter((entry) => (entry.payload as { status?: unknown }).status === "proposed" && !finished.has(entry.id)).map((entry) => {
        const hypothesis = hypotheses.get(String((entry.payload as { hypothesisId?: unknown }).hypothesisId)) as { title?: string; formulationFamily?: string; mechanism?: string; theoryCard?: { origin?: unknown } } | undefined;
        const wild = hypothesis?.theoryCard?.origin === "wild";
        if (wild) wildExperiments.add(entry.id);
        return { experimentId: entry.id, wild, lane: classifyTechnique({ family: hypothesis?.formulationFamily, title: hypothesis?.title, mechanism: hypothesis?.mechanism }), ready: launchReadiness(adapter.config, hypothesis).ready, ...(parked.has(entry.id) ? { parkedAt: parked.get(entry.id) } : {}) };
      });
      const heartbeats = new Map<string, string>();
      for (const event of store.eventsByType("run.heartbeat")) { const payload = event.payload as { experimentId?: string; heartbeatAt?: string }; if (payload.experimentId && payload.heartbeatAt) heartbeats.set(payload.experimentId, payload.heartbeatAt); }
      const history = store.eventsByType("supervisor.launched").map((event) => ({ experimentId: String((event.payload as { experimentId?: unknown }).experimentId), lane: String((event.payload as { lane?: unknown }).lane), at: event.createdAt ?? "", wild: (event.payload as { wild?: unknown }).wild === true }));
      store.close();
      const live = [...workers.values()].map(({ worker }) => ({ ...worker, ...(heartbeats.has(worker.experimentId) ? { lastHeartbeatAt: heartbeats.get(worker.experimentId) } : {}) }));
      const decision = planSupervisorTick({ queue, workers: live, ledger: readImprovementLedger(stateDirectory), history, now: Date.now(), policy });
      for (const warning of decision.warnings) if (!warned.has(warning)) { warned.add(warning); record("supervisor.diversity.warning", { warning, ...(decision.wild ? { wild: decision.wild } : {}) }); console.log(warning); }
      for (const { experimentId, reason } of decision.restart) {
        const entry = workers.get(experimentId)!;
        await stopWorker(experimentId);
        workers.delete(experimentId);
        record("supervisor.restarted", { experimentId, reason, restarts: entry.worker.restarts + 1 });
        launchWorker(experimentId, entry.worker.lane, entry.worker.restarts + 1, `restart: ${reason}`);
      }
      for (const { experimentId, reason } of decision.retire) {
        await stopWorker(experimentId);
        workers.delete(experimentId);
        finished.add(experimentId);
        const retireStore = new ResearchStore(statePath);
        const entry = retireStore.experiments().find((candidate) => candidate.id === experimentId);
        if (entry) retireStore.saveExperiment({ id: experimentId, payload: { ...(entry.payload as Record<string, unknown>), status: "proposed", escalated: reason } });
        retireStore.close();
        writeEscalation(stateDirectory, { experimentId, stage: "supervisor", reason, violations: [], evidence: { signature: "stuck-worker", reason, exitCode: null, stderrTail: tail(existsSync(join(logDir, `${experimentId}.log`)) ? readFileSync(join(logDir, `${experimentId}.log`), "utf8") : "", 20) } });
        record("supervisor.retired", { experimentId, reason });
        console.log(`retire ${experimentId}: ${reason} (escalated)`);
      }
      for (const { experimentId, lane, reason } of decision.launch) launchWorker(experimentId, lane, 0, reason);
      const idle = workers.size === 0 && !queue.some((entry) => entry.ready && !finished.has(entry.experimentId));
      if (options.exitWhenIdle && idle) { console.log("Supervisor idle; exiting."); break; }
      if (options.maxMinutes && Date.now() - started > Number(options.maxMinutes) * 60_000) { console.log("Supervisor time budget reached; leaving workers to finish."); break; }
      await new Promise((resolveTick) => setTimeout(resolveTick, Math.max(1, Number(options.intervalSeconds)) * 1000));
    }
  });
experiment.command("abandon")
  .argument("<ids...>", "experiment identifiers")
  .requiredOption("--reason <reason>", "why the run was stopped (kept on record)")
  .description("Mark interrupted or superseded local experiments as abandoned so they are not counted as attempts or recovered as stale")
  .action((ids: string[], options: { reason: string }) => {
    const store = new ResearchStore(statePath);
    try {
      for (const id of ids) {
        const entry = store.experiments().find((candidate) => candidate.id === id);
        if (!entry) { console.log(`${id}: not found`); continue; }
        const status = (entry.payload as { status?: unknown }).status;
        if (status === "completed") { console.log(`${id}: completed; left unchanged`); continue; }
        store.saveExperiment({ id, payload: { ...(entry.payload as Record<string, unknown>), status: "abandoned", abandonedReason: options.reason, abandonedAt: new Date().toISOString(), previousStatus: status ?? null } });
        store.appendEvent("experiment.abandoned", { experimentId: id, reason: options.reason, previousStatus: status ?? null });
        console.log(`${id}: abandoned (was ${String(status)})`);
      }
    } finally {
      store.close();
    }
  });
experiment.command("reconcile")
  .argument("<id>", "experiment identifier")
  .description("Release a remote quarantine only when every allocation has durable termination evidence")
  .option("--cancel-container", "remove unresolved owned Docker workers and their anonymous volumes before reconciliation")
  .option("--cancel-modal", "stop a uniquely owned ephemeral Modal app before verifying termination")
  .action(async (id: string, options: { cancelContainer?: boolean; cancelModal?: boolean }) => {
    const result = await reconcileRemoteExperiment(statePath, root, id, { cancelContainer: options.cancelContainer, cancelModal: options.cancelModal });
    if (!result.released) throw new Error(`Experiment ${id} has no complete terminal allocation evidence; quarantine remains in place.`);
    console.log(`Experiment ${id}: remote termination reconciled; no measurements were imported.`);
  });
experiment.command("implement")
  .argument("<id>", "experiment identifier")
  .description("Implement a proposed experiment in its isolated worktree without running its evaluator")
  .requiredOption("--model <model>", "explicit implementation model")
  .option("--provider <provider>", "codex, claude, or local", "codex")
  .option("--thinking <level>", "implementation reasoning effort", "high")
  .action(async (id: string, options: { model: string; provider: string; thinking: string }) => {
    if (!["codex", "claude", "local"].includes(options.provider)) throw new Error("Implementation provider must be codex, claude, or local.");
    const store = new ResearchStore(statePath);
    const entry = store.experiments().find(candidate => candidate.id === id);
    if (!entry) { store.close(); throw new Error(`Experiment not found: ${id}`); }
    const manifest = ExperimentManifestSchema.parse(entry.payload);
    const hypothesis = store.hypotheses().find(candidate => candidate.id === manifest.hypothesisId)?.payload;
    store.close();
    const adapter = activeCompetition();
    await implementCampaignHypothesis(root, id, hypothesis, manifest, {
      provider: options.provider as "codex" | "claude" | "local", model: options.model,
      thinking: options.thinking, limitPolicy: "stop",
      protectedCommands: [adapter.config.evaluator.command],
      workspaceRelativePath: relative(root, adapter.workspacePath(root)),
    });
    console.log(`Experiment ${id} implementation staged; evaluator has not run.`);
  });
experiment.command("run")
  .argument("<id>", "experiment identifier")
  .option("--reduced-only", "stop after the reduced validation gate and persist its metric")
  .option("--skip-reduced", "reuse a previously completed reduced screening stage")
  .action(async (id: string, options: { reducedOnly?: boolean; skipReduced?: boolean }) => {
    if (options.reducedOnly && options.skipReduced) throw new Error("Choose either --reduced-only or --skip-reduced, not both.");
    const adapter = activeCompetition();
    const store = new ResearchStore(statePath);
    const entry = store.experiments().find((candidate) => candidate.id === id);
    if (!entry) { store.close(); throw new Error(`Experiment ${id} is not registered. Run: evidra experiment propose`); }
    const entryPayload = entry.payload as Record<string, unknown>;
    const allocation = store.remoteExecutionState(id);
    if (allocation.recorded && !allocation.confirmed) { store.close(); throw new Error(`Experiment ${id} has unconfirmed remote allocations; reconcile them before replay.`); }
    if (entryPayload.remoteReconciliationRequired === true) { store.close(); throw new Error(`Experiment ${id} requires remote reconciliation before replay.`); }
    const replay = experimentReplayDecision(entryPayload.status);
    if (!replay.allowed) { store.close(); throw new Error(replay.reason); }
    if (options.skipReduced && (entryPayload.status !== "screened" || typeof entryPayload.reducedRunId !== "string")) {
      store.close();
      throw new Error("--skip-reduced requires a durable completed reduced screening for this experiment.");
    }
    const manifest = ExperimentManifestSchema.parse(entry.payload);
    const declaredPrimaryMetric = manifest.evaluation.metrics[0];
    const primaryMetricName = declaredPrimaryMetric?.name ?? adapter.config.metric.name;
    const primaryMetricDirection = declaredPrimaryMetric?.direction ?? adapter.config.metric.direction;
    const declaredSecondaryMetrics = manifest.evaluation.metrics.slice(1);
    const validationPathsForRun = validationPaths();
    if (readValidationPolicyLock(validationPathsForRun.lock)?.locked) {
      const verifiedLock = assertValidationPolicy(validationPathsForRun.policy, validationPathsForRun.lock);
      store.appendEvent("validation.policy.verified", { experimentId: id, lockPath: validationPathsForRun.lock, checksum: verifiedLock.checksum });
    }
    let executionPlan: ExecutionStage[] = Array.isArray((entry.payload as { executionPlan?: unknown }).executionPlan)
      ? (entry.payload as { executionPlan: ExecutionStage[] }).executionPlan
      : createExecutionPlan(manifest);
    const hypothesis = store.hypotheses().find((candidate) => candidate.id === manifest.hypothesisId);
    const campaignBudget = store.campaign() as { gpuBudgetHours?: unknown } | undefined;
    const gpuBudget = typeof campaignBudget?.gpuBudgetHours === "number" ? campaignBudget.gpuBudgetHours : 0;
    const currentHypothesisPayload = hypothesis?.payload as { computeCostGpuHours?: unknown } | undefined;
    const currentRequestedGpuHours = typeof currentHypothesisPayload?.computeCostGpuHours === "number" ? currentHypothesisPayload.computeCostGpuHours : 0;
    const currentGpuLabel = manifest.resources.gpu ?? (manifest.resources.executor === "modal" && currentRequestedGpuHours > 0 ? "modal-default" : undefined);
    if (gpuBudget > 0 && currentGpuLabel) {
      const usedGpuHours = observedGpuHours(store.runAttempts(), store.experiments(), store.hypotheses());
      const reservation = store.reserveComputeBudget({ experimentId: id, budgetGpuHours: gpuBudget, usedGpuHours, requestedGpuHours: currentRequestedGpuHours, gpu: currentGpuLabel });
      const budgetDecision = { allowed: reservation.allowed, limited: true, budgetGpuHours: gpuBudget, usedGpuHours, requestedGpuHours: currentRequestedGpuHours, remainingGpuHours: reservation.remainingGpuHours, reason: reservation.reason };
      store.appendEvent("compute.budget.checked", { experimentId: id, ...budgetDecision });
      if (!budgetDecision.allowed) {
        store.saveExperiment({ id, payload: { ...(entry.payload as Record<string, unknown>), status: "blocked", executionPlan, computeBudget: budgetDecision } });
        store.close();
        throw new Error(`Experiment ${id} blocked by the campaign GPU budget: ${budgetDecision.reason}. Increase --gpu-budget or choose a CPU/reduced-cost route.`);
      }
    }
    // A replication has no implementation of its own: it must re-evaluate its
    // parent's pinned code, never a clean HEAD checkout that silently drops the
    // candidate change and "replicates" the baseline instead.
    // Direct CLI proposal/run must honor the same source pins as autonomous
    // execution. A fresh HEAD worktree is not the declared verify-only subject.
    const existingImplementationEvents = store.eventsByType("experiment.implementation.completed");
    const alreadyImplemented = existingImplementationEvents.some((event) => {
      const experimentId = (event.payload as { experimentId?: unknown }).experimentId;
      return experimentId === id || (Boolean(manifest.parent) && experimentId === manifest.parent);
    });
    if (manifest.implementationMode === "verify" && !alreadyImplemented) {
      await implementCampaignHypothesis(root, id, hypothesis?.payload, manifest, {
        provider: "codex", model: "", thinking: "low",
        workspaceRelativePath: relative(root, adapter.workspacePath(root)),
      });
    }
    const implementationEvents = store.eventsByType("experiment.implementation.completed").reverse();
    const implementationFor = (experimentId: string | undefined) => experimentId ? implementationEvents.find((event) => (event.payload as { experimentId?: unknown } | undefined)?.experimentId === experimentId) : undefined;
    const implementationEvent = implementationFor(id) ?? (manifest.parent ? implementationFor(manifest.parent) : undefined);
    let pinnedWorktree: string | undefined;
    if (implementationEvent) {
      const payload = implementationEvent.payload as Partial<ImplementationSnapshot>;
      const snapshot = payload && typeof payload.worktree === "string" && payload.files && typeof payload.files === "object"
        ? { worktree: payload.worktree, files: payload.files as Record<string, string> }
        : undefined;
      const invalidFiles = snapshot && Object.keys(snapshot.files).length > 0 && Object.values(snapshot.files).every((hash) => typeof hash === "string");
      const mismatches = snapshot && invalidFiles ? verifyImplementationSnapshot(snapshot) : ["implementation snapshot is malformed"];
      let gitRoot = "";
      if (snapshot && invalidFiles && mismatches.length === 0) {
        const rootResult = await runProcess(["git", "-C", snapshot.worktree, "rev-parse", "--show-toplevel"], root, 15_000);
        if (rootResult.exitCode === 0) gitRoot = resolve(rootResult.stdout.trim());
        if (rootResult.exitCode !== 0 || gitRoot !== resolve(snapshot.worktree)) mismatches.push("recorded directory is no longer the same Git worktree");
      }
      if (mismatches.length || !snapshot) {
        store.appendEvent("experiment.implementation.invalid", { experimentId: id, mismatches });
        store.saveExperiment({ id, payload: { ...entryPayload, status: "invalid", implementationIntegrityFailure: mismatches } });
        store.close();
        throw new Error(`Experiment ${id} refused to evaluate: pinned implementation is unavailable or changed (${mismatches.join("; ")}). Re-run implementation instead of silently evaluating a clean replacement worktree.`);
      }
      pinnedWorktree = snapshot.worktree;
    }
    // Remembered launch-path fixes apply to every launch, so a repaired lane stays repaired.
    const rememberedFixes = rememberedEnvironment(stateDirectory);
    if (Object.keys(rememberedFixes).length) (manifest.resources as { environment?: Record<string, string> }).environment = { ...rememberedFixes, ...(manifest.resources.environment ?? {}) };
    const compliance = complianceHold(stateDirectory, store, adapter.config, (hypothesis?.payload as { theoryCard?: unknown } | undefined)?.theoryCard, (hypothesis?.payload as { title?: string } | undefined)?.title, `experiment ${id}`);
    if (compliance) {
      if (compliance.status === "rejected") {
        store.saveExperiment({ id, payload: { ...(entry.payload as Record<string, unknown>), status: "rejected", rejection: compliance.reason, complianceRejected: true, ...(compliance.missingFields ? { missingComplianceFields: compliance.missingFields } : {}) } });
        // Its own failure kind: not infrastructure, not the evaluator, not a refuted idea. The director gets the exact fields to supply.
        recordFailureEvidence(store, adapter.config, id, "compliance", { command: [process.execPath, process.argv[1] ?? "evidra", "experiment", "run", id], exitCode: 1, stdout: `Experiment ${id} not started: ${compliance.reason}`, stderr: compliance.guidance ?? "" });
      }
      store.close();
      process.exitCode = compliance.status === "rejected" ? 1 : 75;
      console.log(`Experiment ${id} not started: ${compliance.reason}${compliance.guidance ? `\n${compliance.guidance}` : ""}`);
      return;
    }
    const readiness = launchReadiness(adapter.config, hypothesis?.payload, manifest.resources.environment ?? {});
    if (!readiness.ready) {
      store.appendEvent("experiment.dependency.waiting", { experimentId: id, pending: readiness.pending });
      store.close();
      process.exitCode = 75;
      console.log(`Experiment ${id} is waiting: ${readiness.pending.map((entry) => `${entry.path} (${entry.waitingFor})`).join("; ")}. Not started; no attempt counted.`);
      return;
    }
    store.saveExperiment({ id, payload: { ...(entry.payload as Record<string, unknown>), status: "running" } });
    store.close();
    const worktreePath = pinnedWorktree ?? await ensureWorktree(root, root, id);
    stageDeclaredExperimentData(worktreePath, adapter.config.execution?.dataPaths ?? [], adapter.workspacePath(root), adapter.config.execution?.supportFiles ?? []);
    const experimentCwd = join(worktreePath, relative(root, adapter.workspacePath(root)));
    // Long-training experiments: a completed training job hands its output to every evaluator stage through trainOutputEnv.
    const trainExecution = adapter.config.execution;
    const trainOutputEnv = trainExecution?.trainOutputEnv ?? "EV_WEIGHTS";
    const trainOwnerId = manifest.parent ?? id;
    const wantsTraining = Boolean(trainExecution?.trainCommand) && (hypothesis?.payload as { needsTraining?: unknown } | undefined)?.needsTraining === true;
    const trainedAlready = wantsTraining ? readTraining(root, trainOwnerId) : undefined;
    if (trainedAlready?.status === "completed") (manifest.resources as { environment?: Record<string, string> }).environment = { ...(manifest.resources.environment ?? {}), [trainOutputEnv]: trainedAlready.outputPath };
    const experimentEnvironment = prepareExperimentEnvironment(manifest, experimentCwd);
    const repairContext: RepairContext = { config: adapter.config, experimentId: id, cwd: experimentCwd, environment: experimentEnvironment, manifest };
    // In repair mode (systemic failure seen) the preflight is re-run, not trusted from cache.
    const preflightConfig = launchHalt() ? { ...adapter.config, launch: { ...adapter.config.launch, preflightTtlMinutes: 0 } } : adapter.config;
    const preflightStage = await runStageWithRepair(repairContext, "preflight", async () => {
      const checked = await runLaunchPreflight(preflightConfig, experimentEnvironment, experimentCwd);
      // A failing preflight is a launch-path failure by definition.
      return { status: checked.ok ? "completed" : "failed", exitCode: checked.ok ? 0 : 75, stdout: "", stderr: `preflight: ${checked.reason}\n${checked.output}` };
    });
    if (preflightStage.result.status !== "completed") {
      const preflightStore = new ResearchStore(statePath);
      preflightStore.saveExperiment({ id, payload: { ...(entry.payload as Record<string, unknown>), status: "proposed", launchBlocked: preflightStage.escalated ?? preflightStage.diagnosis ?? "preflight failed" } });
      preflightStore.close();
      process.exitCode = 75;
      throw new Error(`Launch preflight failed before ${id} spent any quota and could not be repaired automatically: ${preflightStage.escalated ?? preflightStage.diagnosis ?? preflightStage.result.stderr}`);
    }
    if (launchHalt() && adapter.config.launch?.preflightCommand) { const modeStore = new ResearchStore(statePath); leaveRepairMode(modeStore, "preflight passed"); modeStore.close(); }
    const protectedReference = captureProtectedFiles(adapter.workspacePath(root), [adapter.config.evaluator.command], [], [adapter.config.evaluator.estimatorPath]);
    const changedProtected = changedProtectedFiles(protectedReference, experimentCwd);
    if (changedProtected.length) {
      const integrityStore = new ResearchStore(statePath);
      integrityStore.appendEvent("experiment.integrity.failed", { experimentId: id, protectedFiles: changedProtected, reason: "evaluator or configuration changed inside the isolated worktree" });
      integrityStore.saveExperiment({ id, payload: { ...(entry.payload as Record<string, unknown>), status: "invalid", integrityFailure: changedProtected } });
      integrityStore.close();
      throw new Error(`Experiment ${id} rejected: protected evaluator files changed: ${changedProtected.join(", ")}`);
    }
    const verificationPlan = planVerificationExecution({
      outcomeType: manifest.outcomeType,
      verificationCommand: manifest.evaluation.verificationCommand,
      verificationCommands: manifest.evaluation.verificationCommands,
    });
    const command = verificationPlan.primaryCommand ?? experimentCommandFor(adapter, hypothesis?.payload);
    const contract = validateExecutionContract(manifest, experimentCwd, command);
    const missingVerifierScripts = missingVerificationScripts(experimentCwd, verificationPlan.commands);
    contract.reasons.push(...missingVerifierScripts);
    contract.valid = contract.valid && missingVerifierScripts.length === 0;
    const contractStore = new ResearchStore(statePath);
    contractStore.appendEvent(contract.valid ? "experiment.stage.feasibility.completed" : "experiment.stage.feasibility.failed", { experimentId: id, reasons: contract.reasons, command, cwd: experimentCwd });
    contractStore.close();
    executionPlan = advanceExecutionStage(executionPlan, "feasibility", contract.valid ? "completed" : "failed");
    if (!contract.valid) {
      const failedStore = new ResearchStore(statePath);
      failedStore.saveExperiment({ id, payload: { ...(entry.payload as Record<string, unknown>), status: "failed", executionPlan } });
      failedStore.close();
      throw new Error(`Experiment feasibility check failed:\n${contract.reasons.map((reason) => `- ${reason}`).join("\n")}`);
    }
    const candidateEstimator = (manifest.change.configPatch as { estimatorPath?: unknown }).estimatorPath;
    const isCandidateEvaluation = typeof candidateEstimator === "string" && candidateEstimator !== adapter.config.evaluator.estimatorPath;
    const executor = executorFor(manifest.resources.executor, root, (event) => recordRemoteExecution(statePath, event));
    const runTrainingStage = async (): Promise<"completed" | "deferred"> => {
      let job = readTraining(root, trainOwnerId);
      const trainStore = new ResearchStore(statePath);
      if (!job) {
        const spec = manifest.parent ? undefined : buildTrainingSpec({ execution: adapter.config.execution, root, workspace: adapter.workspacePath(root), experimentId: id, cwd: experimentCwd, env: experimentEnvironment });
        if (!spec) {
          trainStore.saveExperiment({ id, payload: { ...entryPayload, status: "failed", executionPlan } });
          trainStore.close();
          throw new Error(`Experiment ${id} needs training but no training job exists for ${trainOwnerId} and none can be submitted.`);
        }
        job = submitTraining(root, spec);
        trainStore.appendEvent("experiment.training.submitted", { experimentId: id, command: spec.command, gpu: spec.gpu, timeoutMinutes: spec.timeoutMinutes, checkpointDir: spec.checkpointDir });
        console.log(`Experiment ${id}: training submitted (${spec.command.join(" ")}), checkpoints in ${spec.checkpointDir}`);
      }
      job = advanceTraining(root).find((entryJob) => entryJob.experimentId === trainOwnerId) ?? job;
      if (job.status === "failed") {
        const evidence = trainingFailureEvidence(job);
        trainStore.appendEvent("experiment.evaluator.failure", { experimentId: id, stage: "train", kind: evidence.kind, reason: evidence.reason, evidence });
        trainStore.appendEvent("experiment.training.failed", { experimentId: id, failure: job.failure ?? null, exitCode: job.exitCode ?? null, resumes: job.resumes, elapsedSeconds: Math.round(trainingElapsedSeconds(job)) });
        trainStore.saveExperiment({ id, payload: { ...entryPayload, status: "failed", executionPlan, trainingFailure: { kind: evidence.kind, reason: evidence.reason } } });
        trainStore.close();
        process.exitCode = 1;
        throw new Error(`Training failed (${failureReason(evidence, 12)})`);
      }
      if (job.status !== "completed") {
        trainStore.saveExperiment({ id, payload: { ...entryPayload, status: "training", executionPlan, training: { jobId: trainOwnerId, status: job.status, submittedAt: job.submittedAt } } });
        trainStore.appendEvent("experiment.training.waiting", { experimentId: id, status: job.status, elapsedSeconds: Math.round(trainingElapsedSeconds(job)), resumes: job.resumes });
        trainStore.close();
        process.exitCode = TRAINING_DEFERRED_EXIT;
        console.log(`Experiment ${id} is training (${job.status}, ${Math.round(trainingElapsedSeconds(job) / 60)} min of ${job.timeoutMinutes}); evaluation resumes when it finishes. Not a failure.`);
        return "deferred";
      }
      trainStore.appendEvent("experiment.training.completed", { experimentId: id, trainingJob: trainOwnerId, outputPath: job.outputPath, elapsedSeconds: Math.round(trainingElapsedSeconds(job)), resumes: job.resumes });
      trainStore.close();
      (manifest.resources as { environment?: Record<string, string> }).environment = { ...(manifest.resources.environment ?? {}), [trainOutputEnv]: job.outputPath };
      experimentEnvironment[trainOutputEnv] = job.outputPath;
      return "completed";
    };
    const smokeCommand = !verificationPlan.standalone && !trainedAlready && adapter.config.execution?.smokeCommand
      ? commandForCandidate(adapter.config.execution.smokeCommand, hypothesis?.payload)
      : undefined;
    if (smokeCommand) {
      const smokeManifest = { ...manifest, evaluation: { ...manifest.evaluation, requiredArtifacts: [] } };
      const smokeContract = validateExecutionContract(smokeManifest, experimentCwd, smokeCommand);
      if (!smokeContract.valid) {
        executionPlan = advanceExecutionStage(executionPlan, "smoke", "failed");
        const failedStore = new ResearchStore(statePath);
        failedStore.appendEvent("experiment.stage.smoke.failed", { experimentId: id, reasons: smokeContract.reasons, command: smokeCommand });
        failedStore.saveExperiment({ id, payload: { ...(entry.payload as Record<string, unknown>), status: "failed", executionPlan } });
        failedStore.close();
        throw new Error(`Smoke feasibility check failed:\n${smokeContract.reasons.map((reason) => `- ${reason}`).join("\n")}`);
      }
      const smokeResult = await withExecutionHeartbeat(
        () => runReducedValidation(executor, manifest, experimentCwd, smokeCommand, primaryMetricName),
        { storePath: statePath, experimentId: id, stage: "smoke", executor: manifest.resources.executor },
      );
      const smokeEnvironment = await captureEnvironment(root, experimentCwd, smokeResult.command ?? smokeCommand, manifest.resources.executor, manifest.resources.gpu);
      const smokeEvidenceStore = new ResearchStore(statePath);
      const smoke = persistExecutionStageResult({ store: smokeEvidenceStore, experimentId: id, stage: "smoke", result: smokeResult, primaryMetricName, command: smokeCommand, cwd: experimentCwd, executor: manifest.resources.executor, artifactRoot: join(root, ".sota", "artifacts"), environment: smokeEnvironment });
      smokeEvidenceStore.close();
      executionPlan = advanceExecutionStage(executionPlan, "smoke", smoke.status === "completed" ? "completed" : "failed");
      const smokeStore = new ResearchStore(statePath);
      smokeStore.appendEvent(smoke.status === "completed" ? "experiment.stage.smoke.completed" : "experiment.stage.smoke.failed", { experimentId: id, runId: smoke.runId, metric: smoke.metrics[primaryMetricName] ?? null, exitCode: smoke.exitCode, command: smokeCommand });
      if (smoke.status !== "completed") {
        const launchFailure = recordLaunchFailure(smokeStore, adapter.config, id, "smoke", { exitCode: smoke.exitCode ?? null, output: `${smokeResult.stderr ?? ""}\n${smokeResult.stdout ?? ""}`, durationSeconds: smokeResult.durationSeconds });
        const smokeFailure = recordFailureEvidence(smokeStore, adapter.config, id, "smoke", { command: smokeResult.command ?? smokeCommand, exitCode: smoke.exitCode ?? null, stdout: smokeResult.stdout, stderr: smokeResult.stderr, durationSeconds: smokeResult.durationSeconds, failureClass: smokeResult.failureClass });
        const infra = smokeFailure.kind === "infra" || (smokeFailure.kind !== "resource" && launchFailure.kind === "infra");
        smokeStore.saveExperiment({ id, payload: { ...(entry.payload as Record<string, unknown>), status: infra ? "proposed" : "failed", ...(infra ? { infraFailure: smokeFailure.kind === "infra" ? smokeFailure.reason : launchFailure.reason } : {}), executionPlan } });
        smokeStore.close();
        if (infra) process.exitCode = 75;
        throw new Error(`${infra ? "Launch-path failure (not an experiment result; no attempt counted)" : "Smoke validation failed"} (${smoke.exitCode}): ${failureReason(smokeFailure, 12)}`);
      }
      smokeStore.close();
    } else {
      executionPlan = advanceExecutionStage(executionPlan, "smoke", "skipped");
      const stageStore = new ResearchStore(statePath);
      stageStore.appendEvent("experiment.stage.smoke.skipped", { experimentId: id, reason: trainedAlready ? "smoke already passed before this experiment was submitted for training" : "manifest has no configured smoke command" });
      stageStore.close();
    }
    // Training stage: submit once, then every re-invocation resumes/collects. The campaign does not wait for it.
    if (wantsTraining && !verificationPlan.standalone) {
      const trained = await runTrainingStage();
      if (trained === "deferred") return;
    }
    const reducedCommand = !verificationPlan.standalone && adapter.config.execution?.reducedValidationCommand
      ? commandForCandidate(adapter.config.execution.reducedValidationCommand, hypothesis?.payload)
      : undefined;
    if (options.skipReduced) {
      executionPlan = advanceExecutionStage(executionPlan, "reduced_validation", "completed");
      const reusedStore = new ResearchStore(statePath);
      reusedStore.appendEvent("experiment.stage.reduced_validation.reused", { experimentId: id, reason: "previous reduced-only screening was completed" });
      reusedStore.close();
    } else if (reducedCommand) {
      const reducedManifest = { ...manifest, evaluation: { ...manifest.evaluation, requiredArtifacts: [] } };
      const reducedContract = validateExecutionContract(reducedManifest, experimentCwd, reducedCommand);
      if (!reducedContract.valid) {
        executionPlan = advanceExecutionStage(executionPlan, "reduced_validation", "failed");
        const failedStore = new ResearchStore(statePath);
        failedStore.appendEvent("experiment.stage.reduced_validation.failed", { experimentId: id, reasons: reducedContract.reasons, command: reducedCommand });
        failedStore.saveExperiment({ id, payload: { ...(entry.payload as Record<string, unknown>), status: "failed", executionPlan } });
        failedStore.close();
        throw new Error(`Reduced validation feasibility check failed:\n${reducedContract.reasons.map((reason) => `- ${reason}`).join("\n")}`);
      }
      const reducedStage = await runStageWithRepair(repairContext, "reduced_validation", () => withExecutionHeartbeat(
        () => runReducedValidation(executor, manifest, experimentCwd, reducedCommand, primaryMetricName),
        { storePath: statePath, experimentId: id, stage: "reduced_validation", executor: manifest.resources.executor },
      ));
      const reducedResult = reducedStage.result;
      const reducedEnvironment = await captureEnvironment(root, experimentCwd, reducedResult.command ?? reducedCommand, manifest.resources.executor, manifest.resources.gpu);
      const reducedEvidenceStore = new ResearchStore(statePath);
      const reduced = persistExecutionStageResult({ store: reducedEvidenceStore, experimentId: id, stage: "reduced_validation", result: reducedResult, primaryMetricName, command: reducedCommand, cwd: experimentCwd, executor: manifest.resources.executor, artifactRoot: join(root, ".sota", "artifacts"), environment: reducedEnvironment });
      // Keep the screen's per-unit scores so scout promotion can pair it against the champion.
      let reducedUnitScores: string | undefined;
      if (reduced.status === "completed") {
        for (const [name, source] of Object.entries(unitScoreFiles(adapter.config, reducedResult.cwd ?? experimentCwd))) {
          const screenDir = join(root, ".sota", "artifacts", reduced.runId);
          mkdirSync(screenDir, { recursive: true });
          reducedUnitScores = join(screenDir, name);
          copyFileSync(source, reducedUnitScores);
          rmSync(source, { force: true });
        }
      }
      reducedEvidenceStore.close();
      executionPlan = advanceExecutionStage(executionPlan, "reduced_validation", reduced.status === "completed" ? "completed" : "failed");
      const reducedStore = new ResearchStore(statePath);
      reducedStore.appendEvent(reduced.status === "completed" ? "experiment.stage.reduced_validation.completed" : "experiment.stage.reduced_validation.failed", { experimentId: id, runId: reduced.runId, metricEligible: reduced.status === "completed", metric: reduced.status === "completed" ? reduced.metrics[primaryMetricName] ?? null : null, reportedMetric: reduced.metrics[primaryMetricName] ?? null, exitCode: reduced.exitCode, failureClass: reduced.failureClass ?? null, command: reducedCommand });
      if (reduced.status !== "completed") {
        const launchFailure = recordLaunchFailure(reducedStore, adapter.config, id, "reduced_validation", { exitCode: reduced.exitCode ?? null, output: `${reducedResult.stderr ?? ""}\n${reducedResult.stdout ?? ""}`, durationSeconds: reducedResult.durationSeconds });
        const failureEvidence = recordFailureEvidence(reducedStore, adapter.config, id, "reduced_validation", { command: reducedResult.command ?? reducedCommand, exitCode: reduced.exitCode ?? null, stdout: reducedResult.stdout, stderr: reducedResult.stderr, durationSeconds: reducedResult.durationSeconds, failureClass: reducedResult.failureClass });
        const infra = failureEvidence.kind === "infra" || (failureEvidence.kind !== "resource" && launchFailure.kind === "infra");
        const parked = infra || Boolean(reducedStage.escalated);
        reducedStore.saveExperiment({ id, payload: { ...(entry.payload as Record<string, unknown>), status: parked ? "proposed" : "failed", ...(infra ? { infraFailure: launchFailure.kind === "infra" ? launchFailure.reason : failureEvidence.reason } : {}), ...(reducedStage.escalated ? { escalated: reducedStage.escalated } : {}), ...(reducedStage.diagnosis ? { repairDiagnosis: reducedStage.diagnosis } : {}), executionPlan } });
        reducedStore.close();
        if (parked) process.exitCode = 75;
        throw new Error(`${reducedStage.escalated ? `Escalated (${reducedStage.escalated}); not counted as a result` : infra ? "Launch-path failure (not an experiment result; no attempt counted)" : "Reduced validation failed"} (${reduced.exitCode}): ${failureReason(failureEvidence, 12)}${!infra && reducedStage.diagnosis ? `; ${reducedStage.diagnosis}` : ""}`);
      }
      leaveRepairMode(reducedStore, "a reduced stage completed");
      const reducedResources = runResourceVerdict(adapter.config, reducedResult.stdout, reducedResult.cwd ?? experimentCwd, { ignoreWall: true });
      if (reducedResources) reducedStore.appendEvent("experiment.resources.checked", { experimentId: id, stage: "reduced_validation", runId: reduced.runId, ...reducedResources });
      if (reducedResources && !reducedResources.ok) {
        reducedStore.saveExperiment({ id, payload: { ...(entry.payload as Record<string, unknown>), status: "rejected", rejection: `over hosted limits: ${reducedResources.reasons.join("; ")}`, executionPlan } });
        reducedStore.close();
        throw new Error(`Experiment ${id} rejected at screening: ${reducedResources.reasons.join("; ")}`);
      }
      reducedStore.close();
      // Paired screen gate: a screen must beat its reference on the units it covered (CI lower bound
      // above the ratchet bar) before a full evaluation is spent on it.
      const screenRatchet = resolveRatchetPolicy(adapter.config.ratchet);
      if (reducedUnitScores && !options.reducedOnly && adapter.config.ratchet?.screenGate !== false && (adapter.config.ratchet?.screenGate === true || screenRatchet.mode === "paired")) {
        const gateStore = new ResearchStore(statePath);
        const declaredReference = (hypothesis?.payload as { pairedReference?: unknown } | undefined)?.pairedReference;
        const championId = championExperimentIds(gateStore, activeCampaignStart(gateStore)).at(-1);
        const championRunId = championId ? (gateStore.experiments().find((candidate) => candidate.id === championId)?.payload as { runId?: unknown } | undefined)?.runId : undefined;
        const championScores = typeof championRunId === "string" ? unitScoresArtifactPath((gateStore.runs().find((run) => run.id === championRunId)?.payload as { artifacts?: unknown } | undefined)?.artifacts) : undefined;
        const baselineScores = unitScoresArtifactPath((gateStore.eventsByType("baseline.completed").at(-1)?.payload as { artifactPaths?: unknown } | undefined)?.artifactPaths);
        const referenceScores = typeof declaredReference === "string" ? resolve(adapter.workspacePath(root), declaredReference) : championScores ?? baselineScores;
        const referenceLabel = typeof declaredReference === "string" ? `declared ${declaredReference}` : championScores ? `champion ${championId}` : "baseline";
        const gate = pairedRatchetEvidence(adapter.config, referenceScores, reducedUnitScores, screenRatchet);
        const paired = gate.paired && gate.paired.matched >= screenRatchet.minUnits ? gate.paired : undefined;
        gateStore.appendEvent("experiment.screen.paired_gate", { experimentId: id, runId: reduced.runId, reference: referenceLabel, ...(paired ? { meanImprovement: paired.meanImprovement, lower: paired.lower, upper: paired.upper, matched: paired.matched, passed: paired.lower > screenRatchet.minLowerBound } : { note: gate.note ?? "too few matched units; gate skipped" }) });
        if (paired && !(paired.lower > screenRatchet.minLowerBound)) {
          const verdict = paired.upper < 0 ? "regressed" : paired.meanImprovement <= 0 ? "no_gain" : "noisy";
          const reason = `paired screen vs ${referenceLabel}: ${paired.meanImprovement.toExponential(2)} [${paired.lower.toExponential(2)}, ${paired.upper.toExponential(2)}] over ${paired.matched} units; lower bound not above ${screenRatchet.minLowerBound}`;
          executionPlan = advanceExecutionStage(executionPlan, "full_validation", "skipped");
          gateStore.saveExperiment({ id, payload: { ...(entry.payload as Record<string, unknown>), status: "rejected", rejection: reason, reducedRunId: reduced.runId, executionPlan } });
          try {
            const ledgerHypothesis = hypothesis?.payload as { title?: string; formulationFamily?: string; mechanism?: string } | undefined;
            appendImprovement(stateDirectory, { experimentId: id, runId: reduced.runId, stage: "screen", title: ledgerHypothesis?.title, family: ledgerHypothesis?.formulationFamily, techniqueClass: classifyTechnique({ family: ledgerHypothesis?.formulationFamily, title: ledgerHypothesis?.title, mechanism: ledgerHypothesis?.mechanism }), metricName: primaryMetricName, direction: primaryMetricDirection, referenceId: referenceLabel, referenceMetric: null, candidateMetric: reduced.metrics[primaryMetricName] ?? null, improvement: paired.meanImprovement, accepted: false, verdict, mode: "paired", reason, ci: { lower: paired.lower, upper: paired.upper, confidence: paired.confidence, matched: paired.matched, probabilityImproved: paired.probabilityImproved }, ...(reducedResources ? { resources: { ...(reducedResources.peakRssMb !== undefined ? { peakRssMb: reducedResources.peakRssMb } : {}), ...(reducedResources.wallSeconds !== undefined ? { wallSeconds: reducedResources.wallSeconds } : {}), ok: reducedResources.ok, reasons: reducedResources.reasons } } : {}) });
          } catch (error) { gateStore.appendEvent("experiment.improvement_ledger.failed", { experimentId: id, error: error instanceof Error ? error.message : String(error) }); }
          recordCardVerdict(stateDirectory, gateStore, adapter.config, hypothesis?.payload, id, { ratchetVerdict: `screen_${verdict}`, observedGain: paired.meanImprovement, ci: { lower: paired.lower, upper: paired.upper } });
          gateStore.close();
          throw new Error(`Experiment ${id} did not earn a full evaluation (${verdict}): ${reason}`);
        }
        gateStore.close();
      }
      const promotionPolicy = adapter.config.execution?.reducedPromotion;
      if (promotionPolicy?.enabled && manifest.outcomeType === "metric") {
        const promotionStore = new ResearchStore(statePath);
        const baselineEvent = promotionStore.eventsByType("baseline.completed").at(-1);
        const baselinePayload = baselineEvent?.payload as { metric?: unknown; stdout?: string } | undefined;
        const baselineMetric = typeof baselinePayload?.metric === "number" ? baselinePayload.metric : baselinePayload?.stdout ? parseMetricOutput(baselinePayload.stdout, primaryMetricName).metrics[primaryMetricName] : undefined;
        const learned = learnPromotionPolicy(promotionObservations(promotionStore.eventsByTypes([...PROMOTION_LEARNING_EVENT_TYPES]), primaryMetricDirection), promotionPolicy.minimumDelta);
        const gate = evaluateReducedPromotion({ candidateMetric: reduced.metrics[primaryMetricName], baselineMetric, direction: primaryMetricDirection, minimumDelta: learned.minimumDelta, tolerance: promotionPolicy.tolerance });
        promotionStore.appendEvent(gate.promote ? "experiment.stage.reduced_validation.promoted" : "experiment.stage.reduced_validation.rejected", { experimentId: id, runId: reduced.runId, ...gate, configuredMinimumDelta: promotionPolicy.minimumDelta, learnedPromotion: learned, baselineMetric, candidateMetric: reduced.metrics[primaryMetricName] ?? null });
        if (!gate.promote) {
          executionPlan = advanceExecutionStage(executionPlan, "full_validation", "skipped");
          promotionStore.saveExperiment({ id, payload: { ...(entry.payload as Record<string, unknown>), status: "rejected", rejection: gate.reason, executionPlan } });
          promotionStore.close();
          throw new Error(`Reduced validation did not earn full validation: ${gate.reason}`);
        }
        promotionStore.close();
      }
      if (options.reducedOnly) {
        const screenedStore = new ResearchStore(statePath);
        screenedStore.saveExperiment({ id, payload: { ...(entry.payload as Record<string, unknown>), status: "screened", reducedRunId: reduced.runId, reducedMetric: reduced.metrics[primaryMetricName] ?? null, executionPlan } });
        screenedStore.appendEvent("experiment.screening.completed", { experimentId: id, runId: reduced.runId, metric: reduced.metrics[primaryMetricName] ?? null, metrics: reduced.metrics, command: reducedCommand, ...(reducedUnitScores ? { unitScoresPath: reducedUnitScores } : {}) });
        screenedStore.close();
        console.log(`Experiment ${id}: reduced screening completed`);
        console.log(`Run: ${reduced.runId}`);
        console.log(`Metric (${primaryMetricName}): ${reduced.metrics[primaryMetricName] ?? "not parsed"}`);
        return;
      }
    } else {
      if (options.reducedOnly) {
        const failedStore = new ResearchStore(statePath);
        failedStore.saveExperiment({ id, payload: { ...(entry.payload as Record<string, unknown>), status: "failed", executionPlan } });
        failedStore.close();
        throw new Error("Reduced-only execution requires execution.reducedValidationCommand in the competition manifest.");
      }
      executionPlan = advanceExecutionStage(executionPlan, "reduced_validation", "skipped");
      const skippedStore = new ResearchStore(statePath);
      skippedStore.appendEvent("experiment.stage.reduced_validation.skipped", { experimentId: id, reason: "manifest has no generic reduced-data contract" });
      skippedStore.close();
    }
    let attempt = 1;
    const recordAttemptStarted = (attemptNumber: number): void => {
      const attemptStore = new ResearchStore(statePath);
      attemptStore.recordRunAttempt({ id: `${id}:full_validation:${attemptNumber}`, experimentId: id, attempt: attemptNumber, stage: "full_validation", status: "running", command, cwd: experimentCwd, executor: manifest.resources.executor });
      attemptStore.appendEvent("run.attempt.started", { experimentId: id, attempt: attemptNumber, command, cwd: experimentCwd, executor: manifest.resources.executor });
      attemptStore.close();
    };
    const recordAttempt = (attemptNumber: number, attemptResult: typeof result): void => {
      const attemptStore = new ResearchStore(statePath);
      attemptStore.recordRunAttempt({ id: `${id}:full_validation:${attemptNumber}`, experimentId: id, runId: attemptResult.runId, attempt: attemptNumber, stage: "full_validation", status: attemptResult.status, exitCode: attemptResult.exitCode, durationSeconds: attemptResult.durationSeconds, metric: attemptResult.metrics[primaryMetricName] ?? null, metrics: attemptResult.metrics, metricConflicts: attemptResult.metricConflicts, failureClass: attemptResult.failureClass ?? null, command: attemptResult.command ?? command, cwd: attemptResult.cwd ?? experimentCwd, executor: manifest.resources.executor });
      attemptStore.appendEvent("run.attempt.completed", {
        experimentId: id,
        attempt: attemptNumber,
        runId: attemptResult.runId,
        status: attemptResult.status,
        exitCode: attemptResult.exitCode,
        durationSeconds: attemptResult.durationSeconds,
        metric: attemptResult.metrics[primaryMetricName] ?? null,
        failureClass: attemptResult.failureClass ?? null,
        command: attemptResult.command ?? command,
        cwd: attemptResult.cwd ?? experimentCwd,
      });
      attemptStore.close();
    };
    recordAttemptStarted(attempt);
    const fullStage = await runStageWithRepair(repairContext, "full_validation", () => withExecutionHeartbeat(
      () => executor.run(manifest, experimentCwd, command, undefined, primaryMetricName),
      { storePath: statePath, experimentId: id, attempt, stage: "full_validation", executor: manifest.resources.executor },
    ), reducedCommand || smokeCommand ? () => runReducedValidation(executor, manifest, experimentCwd, (reducedCommand ?? smokeCommand)!, primaryMetricName) : undefined);
    let result = fullStage.result;
    if (result.status === "completed") { const modeStore = new ResearchStore(statePath); leaveRepairMode(modeStore, "a full stage completed"); modeStore.close(); }
    if (manifest.outcomeType === "metric") result = validateRunMetrics(result, [primaryMetricName]);
    recordAttempt(attempt, result);
    while (result.status !== "completed") {
      const plan = recoveryPlan(result.failureClass);
      if (!plan.retry || attempt >= plan.maxAttempts) break;
      const delay = recoveryDelay(plan, attempt);
      const retryStore = new ResearchStore(statePath);
      retryStore.appendEvent("run.retry.scheduled", { experimentId: id, runId: result.runId, attempt, delaySeconds: delay, failureClass: result.failureClass, action: plan.action });
      retryStore.close();
      console.log(`Retrying experiment ${id} (${attempt + 1}/${plan.maxAttempts}) after ${plan.action}; waiting ${delay}s...`);
      await new Promise<void>((resolveDelay) => setTimeout(resolveDelay, delay * 1000));
      attempt += 1;
      recordAttemptStarted(attempt);
      result = await withExecutionHeartbeat(
        () => executor.run(manifest, experimentCwd, command, undefined, primaryMetricName),
        { storePath: statePath, experimentId: id, attempt, stage: "full_validation", executor: manifest.resources.executor },
      );
      if (manifest.outcomeType === "metric") result = validateRunMetrics(result, [primaryMetricName]);
      recordAttempt(attempt, result);
    }
    if (result.status !== "completed") {
      const route = recoveryRouteDirective(result.failureClass);
      const routeStore = new ResearchStore(statePath);
      routeStore.appendEvent("experiment.recovery.route_changed", { experimentId: id, runId: result.runId, attempts: attempt, ...route });
      const launchFailure = recordLaunchFailure(routeStore, adapter.config, id, "full_validation", { exitCode: result.exitCode ?? null, output: `${result.stderr ?? ""}\n${result.stdout ?? ""}`, durationSeconds: result.durationSeconds });
      const fullFailureEvidence = recordFailureEvidence(routeStore, adapter.config, id, "full_validation", { command: result.command ?? command, exitCode: result.exitCode ?? null, stdout: result.stdout, stderr: result.stderr, durationSeconds: result.durationSeconds, failureClass: result.failureClass });
      if (fullFailureEvidence.kind === "infra" || (fullFailureEvidence.kind !== "resource" && launchFailure.kind === "infra") || fullStage.escalated) {
        routeStore.saveExperiment({ id, payload: { ...(entry.payload as Record<string, unknown>), status: "proposed", ...(launchFailure.kind === "infra" || fullFailureEvidence.kind === "infra" ? { infraFailure: launchFailure.kind === "infra" ? launchFailure.reason : fullFailureEvidence.reason } : {}), ...(fullStage.escalated ? { escalated: fullStage.escalated } : {}), executionPlan } });
        routeStore.close();
        process.exitCode = 75;
        throw new Error(`${fullStage.escalated ? `Escalated (${fullStage.escalated})` : `Launch-path failure: ${failureReason(fullFailureEvidence, 12)}`}; not an experiment result, no attempt counted.`);
      }
      if (fullStage.diagnosis) routeStore.appendEvent("repair.exhausted", { experimentId: id, stage: "full_validation", diagnosis: fullStage.diagnosis });
      routeStore.close();
    }
    const usesStandaloneVerification = verificationPlan.standalone;
    const evaluatorCommand = isCandidateEvaluation || usesStandaloneVerification ? command : adapter.config.evaluator.command;
    const sameCommand = evaluatorCommand.length === command.length && evaluatorCommand.every((part, index) => part === command[index]);
    let evaluator: { stdout: string; stderr: string; exitCode: number } | undefined;
    const verifications: Array<{ command: string[]; stdout: string; stderr: string; exitCode: number; formal: ReturnType<typeof classifyVerifier> }> = [];
    if (result.status === "completed" && !sameCommand) {
      let evaluated: Awaited<ReturnType<typeof runProcess>>;
      let evaluatorAttempt = 1;
      const evaluatorDeadline = Date.now() + manifest.resources.timeoutMinutes * 60_000;
      while (true) {
        const remainingMs = Math.max(1_000, evaluatorDeadline - Date.now());
        try {
          evaluated = await withExecutionHeartbeat(
            () => runProcess(evaluatorCommand, experimentCwd, remainingMs, undefined, undefined, experimentEnvironment),
            { storePath: statePath, experimentId: id, attempt: evaluatorAttempt, stage: "evaluator", executor: manifest.resources.executor },
          );
        } catch (error) {
          evaluated = processFailureResult(evaluatorCommand, experimentCwd, error);
        }
        if (evaluated.exitCode === 0) break;
        const failureClass = classifyProcessFailure(evaluated) ?? "unknown";
        const plan = recoveryPlan(failureClass);
        if (!plan.retry || evaluatorAttempt >= plan.maxAttempts) break;
        const delay = recoveryDelay(plan, evaluatorAttempt);
        if (Date.now() + delay * 1_000 + 1_000 > evaluatorDeadline) break;
        const retryStore = new ResearchStore(statePath);
        retryStore.appendEvent("run.retry.scheduled", { experimentId: id, stage: "evaluator", attempt: evaluatorAttempt, delaySeconds: delay, failureClass, action: plan.action });
        retryStore.close();
        console.log(`Retrying evaluator for ${id} (${evaluatorAttempt + 1}/${plan.maxAttempts}) after ${plan.action}; waiting ${delay}s...`);
        await new Promise<void>((resolveDelay) => setTimeout(resolveDelay, delay * 1000));
        evaluatorAttempt += 1;
      }
      evaluator = { stdout: evaluated.stdout, stderr: evaluated.stderr, exitCode: evaluated.exitCode };
      result = mergeEvaluatorResult(result, evaluated, primaryMetricName);
    }
    const verificationCommands = verificationPlan.commands;
    if (result.status === "completed") {
      for (const verificationCommand of verificationCommands) {
        const commandMatches = verificationCommand.length === command.length && verificationCommand.every((part, index) => part === command[index]);
        if (usesStandaloneVerification && commandMatches) {
          const formal = classifyVerifier(verificationCommand, result.exitCode, result.stdout ?? "", result.stderr ?? "");
          verifications.push({ command: verificationCommand, stdout: result.stdout ?? "", stderr: result.stderr ?? "", exitCode: result.exitCode, formal });
          const verificationStore = new ResearchStore(statePath);
          verificationStore.appendEvent("experiment.verification.reused_execution", { experimentId: id, runId: result.runId, verifierIndex: verifications.length, command: verificationCommand, exitCode: result.exitCode, kind: formal.kind, evidence: formal.evidence, semanticMarker: formal.semanticMarker ?? null, summary: "The standalone verification command was already executed as the experiment command; its captured result is reused rather than rerun." });
          verificationStore.close();
          continue;
        }
        let checked: Awaited<ReturnType<typeof runProcess>>;
        let verifierAttempt = 1;
        const verifierDeadline = Date.now() + manifest.resources.timeoutMinutes * 60_000;
        while (true) {
          const remainingMs = Math.max(1_000, verifierDeadline - Date.now());
          try {
            checked = await withExecutionHeartbeat(
              () => runProcess(verificationCommand, experimentCwd, remainingMs, undefined, undefined, experimentEnvironment),
              { storePath: statePath, experimentId: id, attempt: verifierAttempt, stage: "verification", executor: manifest.resources.executor },
            );
          } catch (error) {
            checked = processFailureResult(verificationCommand, experimentCwd, error);
          }
          if (checked.exitCode === 0) break;
          const failureClass = classifyProcessFailure(checked) ?? "unknown";
          const plan = recoveryPlan(failureClass);
          if (!plan.retry || verifierAttempt >= plan.maxAttempts) break;
          const delay = recoveryDelay(plan, verifierAttempt);
          if (Date.now() + delay * 1_000 + 1_000 > verifierDeadline) break;
          const retryStore = new ResearchStore(statePath);
          retryStore.appendEvent("run.retry.scheduled", { experimentId: id, stage: "verification", verifierIndex: verifications.length + 1, attempt: verifierAttempt, delaySeconds: delay, failureClass, action: plan.action });
          retryStore.close();
          console.log(`Retrying verifier for ${id} (${verifierAttempt + 1}/${plan.maxAttempts}) after ${plan.action}; waiting ${delay}s...`);
          await new Promise<void>((resolveDelay) => setTimeout(resolveDelay, delay * 1000));
          verifierAttempt += 1;
        }
        const formal = classifyVerifier(verificationCommand, checked.exitCode, checked.stdout, checked.stderr);
        verifications.push({ command: verificationCommand, stdout: checked.stdout, stderr: checked.stderr, exitCode: checked.exitCode, formal });
        const verificationStore = new ResearchStore(statePath);
        verificationStore.appendEvent(checked.exitCode === 0 ? "experiment.verification.completed" : "experiment.verification.failed", { experimentId: id, runId: result.runId, verifierIndex: verifications.length, command: verificationCommand, exitCode: checked.exitCode, kind: formal.kind, evidence: formal.evidence, semanticMarker: formal.semanticMarker ?? null, summary: formal.summary, stdout: redactSecrets(checked.stdout.slice(-4000)), stderr: redactSecrets(checked.stderr.slice(-4000)) });
        verificationStore.close();
        result = { ...result, status: checked.exitCode === 0 ? "completed" : "failed", exitCode: checked.exitCode, stdout: `${result.stdout ?? ""}\n[VERIFICATION ${verifications.length}]\n${checked.stdout}`, stderr: `${result.stderr ?? ""}\n[VERIFICATION ${verifications.length}]\n${checked.stderr}`, ...(checked.exitCode === 0 ? {} : { failureClass: classifyProcessFailure(checked) ?? "unknown" }) };
        if (checked.exitCode !== 0) break;
      }
    }
    if (manifest.outcomeType === "metric") result = validateRunMetrics(result, [primaryMetricName, ...declaredSecondaryMetrics.map((objective) => objective.name)]);
    executionPlan = advanceExecutionStage(executionPlan, "full_validation", result.status === "completed" ? "completed" : "failed");
    const fullStageStore = new ResearchStore(statePath);
    fullStageStore.appendEvent(result.status === "completed" ? "experiment.stage.full_validation.completed" : "experiment.stage.full_validation.failed", { experimentId: id, runId: result.runId, outcomeType: manifest.outcomeType, metric: result.metrics[primaryMetricName] ?? null, declaredArtifactCount: manifest.evaluation.requiredArtifacts.length, verificationPassed: verifications.filter((verification) => verification.exitCode === 0).length, exitCode: result.exitCode, attempts: attempt });
    fullStageStore.close();
    const artifactDir = join(root, ".sota", "artifacts", result.runId);
    mkdirSync(artifactDir, { recursive: true });
    const artifactPaths: Record<string, string> = {};
    const persistedResult = { ...result, stdout: redactSecrets(result.stdout ?? ""), stderr: redactSecrets(result.stderr ?? "") };
    const persistedEvaluator = evaluator ? { ...evaluator, stdout: redactSecrets(evaluator.stdout), stderr: redactSecrets(evaluator.stderr) } : undefined;
    const persistedVerifications = verifications.map((verification) => ({ ...verification, stdout: redactSecrets(verification.stdout), stderr: redactSecrets(verification.stderr) }));
    const environment = await captureEnvironment(root, result.cwd ?? experimentCwd, result.command ?? command, manifest.resources.executor, manifest.resources.gpu);
    const verificationArtifacts = Object.fromEntries(persistedVerifications.flatMap((verification, index) => [[`verification-${index + 1}.stdout.log`, verification.stdout], [`verification-${index + 1}.stderr.log`, verification.stderr]]));
    for (const [name, content] of Object.entries({ "stdout.log": persistedResult.stdout, "stderr.log": persistedResult.stderr, "metrics.json": `${JSON.stringify(result.metrics, null, 2)}\n`, "environment.json": `${JSON.stringify(environment, null, 2)}\n`, ...(persistedEvaluator ? { "evaluator.stdout.log": persistedEvaluator.stdout, "evaluator.stderr.log": persistedEvaluator.stderr } : {}), ...verificationArtifacts })) {
      const path = join(artifactDir, name);
      writeFileSync(path, content);
      artifactPaths[name] = path;
    }
    if (result.status === "completed") {
      for (const [name, source] of Object.entries(unitScoreFiles(adapter.config, result.cwd ?? experimentCwd))) {
        const path = join(artifactDir, name);
        copyFileSync(source, path);
        artifactPaths[name] = path;
      }
    }
    const recorded = {
      ...persistedResult,
      recoveryAttempts: attempt,
      verification: {
        declared: verificationCommands.length,
        executed: verifications.length,
        passed: verifications.filter((verification) => verification.exitCode === 0).length,
        failed: verifications.filter((verification) => verification.exitCode !== 0).length,
        independent: verificationCommands.length >= 2 && verificationCommands.length === new Set(verificationCommands.map((command) => JSON.stringify(command))).size,
        formalDeclared: persistedVerifications.filter((verification) => verification.formal.kind !== "generic").length,
        formalPassed: persistedVerifications.filter((verification) => verification.formal.kind !== "generic" && verification.exitCode === 0).length,
        details: persistedVerifications.map((verification) => ({ kind: verification.formal.kind, evidence: verification.formal.evidence, summary: verification.formal.summary, ...(verification.formal.semanticMarker ? { semanticMarker: verification.formal.semanticMarker } : {}) })),
      },
      artifacts: { ...result.artifacts, ...artifactPaths },
    };
    const resultStore = new ResearchStore(statePath);
    resultStore.saveRun({ id: result.runId, experimentId: id, status: recorded.status, payload: recorded });
    for (const [name, path] of Object.entries(artifactPaths)) resultStore.saveArtifact({ id: `${result.runId}-${name}`, runId: result.runId, name, path, checksum: sha256File(path) });
    const initialExperimentAudit = auditExperiment(manifest, RunResultSchema.parse(recorded), {
      currentCommit: manifest.gitCommit,
      datasetVersion: manifest.datasetVersion,
      splitVersion: manifest.splitVersion,
      metricName: manifest.evaluation.metrics[0]?.name ?? adapter.config.metric.name,
      leakageAuditPassed: resultStore.experimentGates(id).leakageAuditPassed,
      reviewerApproved: resultStore.experimentGates(id).reviewerApproved,
      independentReplicationObserved: independentReplicationObserved(id, resultStore.experiments(), resultStore.runs()),
      externalScoreRequired: manifest.acceptance.requireExternalScore,
      externalScoreObserved: externalScoreObservedForExperiment(id, resultStore.submissions(), result.runId),
      artifactChecksums: Object.fromEntries(Object.entries(artifactPaths).map(([name, path]) => [name, sha256File(path)])),
    });
    resultStore.recordSubtaskAudit({ ...auditExperimentSubtask(manifest, initialExperimentAudit, [result.runId, ...Object.keys(artifactPaths)]), experimentId: id, runId: result.runId });
      const experimentTrajectoryEvents: TrajectoryEvent[] = [
        { id: `${result.runId}-process`, kind: "process", payload: { status: recorded.status, exitCode: recorded.exitCode, failureClass: recorded.failureClass ?? null } },
        ...Array.from({ length: Math.max(0, attempt - 1) }, (_, index) => ({ id: `${result.runId}-recovery-${index + 1}`, kind: "recovery" as const, payload: { attempt: index + 1, status: "completed" } })),
      { id: `${result.runId}-evaluator`, kind: "evaluator", payload: {
        metric: recorded.metrics[primaryMetricName] ?? null,
        metrics: recorded.metrics,
        outcomeType: manifest.outcomeType,
        durationMinutes: recorded.durationSeconds / 60,
        // Replay utility is normalized to the simulator's higher-is-better
        // convention, but remains merely an offline policy signal.
        ...(manifest.outcomeType === "metric" && typeof recorded.metrics[primaryMetricName] === "number" && Number.isFinite(recorded.metrics[primaryMetricName])
          ? { replayUtility: primaryMetricDirection === "minimize" ? -recorded.metrics[primaryMetricName] : recorded.metrics[primaryMetricName] }
          : {}),
        evidenceConsistent: recorded.status === "completed",
      } },
      { id: `${result.runId}-terminal`, kind: "terminal", payload: { status: recorded.status, goalAttained: recorded.status === "completed" && (manifest.outcomeType !== "metric" || recorded.metrics[primaryMetricName] !== undefined) } },
    ];
    const experimentQuality = evaluateTrajectory(experimentTrajectoryEvents);
    const experimentTrajectoryId = `trajectory_${result.runId}`;
    const experimentTrajectoryPayload = { manifest, hypothesis: hypothesis?.payload ?? null, verification: recorded.verification, events: experimentTrajectoryEvents };
    resultStore.saveTrajectory({ id: experimentTrajectoryId, runId: result.runId, experimentId: id, payload: experimentTrajectoryPayload, quality: experimentQuality });
    const experimentExperience = buildExperienceRecord({ trajectoryId: experimentTrajectoryId, payload: experimentTrajectoryPayload, quality: experimentQuality });
    const priorExperiences = resultStore.trajectoryHistory().filter((entry) => entry.id !== experimentTrajectoryId).map((entry) => buildExperienceRecord({ trajectoryId: entry.id, payload: entry.payload, quality: entry.quality as ReturnType<typeof evaluateTrajectory> }));
    resultStore.appendEvent("research.experience.recorded", { experience: experimentExperience, capabilityProfile: capabilityProfile([...priorExperiences, experimentExperience]), curriculum: selectCurriculum([...priorExperiences, experimentExperience]), source: "experiment" });
    const executionPlaybook = executionPlaybookFromExperience(experimentExperience);
    if (executionPlaybook) resultStore.appendEvent("research.execution.playbook", executionPlaybook);
    if (experimentQuality.overall !== "PASS") resultStore.appendEvent("trajectory.capability_gaps", { trajectoryId: `trajectory_${result.runId}`, gaps: Object.entries(experimentQuality).filter(([key, value]) => key !== "overall" && (value as { verdict: string }).verdict !== "PASS").map(([key, value]) => ({ dimension: key, verdict: (value as { verdict: string }).verdict, evidence: (value as { evidence: string[] }).evidence })) });
    if (recorded.status === "completed") {
      const baselineEvent = resultStore.eventsByType("baseline.completed").at(-1);
      const baselinePayload = baselineEvent?.payload as { metric?: unknown; metrics?: Record<string, number>; metricsByFold?: Record<string, number[]>; stdout?: string; stderr?: string; durationMs?: number; command?: string[]; cwd?: string } | undefined;
      const metricName = primaryMetricName;
      const parsedBaseline = baselinePayload?.stdout ? parseMetricOutput(baselinePayload.stdout, metricName) : { metrics: {} as Record<string, number>, metricsByFold: {} as Record<string, number[]>, subgroupDeltas: [] };
      const baselineMetric = typeof baselinePayload?.metric === "number" && Number.isFinite(baselinePayload.metric)
        ? baselinePayload.metric
        : parsedBaseline.metrics[metricName];
      if (typeof baselineMetric === "number" && Number.isFinite(baselineMetric)) {
        const baselineRun = {
          runId: `baseline-${baselineEvent?.createdAt ?? "recorded"}`,
          status: "completed" as const,
          exitCode: 0,
          durationSeconds: (baselinePayload?.durationMs ?? 0) / 1000,
          metrics: baselinePayload?.metrics && Object.keys(baselinePayload.metrics).length ? baselinePayload.metrics : { [metricName]: baselineMetric },
          metricsByFold: baselinePayload?.metricsByFold && Object.keys(baselinePayload.metricsByFold).length ? baselinePayload.metricsByFold : { [metricName]: baselinePayload?.stdout ? parsedBaseline.metricsByFold[metricName] ?? [] : [] },
          subgroupDeltas: parsedBaseline.subgroupDeltas,
          artifacts: {},
          stdout: baselinePayload?.stdout,
          stderr: baselinePayload?.stderr,
          command: baselinePayload?.command,
          cwd: baselinePayload?.cwd,
        };
        const comparison = compareRuns(baselineRun, RunResultSchema.parse(recorded), metricName, primaryMetricDirection === "minimize");
        // The search ratchet climbs on every completed run that beat the champion, as autoresearch
        // keeps each improving commit. Validation acceptance gates claims and submissions, not search.
        const campaignStartedAt = activeCampaignStart(resultStore);
        const acceptedExperimentIds = new Set(championExperimentIds(resultStore, campaignStartedAt).filter((experimentId) => experimentId !== id));
        const historicalRuns = resultStore.experiments().flatMap((candidate) => {
          if (!acceptedExperimentIds.has(candidate.id)) return [];
          const candidateManifest = ExperimentManifestSchema.safeParse(candidate.payload);
          if (!candidateManifest.success || candidateManifest.data.datasetVersion !== manifest.datasetVersion || candidateManifest.data.splitVersion !== manifest.splitVersion) return [];
          const runId = (candidate.payload as { runId?: unknown }).runId;
          const run = typeof runId === "string" ? resultStore.runs().find((entry) => entry.id === runId) : undefined;
          const metric = run ? Number((run.payload as { metrics?: Record<string, unknown> }).metrics?.[metricName]) : Number.NaN;
          if (!run || !Number.isFinite(metric)) return [];
          return [{ id: run.id, metric, run: RunResultSchema.parse(run.payload) }];
        });
        const ratchet = selectRatchetReference(
          { id: baselineRun.runId, metric: baselineMetric },
          historicalRuns.map(({ id: historicalId, metric }) => ({ id: historicalId, metric, accepted: true })),
          primaryMetricDirection,
        );
        const ratchetBaselineRun = historicalRuns.find((entry) => entry.id === ratchet.sourceId)?.run ?? baselineRun;
        const ratchetComparison = ratchet.sourceId === baselineRun.runId ? comparison : compareRuns(ratchetBaselineRun, RunResultSchema.parse(recorded), metricName, primaryMetricDirection === "minimize");
        const replicationPlan = (entry.payload as { replicationPlan?: ReplicationPlan } | undefined)?.replicationPlan;
        const ratchetPolicy = { ...resolveRatchetPolicy(adapter.config.ratchet), ...(replicationPlan ? { bootstrapSeed: replicationPlan.bootstrapSeed } : {}) };
        const referenceUnitScores = ratchet.sourceId === baselineRun.runId
          ? unitScoresArtifactPath((baselinePayload as { artifactPaths?: unknown } | undefined)?.artifactPaths)
          : unitScoresArtifactPath((resultStore.runs().find((entry) => entry.id === ratchet.sourceId)?.payload as { artifacts?: unknown } | undefined)?.artifacts);
        const pairedEvidence = pairedRatchetEvidence(adapter.config, referenceUnitScores, unitScoresArtifactPath(artifactPaths), ratchetPolicy);
        const runResources = runResourceVerdict(adapter.config, `${evaluator?.stdout ?? ""}\n${result.stdout ?? ""}`, result.cwd ?? experimentCwd);
        if (runResources) resultStore.appendEvent("experiment.resources.checked", { experimentId: id, stage: "full_validation", runId: result.runId, ...runResources });
        const gatedDecision = applySegmentGates(decideRatchet({ scalarImproved: ratchetComparison.direction === "improved", scalarDelta: ratchetComparison.delta === null ? null : primaryMetricDirection === "minimize" ? -ratchetComparison.delta : ratchetComparison.delta, paired: pairedEvidence.paired, policy: ratchetPolicy }), judgeSegments(pairedEvidence.perSegment ?? {}, ratchetPolicy));
        // A gain that cannot run on the hosted machine is not a gain.
        const ratchetDecision = runResources && !runResources.ok ? { ...gatedDecision, accept: false, verdict: "over_budget" as const, reason: `over hosted limits: ${runResources.reasons.join("; ")}` } : gatedDecision;
        resultStore.appendEvent("experiment.ratchet.checked", { experimentId: id, originalBaseline: baselineMetric, reference: ratchet, referenceRunId: ratchet.sourceId, referenceMetric: ratchetBaselineRun.metrics[metricName] ?? baselineMetric, comparison: ratchetComparison, decision: ratchetDecision, ...(pairedEvidence.note ? { unitScoreNote: pairedEvidence.note } : {}) });
        const ledgerHypothesis = hypothesis?.payload as { title?: unknown; formulationFamily?: unknown; mechanism?: unknown; proposedChange?: unknown } | undefined;
        const recordRatchetStep = (accepted: boolean, verdict: string, reason: string, stage: "full" | "holdout" = "full"): void => {
          try {
            const referenceMetric = ratchetBaselineRun.metrics[metricName] ?? baselineMetric;
            const candidateMetric = recorded.metrics[metricName];
            appendImprovement(stateDirectory, {
              campaignStartedAt,
              experimentId: id,
              runId: result.runId,
              stage,
              title: typeof ledgerHypothesis?.title === "string" ? ledgerHypothesis.title : undefined,
              family: typeof ledgerHypothesis?.formulationFamily === "string" ? ledgerHypothesis.formulationFamily : undefined,
              techniqueClass: classifyTechnique({ family: typeof ledgerHypothesis?.formulationFamily === "string" ? ledgerHypothesis.formulationFamily : undefined, title: typeof ledgerHypothesis?.title === "string" ? ledgerHypothesis.title : undefined, mechanism: typeof ledgerHypothesis?.mechanism === "string" ? ledgerHypothesis.mechanism : undefined }),
              metricName,
              direction: primaryMetricDirection,
              referenceId: ratchet.sourceId,
              referenceMetric: typeof referenceMetric === "number" ? referenceMetric : null,
              candidateMetric: typeof candidateMetric === "number" ? candidateMetric : null,
              improvement: typeof candidateMetric === "number" && typeof referenceMetric === "number" ? (primaryMetricDirection === "minimize" ? referenceMetric - candidateMetric : candidateMetric - referenceMetric) : null,
              accepted,
              verdict,
              mode: ratchetDecision.mode,
              reason: replicationReason(replicationPlan, reason),
              ...(ratchetDecision.paired ? { ci: { lower: ratchetDecision.paired.lower, upper: ratchetDecision.paired.upper, confidence: ratchetDecision.paired.confidence, matched: ratchetDecision.paired.matched, probabilityImproved: ratchetDecision.paired.probabilityImproved } } : {}),
              ...(runResources ? { resources: { ...(runResources.peakRssMb !== undefined ? { peakRssMb: runResources.peakRssMb } : {}), ...(runResources.wallSeconds !== undefined ? { wallSeconds: runResources.wallSeconds } : {}), ...(runResources.predictedHostedWallSeconds !== undefined ? { predictedHostedWallSeconds: runResources.predictedHostedWallSeconds } : {}), ...(runResources.measuredHostedWallSeconds !== undefined ? { measuredHostedWallSeconds: runResources.measuredHostedWallSeconds } : {}), ok: runResources.ok, reasons: runResources.reasons } } : {}),
              ...(ratchetDecision.segments?.length ? { segments: ratchetDecision.segments.map((entry) => ({ segment: entry.segment, role: entry.role, passed: entry.passed, ...(entry.paired ? { lower: entry.paired.lower, upper: entry.paired.upper, meanImprovement: entry.paired.meanImprovement, matched: entry.paired.matched } : {}) })) } : {}),
            });
            recordCardVerdict(stateDirectory, resultStore, adapter.config, ledgerHypothesis, id, { ratchetVerdict: verdict, observedGain: ratchetDecision.paired?.meanImprovement ?? (typeof candidateMetric === "number" && typeof referenceMetric === "number" ? (primaryMetricDirection === "minimize" ? referenceMetric - candidateMetric : candidateMetric - referenceMetric) : null), ...(ratchetDecision.paired ? { ci: { lower: ratchetDecision.paired.lower, upper: ratchetDecision.paired.upper } } : {}), ...(ratchetDecision.segments?.length ? { segments: ratchetDecision.segments.map((entry) => ({ segment: entry.segment, ...(entry.paired ? { paired: { meanImprovement: entry.paired.meanImprovement, lower: entry.paired.lower, upper: entry.paired.upper } } : {}) })) } : {}) });
          } catch (error) {
            resultStore.appendEvent("experiment.improvement_ledger.failed", { experimentId: id, error: error instanceof Error ? error.message : String(error) });
          }
        };
        if (!ratchetDecision.accept) {
          recordRatchetStep(false, ratchetDecision.verdict, ratchetDecision.reason);
          if (ratchetComparison.direction === "improved") console.log(`${metricName} improved on the aggregate but the paired unit test did not confirm it (${ratchetDecision.verdict}: ${ratchetDecision.reason}); not kept.`);
        }
        if (ratchetDecision.accept) {
          const holdoutCommand = adapter.config.evaluator.holdoutCommand;
          let holdoutPassed = true;
          if (holdoutCommand) {
            let reference = holdoutReference(resultStore, campaignStartedAt);
            if (reference === undefined) {
              reference = await holdoutMetricFor(adapter.workspacePath(root), holdoutCommand, prepareExperimentEnvironment(manifest, adapter.workspacePath(root)), metricName, adapter.config.evaluatorTimeoutMinutes);
              resultStore.appendEvent("experiment.holdout.completed", { experimentId: "original", metric: reference ?? null, kept: reference !== undefined });
            }
            const candidateHoldout = await holdoutMetricFor(experimentCwd, commandForCandidate(holdoutCommand, hypothesis?.payload), experimentEnvironment, metricName, adapter.config.evaluatorTimeoutMinutes);
            holdoutPassed = holdoutAllows(candidateHoldout, reference, primaryMetricDirection);
            resultStore.appendEvent("experiment.holdout.completed", { experimentId: id, metric: candidateHoldout ?? null, reference: reference ?? null, kept: holdoutPassed });
          }
          if (holdoutPassed) {
            resultStore.appendEvent("experiment.champion.updated", { experimentId: id, runId: result.runId, metric: recorded.metrics[metricName], previousRunId: ratchet.sourceId, previousMetric: ratchetBaselineRun.metrics[metricName] ?? baselineMetric, hypothesisId: manifest.hypothesisId, ratchetMode: ratchetDecision.mode });
            runNotify(adapter.config.notify, "new-champion", { experimentId: id, metric: recorded.metrics[metricName], previousMetric: ratchetBaselineRun.metrics[metricName] ?? baselineMetric }, { root, stateDirectory });
            recordRatchetStep(true, "keep", ratchetDecision.reason);
            console.log(`New champion: ${metricName} ${ratchetBaselineRun.metrics[metricName] ?? baselineMetric} → ${recorded.metrics[metricName]}; later experiments start from this implementation.`);
          } else {
            console.log(`${metricName} improved but the hidden holdout did not; not kept (likely overfitting the development split).`);
            recordRatchetStep(false, "holdout_regressed", "primary improved but the hidden holdout regressed", "holdout");
          }
        }
        // A replication of a deterministic dev-split evaluation reproduces the original exactly. When a hidden holdout exists
        // it is the disjoint data the replication is judged on, whether or not the dev-split ratchet accepted the run.
        const replicationHoldoutCommand = adapter.config.evaluator.holdoutCommand;
        if (replicationPlan?.useHoldout && replicationHoldoutCommand && !ratchetDecision.accept) {
          let holdoutBaseline = holdoutReference(resultStore, campaignStartedAt);
          if (holdoutBaseline === undefined) {
            holdoutBaseline = await holdoutMetricFor(adapter.workspacePath(root), replicationHoldoutCommand, prepareExperimentEnvironment(manifest, adapter.workspacePath(root)), metricName, adapter.config.evaluatorTimeoutMinutes);
            resultStore.appendEvent("experiment.holdout.completed", { experimentId: "original", metric: holdoutBaseline ?? null, kept: holdoutBaseline !== undefined });
          }
          const replicationHoldout = await holdoutMetricFor(experimentCwd, commandForCandidate(replicationHoldoutCommand, hypothesis?.payload), experimentEnvironment, metricName, adapter.config.evaluatorTimeoutMinutes);
          const agrees = holdoutAllows(replicationHoldout, holdoutBaseline, primaryMetricDirection);
          resultStore.appendEvent("experiment.holdout.completed", { experimentId: id, metric: replicationHoldout ?? null, reference: holdoutBaseline ?? null, kept: agrees, replication: true });
          recordRatchetStep(false, agrees ? "replication_holdout_agrees" : "replication_holdout_disagrees", `disjoint holdout ${replicationHoldout ?? "n/a"} vs reference ${holdoutBaseline ?? "n/a"}`, "holdout");
        }
        const operator = manifest.searchOperator ?? "ucb_portfolio";
        resultStore.appendEvent("experiment.comparison.completed", { experimentId: id, baselineSource: baselineEvent?.createdAt ?? "baseline", comparison, searchOperator: operator });
        const gates = resultStore.experimentGates(id);
        // Failed and rejected attempts still consumed a hypothesis slot. Do
        // not let a campaign hide them by counting only completed winners.
        const comparisonCount = comparisonFamilySize(resultStore.experiments().map((candidate) => candidate.payload as { datasetVersion?: unknown; outcomeType?: unknown }), manifest.datasetVersion);
        const sequentialLook = Math.max(1, resultStore.experiments().filter((candidate) => {
          const candidatePayload = candidate.payload as { hypothesisId?: unknown };
          return candidatePayload.hypothesisId === manifest.hypothesisId;
        }).length);
        const acceptance = evaluateValidationAcceptance({
          baseline: ratchetBaselineRun,
          candidate: RunResultSchema.parse(recorded),
          metric: metricName,
          direction: primaryMetricDirection,
          minimumDelta: manifest.acceptance.minimumPrimaryDelta,
          maximumRegressionShift: manifest.acceptance.maximumRegressionShift,
          requireReplication: manifest.acceptance.requireReplication,
          largeGainThreshold: manifest.acceptance.largeGainThreshold,
          evaluationCoverage: validateEvaluationMatrix(manifest, recorded, metricName).valid,
          leakageAuditPassed: gates.leakageAuditPassed,
          reviewerApproved: gates.reviewerApproved,
          independentReplicationObserved: (typeof entryPayload.replicationOf === "string" || typeof manifest.parent === "string") && (entryPayload as { replicationPlan?: { independent?: unknown } }).replicationPlan?.independent !== false,
          comparisonCount,
          sequentialLook,
          requirePermutationTest: true,
          subgroupDeltas: recorded.subgroupDeltas,
          requiresSubgroupAnalysis: (adapter.config.validation?.secondarySplits.length ?? 0) > 0,
          subgroupAnalysisObserved: recorded.subgroupDeltas.length > 0,
          secondaryMetrics: declaredSecondaryMetrics,
        });
        resultStore.appendEvent("experiment.validation.assessed", { experimentId: id, acceptance, comparisonCount, sequentialLook, sequentialAlpha: acceptance.sequentialAlpha, adjustedProbabilityThreshold: acceptance.adjustedProbabilityThreshold, gates: acceptance.gates, normalizedDelta: acceptance.normalizedDelta, worstSubgroupDelta: acceptance.worstSubgroupDelta });
        const runtimeContext = entryPayload.runtimeContext && typeof entryPayload.runtimeContext === "object" ? entryPayload.runtimeContext as { provider?: string; model?: string; phase?: string } : {};
        const declaredForecast = hypothesis?.payload && typeof hypothesis.payload === "object"
          ? (hypothesis.payload as { expectedMetricDelta?: { low?: unknown; median?: unknown; high?: unknown } }).expectedMetricDelta
          : undefined;
        if (declaredForecast && typeof comparison.delta === "number" && Number.isFinite(comparison.delta)
          && typeof declaredForecast.low === "number" && typeof declaredForecast.median === "number" && typeof declaredForecast.high === "number") {
          const forecast = assessForecast({ low: declaredForecast.low, median: declaredForecast.median, high: declaredForecast.high }, comparison.delta);
          resultStore.appendEvent("research.forecast.assessed", { experimentId: id, hypothesisId: manifest.hypothesisId, competitionId: adapter.id, provider: runtimeContext.provider, model: runtimeContext.model, forecast });
        }
        if (operator) {
        const improvementDelta = ratchetComparison.delta === null ? undefined : primaryMetricDirection === "minimize" ? -ratchetComparison.delta : ratchetComparison.delta;
          resultStore.appendEvent("research.search.reward", { experimentId: id, competitionId: adapter.id, datasetRevision: manifest.datasetVersion, operator, reward: searchReward(improvementDelta, recorded.status === "completed", comparison.evidence === "replicated"), valid: recorded.status === "completed", reproducible: comparison.evidence === "replicated", delta: improvementDelta, durationSeconds: recorded.durationSeconds, executor: manifest.resources.executor, provider: runtimeContext.provider, model: runtimeContext.model, phase: runtimeContext.phase, gpu: manifest.resources.gpu ?? undefined });
        }
      } else {
        resultStore.appendEvent("experiment.comparison.insufficient_data", { experimentId: id, reason: "No finite baseline metric was available." });
      }
    }
    const terminalRecovery = recorded.status === "completed" ? undefined : recoveryRouteDirective(recorded.failureClass);
    resultStore.saveExperiment({ id, payload: { ...(entry.payload as Record<string, unknown>), status: recorded.status === "completed" ? "completed" : "failed", runId: result.runId, worktreePath: experimentCwd, executionPlan, ...(terminalRecovery ? { recoveryRoute: { ...terminalRecovery, attempts: attempt, runId: result.runId, recordedAt: new Date().toISOString() } } : {}) } });
    if (typeof manifest.parent === "string") {
      const parentEntry = resultStore.experiments().find((candidate) => candidate.id === manifest.parent);
      const parentManifest = parentEntry ? ExperimentManifestSchema.safeParse(parentEntry.payload) : undefined;
      const parentRunId = parentEntry && typeof (parentEntry.payload as { runId?: unknown }).runId === "string" ? (parentEntry.payload as { runId: string }).runId : undefined;
      const parentRun = parentRunId ? resultStore.runs().find((candidate) => candidate.id === parentRunId) : undefined;
      if (parentManifest?.success && parentRun) {
        const parentChecksums = Object.fromEntries(resultStore.artifacts(parentRun.id).map((artifact) => [artifact.name, artifact.checksum]));
        const parentMetricName = parentManifest.data.evaluation.metrics[0]?.name ?? primaryMetricName;
        const refreshed = refreshExperimentAudit(parentManifest.data, RunResultSchema.parse(parentRun.payload), { currentCommit: parentManifest.data.gitCommit, datasetVersion: parentManifest.data.datasetVersion, splitVersion: parentManifest.data.splitVersion, metricName: parentMetricName, leakageAuditPassed: resultStore.experimentGates(manifest.parent).leakageAuditPassed, reviewerApproved: resultStore.experimentGates(manifest.parent).reviewerApproved, independentReplicationObserved: true, artifactChecksums: parentChecksums }, [parentRun.id, ...Object.keys(parentChecksums), `replication:${id}`]);
        resultStore.recordSubtaskAudit({ ...refreshed.subtaskAudit, experimentId: manifest.parent, runId: parentRun.id, refreshTrigger: "replication_completed", replicationExperimentId: id });
        resultStore.appendEvent("experiment.audit.refreshed", { experimentId: manifest.parent, runId: parentRun.id, trigger: "replication_completed", replicationExperimentId: id, accepted: refreshed.audit.accepted, subtaskAudit: refreshed.subtaskAudit });
      }
    }
    resultStore.close();
    console.log(`Experiment ${id}: ${recorded.status}`);
    console.log(`Run: ${result.runId}`);
    console.log(`Metric (${primaryMetricName}): ${recorded.metrics[primaryMetricName] ?? "not parsed"}`);
    console.log(`Artifacts: ${Object.keys(artifactPaths).join(", ")}`);
    if (recorded.exitCode !== 0) process.exitCode = recorded.exitCode;
  });
experiment.command("audit")
  .argument("<experiment>", "experiment identifier")
  .description("Audit an experiment's reproducibility and evidence gates")
  .action(async (id: string) => {
    const store = new ResearchStore(statePath);
    const entry = store.experiments().find((candidate) => candidate.id === id);
    if (!entry) { store.close(); throw new Error(`Experiment ${id} is not registered.`); }
    const payload = entry.payload as Record<string, unknown>;
    const run = store.runs().find((candidate) => candidate.id === payload.runId || candidate.experimentId === id);
    if (!run) { store.close(); throw new Error(`No run recorded for experiment ${id}.`); }
    const gates = store.experimentGates(id);
    const artifactChecksums = Object.fromEntries(store.artifacts(run.id).map((artifact) => [artifact.name, artifact.checksum]));
    const replicationObserved = independentReplicationObserved(id, store.experiments(), store.runs());
    const externalScoreObserved = externalScoreObservedForExperiment(id, store.submissions(), run.id);
    const currentCommit = await runProcess(["git", "rev-parse", "HEAD"], root);
    store.close();
    const manifest = ExperimentManifestSchema.parse(payload);
    const runResult = RunResultSchema.parse(run.payload);
    const adapter = activeCompetition();
    const audit = auditExperiment(manifest, runResult, {
      currentCommit: currentCommit.stdout.trim(),
      datasetVersion: adapter.config.datasetRevision,
      splitVersion: manifest.splitVersion,
      metricName: manifest.evaluation.metrics[0]?.name ?? adapter.config.metric.name,
      leakageAuditPassed: gates.leakageAuditPassed,
      reviewerApproved: gates.reviewerApproved,
      independentReplicationObserved: replicationObserved,
      externalScoreRequired: manifest.acceptance.requireExternalScore,
      externalScoreObserved,
      artifactChecksums,
    });
    const subtaskAudit = auditExperimentSubtask(manifest, audit, [run.id, ...Object.keys(artifactChecksums)]);
    const auditStore = new ResearchStore(statePath);
    auditStore.recordSubtaskAudit({ ...subtaskAudit, experimentId: id, runId: run.id });
    auditStore.appendEvent("experiment.audit.completed", { experimentId: id, accepted: audit.accepted, subtaskAudit });
    auditStore.close();
    console.log(`Evidence audit · ${id}\nStatus: ${audit.accepted ? "ACCEPTED" : "NOT ACCEPTED"}\n\n${Object.entries(audit.gates).map(([name, passed]) => `  ${passed ? "✓" : "·"} ${name}`).join("\n")}${audit.reasons.length ? `\n\nReasons:\n${audit.reasons.map((reason) => `- ${reason}`).join("\n")}` : ""}\n\nCriterion audit: ${subtaskAudit.complete ? "complete" : `blocked (${subtaskAudit.unmetRequired.join(", ")})`}`);
    if (!audit.accepted) process.exitCode = 2;
  });
program.addCommand(experiment);

async function launchTui(): Promise<void> {
  if (!process.stdin.isTTY) {
    await startInteractive(root, statePath);
    return;
  }
  // The TUI owns the primary Evidra experience; readline remains available for pipes and scripts.
  process.stdout.write("\u001b[?1049h\u001b[H\u001b[2J");
  let restored = false;
  const restoreTerminal = (): void => {
    if (restored) return;
    restored = true;
    process.stdout.write("\u001b[?1049l");
  };
  process.once("exit", restoreTerminal);
  await new Promise<void>((resolve) => {
    const instance = render(React.createElement(App, { root }));
    instance.waitUntilExit().then(() => { restoreTerminal(); resolve(); });
  });
}

program.command("tui").description("Open Evidra's interactive terminal workbench").action(launchTui);

try {
  if (process.argv.length <= 2) await launchTui();
  else await program.parseAsync();
} catch (error: unknown) {
  try { pauseCampaignAfterControllerError(error); } catch { /* Preserve the original controller error if recovery itself fails. */ }
  console.error(error instanceof Error ? error.message : error);
  // 75 (EX_TEMPFAIL) marks "not started: launch path or dependency"; callers retry later without counting an attempt.
  process.exitCode = process.exitCode === 75 ? 75 : 1;
}
