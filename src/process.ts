import { spawn, spawnSync } from "node:child_process";

export interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  ms: number;
}

export interface RunOptions {
  env?: Record<string, string>;
  stdin?: string;
  /** Directories to hide from the child (bubblewrap tmpfs over them), when bwrap is available. */
  mask?: string[];
}

/** Process groups of every live child, so a signal can take them all down. */
const live = new Set<number>();

export function killAll(): void {
  for (const pid of live) { try { process.kill(-pid, "SIGKILL"); } catch { /* gone */ } }
  live.clear();
}

let bwrap: boolean | undefined;
export function sandboxAvailable(): boolean {
  if (process.env.EVIDRA_SANDBOX === "0") return false;
  bwrap ??= spawnSync("bwrap", ["--dev-bind", "/", "/", "--", "true"], { stdio: "ignore" }).status === 0;
  return bwrap;
}

/** Run a shell command in its own process group; kill the whole group on timeout. */
export function runShell(command: string, cwd: string, timeoutSec: number, options: RunOptions = {}): Promise<RunResult> {
  return runArgs("/bin/sh", ["-c", command], cwd, timeoutSec, options);
}

export function runArgs(bin: string, args: string[], cwd: string, timeoutSec: number, options: RunOptions = {}): Promise<RunResult> {
  if (options.mask?.length && sandboxAvailable()) {
    const masks = options.mask.flatMap((dir) => ["--tmpfs", dir]);
    return runArgs("bwrap", ["--dev-bind", "/", "/", ...masks, "--die-with-parent", "--chdir", cwd, "--", bin, ...args], cwd, timeoutSec, { ...options, mask: undefined });
  }
  const started = Date.now();
  return new Promise((resolve) => {
    const child = spawn(bin, args, { cwd, env: { ...process.env, ...options.env }, detached: true, stdio: ["pipe", "pipe", "pipe"] });
    if (child.pid) live.add(child.pid);
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let done = false;
    const cap = (s: string) => (s.length > 4_000_000 ? s.slice(-4_000_000) : s);
    child.stdout.on("data", (chunk: Buffer) => { stdout = cap(stdout + chunk.toString("utf8")); });
    child.stderr.on("data", (chunk: Buffer) => { stderr = cap(stderr + chunk.toString("utf8")); });
    const finish = (code: number | null, extra = "") => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (child.pid) live.delete(child.pid);
      resolve({ code, stdout, stderr: stderr + extra, timedOut, ms: Date.now() - started });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      try { process.kill(-child.pid!, "SIGKILL"); } catch { /* gone */ }
      // A grandchild that escaped the group may hold the pipes open; do not wait on it.
      setTimeout(() => { child.stdout.destroy(); child.stderr.destroy(); finish(null); }, 2000).unref();
    }, timeoutSec * 1000);
    child.on("error", (error) => finish(-1, String(error)));
    child.on("close", (code) => finish(code));
    child.stdin.on("error", () => { /* child may not read stdin */ });
    child.stdin.end(options.stdin ?? "");
  });
}

export function tail(text: string, lines = 12): string {
  return text.trim().split("\n").slice(-lines).join("\n");
}
