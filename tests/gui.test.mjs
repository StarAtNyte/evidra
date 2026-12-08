import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { startGui } from "../dist/gui/server.js";
import { runLoop } from "../dist/loop.js";
import { Workspace } from "../dist/store.js";

const root = resolve(import.meta.dirname, "..");
let dir, server, base;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "evidra-gui-"));
  cpSync(join(root, "examples/binpack"), dir, { recursive: true });
  const config = JSON.parse(readFileSync(join(dir, "task.json"), "utf8"));
  config.agent = { kind: "command", command: `node ${join(root, "tests/fixtures-mutator.mjs")} ${join(mkdtempSync(join(tmpdir(), "evidra-ctr-")), "n")}` };
  writeFileSync(join(dir, "task.json"), JSON.stringify(config));
  await runLoop(new Workspace(dir), { iterations: 4 });
  mkdirSync(join(dir, ".evidra/literature"), { recursive: true });
  writeFileSync(join(dir, ".evidra/literature/review.md"), "# Review\n\nNothing yet.\n");
  writeFileSync(join(dir, "secret.txt"), "do not serve");
  server = await startGui(dir, { port: 0 });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => { server?.closeAllConnections(); server?.close(); });

const get = async (path) => { const r = await fetch(base + path); return { status: r.status, body: await r.json() }; };
const post = async (path, data, headers = { "content-type": "application/json" }) => {
  const r = await fetch(base + path, { method: "POST", headers, body: JSON.stringify(data) });
  return { status: r.status, body: await r.json() };
};

test("serves the page on 127.0.0.1", async () => {
  assert.equal(server.address().address, "127.0.0.1");
  const r = await fetch(base + "/");
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type"), /text\/html/);
  const html = await r.text();
  assert.match(html, /<!DOCTYPE html>/);
  assert.match(html, /EventSource/);
  assert.match(html, /hypothesesView/);
  assert.match(html, /title: "Hypotheses"/);
});

test("runs, state and program endpoints", async () => {
  const runs = await get("/api/runs");
  assert.equal(runs.status, 200);
  assert.equal(runs.body.task.name, "online-bin-packing-weibull");
  assert.deepEqual(runs.body.runs.map((r) => r.stateDir), [".evidra"]);
  assert.ok(runs.body.files.includes("heuristic.py"));
  assert.ok(runs.body.files.includes(".evidra/literature/review.md"));

  const state = await get("/api/state?run=.evidra");
  assert.equal(state.status, 200);
  assert.equal(state.body.state.programs.length, 5);
  assert.equal(state.body.running, false);
  assert.ok(Array.isArray(state.body.families) && state.body.families.length > 0);
  assert.ok(Array.isArray(state.body.routes));
  assert.equal(state.body.state.programs[0].units, undefined, "per-unit scores are stripped");

  const program = await get("/api/program?run=.evidra&id=p0002");
  assert.equal(program.status, 200);
  assert.equal(program.body.program.id, "p0002");
  assert.match(program.body.files["heuristic.py"], /def priority/);
  assert.match(program.body.parentFiles["heuristic.py"], /def priority/);
  assert.match(program.body.prompt, /\S/);

  assert.equal((await get("/api/program?run=.evidra&id=nope")).status, 404);
  assert.equal((await get("/api/state?run=..%2F..")).status, 404);
  assert.equal((await get("/api/log?run=.evidra")).status, 200);
});

