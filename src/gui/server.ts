/** Local web GUI: `evidra gui [dir]`. Node `http` only, bound to 127.0.0.1, JSON API plus one page.
 *
 *  GET  /api/runs                 task summary and every state dir
 *  GET  /api/state?run=           state (without per-unit scores), steering, routing, families
 *  GET  /api/program?run=&id=     a program's files, its parent's files and the exact prompt
 *  GET  /api/file?path=           task files/context and <state>/literature/* only
 *  GET  /api/log?run=             tail of <state>/run.log
 *  POST /api/steer|run|stop       steering note, start a detached run, stop it
 *  GET  /api/events?run=          SSE: state / steer / log / status changes (polled each second) */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { listRuns, readSteer, runLog, runningPid, startRun, steer, stopRun } from "../control.js";
import { champion, STRATEGIES } from "../loop.js";
import { litDir, loadCards } from "../literature.js";
import { routeTable } from "../router.js";
import { familyStats } from "../search.js";
import { loadTask, Workspace } from "../store.js";
import type { Strategy } from "../types.js";
import { PAGE } from "./page.js";

export interface GuiOptions { port?: number; host?: string }

class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

/** Names a new run may use; existing runs are matched against listRuns() instead. */
const NEW_STATE_NAME = /^\.evidra(-[A-Za-z0-9_]+)*$/;

