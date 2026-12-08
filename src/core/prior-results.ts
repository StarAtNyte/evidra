/**
 * Prior results: a project's own experiment history (markdown notes, status
 * logs, result tables) turned into structured evidence.
 *
 * A fresh director knows nothing about months of earlier attempts and will
 * re-propose ideas the history already rules out. This module extracts
 * "prior attempt" records (idea, technique class, outcome, metrics, transfer
 * note, provenance), summarises them per technique class, and lets scout
 * treat a class with several prior negative results as starting on cooldown
 * and a class with prior positive transfer as a priority.
 *
 * Prior records are kept apart from this campaign's own runs: they live under
 * their own event types, never enter the scout ledger or the champion logic,
 * and always carry the source file and line span they came from.
 *
 * Extraction is deterministic (tables with a score/delta column, negative or
 * neutral markers, signed deltas, "A -> B" pairs). An LLM pass is optional and
 * only parsed here; the CLI decides whether to run it.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { classifyTechnique, techniqueLabel } from "./scout.js";
export { citesDifferingMechanism } from "./scout.js";

export type PriorOutcome = "positive" | "negative" | "neutral";

export interface PriorRecord {
  id: string;
  idea: string;
  techniqueClass: string;
  outcome: PriorOutcome;
  metricBefore?: number;
  metricAfter?: number;
  /** Signed change as written in the source (positive is better under the project's direction once oriented). */
  delta?: number;
  /** True when the gain was seen on held-out / public evidence, false when a dev gain failed to carry, absent when unknown. */
  transferred?: boolean;
  transferNote?: string;
  source: { file: string; startLine: number; endLine: number };
  parser: "heuristic" | "llm";
}

export interface PriorImportBatch {
  importId: string;
  file: string;
  sha256: string;
  parser: "heuristic" | "llm";
  count: number;
  importedAt: string;
}

export interface PriorSource { path: string; parser?: "auto" | "table" | "bullets" | "llm" }

export interface ParseOptions {
  /** Metric direction; deltas are oriented so that positive is better. */
  direction?: "maximize" | "minimize";
  /** Source label recorded as provenance (usually a project-relative path). */
  file: string;
  hint?: PriorSource["parser"];
}

const NEGATIVE = /\b(negative|failed|did not (?:carry|transfer|pass|help|improve|move|beat|clear)|didn't|does not (?:transfer|help|improve)|no gain|no improvement|not (?:transfer|improv)|worse|regress(?:ed|ion)?|rejected|abandoned|below (?:the )?(?:baseline|best|gate|champion|bar)|not built|(?:at|or) below baseline|under the gate|costs? recall|hurt|collapsed)\b/i;
const NEUTRAL = /\b(neutral|no change|unchanged|flat|within noise|indistinguishable|a wash)\b/i;
const POSITIVE = /\b(new (?:public )?best|best public|moved the public|transfers|transferred|carried (?:to|over)|beat the (?:baseline|champion)|passed the gate)\b/i;
const NO_TRANSFER = /\b(did not (?:carry|transfer)|does not (?:carry|transfer)|not transfer|failed publicly|shrink(?:s)?(?: \S+)? \d|dev gain[s]? (?:did not|never)|negative (?:on|in) public)\b/i;
const YES_TRANSFER = /\b(transfers|transferred|carried (?:to|over)|moved the public|best public|public,?\s+\+|public (?:gain)|\+\d\.\d+ public)\b/i;
const NUMBER = /[-+\u2212]?\d+\.\d{3,6}/g;
const SCORE_COLUMN = /score|delta|\bgain|public|\bdev\b|metric|result|change|improv|\u0394|\bdiff/i;
const NEGATIVE_LABEL = /^\s*(negative|failed|did not (?:transfer|work)|rejected|dead ends?|what failed|what did not)\b[^:]{0,80}:/i;
const POSITIVE_LABEL = /^\s*(what transfers|positive|worked|what worked|transfers)\b[^:]{0,80}:/i;

const num = (text: string): number => Number(text.replace("\u2212", "-").replace(/^\+/, ""));

function cleanText(text: string): string {
  return text.replace(/[`*]/g, "").replace(/(^|\s)_([^_\n]+)_(?=\s|$|[.,;:])/g, "$1$2").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\s+/g, " ").trim();
}

/** Split on commas at parenthesis depth zero. */
function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of text) {
    if (char === "(" || char === "[") depth += 1;
    if (char === ")" || char === "]") depth = Math.max(0, depth - 1);
    if ((char === "," || char === ";") && depth === 0) { parts.push(current); current = ""; continue; }
    current += char;
  }
  parts.push(current);
  return parts.map((part) => part.trim()).filter(Boolean);
}

function splitClauses(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let current = "";
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === "(" || char === "[") depth += 1;
    if (char === ")" || char === "]") depth = Math.max(0, depth - 1);
    const boundary = depth === 0 && ((char === "." && /\s/.test(text[index + 1] ?? "") && /[A-Z`*(]/.test(text.slice(index + 1).trimStart()[0] ?? "")) || char === ";");
    current += char;
    if (boundary) { out.push(current); current = ""; }
  }
  out.push(current);
  return out.map((part) => part.replace(/[.;]\s*$/, "").trim()).filter(Boolean);
}

