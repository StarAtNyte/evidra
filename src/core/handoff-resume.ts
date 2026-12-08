import { ResearchStore } from "./store.js";
import { extendCampaignBudget, resumeCampaign } from "./campaign.js";
import { readHandoff, type Handoff } from "./handoff.js";
import { resumeSuspendedTraining } from "./training.js";
import { extendSoftBudget, firstRecordedBudgetMinutes, reconcileSoftBudget, resolveBudgetSettings, type SoftBudgetState } from "./budget-policy.js";

export interface ResumePlan {
  handoff: Handoff;
  resumedJobs: string[];
  /** What was done to the campaign record: reopened, extended, or untouched. */
  campaignActions: string[];
  /** argv for `evidra` that continues the campaign (run by the caller, or by the daemon). */
  command: string[];
}

/**
 * Continue a campaign from HANDOFF.json alone: re-queue every suspended training job at its checkpoint, reopen the campaign
 * record (completed by wind-down, or paused on the budget ceiling), optionally extend the budget, and return the start command.
 */
export function resumeFromHandoff(input: { stateDirectory: string; statePath: string; extendMinutes?: number; dryRun?: boolean; now?: Date }): ResumePlan {
  const handoff = readHandoff(input.stateDirectory);
  if (!handoff) throw new Error(`No HANDOFF.json in ${input.stateDirectory}. Run \`evidra handoff\` on the campaign first.`);
  const now = input.now ?? new Date();
  const resumedJobs: string[] = [];
  const campaignActions: string[] = [];
  for (const job of handoff.jobs.suspended) {
    if (!input.dryRun && resumeSuspendedTraining(handoff.projectRoot, job.experimentId)?.status === "queued") resumedJobs.push(job.experimentId);
    else if (input.dryRun) resumedJobs.push(job.experimentId);
  }
  const store = new ResearchStore(input.statePath);
  try {
    let campaign = store.campaign() as (Record<string, unknown> & { status?: string; startedAt?: string; budgetMinutes?: number; pausedAt?: string; finishedAt?: string; budgetExhausted?: boolean; windDown?: unknown; softBudget?: SoftBudgetState }) | undefined;
    if (campaign?.startedAt && typeof campaign.budgetMinutes === "number") {
      const reopen = campaign.status === "completed" && handoff.reason !== "manual" && (campaign.windDown !== undefined || input.extendMinutes !== undefined);
      if (campaign.status === "completed" && !reopen) campaignActions.push("campaign is completed and not reopenable without --extend");
      if (campaign.status === "completed" && reopen) {
        campaign = { ...campaign, status: "paused", pausedAt: campaign.finishedAt ?? now.toISOString() };
        delete campaign.windDown;
        campaignActions.push("reopened a campaign completed by wind-down");
      }
      if (input.extendMinutes && input.extendMinutes > 0 && campaign.status !== "completed") {
        const settings = resolveBudgetSettings(undefined);
        if (campaign.softBudget) {
          // Extend the target and re-derive the ceiling from it (never multiply the ceiling again).
          const first = firstRecordedBudgetMinutes(store.eventsByType("research.campaign.updated").filter((event) => (event.payload as { startedAt?: unknown }).startedAt === campaign!.startedAt).sort((left, right) => left.createdAt.localeCompare(right.createdAt)), campaign.startedAt);
          const soft = extendSoftBudget(reconcileSoftBudget({ saved: campaign.softBudget, budgetMinutes: campaign.budgetMinutes!, firstRecordedBudgetMinutes: first }, settings), input.extendMinutes, settings);
          campaign = { ...campaign, softBudget: soft, budgetMinutes: soft.ceilingMinutes, budgetExhausted: false };
          campaignActions.push(`budget extended by ${input.extendMinutes} min (target ${soft.targetMinutes}, ceiling ${campaign.budgetMinutes})`);
        } else {
          campaign = extendCampaignBudget(campaign as Parameters<typeof extendCampaignBudget>[0], input.extendMinutes) as typeof campaign;
          campaignActions.push(`budget extended by ${input.extendMinutes} min (ceiling ${campaign.budgetMinutes})`);
        }
      }
      if (campaign.status === "paused") { campaign = resumeCampaign(campaign as Parameters<typeof resumeCampaign>[0]) as typeof campaign; campaign.budgetExhausted = false; campaignActions.push("campaign resumed"); }
      if (!input.dryRun) {
        store.saveCampaign(campaign);
        store.appendEvent("handoff.resumed", { from: handoff.writtenAt, reason: handoff.reason, resumedJobs, campaignActions });
      }
    }
  } finally { store.close(); }
  return { handoff, resumedJobs, campaignActions, command: handoff.resume.command };
}