export function startGui(taskDir: string, options: GuiOptions = {}): Promise<Server> {
  const dir = resolve(taskDir);
  loadTask(dir); // fail early on a bad task dir
  const host = options.host ?? "127.0.0.1";

  const workspace = (run: unknown, mustExist = true): Workspace => {
    const name = typeof run === "string" && run ? run : ".evidra";
    const known = listRuns(dir).some((r) => r.stateDir === name);
    if (!known && (mustExist || !NEW_STATE_NAME.test(name))) throw new HttpError(mustExist ? 404 : 400, "no such run");
    return new Workspace(dir, name);
  };

  /** Every readable file, as task-relative paths: editable + context files, then literature. */
  const allowedFiles = (): string[] => {
    const task = loadTask(dir);
    const out = [...task.files, ...(task.context ?? [])].filter((f) => existsSync(join(dir, f)));
    for (const run of listRuns(dir)) {
      const lit = litDir(new Workspace(dir, run.stateDir));
      if (!existsSync(lit)) continue;
      for (const entry of readdirSync(lit, { withFileTypes: true })) {
        if (entry.isFile()) out.push(relative(dir, join(lit, entry.name)).split(sep).join("/"));
      }
    }
    return out;
  };

  const handlers: Record<string, (url: URL, body: Record<string, unknown>) => unknown> = {
    "GET /api/runs": () => {
      const task = loadTask(dir);
      return {
        dir,
        task: { name: task.name, goal: task.goal, direction: task.direction, references: task.references ?? {}, files: task.files, context: task.context ?? [], strategy: task.strategy ?? "evolve" },
        runs: listRuns(dir),
        files: allowedFiles(),
      };
    },
    "GET /api/state": (url) => {
      const ws = workspace(url.searchParams.get("run"));
      const pid = runningPid(ws);
      if (!ws.hasState()) return { state: null, running: !!pid, pid, steer: readSteer(ws, 1000) };
      const state = ws.load();
      const maximize = ws.task.direction === "maximize";
      const attempts = state.programs.filter((p) => p.mode !== "baseline").length;
      return {
        state: { ...state, programs: state.programs.map(({ units, ...rest }) => ({ ...rest, nUnits: units ? Object.keys(units).length : 0 })), bandit: undefined },
        championId: champion(state).id,
        running: !!pid, pid,
        inFlight: pid ? Math.max(0, state.iteration - attempts) : 0,
        steer: readSteer(ws, 1000),
        routes: routeTable(state),
        families: familyStats(state, maximize),
        cards: loadCards(ws).map((card) => ({ ...card, used: state.cardUsage?.[card.name] ?? 0 })),
      };
    },
    "GET /api/program": (url) => {
      const ws = workspace(url.searchParams.get("run"));
      if (!ws.hasState()) throw new HttpError(404, "no state");
      const state = ws.load();
      const id = url.searchParams.get("id");
      const program = state.programs.find((p) => p.id === id);
      if (!program) throw new HttpError(404, "no such program");
      const read = (pid: string) => { try { return ws.readProgram(pid); } catch { return {}; } };
      const promptPath = join(ws.programDir(program.id), "evidra-prompt.md");
      const { units, ...meta } = program;
      return {
        program: { ...meta, nUnits: units ? Object.keys(units).length : 0 },
        files: read(program.id),
        parentFiles: program.parent ? read(program.parent) : null,
        prompt: existsSync(promptPath) ? readFileSync(promptPath, "utf8") : null,
      };
    },
    "GET /api/file": (url) => {
      const raw = url.searchParams.get("path") ?? "";
      if (!raw || raw.includes("\0")) throw new HttpError(400, "path required");
      const abs = resolve(dir, raw);
      if (!abs.startsWith(dir + sep)) throw new HttpError(403, "outside the task");
      const rel = relative(dir, abs).split(sep).join("/");
      if (!allowedFiles().includes(rel)) throw new HttpError(403, "not a task, context or literature file");
      const stat = statSync(abs);
      if (!stat.isFile() || stat.size > 4 << 20) throw new HttpError(413, "not a readable file");
      return { path: rel, size: stat.size, text: readFileSync(abs, "utf8") };
    },
    "GET /api/log": (url) => ({ log: runLog(workspace(url.searchParams.get("run")), Number(url.searchParams.get("lines")) || 300) }),
    "POST /api/steer": (_url, body) => {
      const text = typeof body.text === "string" ? body.text.trim() : "";
      if (!text) throw new HttpError(400, "text required");
      const ws = workspace(body.run);
      steer(ws, text);
      return { ok: true, steer: readSteer(ws, 1000) };
    },
    "POST /api/run": (_url, body) => {
      const ws = workspace(body.run, false);
      const iterations = Math.round(Number(body.iterations ?? 10));
      const concurrency = Math.round(Number(body.concurrency ?? 1));
      if (!(iterations >= 1 && iterations <= 10_000)) throw new HttpError(400, "iterations must be 1..10000");
      if (!(concurrency >= 1 && concurrency <= 64)) throw new HttpError(400, "concurrency must be 1..64");
      const strategy = body.strategy === undefined || body.strategy === "" ? undefined : String(body.strategy);
      if (strategy && !STRATEGIES.includes(strategy as Strategy)) throw new HttpError(400, "unknown strategy");
      if (runningPid(ws)) throw new HttpError(409, "a run is already active for this state");
      const pid = startRun(ws, { iterations, concurrency, strategy: strategy as Strategy | undefined });
      return { ok: true, pid };
    },
    "POST /api/stop": (_url, body) => ({ ok: stopRun(workspace(body.run), body.hard === true) }),
  };

  const server = createServer((req, res) => {
    void handle(req, res).catch((error: unknown) => {
      const status = error instanceof HttpError ? error.status : 500;
      send(res, status, { error: error instanceof Error ? error.message : String(error) });
    });
  });

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    // DNS-rebinding guard: only answer requests addressed to this loopback server.
    const hostHeader = (req.headers.host ?? "").replace(/:\d+$/, "");
    if (!["127.0.0.1", "localhost", "[::1]"].includes(hostHeader)) throw new HttpError(403, "bad host");
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" });
      res.end(PAGE);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/events") return events(url, req, res);
    const handler = handlers[`${req.method} ${url.pathname}`];
    if (!handler) throw new HttpError(404, "not found");
    let body: Record<string, unknown> = {};
    if (req.method === "POST") {
      // JSON only: a cross-site form cannot send this content type without a CORS preflight we never grant.
      if (!(req.headers["content-type"] ?? "").startsWith("application/json")) throw new HttpError(415, "send application/json");
      const origin = req.headers.origin;
      if (origin && !/^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(origin)) throw new HttpError(403, "bad origin");
      body = await readJson(req);
    }
    send(res, 200, handler(url, body));
  }

  function events(url: URL, req: IncomingMessage, res: ServerResponse): void {
    const ws = workspace(url.searchParams.get("run"), false);
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
    const watched: Record<string, string> = { state: ws.statePath, steer: join(ws.home, "steer.jsonl"), log: join(ws.home, "run.log") };
    const mtime = (path: string) => { try { return statSync(path).mtimeMs; } catch { return 0; } };
    const last: Record<string, number> = Object.fromEntries(Object.entries(watched).map(([k, p]) => [k, mtime(p)]));
    let running = !!runningPid(ws);
    let ticks = 0;
    const emit = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    emit("hello", { run: ws.home, running });
    const timer = setInterval(() => {
      for (const [kind, path] of Object.entries(watched)) {
        const m = mtime(path);
        if (m !== last[kind]) { last[kind] = m; emit(kind, { mtime: m }); }
      }
      const now = !!runningPid(ws);
      if (now !== running) { running = now; emit("status", { running }); }
      if (++ticks % 15 === 0) res.write(": ping\n\n");
    }, 1000);
    req.on("close", () => clearInterval(timer));
  }

  return new Promise((resolvePromise, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 4173, host, () => resolvePromise(server));
  });
}

function send(res: ServerResponse, status: number, data: unknown): void {
  if (res.headersSent) { res.end(); return; }
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" });
  res.end(JSON.stringify(data));
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > 64 * 1024) throw new HttpError(413, "body too large");
    chunks.push(chunk as Buffer);
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    return parsed as Record<string, unknown>;
  } catch {
    throw new HttpError(400, "invalid JSON");
  }
}