interface Numbers { before?: number; after?: number; delta?: number; publicDelta?: number }

function extractNumbers(text: string): Numbers {
  const flat = text.replace(/\u2192/g, "->");
  const pair = /(\d\.\d{3,6})\s*(?:->|=>|to)\s*\**(\d\.\d{3,6})/.exec(flat) ?? /from\s+(\d\.\d{3,6})\s+to\s+(\d\.\d{3,6})/i.exec(flat);
  const signed = [...flat.matchAll(/(?<![\d.])([+\-\u2212]\d\.\d{2,6})/g)].map((match) => num(match[1]));
  const result: Numbers = {};
  if (pair) {
    result.before = Number(pair[1]);
    result.after = Number(pair[2]);
    result.delta = Number((result.after - result.before).toFixed(6));
  } else {
    const bold = /\*\*(\d\.\d{3,6})\*\*/.exec(text) ?? /scored\s+(\d\.\d{3,6})/i.exec(flat) ?? /public[^0-9+\-\u2212]{0,24}(\d\.\d{3,6})/i.exec(flat);
    if (bold) result.after = Number(bold[1]);
  }
  if (result.delta === undefined && signed.length) result.delta = signed[0];
  // "dev60 +0.0016 ... public 0.8434, -0.0020 vs ...": the public delta, not the first signed number, decides.
  const publicDelta = /public\s*\**\d\.\d{3,6}\**[^+\-\u2212\d]{0,6}([+\-\u2212]\d\.\d{3,6})/i.exec(flat) ?? /([+\-\u2212]\d\.\d{3,6})\s+(?:public|on public)/i.exec(flat);
  if (publicDelta) { result.publicDelta = num(publicDelta[1]); result.delta = result.publicDelta; }
  return result;
}

function orient(delta: number | undefined, direction: "maximize" | "minimize"): number | undefined {
  return delta === undefined ? undefined : direction === "minimize" ? -delta : delta;
}

function judgeOutcome(text: string, numbers: Numbers, direction: "maximize" | "minimize", forced?: PriorOutcome): PriorOutcome | undefined {
  if (forced) return forced;
  const negative = NEGATIVE.test(text);
  const neutral = NEUTRAL.test(text);
  const oriented = orient(numbers.delta, direction);
  if (numbers.publicDelta !== undefined && !negative) return (orient(numbers.publicDelta, direction) as number) < 0 ? "negative" : "positive";
  if (negative) return "negative";
  if (neutral) return "neutral";
  if (oriented !== undefined && oriented < 0) return "negative";
  if (oriented !== undefined && Math.abs(oriented) < 0.00005) return "neutral";
  if (POSITIVE.test(text) || (oriented !== undefined && oriented > 0)) return "positive";
  return undefined;
}

