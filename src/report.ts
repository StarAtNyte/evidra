/** Self-contained HTML report: progress chart, champion lineage, families, every attempt. */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { champion } from "./loop.js";
import { litDir, loadCards } from "./literature.js";
import { fmt } from "./prompt.js";
import { routeTable } from "./router.js";
import { familyStats } from "./search.js";
import type { Workspace } from "./store.js";
import type { Program, State } from "./types.js";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

export function writeReport(ws: Workspace, state: State): string {
  const path = join(ws.home, "report.html");
  writeFileSync(path, renderReport(ws, state));
  return path;
}

export function renderReport(ws: Workspace, state: State): string {
  const task = ws.task;
  const maximize = task.direction === "maximize";
  const champ = champion(state);
  const base = state.programs.find((p) => p.id === state.baselineId)!;
  const lineage: Program[] = [];
  for (let p: Program | undefined = champ; p; p = state.programs.find((q) => q.id === p!.parent)) lineage.unshift(p);
  const families = familyStats(state, maximize);
  const cards = loadCards(ws);
  const reviewPath = join(litDir(ws), "review.md");
  const code = Object.entries(ws.readProgram(champ.id)).map(([file, text]) => `<h3>${esc(file)}</h3><pre><code>${esc(text)}</code></pre>`).join("");
  const gain = champ.score !== undefined && base.score !== undefined ? (champ.score - base.score) * (maximize ? 1 : -1) : undefined;

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>evidra · ${esc(task.name)}</title>
<style>
.viz-root{color-scheme:light;--surface-1:#ffffff;--surface-2:#f6f6f4;--text-primary:#191919;--text-secondary:#666666;--grid:#e6e6e6;--series-1:#257de0;--series-2:#f47230;--ref:#9c9c9c;--bad:#ec4647}
@media (prefers-color-scheme:dark){.viz-root{color-scheme:dark;--surface-1:#191919;--surface-2:#222221;--text-primary:#efefef;--text-secondary:#9c9c9c;--grid:#333333;--series-1:#338ced;--series-2:#e76624;--ref:#6f6f6f;--bad:#eb6263}}
*{box-sizing:border-box}body{margin:0}
.viz-root{background:var(--surface-1);color:var(--text-primary);font:14px/1.5 ui-sans-serif,system-ui,sans-serif;min-height:100vh}
main{max-width:1080px;margin:0 auto;padding:32px 24px 80px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:16px;margin:36px 0 10px}h3{font-size:13px;margin:16px 0 6px;color:var(--text-secondary)}
.sub{color:var(--text-secondary);margin:0 0 20px}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}
.tile{background:var(--surface-2);border-radius:8px;padding:12px 14px}.tile b{display:block;font-size:22px;font-variant-numeric:tabular-nums}.tile span{color:var(--text-secondary);font-size:12px}
table{border-collapse:collapse;width:100%;font-size:13px}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid var(--grid);vertical-align:top}th{color:var(--text-secondary);font-weight:500}
th.n,td.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
pre{background:var(--surface-2);padding:12px;border-radius:8px;overflow:auto;font-size:12px;max-height:520px}
.chart{position:relative}svg text{fill:var(--text-secondary);font-size:11px}
.legend{display:flex;gap:16px;font-size:12px;color:var(--text-secondary);margin:6px 0}.legend i{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:6px;vertical-align:-1px}
#tip{position:absolute;pointer-events:none;background:var(--surface-1);border:1px solid var(--grid);border-radius:6px;padding:6px 8px;font-size:12px;max-width:320px;display:none;box-shadow:0 2px 8px #0002}
.star{color:var(--series-2)}.muted{color:var(--text-secondary)}
details{margin-top:8px}summary{cursor:pointer;color:var(--text-secondary)}
</style></head>
<body class="viz-root"><main>
<h1>${esc(task.name)}</h1>
<p class="sub">${esc(task.goal.split("\n")[0])}<br>strategy <b>${esc(state.strategy)}</b> · ${esc(task.direction)} · updated ${esc(state.updatedAt.slice(0, 19).replace("T", " "))}</p>
<div class="tiles">
 <div class="tile"><span>champion (${esc(champ.id)})</span><b>${fmt(champ.score)}</b></div>
 <div class="tile"><span>baseline</span><b>${fmt(base.score)}</b></div>
 <div class="tile"><span>gain over baseline</span><b>${gain !== undefined ? (gain >= 0 ? "+" : "") + fmt(gain) : "—"}</b></div>
 ${champ.holdout !== undefined ? `<div class="tile"><span>champion holdout (baseline ${fmt(base.holdout)})</span><b>${fmt(champ.holdout)}</b></div>` : ""}
 <div class="tile"><span>attempts · valid</span><b>${state.programs.length - 1} · ${state.programs.filter((p) => p.status === "ok").length - 1}</b></div>
 <div class="tile"><span>agent spend</span><b>$${state.costUsd.toFixed(2)}</b></div>
 ${Object.entries(task.references ?? {}).map(([k, v]) => `<div class="tile"><span>${esc(k)}</span><b>${fmt(v)}</b></div>`).join("")}
</div>
<h2>Score per attempt</h2>
${chart(state, maximize, task.references ?? {})}
<h2>Champion lineage</h2>
<table><tr><th>program</th><th>mode</th><th>family</th><th>change</th><th class="n">score</th></tr>
${lineage.map((p) => `<tr><td>${esc(p.id)}</td><td>${esc(p.mode)}</td><td>${esc(p.family)}</td><td>${esc(p.delta || p.idea)}</td><td class="n">${fmt(p.score)}</td></tr>`).join("")}</table>
<h2>Technique families</h2>
<table><tr><th>family</th><th class="n">attempts</th><th class="n">valid</th><th class="n">improved parent</th><th class="n">best</th></tr>
${families.map((f) => `<tr><td>${esc(f.family)}</td><td class="n">${f.attempts}</td><td class="n">${f.valid}</td><td class="n">${f.improvements}</td><td class="n">${fmt(f.best)}</td></tr>`).join("")}</table>
${routeTable(state).length ? `<h2>Model routing (learned)</h2><table><tr><th>role</th><th>model</th><th class="n">pulls</th><th class="n">successes</th><th class="n">avg cost</th></tr>
${routeTable(state).map((r) => `<tr><td>${esc(r.role)}</td><td>${esc(r.model)}</td><td class="n">${r.pulls}</td><td class="n">${r.wins}</td><td class="n">$${(r.costUsd / Math.max(1, r.pulls)).toFixed(3)}</td></tr>`).join("")}</table>` : ""}
${cards.length ? `<h2>Literature cards</h2><table><tr><th>technique</th><th>mechanism</th><th class="n">tried</th></tr>
${cards.map((card) => `<tr><td><a href="${esc(card.source)}">${esc(card.name)}</a><br><span class="muted">${esc(card.family)}</span></td><td>${esc(card.mechanism)}</td><td class="n">${state.cardUsage?.[card.name] ?? 0}</td></tr>`).join("")}</table>
${existsSync(reviewPath) ? `<details><summary>Full review</summary><pre>${esc(readFileSync(reviewPath, "utf8"))}</pre></details>` : ""}` : ""}
${state.hypotheses?.length ? `<h2>Research agenda</h2><table><tr><th>id</th><th>hypothesis</th><th>predicted</th><th>verdict</th><th>tests</th></tr>
${state.hypotheses.map((h) => `<tr><td>${esc(h.id)}</td><td>${esc(h.text)}<br><span class="muted">${esc(h.rationale)}</span></td><td>${esc(h.prediction)}</td><td>${esc(h.status)}</td><td>${esc(h.tests.join(", "))}</td></tr>`).join("")}</table>` : ""}
${state.lessons.length ? `<h2>Lessons</h2><ul>${state.lessons.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>` : ""}
<h2>Champion code</h2>${code}
<h2>All attempts</h2>
<table><tr><th>program</th><th>parent</th><th>mode</th><th>family</th><th>idea</th><th class="n">score</th><th>verdict</th></tr>
${[...state.programs].reverse().map((p) => `<tr><td>${p.champion ? '<span class="star">★</span> ' : ""}${esc(p.id)}</td><td>${esc(p.parent ?? "")}</td><td>${esc(p.mode)}</td><td>${esc(p.family)}</td><td>${esc(p.idea)}${p.error ? `<br><span class="muted">${esc(p.error.slice(0, 300))}</span>` : ""}</td><td class="n">${p.score !== undefined ? fmt(p.score) : esc(p.status)}</td><td>${esc(p.verdict)}</td></tr>`).join("")}</table>
</main></body></html>`;
}

function chart(state: State, maximize: boolean, references: Record<string, number>): string {
  const points = state.programs.filter((p) => p.status === "ok" && p.score !== undefined);
  if (!points.length) return "<p class=muted>No valid programs yet.</p>";
  const W = 1000, H = 340, L = 72, R = 16, T = 14, B = 40;
  const maxX = Math.max(1, ...state.programs.map((p) => p.iteration));
  // Focus the y-range on where the search is happening: an early baseline far below the action
  // would otherwise flatten everything into a line. Points outside are pinned to the edge.
  const attempts = points.filter((p) => p.mode !== "baseline").map((p) => p.score!);
  const champs = points.filter((p) => p.champion && p.mode !== "baseline").map((p) => p.score!);
  const worse = (a: number, b: number) => (maximize ? a < b : a > b);
  const sorted = [...attempts].sort((a, b) => (maximize ? a - b : b - a)); // worst → best
  const floor = sorted.length >= 5 ? sorted[Math.floor(sorted.length * 0.2)] : undefined;
  const focus = [...(floor !== undefined ? sorted.filter((s) => !worse(s, floor)) : attempts), ...champs, ...Object.values(references)];
  const all = focus.length ? focus : points.map((p) => p.score!);
  let lo = Math.min(...all), hi = Math.max(...all);
  if (lo === hi) { lo -= Math.abs(lo) * 0.01 || 1; hi += Math.abs(hi) * 0.01 || 1; }
  const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
  const clamp = (v: number) => Math.min(hi, Math.max(lo, v));
  const x = (i: number) => L + (i / maxX) * (W - L - R);
  const y = (v: number) => T + (1 - (clamp(v) - lo) / (hi - lo)) * (H - T - B);
  const yTicks = Array.from({ length: 5 }, (_, i) => lo + ((hi - lo) * i) / 4);
  const xStep = Math.max(1, Math.ceil(maxX / 8));
  const xTicks = Array.from({ length: Math.floor(maxX / xStep) + 1 }, (_, i) => i * xStep);

  let best: number | undefined;
  const steps: string[] = [];
  for (const p of state.programs) {
    if (p.champion && p.score !== undefined) {
      if (best !== undefined) steps.push(`L${x(p.iteration).toFixed(1)},${y(best).toFixed(1)}`);
      best = p.score;
      steps.push(`${steps.length ? "L" : "M"}${x(p.iteration).toFixed(1)},${y(best).toFixed(1)}`);
    }
  }
  if (best !== undefined) steps.push(`L${x(maxX).toFixed(1)},${y(best).toFixed(1)}`);

  const dots = points.map((p) => {
    const off = p.score! < lo || p.score! > hi;
    const cx = x(p.iteration).toFixed(1), cy = y(p.score!).toFixed(1);
    const tip = esc(`${p.id} · ${p.mode}${p.model ? ` · ${p.model}` : ""} · ${p.family}\nscore ${fmt(p.score)}${off ? " (off the focused range)" : ""}\n${p.delta || p.idea}\n${p.verdict}`);
    const mark = off
      ? `<path d="M${cx},${Number(cy) + (Number(cy) > H / 2 ? -1 : 1)} l-5,${Number(cy) > H / 2 ? 8 : -8} h10 z" fill="var(--text-secondary)"/>`
      : `<circle cx="${cx}" cy="${cy}" r="${p.champion ? 5.5 : 4}" fill="var(--series-1)" stroke="var(--surface-1)" stroke-width="2"/>`;
    return `${mark}<circle cx="${cx}" cy="${cy}" r="11" fill="transparent" data-tip="${tip}"/>`;
  }).join("");

  // Reference lines; labels alternate sides when they would collide.
  const refEntries = Object.entries(references).sort((a, b) => y(a[1]) - y(b[1]));
  let lastY = -Infinity, side = 0;
  const refs = refEntries.map(([name, v]) => {
    const yy = y(v);
    side = yy - lastY < 14 ? 1 - side : 0;
    lastY = yy;
    const tx = side ? L + 6 : W - R;
    return `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" stroke="var(--ref)" stroke-dasharray="4 4"/><text x="${tx}" y="${yy - 5}" text-anchor="${side ? "start" : "end"}">${esc(name)} ${fmt(v)}</text>`;
  }).join("");
  const offNote = points.some((p) => p.score! < lo || p.score! > hi) ? `<span>▲▼ off the focused range (hover for value)</span>` : "";

  return `<div class="legend"><span><i style="background:var(--series-1)"></i>attempt (valid)</span><span><i style="background:var(--series-2);border-radius:2px;height:3px;vertical-align:3px"></i>champion so far</span><span><i style="background:none;border-top:2px dashed var(--ref);border-radius:0;height:0;vertical-align:3px"></i>reference</span>${offNote}</div>
<div class="chart"><svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Score per attempt with champion line">
${yTicks.map((t) => `<line x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}" stroke="var(--grid)"/><text x="${L - 8}" y="${y(t) + 4}" text-anchor="end">${fmt(t)}</text>`).join("")}
${xTicks.map((t) => `<text x="${x(t)}" y="${H - B + 16}" text-anchor="middle">${t}</text>`).join("")}
<text x="${(W + L) / 2}" y="${H - 4}" text-anchor="middle">iteration</text>${refs}
<path d="${steps.join("")}" fill="none" stroke="var(--series-2)" stroke-width="2"/>${dots}</svg><div id="tip"></div></div>
<script>
const tip=document.getElementById('tip'),box=tip.parentElement;
box.addEventListener('mousemove',e=>{const t=e.target.closest('[data-tip]');if(!t){tip.style.display='none';return}
const r=box.getBoundingClientRect();tip.textContent='';t.dataset.tip.split('\\n').forEach((l,i)=>{const d=document.createElement('div');d.textContent=l;if(i==0)d.style.fontWeight=600;tip.appendChild(d)});
tip.style.display='block';tip.style.left=Math.min(e.clientX-r.left+12,r.width-330)+'px';tip.style.top=(e.clientY-r.top+12)+'px'});
box.addEventListener('mouseleave',()=>tip.style.display='none');
</script>`;
}
