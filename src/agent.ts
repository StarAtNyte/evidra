/** Agent adapters. Every agent call runs in a fresh work dir with the task dir hidden (sandbox),
 *  niced, with capped numeric threads.
 *  - runAgent: edit the program files in place and describe the change in evidra.json.
 *  - runTask:  produce named output files (literature review, research director). */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { runArgs, runShell, tail, threadEnv } from "./process.js";
import { DEFAULT_CLAUDE_MODELS } from "./router.js";
import type { Workspace } from "./store.js";
import type { AgentConfig, AgentOutcome } from "./types.js";

export const DEFAULT_AGENT: AgentConfig = { kind: "claude", models: DEFAULT_CLAUDE_MODELS, timeoutSec: 600 };

interface Invocation { failure?: string; costUsd?: number }

/** Run one agent turn in `work`. `web` grants web search/fetch (claude only). */
async function invoke(ws: Workspace, config: AgentConfig, model: string | undefined, prompt: string, work: string, options: { web?: boolean; timeoutSec?: number; stage?: string } = {}): Promise<Invocation> {
  const timeout = options.timeoutSec ?? config.timeoutSec ?? 600;
  const promptFile = join(work, ".evidra-prompt.md");
  writeFileSync(promptFile, prompt);
  // The task dir (evaluator, holdout, state with holdout scores) is invisible to the agent.
  const mask = [ws.dir, ...(ws.home.startsWith(ws.dir) ? [] : [ws.home])];
  const common = { mask, env: threadEnv(ws.task.limits?.threads ?? 2), nice: ws.task.limits?.nice ?? 10 };
  const timedOut = `agent timed out after ${timeout}s`;

  if (config.kind === "claude") {
    const tools = ["Read", "Edit", "Write", "Glob", "Grep", ...(config.allowShell ? ["Bash"] : []), ...(options.web ? ["WebSearch", "WebFetch"] : [])];
    const args = ["-p", "--output-format", "json", "--no-session-persistence", "--permission-mode", "bypassPermissions",
      "--setting-sources", "", "--strict-mcp-config", "--tools", ...tools];
    if (model) args.push("--model", model);
    if (config.effort) args.push("--effort", config.effort);
    const run = await runArgs(process.env.EVIDRA_CLAUDE_BIN ?? "claude", args, work, timeout, { ...common, stdin: prompt });
    try {
      const parsed = JSON.parse(run.stdout) as { total_cost_usd?: number; is_error?: boolean; result?: string };
      return { costUsd: parsed.total_cost_usd, failure: parsed.is_error ? `claude: ${String(parsed.result ?? "error").slice(0, 400)}` : undefined };
    } catch {
      return { failure: run.timedOut ? timedOut : `claude exit ${run.code}: ${tail(run.stderr || run.stdout, 6)}` };
    }
  }
  if (config.kind === "codex") {
    const args = ["exec", "--skip-git-repo-check", "-C", work, "-s", "workspace-write", ...(model ? ["-m", model] : []), "-"];
    const run = await runArgs(process.env.EVIDRA_CODEX_BIN ?? "codex", args, work, timeout, { ...common, stdin: prompt });
    return { failure: run.code === 0 ? undefined : run.timedOut ? timedOut : `codex exit ${run.code}: ${tail(run.stderr, 6)}` };
  }
  if (!config.command) throw new Error("agent.kind=command needs agent.command");
  const run = await runShell(config.command, work, timeout, {
    ...common, env: { ...common.env, EVIDRA_PROMPT_FILE: promptFile, EVIDRA_MODEL: model ?? "", EVIDRA_STAGE: options.stage ?? "attempt" },
  });
  return { failure: run.code === 0 ? undefined : run.timedOut ? timedOut : `command exit ${run.code}: ${tail(run.stderr, 6)}` };
}

export interface AgentRun { outcome: AgentOutcome; files: Record<string, string> }

export async function runAgent(ws: Workspace, config: AgentConfig, model: string | undefined, prompt: string, start: Record<string, string>, carry: Record<string, string> = {}): Promise<AgentRun> {
  const work = mkdtempSync(join(tmpdir(), "evidra-agent-"));
  try {
    ws.agentWorkdir(work, { ...carry, ...start });
    const call = await invoke(ws, config, model, prompt, work);
    const files: Record<string, string> = {};
    for (const file of ws.task.files) {
      const path = join(work, file);
      files[file] = existsSync(path) ? readFileSync(path, "utf8") : "";
    }
    const note = readNote(join(work, "evidra.json"));
    let failure = call.failure;
    if (!failure && !ws.task.files.some((file) => files[file] !== start[file])) failure = "agent made no change to the editable files";
    return {
      files,
      outcome: {
        ok: !failure, error: failure,
        idea: note.idea ?? "(no description)",
        family: normalizeFamily(note.family ?? "unspecified"),
        delta: note.delta ?? note.idea ?? "",
        lesson: note.lesson,
        costUsd: call.costUsd ?? note.costUsd,
        ms: 0,
      },
    };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

export interface TaskRun { files: Record<string, string>; costUsd?: number; error?: string }

/** Run an agent on `inputs` (written into its work dir) and collect the `outputs` it writes. */
export async function runTask(ws: Workspace, config: AgentConfig, model: string | undefined, prompt: string, inputs: Record<string, string>, outputs: string[], options: { web?: boolean; timeoutSec?: number; stage?: string } = {}): Promise<TaskRun> {
  const work = mkdtempSync(join(tmpdir(), "evidra-task-"));
  try {
    for (const [name, text] of Object.entries(inputs)) {
      mkdirSync(dirname(join(work, name)), { recursive: true });
      writeFileSync(join(work, name), text);
    }
    const call = await invoke(ws, config, model, prompt, work, options);
    const files: Record<string, string> = {};
    for (const name of outputs) if (existsSync(join(work, name))) files[name] = readFileSync(join(work, name), "utf8");
    return { files, costUsd: call.costUsd, error: call.failure };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

function readNote(path: string): { idea?: string; family?: string; delta?: string; lesson?: string; costUsd?: number } {
  if (!existsSync(path)) return {};
  try {
    const value = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
    const str = (key: string) => (typeof value[key] === "string" ? (value[key] as string).slice(0, 600) : undefined);
    const cost = typeof value.costUsd === "number" && Number.isFinite(value.costUsd) ? value.costUsd : undefined;
    return { idea: str("idea"), family: str("family"), delta: str("delta"), lesson: str("lesson"), costUsd: cost };
  } catch {
    return {};
  }
}

export function normalizeFamily(family: string): string {
  return family.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "unspecified";
}