test("file endpoint serves only task, context and literature files", async () => {
  const ok = await get("/api/file?path=heuristic.py");
  assert.equal(ok.status, 200);
  assert.match(ok.body.text, /priority/);
  assert.equal((await get("/api/file?path=README.md")).status, 200);
  assert.match((await get("/api/file?path=.evidra/literature/review.md")).body.text, /# Review/);
  for (const bad of ["evaluate.py", "secret.txt", "task.json", ".evidra/state.json", "../" + dir.split("/").pop() + "/evaluate.py",
    "../../etc/passwd", "/etc/passwd", "%2e%2e/%2e%2e/etc/passwd", ".evidra/literature/../state.json", ""]) {
    const r = await get("/api/file?path=" + encodeURIComponent(bad));
    assert.ok(r.status >= 400 && r.status < 500, `${bad} must be rejected (got ${r.status})`);
    assert.equal(r.body.text, undefined);
  }
});

test("steer, run and stop", async () => {
  const s = await post("/api/steer", { run: ".evidra", text: "try harmonic size classes" });
  assert.equal(s.status, 200);
  assert.equal(s.body.steer.at(-1).text, "try harmonic size classes");
  assert.equal((await post("/api/steer", { run: ".evidra", text: "  " })).status, 400);
  assert.equal((await post("/api/steer", { run: ".evidra", text: "x" }, { "content-type": "text/plain" })).status, 415, "JSON only");
  assert.equal((await post("/api/run", { run: ".evidra", iterations: 0 })).status, 400);
  assert.equal((await post("/api/run", { run: ".evidra", iterations: 1, strategy: "bogus" })).status, 400);
  assert.equal((await post("/api/run", { run: "../x", iterations: 1 })).status, 400);
  assert.equal((await post("/api/stop", { run: ".evidra" })).body.ok, false, "nothing to stop");

  // A real detached run with the mock agent: one more attempt.
  const started = await post("/api/run", { run: ".evidra", iterations: 1, strategy: "evolve", concurrency: 1 });
  assert.equal(started.status, 200);
  assert.ok(started.body.pid > 0);
  const deadline = Date.now() + 60_000;
  let state;
  do {
    await new Promise((r) => setTimeout(r, 300));
    state = (await get("/api/state?run=.evidra")).body;
  } while ((state.running || state.state.programs.length < 6) && Date.now() < deadline);
  assert.equal(state.state.programs.length, 6);
  assert.equal(state.running, false);
  const prompt = (await get(`/api/program?run=.evidra&id=${state.state.programs[5].id}`)).body.prompt;
  assert.match(prompt, /harmonic size classes/, "steering reaches the prompt");
});

test("events stream pushes changes", async () => {
  const controller = new AbortController();
  const r = await fetch(base + "/api/events?run=.evidra", { signal: controller.signal });
  assert.match(r.headers.get("content-type"), /text\/event-stream/);
  const reader = r.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  const read = async (pattern) => {
    const deadline = Date.now() + 5000;
    while (!pattern.test(text) && Date.now() < deadline) text += decoder.decode((await reader.read()).value ?? new Uint8Array());
    return pattern.test(text);
  };
  assert.ok(await read(/event: hello/));
  await post("/api/steer", { run: ".evidra", text: "second note" });
  assert.ok(await read(/event: steer/), "steer.jsonl change is pushed");
  controller.abort();
});

test("rejects foreign Host headers", async () => {
  const { request } = await import("node:http");
  const status = await new Promise((resolvePromise, reject) => {
    const req = request({ host: "127.0.0.1", port: server.address().port, path: "/api/runs", headers: { host: "evil.example" } }, (res) => { res.resume(); resolvePromise(res.statusCode); });
    req.on("error", reject);
    req.end();
  });
  assert.equal(status, 403);
});

test("state endpoint carries hypotheses and fresh/hypothesis program fields", async () => {
  const ws = new Workspace(dir);
  const state = ws.load();
  state.hypotheses = [{ id: "h1", text: "<b>x</b> try y", rationale: "r", prediction: "p", family: "f", status: "supported", tests: ["p0001"], createdAt: 1 }];
  state.lastDirected = 3;
  state.programs[1].fresh = true;
  state.programs[1].hypothesis = "h1";
  ws.save(state);
  const r = await get("/api/state?run=.evidra");
  assert.equal(r.body.state.hypotheses[0].status, "supported");
  assert.equal(r.body.state.hypotheses[0].text, "<b>x</b> try y");
  assert.equal(r.body.state.lastDirected, 3);
  assert.equal(r.body.state.programs[1].fresh, true);
  assert.equal(r.body.state.programs[1].hypothesis, "h1");
});
