/** Agent adapters. Each attempt gets a fresh work dir holding only the editable files and
 *  read-only context; the agent edits files in place and writes evidra.json describing the change. */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runArgs, runShell, tail, threadEnv } from "./process.js";
import type { Workspace } from "./store.js";
import { DEFAULT_CLAUDE_MODELS } from "./router.js";
import type { AgentConfig, AgentOutcome } from "./types.js";

export const DEFAULT_AGENT: AgentConfig = { kind: "claude", models: DEFAULT_CLAUDE_MODELS, timeoutSec: 600 };

export interface AgentRun {
  outcome: AgentOutcome;
  files: Record<string, string>;
}

export async function runAgent(ws: Workspace, config: AgentConfig, model: string | undefined, prompt: string, start: Record<string, string>, carry: Record<string, string> = {}): Promise<AgentRun> {
  const work = mkdtempSync(join(tmpdir(), "evidra-agent-"));
  const timeout = config.timeoutSec ?? 600;
  try {
    ws.agentWorkdir(work, { ...carry, ...start });
    const promptFile = join(work, ".evidra-prompt.md");
    writeFileSync(promptFile, prompt);
    let costUsd: number | undefined;
    let failure: string | undefined;
    // The task dir (evaluator, holdout, state with holdout scores) is invisible to the agent.
    const mask = [ws.dir, ...(ws.home.startsWith(ws.dir) ? [] : [ws.home])];

    if (config.kind === "claude") {
      const tools = ["Read", "Edit", "Write", "Glob", "Grep", ...(config.allowShell ? ["Bash"] : [])];
      const args = [
        "-p", "--output-format", "json", "--no-session-persistence",
        "--permission-mode", "bypassPermissions", "--setting-sources", "", "--strict-mcp-config",
        "--tools", ...tools,
      ];
      if (model) args.push("--model", model);
      if (config.effort) args.push("--effort", config.effort);
      const run = await runArgs(process.env.EVIDRA_CLAUDE_BIN ?? "claude", args, work, timeout, { stdin: prompt, mask, env: threadEnv(ws.task.limits?.threads ?? 2), nice: ws.task.limits?.nice ?? 10 });
      try {
        const parsed = JSON.parse(run.stdout) as { total_cost_usd?: number; is_error?: boolean; result?: string };
        costUsd = parsed.total_cost_usd;
        if (parsed.is_error) failure = `claude: ${String(parsed.result ?? "error").slice(0, 400)}`;
      } catch {
        failure = run.timedOut ? `agent timed out after ${timeout}s` : `claude exit ${run.code}: ${tail(run.stderr || run.stdout, 6)}`;
      }
    } else if (config.kind === "codex") {
      const args = ["exec", "--skip-git-repo-check", "-C", work, "-s", "workspace-write"];
      if (model) args.push("-m", model);
      args.push("-");
      const run = await runArgs(process.env.EVIDRA_CODEX_BIN ?? "codex", args, work, timeout, { stdin: prompt, mask, env: threadEnv(ws.task.limits?.threads ?? 2), nice: ws.task.limits?.nice ?? 10 });
      if (run.code !== 0) failure = run.timedOut ? `agent timed out after ${timeout}s` : `codex exit ${run.code}: ${tail(run.stderr, 6)}`;
    } else {
      if (!config.command) throw new Error("agent.kind=command needs agent.command");
      const run = await runShell(config.command, work, timeout, { env: { ...threadEnv(ws.task.limits?.threads ?? 2), EVIDRA_PROMPT_FILE: promptFile, EVIDRA_MODEL: model ?? "" }, mask, nice: ws.task.limits?.nice ?? 10 });
      if (run.code !== 0) failure = run.timedOut ? `agent timed out after ${timeout}s` : `command exit ${run.code}: ${tail(run.stderr, 6)}`;
    }

    const files: Record<string, string> = {};
    for (const file of ws.task.files) {
      const path = join(work, file);
      files[file] = existsSync(path) ? readFileSync(path, "utf8") : "";
    }
    const note = readNote(join(work, "evidra.json"));
    const changed = ws.task.files.some((file) => files[file] !== start[file]);
    if (!failure && !changed) failure = "agent made no change to the editable files";
    return {
      files,
      outcome: {
        ok: !failure,
        error: failure,
        idea: note.idea ?? "(no description)",
        family: normalizeFamily(note.family ?? "unspecified"),
        delta: note.delta ?? note.idea ?? "",
        lesson: note.lesson,
        costUsd: costUsd ?? note.costUsd,
        ms: 0,
      },
    };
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
