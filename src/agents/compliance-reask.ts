import { ComplianceDeclarationSchema, complianceDeclarationGuidance, missingDeclarationFields, type ComplianceConfig, type ComplianceDeclaration } from "../core/compliance.js";
import type { AgentResult } from "../core/types.js";
import { runWithLocalFallback, type AgentProvider } from "./codex-exec.js";

export interface ComplianceReaskItem { title: string; mechanism?: string; proposedChange?: string; missing: string[] }

/** Hypotheses whose theory card lacks the required compliance declarations. Empty when no rules are configured. */
export function hypothesesMissingCompliance(config: ComplianceConfig | undefined, hypotheses: ReadonlyArray<{ title: string; mechanism?: string; proposedChange?: string; theoryCard?: unknown }>): ComplianceReaskItem[] {
  if (!config || (!config.rules.length && !config.allowedData.length)) return [];
  return hypotheses.flatMap((hypothesis) => {
    const card = parseCard(hypothesis.theoryCard);
    const missing = missingDeclarationFields(card);
    return missing.length ? [{ title: hypothesis.title, ...(hypothesis.mechanism ? { mechanism: hypothesis.mechanism } : {}), ...(hypothesis.proposedChange ? { proposedChange: hypothesis.proposedChange } : {}), missing }] : [];
  });
}

export function parseCard(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === "string") { try { return parseCard(JSON.parse(value)); } catch { return undefined; } }
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

/** Merge the answered declarations into each hypothesis's card; only declaration keys are taken. */
export function mergeDeclarations<T extends { title: string; theoryCard?: unknown }>(hypotheses: readonly T[], answers: ReadonlyMap<string, ComplianceDeclaration>): T[] {
  return hypotheses.map((hypothesis) => {
    const declaration = answers.get(hypothesis.title);
    if (!declaration) return hypothesis;
    const card = parseCard(hypothesis.theoryCard) ?? {};
    return { ...hypothesis, theoryCard: { ...card, dataAccess: declaration.dataAccess, ruleRisks: declaration.ruleRisks, selfCritique: declaration.selfCritique, scope: declaration.scope } };
  });
}

export function parseDeclarationAnswers(output: unknown): Map<string, ComplianceDeclaration> {
  const text = String(output).trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
  let value: unknown;
  try { value = JSON.parse(text); } catch {
    const start = text.indexOf("{"); const end = text.lastIndexOf("}");
    if (start < 0 || end <= start) return new Map();
    try { value = JSON.parse(text.slice(start, end + 1)); } catch { return new Map(); }
  }
  const list = (value as { declarations?: unknown } | undefined)?.declarations;
  const answers = new Map<string, ComplianceDeclaration>();
  if (!Array.isArray(list)) return answers;
  for (const entry of list) {
    const title = (entry as { title?: unknown } | undefined)?.title;
    if (typeof title !== "string") continue;
    const parsed = ComplianceDeclarationSchema.safeParse(entry);
    if (parsed.success) answers.set(title, parsed.data);
  }
  return answers;
}

const OUTPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["declarations"],
  properties: { declarations: { type: "array", items: { type: "object", additionalProperties: false, required: ["title", "dataAccess", "ruleRisks", "selfCritique", "scope"], properties: {
    title: { type: "string" },
    dataAccess: { type: "array", items: { type: "string" } },
    ruleRisks: { type: "array", items: { type: "object", additionalProperties: false, required: ["rule", "why"], properties: { rule: { type: "string" }, why: { type: "string" } } } },
    selfCritique: { type: "array", items: { type: "object", additionalProperties: false, required: ["rule", "verdict", "argument"], properties: { rule: { type: "string" }, verdict: { type: "string", enum: ["clear", "brushes", "violates"] }, argument: { type: "string" } } } },
    scope: { type: "object", additionalProperties: false, required: ["datasets"], properties: { datasets: { type: "array", items: { type: "string" } } } },
  } } } },
};

/**
 * One targeted re-ask of the director for the compliance declarations that its hypotheses omitted.
 * Returns only the answers that validate; a failed or partial answer leaves the hypothesis as it was.
 */
export async function reaskComplianceDeclarations(input: {
  config: ComplianceConfig;
  items: readonly ComplianceReaskItem[];
  options: { provider: AgentProvider; model: string; cwd: string; reasoningEffort?: string; timeoutMs?: number; limitPolicy?: "auto" | "wait" | "fallback" | "stop"; fallbackLocalModel?: string; onUsage?: (usage: AgentResult["usage"], provider: string, model: string) => void };
  onProgress?: (message: string) => void;
}): Promise<Map<string, ComplianceDeclaration>> {
  const { config, items, options } = input;
  const guidance = complianceDeclarationGuidance(config, [...new Set(items.flatMap((item) => item.missing))]);
  const objective = [
    "Your last decision proposed hypotheses without the compliance declarations this competition requires, so the compliance gate would refuse them before any compute is spent.",
    "For EACH hypothesis listed, return its declarations only. Do not change the idea, do not propose new ones, do not use tools.",
    guidance.message,
    `Return ONLY JSON: {"declarations":[{"title":"exact hypothesis title","dataAccess":[...],"ruleRisks":[{"rule","why"}],"selfCritique":[{"rule","verdict":"clear|brushes|violates","argument"}],"scope":{"datasets":[...]}}]}. Be honest: if an idea touches data a rule forbids, say brushes or violates.`,
  ].join("\n\n");
  try {
    const result = await runWithLocalFallback({ role: "research director", objective, context: { competitionRules: config.rules.map((rule) => ({ id: rule.id, description: rule.description, forbiddenData: rule.forbiddenData })), allowedData: config.allowedData, allowedValues: guidance.allowedValues, example: guidance.example, hypotheses: items }, outputSchema: OUTPUT_SCHEMA } as never,
      { provider: options.provider, model: options.model, cwd: options.cwd, networkAccessEnabled: false, webSearchMode: "disabled", ...(options.reasoningEffort ? { reasoningEffort: options.reasoningEffort } : {}), ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}), ...(options.limitPolicy ? { limitPolicy: options.limitPolicy } : {}) },
      options.fallbackLocalModel, input.onProgress);
    options.onUsage?.(result.usage, result.provider, result.model ?? options.model);
    return parseDeclarationAnswers(result.output);
  } catch (error) {
    input.onProgress?.(`Compliance re-ask failed: ${error instanceof Error ? error.message : String(error)}`);
    return new Map();
  }
}
