/** Literature review: gather recent papers (arXiv + Hugging Face Papers), then have a web-enabled
 *  agent read the most relevant papers and blogs and distill them into technique cards.
 *  Cards feed the explore prompts, so new technique families come from evidence, not only priors.
 *
 *  .evidra/literature/candidates.json   raw search hits
 *  .evidra/literature/review.md         the agent's written review with citations
 *  .evidra/literature/cards.json        technique cards used by the search loop */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runArgs, runShell, tail } from "./process.js";
import type { Workspace } from "./store.js";

export interface Paper {
  id: string;
  title: string;
  summary: string;
  url: string;
  published?: string;
  source: "arxiv" | "huggingface";
  upvotes?: number;
}

export interface Card {
  name: string;
  family: string;
  source: string;
  mechanism: string;
  application: string;
  used?: number;
}

const GENERIC_QUERIES = [
  "LLM guided evolutionary program search",
  "automated algorithm discovery large language models",
  "LLM heuristic design combinatorial optimization",
];

export function litDir(ws: Workspace): string { return join(ws.home, "literature"); }

export async function gatherPapers(queries: string[], perQuery = 8): Promise<Paper[]> {
  const found = new Map<string, Paper>();
  const add = (paper: Paper) => {
    const existing = found.get(paper.id);
    if (!existing) found.set(paper.id, paper);
    else if (paper.upvotes !== undefined) existing.upvotes = paper.upvotes;
  };
  await Promise.all(queries.flatMap((query) => [
    searchArxiv(query, perQuery).then((papers) => papers.forEach(add)).catch(() => undefined),
    searchHuggingFace(query, perQuery).then((papers) => papers.forEach(add)).catch(() => undefined),
  ]));
  return [...found.values()].sort((a, b) => (b.published ?? "").localeCompare(a.published ?? ""));
}

async function searchArxiv(query: string, max: number): Promise<Paper[]> {
  const terms = query.split(/\s+/).filter(Boolean).map((t) => `all:${encodeURIComponent(t)}`).join("+AND+");
  const url = `https://export.arxiv.org/api/query?search_query=${terms}&max_results=${max}&sortBy=submittedDate&sortOrder=descending`;
  const xml = await (await fetch(url, { signal: AbortSignal.timeout(30_000) })).text();
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, entry]) => {
    const pick = (tag: string) => (entry.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`))?.[1] ?? "").replace(/\s+/g, " ").trim();
    const absUrl = pick("id");
    const id = absUrl.replace(/^https?:\/\/arxiv\.org\/abs\//, "").replace(/v\d+$/, "");
    return { id, title: decode(pick("title")), summary: decode(pick("summary")), url: `https://arxiv.org/abs/${id}`, published: pick("published").slice(0, 10), source: "arxiv" as const };
  }).filter((paper) => paper.id);
}

async function searchHuggingFace(query: string, max: number): Promise<Paper[]> {
  const url = `https://huggingface.co/api/papers/search?q=${encodeURIComponent(query)}`;
  const data = (await (await fetch(url, { signal: AbortSignal.timeout(30_000) })).json()) as Array<{ paper?: { id?: string; title?: string; summary?: string; publishedAt?: string; upvotes?: number } }>;
  return data.slice(0, max).flatMap(({ paper }) => paper?.id ? [{
    id: paper.id, title: (paper.title ?? "").replace(/\s+/g, " "), summary: (paper.summary ?? "").replace(/\s+/g, " "),
    url: `https://huggingface.co/papers/${paper.id}`, published: paper.publishedAt?.slice(0, 10), source: "huggingface" as const, upvotes: paper.upvotes,
  }] : []);
}

function decode(text: string): string {
  return text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
}

export interface ReviewOptions {
  queries?: string[];
  model?: string;
  /** How many papers the agent should read in full (minimum). */
  depth?: number;
  timeoutSec?: number;
  /** Skip the agent; only gather candidates. */
  gatherOnly?: boolean;
}