function transferOf(text: string, outcome: PriorOutcome, numbers: Numbers, direction: "maximize" | "minimize"): { transferred?: boolean; note?: string } {
  const no = NO_TRANSFER.exec(text);
  const devGain = [...text.matchAll(/(?<![\d.])([+\u2212-]\d\.\d{3,6})/g)].some((match) => (orient(num(match[1]), direction) as number) > 0);
  if (no || (numbers.publicDelta !== undefined && (orient(numbers.publicDelta, direction) as number) <= 0 && devGain && /dev/i.test(text))) return { transferred: false, note: cleanText(text).slice(0, 220) };
  if (outcome === "positive" && YES_TRANSFER.test(text)) return { transferred: true, note: cleanText(text).slice(0, 220) };
  return {};
}

function recordId(file: string, startLine: number, idea: string): string {
  return createHash("sha1").update(`${file}\n${startLine}\n${idea}`).digest("hex").slice(0, 12);
}

function makeRecord(file: string, line: number, endLine: number, ideaText: string, evidenceText: string, direction: "maximize" | "minimize", forced?: PriorOutcome, keepOther = false): PriorRecord | undefined {
  const idea = cleanText(ideaText).replace(/^[-*>\d.)\s]+/, "").slice(0, 240);
  if (idea.length < 4) return undefined;
  // A chain of three or more "->" steps is a score history, not one attempt.
  if (!forced && (evidenceText.match(/->|\u2192/g)?.length ?? 0) >= (/history/i.test(evidenceText) ? 2 : 3)) return undefined;
  const numbers = extractNumbers(evidenceText);
  const outcome = judgeOutcome(evidenceText, numbers, direction, forced);
  if (!outcome) return undefined;
  let techniqueClass = classifyTechnique({ title: idea });
  if (techniqueClass.startsWith("other:")) techniqueClass = classifyTechnique({ title: idea.replace(/\([^)]*\)/g, "").trim().toLowerCase() });
  if (techniqueClass.startsWith("other:") && !keepOther) return undefined;
  const transfer = transferOf(evidenceText, outcome, numbers, direction);
  return {
    id: recordId(file, line, idea),
    idea,
    techniqueClass,
    outcome,
    ...(numbers.before !== undefined ? { metricBefore: numbers.before } : {}),
    ...(numbers.after !== undefined ? { metricAfter: numbers.after } : {}),
    ...(numbers.delta !== undefined ? { delta: numbers.delta } : {}),
    ...(transfer.transferred !== undefined ? { transferred: transfer.transferred } : {}),
    ...(transfer.note ? { transferNote: transfer.note } : {}),
    source: { file, startLine: line, endLine },
    parser: "heuristic",
  };
}

function tableCells(line: string): string[] {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim());
}

