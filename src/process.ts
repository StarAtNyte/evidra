import { spawn } from "node:child_process";

export interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  ms: number;
}

/** Run a shell command in its own process group; kill the whole group on timeout. */
export function runShell(command: string, cwd: string, timeoutSec: number, env: Record<string, string> = {}, stdin?: string): Promise<RunResult> {
  return runArgs("/bin/sh", ["-c", command], cwd, timeoutSec, env, stdin);
}

export function runArgs(bin: string, args: string[], cwd: string, timeoutSec: number, env: Record<string, string> = {}, stdin?: string): Promise<RunResult> {
  const started = Date.now();
  return new Promise((resolve) => {
    const child = spawn(bin, args, { cwd, env: { ...process.env, ...env }, detached: true, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const cap = (s: string) => (s.length > 4_000_000 ? s.slice(-4_000_000) : s);
    child.stdout.on("data", (chunk: Buffer) => { stdout = cap(stdout + chunk.toString("utf8")); });
    child.stderr.on("data", (chunk: Buffer) => { stderr = cap(stderr + chunk.toString("utf8")); });
    const kill = () => { try { process.kill(-child.pid!, "SIGKILL"); } catch { /* gone */ } };
    const timer = setTimeout(() => { timedOut = true; kill(); }, timeoutSec * 1000);
    child.on("error", (error) => { clearTimeout(timer); resolve({ code: -1, stdout, stderr: stderr + String(error), timedOut, ms: Date.now() - started }); });
    child.on("close", (code) => { clearTimeout(timer); resolve({ code, stdout, stderr, timedOut, ms: Date.now() - started }); });
    child.stdin.on("error", () => { /* child may not read stdin */ });
    child.stdin.end(stdin ?? "");
  });
}

export function tail(text: string, lines = 12): string {
  return text.trim().split("\n").slice(-lines).join("\n");
}