export async function review(ws: Workspace, options: ReviewOptions): Promise<{ papers: number; cards: Card[]; costUsd?: number }> {
  const queries = [...(options.queries ?? []), ...(ws.task.literature?.queries ?? []), ...GENERIC_QUERIES];
  const papers = await gatherPapers([...new Set(queries)]);
  mkdirSync(litDir(ws), { recursive: true });
  writeFileSync(join(litDir(ws), "candidates.json"), JSON.stringify(papers, null, 1));
  if (options.gatherOnly) return { papers: papers.length, cards: loadCards(ws) };

  const work = mkdtempSync(join(tmpdir(), "evidra-lit-"));
  try {
    writeFileSync(join(work, "candidates.md"), papers.map((p) =>
      `- [${p.title}](${p.url}) (${p.source}, ${p.published ?? "?"}${p.upvotes !== undefined ? `, ${p.upvotes} upvotes` : ""})\n  ${p.summary.slice(0, 500)}`).join("\n"));
    for (const file of ws.task.files) writeFileSync(join(work, `current-${file.replace(/[\\/]/g, "_")}`), ws.readSeed()[file]);
    for (const file of ws.task.context ?? []) {
      const src = join(ws.dir, file);
      if (existsSync(src)) writeFileSync(join(work, file.replace(/[\\/]/g, "_")), readFileSync(src));
    }
    const prompt = reviewPrompt(ws, options.depth ?? 6);
    const agent = ws.task.agent;
    let costUsd: number | undefined;
    if (agent?.kind === "command") {
      const run = await runShell(agent.command!, work, options.timeoutSec ?? 1800, { env: { EVIDRA_PROMPT: prompt, EVIDRA_STAGE: "literature" }, mask: [ws.dir] });
      if (run.code !== 0) throw new Error(`literature agent failed: ${tail(run.stderr)}`);
    } else {
      const args = ["-p", "--output-format", "json", "--no-session-persistence", "--permission-mode", "bypassPermissions",
        "--setting-sources", "", "--strict-mcp-config", "--tools", "Read", "Write", "Edit", "WebSearch", "WebFetch",
        "--model", options.model ?? ws.task.literature?.model ?? "claude-sonnet-5-5"];
      const run = await runArgs(process.env.EVIDRA_CLAUDE_BIN ?? "claude", args, work, options.timeoutSec ?? 1800, { stdin: prompt, mask: [ws.dir] });
      try { costUsd = (JSON.parse(run.stdout) as { total_cost_usd?: number }).total_cost_usd; }
      catch { throw new Error(`literature agent failed: ${tail(run.stderr || run.stdout)}`); }
    }
    for (const name of ["review.md", "cards.json"]) {
      if (existsSync(join(work, name))) writeFileSync(join(litDir(ws), name), readFileSync(join(work, name)));
    }
    const cards = loadCards(ws);
    ws.log("literature", { papers: papers.length, cards: cards.length, costUsd });
    return { papers: papers.length, cards, costUsd };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

function reviewPrompt(ws: Workspace, depth: number): string {
  return [
    `# Literature review for: ${ws.task.name}`, "", ws.task.goal.trim(), "",
    `Task context files: ${(ws.task.context ?? []).join(", ") || "none"}. The current program is in ${ws.task.files.map((f) => `current-${f.replace(/[\\/]/g, "_")}`).join(", ")}. The metric is to be ${ws.task.direction}d.`,
    "", "## What to do",
    "1. `candidates.md` lists recent papers from arXiv and Hugging Face Papers. Triage them for relevance to THIS problem.",
    "2. Search the web for more: the best known results and methods for this exact problem, recent (last 18 months) papers, Hugging Face daily papers, and technical blogs or write-ups (e.g. AlphaEvolve, FunSearch, ShinkaEvolve, OpenEvolve results, competition write-ups).",
    `3. Read at least ${depth} sources in full (arXiv HTML at arxiv.org/html/<id>, HF paper pages, blogs). Prefer primary sources. Note concrete numbers.`,
    "4. Extract techniques that could plausibly improve the current program, both problem-specific methods and transferable ideas from adjacent fields.",
    "", "## Write two files",
    "`review.md`: a concise review. For each source: citation with URL, what it does, reported results, relevance here. End with the known state of the art for this problem, if any, with its source.",
    "`cards.json`: a JSON array of 6–12 technique cards, most promising first:",
    '[{"name": "...", "family": "short-kebab-label", "source": "URL", "mechanism": "how it works, 2-3 sentences", "application": "concretely how to apply it to the current program"}]',
    "Only include techniques you actually found in sources you read; cite the URL you read.",
  ].join("\n");
}

export function loadCards(ws: Workspace): Card[] {
  const path = join(litDir(ws), "cards.json");
  if (!existsSync(path)) return [];
  try {
    const cards = JSON.parse(readFileSync(path, "utf8")) as Card[];
    return Array.isArray(cards) ? cards.filter((c) => c && typeof c.name === "string") : [];
  } catch {
    return [];
  }
}

/** Least-used card first, so every technique gets tried before any is repeated. */
export function nextCard(cards: Card[], usage: Record<string, number>): Card | undefined {
  return [...cards].sort((a, b) => (usage[a.name] ?? 0) - (usage[b.name] ?? 0))[0];
}