/** Deterministic extraction of prior attempts from markdown. */
export function parsePriorMarkdown(content: string, options: ParseOptions): PriorRecord[] {
  const direction = options.direction ?? "maximize";
  const hint = options.hint ?? "auto";
  const lines = content.split(/\r?\n/);
  const records: PriorRecord[] = [];
  const seen = new Set<string>();
  const push = (record: PriorRecord | undefined): void => {
    if (!record || seen.has(record.id)) return;
    seen.add(record.id);
    records.push(record);
  };
  let inFence = false;
  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index];
    if (/^\s*```/.test(raw)) { inFence = !inFence; continue; }
    if (inFence || !raw.trim()) continue;
    const lineNo = index + 1;
    // Tables: a header with a score/delta column, a separator, then rows.
    if (hint !== "bullets" && raw.trim().startsWith("|") && /^\s*\|?\s*:?-{2,}/.test(lines[index + 1] ?? "")) {
      const header = tableCells(raw);
      const scoreColumns = header.map((cell, column) => ({ cell, column })).filter(({ cell }) => SCORE_COLUMN.test(cell));
      let rowIndex = index + 2;
      for (; rowIndex < lines.length && lines[rowIndex].trim().startsWith("|"); rowIndex += 1) {
        const cells = tableCells(lines[rowIndex]);
        const ideaColumn = header.findIndex((cell) => /idea|method|name|experiment|approach|variant|candidate|technique|change|model/i.test(cell));
        const idea = cells[ideaColumn >= 0 ? ideaColumn : 0] ?? "";
        const evidence = scoreColumns.length ? scoreColumns.map(({ column }) => `${header[column]} ${cells[column] ?? ""}`).join(" ; ") : "";
        const rowText = cells.join(" ; ");
        if (scoreColumns.length === 0 && hint !== "table") continue;
        push(makeRecord(options.file, rowIndex + 1, rowIndex + 1, idea, `${evidence} ; ${rowText}`, direction, undefined, true));
      }
      index = rowIndex - 1;
      continue;
    }
    if (hint === "table") continue;
    if (/^\s*#{1,6}\s/.test(raw)) continue;
    // A bullet or paragraph line, possibly continued on following indented lines.
    let end = index;
    let text = raw;
    while (end + 1 < lines.length && /^\s{2,}\S/.test(lines[end + 1]) && !/^\s*[-*]\s/.test(lines[end + 1]) && !lines[end + 1].trim().startsWith("|")) { end += 1; text += ` ${lines[end].trim()}`; }
    const plain = cleanText(text.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, ""));
    const label = NEGATIVE_LABEL.exec(plain) ? "negative" : POSITIVE_LABEL.exec(plain) ? "positive" : undefined;
    if (label) {
      const afterColon = plain.slice(plain.indexOf(":") + 1);
      // "Negative this session (ARCH_12 sec 17-24): a, b, c" lists several dead ends.
      const body = afterColon.replace(/^\s*\(.*?\):\s*/, "");
      const items = /^\s*\(/.test(afterColon) && body !== afterColon ? splitTopLevel(body) : splitTopLevel(afterColon);
      for (const item of items) push(makeRecord(options.file, lineNo, end + 1, item, `${item} ${label === "negative" ? "negative" : ""}`, direction, label, true));
    } else {
      for (const clause of splitClauses(plain)) push(makeRecord(options.file, lineNo, end + 1, clause, clause, direction));
    }
    index = end;
  }
  return records;
}

/** Parse the JSON an LLM returns for the extraction prompt; tolerant of fences and prose. */
export function parseLlmPriorRecords(text: string, file: string): PriorRecord[] {
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start < 0 || end <= start) return [];
  let parsed: unknown;
  try { parsed = JSON.parse(text.slice(start, end + 1)); } catch { return []; }
  if (!Array.isArray(parsed)) return [];
  const records: PriorRecord[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    const idea = typeof entry.idea === "string" ? entry.idea.trim().slice(0, 240) : "";
    const outcome = entry.outcome === "positive" || entry.outcome === "negative" || entry.outcome === "neutral" ? entry.outcome : undefined;
    if (!idea || !outcome) continue;
    const startLine = Number.isInteger(entry.startLine) ? Number(entry.startLine) : 1;
    const endLine = Number.isInteger(entry.endLine) ? Number(entry.endLine) : startLine;
    const numeric = (value: unknown): number | undefined => typeof value === "number" && Number.isFinite(value) ? value : undefined;
    const techniqueClass = classifyTechnique({ family: typeof entry.method === "string" ? entry.method : undefined, title: idea });
    records.push({
      id: recordId(file, startLine, idea),
      idea,
      techniqueClass,
      outcome,
      ...(numeric(entry.metricBefore) !== undefined ? { metricBefore: numeric(entry.metricBefore) } : {}),
      ...(numeric(entry.metricAfter) !== undefined ? { metricAfter: numeric(entry.metricAfter) } : {}),
      ...(numeric(entry.delta) !== undefined ? { delta: numeric(entry.delta) } : {}),
      ...(typeof entry.transferred === "boolean" ? { transferred: entry.transferred } : {}),
      ...(typeof entry.transferNote === "string" && entry.transferNote.trim() ? { transferNote: entry.transferNote.trim().slice(0, 220) } : {}),
      source: { file, startLine, endLine: Math.max(startLine, endLine) },
      parser: "llm",
    });
  }
  return records;
}

/** The extraction prompt for the optional LLM pass; lines are numbered so spans are real. */
export function priorExtractionPrompt(content: string, file: string): string {
  const numbered = content.split(/\r?\n/).map((line, index) => `${index + 1}: ${line}`).join("\n").slice(0, 80_000);
  return `Extract every prior experiment attempt from the notes below as a JSON array and print only the array. Fields per item: idea (short), method (technique family in a few words), outcome ("positive"|"negative"|"neutral", judged on held-out or public evidence when given), metricBefore, metricAfter, delta (numbers or omitted), transferred (true if a dev gain also held on public/held-out data, false if it did not, omitted if unknown), transferNote (short), startLine, endLine (line numbers from the prefixes). Do not invent items; skip plans and unfinished jobs.\n\nFILE: ${file}\n${numbered}`;
}

/** Expand `priorResults` entries (files, directories are not walked; globs support * and **). */
export function resolvePriorSources(sources: ReadonlyArray<string | PriorSource>, root: string): Array<{ path: string; label: string; parser?: PriorSource["parser"] }> {
  const out: Array<{ path: string; label: string; parser?: PriorSource["parser"] }> = [];
  for (const source of sources) {
    const spec = typeof source === "string" ? { path: source } : source;
    const absolute = resolve(root, spec.path);
    const matches = /[*?]/.test(spec.path) ? globFiles(spec.path, root) : existsSync(absolute) ? [absolute] : [];
    for (const match of matches) if (!out.some((entry) => entry.path === match)) out.push({ path: match, label: relative(root, match) || basename(match), ...(spec.parser ? { parser: spec.parser } : {}) });
  }
  return out;
}

function globFiles(pattern: string, root: string): string[] {
  const regex = new RegExp(`^${pattern.split(/(\*\*\/|\*\*|\*|\?)/).map((part) => part === "**/" ? "(?:.*/)?" : part === "**" ? ".*" : part === "*" ? "[^/]*" : part === "?" ? "[^/]" : part.replace(/[.+^${}()|[\]\\]/g, "\\$&")).join("")}$`);
  const base = resolve(root, dirname(pattern.split(/[*?]/)[0] + "x"));
  const found: string[] = [];
  const walk = (directory: string, depth: number): void => {
    if (depth > 8 || !existsSync(directory)) return;
    for (const entry of readdirSync(directory)) {
      if (entry === "node_modules" || entry === ".git" || entry === ".sota") continue;
      const full = join(directory, entry);
      const stats = statSync(full);
      if (stats.isDirectory()) walk(full, depth + 1);
      else if (regex.test(relative(root, full).split("\\").join("/"))) found.push(full);
    }
  };
  walk(base, 0);
  return found.sort();
}

export function fileSha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

// ---- store views (events: research.prior.import / research.prior.recorded) ----

type StoredEvent = { payload: unknown; createdAt?: string };

/** Records from the latest import of each source file; older imports of a changed file are superseded. */
export function priorRecordsFromEvents(importEvents: readonly StoredEvent[], recordEvents: readonly StoredEvent[]): PriorRecord[] {
  const latest = new Map<string, string>();
  for (const event of importEvents) {
    const batch = event.payload as Partial<PriorImportBatch> | undefined;
    if (batch && typeof batch.file === "string" && typeof batch.importId === "string") latest.set(batch.file, batch.importId);
  }
  const out: PriorRecord[] = [];
  const seen = new Set<string>();
  for (const event of recordEvents) {
    const payload = event.payload as (PriorRecord & { importId?: string }) | undefined;
    if (!payload || typeof payload.id !== "string" || !payload.source || latest.get(payload.source.file) !== payload.importId || seen.has(payload.id)) continue;
    seen.add(payload.id);
    const { importId: _ignored, ...record } = payload;
    out.push(record);
  }
  return out;
}

export interface PriorClassSummary {
  techniqueClass: string;
  label: string;
  positive: number;
  negative: number;
  neutral: number;
  /** Positive results that held on held-out / public evidence. */
  transferred: number;
  cooldown: boolean;
  prioritised: boolean;
}

export interface PriorPolicy {
  /** Prior negatives (with no transferred positive) that start a class on cooldown. */
  minNegatives: number;
}

export const DEFAULT_PRIOR_POLICY: PriorPolicy = { minNegatives: 3 };

export function summarizePrior(records: readonly PriorRecord[], policy: PriorPolicy = DEFAULT_PRIOR_POLICY): PriorClassSummary[] {
  const byClass = new Map<string, PriorClassSummary>();
  for (const record of records) {
    const summary = byClass.get(record.techniqueClass) ?? { techniqueClass: record.techniqueClass, label: techniqueLabel(record.techniqueClass), positive: 0, negative: 0, neutral: 0, transferred: 0, cooldown: false, prioritised: false };
    summary[record.outcome] += 1;
    if (record.outcome === "positive" && record.transferred === true) summary.transferred += 1;
    byClass.set(record.techniqueClass, summary);
  }
  return [...byClass.values()].map((summary) => ({
    ...summary,
    prioritised: summary.transferred > 0,
    cooldown: summary.transferred === 0 && summary.negative >= policy.minNegatives && summary.negative > summary.positive,
  })).sort((left, right) => right.negative - left.negative || left.techniqueClass.localeCompare(right.techniqueClass));
}

/** Compact director-facing view: class verdicts, then the most relevant records with provenance. */
export function priorBrief(records: readonly PriorRecord[], policy: PriorPolicy = DEFAULT_PRIOR_POLICY, maxRecords = 30): Record<string, unknown> | null {
  if (records.length === 0) return null;
  const summaries = summarizePrior(records, policy);
  const rank = (record: PriorRecord): number => (record.outcome === "negative" ? 2 : record.outcome === "positive" ? 3 : 1) + (record.delta !== undefined ? 1 : 0) + (record.transferred !== undefined ? 1 : 0);
  const top = [...records].sort((left, right) => rank(right) - rank(left)).slice(0, maxRecords);
  return {
    kind: "prior_results",
    note: "Evidence from this project's earlier work, imported from its notes. It is NOT this campaign's own runs. Do not re-propose a negative result; a technique class marked cooldown is rejected unless the hypothesis's mechanism or proposedChange contains 'differs from prior: <what is mechanically different and why that matters>'. Prefer classes marked prioritised: their gains held on held-out or public evidence.",
    classes: summaries.map((summary) => ({ class: summary.techniqueClass, label: summary.label, positive: summary.positive, negative: summary.negative, neutral: summary.neutral, transferred: summary.transferred, ...(summary.cooldown ? { cooldown: true } : {}), ...(summary.prioritised ? { prioritised: true } : {}) })),
    records: top.map((record) => ({ idea: record.idea, class: record.techniqueClass, outcome: record.outcome, ...(record.delta !== undefined ? { delta: record.delta } : {}), ...(record.metricBefore !== undefined && record.metricAfter !== undefined ? { before: record.metricBefore, after: record.metricAfter } : {}), ...(record.transferred !== undefined ? { transferred: record.transferred } : {}), source: `${record.source.file}:${record.source.startLine}${record.source.endLine > record.source.startLine ? `-${record.source.endLine}` : ""}` })),
  };
}
