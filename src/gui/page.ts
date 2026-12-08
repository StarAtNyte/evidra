/** The GUI page: one HTML document with inline CSS and JS, served by server.ts.
 *  Written as String.raw so regexes keep their backslashes; the client code avoids backticks and
 *  template interpolation on purpose. All dynamic text goes through textContent, never innerHTML,
 *  except the markdown renderer, which escapes its input first. */
export const PAGE = String.raw`<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>evidra</title>
<style>
:root{color-scheme:dark;
 --bg:#111111;--pane:#161616;--raised:#1c1c1c;--hover:#222222;--sel:#262a30;--border:#2a2a2a;--border-strong:#363636;
 --text:#e8e8e8;--text-2:#a3a3a3;--text-3:#6b6b6b;
 --series-1:#338ced;--series-2:#e76624;--ref:#6f6f6f;--good:#4cb782;--bad:#eb6263;--warn:#d9a441;
 --code-bg:#131313;--add-bg:rgba(76,183,130,.13);--del-bg:rgba(235,98,99,.13);--user-bg:#232323;
 --mono:ui-monospace,SFMono-Regular,"SF Mono",Menlo,Consolas,"Liberation Mono",monospace}
@media (prefers-color-scheme:light){:root{color-scheme:light;
 --bg:#f3f3f1;--pane:#ffffff;--raised:#f7f7f5;--hover:#f0f0ee;--sel:#e7eef8;--border:#e4e4e1;--border-strong:#d4d4d0;
 --text:#191919;--text-2:#5c5c5c;--text-3:#9a9a9a;
 --series-1:#257de0;--series-2:#f47230;--ref:#9c9c9c;--good:#1f8a57;--bad:#d63b3c;--warn:#a87414;
 --code-bg:#fafaf8;--add-bg:rgba(31,138,87,.10);--del-bg:rgba(214,59,60,.10);--user-bg:#eeeeec}}
*{box-sizing:border-box}
html,body{height:100%;margin:0}
body{background:var(--bg);color:var(--text);font:13px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;overflow:hidden;-webkit-font-smoothing:antialiased}
button,input,select,textarea{font:inherit;color:inherit}
.num{font-variant-numeric:tabular-nums}
.mono{font-family:var(--mono)}
.muted{color:var(--text-2)}.dim{color:var(--text-3)}
.trunc{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.good{color:var(--good)}.bad{color:var(--bad)}
::-webkit-scrollbar{width:10px;height:10px}::-webkit-scrollbar-thumb{background:var(--border-strong);border-radius:8px;border:2px solid var(--pane)}::-webkit-scrollbar-track,::-webkit-scrollbar-corner{background:transparent}
a{color:var(--series-1);text-decoration:none}a:hover{text-decoration:underline}

/* layout */
#app{display:grid;grid-template-rows:48px minmax(0,1fr);height:100vh}
#top{display:flex;align-items:center;gap:16px;padding:0 16px;border-bottom:1px solid var(--border);background:var(--bg);min-width:0}
#main{display:grid;grid-template-columns:clamp(232px,18vw,288px) minmax(0,1fr) clamp(360px,36vw,760px);gap:8px;padding:8px;min-height:0}
.pane{background:var(--pane);border:1px solid var(--border);border-radius:8px;min-height:0;min-width:0;display:flex;flex-direction:column;overflow:hidden}

/* top bar */
.brand{font-weight:600;letter-spacing:.02em;color:var(--text-2);display:flex;align-items:center;gap:8px}
.brand i{width:8px;height:8px;border-radius:2px;background:var(--series-2);display:inline-block}
#taskname{font-weight:600;font-size:14px;max-width:280px}
.sel{background:var(--raised);border:1px solid var(--border);border-radius:6px;height:28px;padding:0 8px;outline:none}
.sel:focus{border-color:var(--series-1)}
.pill{display:inline-flex;align-items:center;gap:8px;height:24px;padding:0 10px;border-radius:12px;border:1px solid var(--border);font-size:12px;color:var(--text-2);white-space:nowrap}
.pill i{width:7px;height:7px;border-radius:50%;background:var(--text-3)}
.pill.on{color:var(--good);border-color:color-mix(in srgb,var(--good) 40%,transparent)}
.pill.on i{background:var(--good);animation:pulse 1.6s ease-in-out infinite}
@keyframes pulse{50%{opacity:.35}}
.stats{display:flex;gap:24px;margin-left:auto;min-width:0}
.stat{display:flex;flex-direction:column;line-height:1.2;min-width:0}
.stat span{font-size:11px;color:var(--text-3);white-space:nowrap}
.stat b{font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap}
.stat b.champ{color:var(--series-2)}

/* section headers */
.sh{display:flex;align-items:center;gap:8px;height:32px;padding:0 16px;font-size:11px;font-weight:600;letter-spacing:.06em;color:var(--text-3);text-transform:uppercase;flex:none}
.sh .count{font-weight:500;letter-spacing:0;margin-left:auto;text-transform:none}

/* ideas tree */
#ideas{flex:1 1 auto;overflow:auto;padding:0 8px 8px;min-height:0}
.row{display:flex;align-items:center;gap:8px;height:28px;padding:0 8px;border-radius:6px;cursor:pointer;position:relative;min-width:0}
.row:hover{background:var(--hover)}
.row.active{background:var(--sel)}
.row .ind{flex:none;align-self:stretch;position:relative}
.row .ind b{position:absolute;top:0;bottom:0;width:1px;background:var(--border)}
.row .txt{flex:1}
.row .sc{flex:none;font-variant-numeric:tabular-nums;color:var(--text-2);font-size:12px}
.row.lead .txt{color:var(--text);font-weight:500}
.row.lead .sc{color:var(--series-2);font-weight:600}
.row.faded{opacity:.45}
.row .id{flex:none;color:var(--text-3);font-size:11px;font-variant-numeric:tabular-nums;width:32px}
@media (max-width:1440px){.row .id{display:none}}
.dot{flex:none;width:8px;height:8px;border-radius:50%;background:var(--text-3)}
.dot.ok{background:var(--series-1)}.dot.up{background:var(--good)}.dot.champ{background:var(--series-2);box-shadow:0 0 0 3px color-mix(in srgb,var(--series-2) 25%,transparent)}
.dot.invalid,.dot.agent_error{background:transparent;border:1.5px solid var(--bad)}.dot.duplicate{background:transparent;border:1.5px solid var(--text-3)}
.dot.root{background:var(--text-2);border-radius:2px}
#files{flex:none;max-height:38%;overflow:auto;padding:0 8px 8px;border-top:1px solid var(--border)}
.frow{display:flex;align-items:center;gap:8px;height:28px;padding:0 8px;border-radius:6px;cursor:pointer}
.frow:hover{background:var(--hover)}
.frow .tag{margin-left:auto;font-size:11px;color:var(--text-3)}
.ficon{flex:none;width:16px;font-size:10px;font-weight:700;color:var(--text-3);font-family:var(--mono)}

/* center */
#center .head{display:flex;align-items:center;gap:8px;padding:8px 16px 0}
#chart{flex:none;height:144px;padding:0 8px 0 8px;position:relative;border-bottom:1px solid var(--border)}
#chart svg{display:block}
#chart text{fill:var(--text-3);font-size:10px;font-family:inherit;font-variant-numeric:tabular-nums}
.legend{display:flex;gap:16px;font-size:11px;color:var(--text-3);margin-left:auto}
.legend i{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px;vertical-align:0}
#feed{flex:1 1 auto;overflow-y:auto;overflow-x:hidden;padding:16px 0 24px;min-height:0;scroll-behavior:auto}
.feedin{max-width:820px;margin:0 auto;padding:0 24px;display:flex;flex-direction:column;gap:8px}
.card{border:1px solid var(--border);border-radius:8px;padding:12px 16px;background:var(--pane)}
.card:hover{border-color:var(--border-strong)}
.card.champ{border-color:color-mix(in srgb,var(--series-2) 45%,var(--border))}
.card.faded{opacity:.6}
.c1{display:flex;align-items:center;gap:8px;min-width:0;font-size:12px;color:var(--text-2)}
.c1 .pid{color:var(--text);font-weight:600;cursor:pointer;font-variant-numeric:tabular-nums}
.c1 .pid:hover{color:var(--series-1)}
.chip{flex:0 1 auto;min-width:40px;display:inline-block;line-height:18px;height:20px;padding:0 8px;border-radius:4px;background:var(--raised);border:1px solid var(--border);font-size:11px;color:var(--text-2);max-width:220px}
.chip.mode,.chip.win,.chip.st{flex:none}
.chip.mode-explore{color:#b48ef0}.chip.mode-crossover{color:var(--warn)}.chip.mode-refine{color:var(--series-1)}.chip.mode-independent{color:var(--text-2)}
.chip.st-invalid,.chip.st-agent_error{color:var(--bad)}.chip.st-duplicate{color:var(--text-3)}
.chip.win{color:var(--series-2);border-color:color-mix(in srgb,var(--series-2) 40%,var(--border))}
.c1 .right{margin-left:auto;padding-left:8px;display:flex;align-items:baseline;gap:16px;flex:none}
.score{font-weight:600;font-variant-numeric:tabular-nums;color:var(--text)}
.chg{font-variant-numeric:tabular-nums;font-size:12px;min-width:64px;text-align:right}
.cost{font-variant-numeric:tabular-nums;color:var(--text-3);font-size:12px;min-width:44px;text-align:right}
.idea{margin-top:8px;font-weight:500;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.delta{margin-top:4px;color:var(--text-2);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.verdict{margin-top:8px;font-size:12px;color:var(--text-3)}
.err{margin-top:8px;font-size:12px;color:var(--bad);font-family:var(--mono);white-space:pre-wrap;max-height:72px;overflow:hidden}
.lesson{margin-top:8px;padding:8px 12px;border-left:2px solid var(--border-strong);color:var(--text-2);font-size:12px}
.lesson b{color:var(--text-3);font-weight:600;font-size:11px;letter-spacing:.04em;text-transform:uppercase;margin-right:8px}
details.prompt{margin-top:8px}
details.prompt summary{cursor:pointer;color:var(--text-3);font-size:12px;list-style:none;display:inline-flex;gap:8px;align-items:center;user-select:none}
details.prompt summary::-webkit-details-marker{display:none}
details.prompt summary::before{content:"";width:0;height:0;border-left:4px solid currentColor;border-top:4px solid transparent;border-bottom:4px solid transparent;transition:transform .1s}
details.prompt[open] summary::before{transform:rotate(90deg)}
details.prompt summary:hover{color:var(--text-2)}
details.prompt pre{margin:8px 0 0;max-height:360px;overflow:auto;background:var(--code-bg);border:1px solid var(--border);border-radius:6px;padding:12px;font:12px/1.5 var(--mono);white-space:pre-wrap;word-break:break-word;color:var(--text-2)}
.link{color:var(--text-3);font-size:12px;cursor:pointer;background:none;border:0;padding:0;margin-left:16px}
.link:hover{color:var(--series-1)}
.basecard{display:flex;align-items:center;gap:16px;padding:8px 16px;border:1px dashed var(--border-strong);border-radius:8px;color:var(--text-2);font-size:12px}
.basecard b{color:var(--text);font-variant-numeric:tabular-nums}
.user{align-self:flex-end;max-width:72%;background:var(--user-bg);border-radius:12px;padding:8px 16px;white-space:pre-wrap;word-break:break-word}
.user small{display:block;color:var(--text-3);font-size:11px;margin-top:4px;text-align:right}
.working{display:flex;align-items:center;gap:8px;color:var(--text-3);font-size:12px;padding:8px 16px}
.spin{width:12px;height:12px;border:2px solid var(--border-strong);border-top-color:var(--series-1);border-radius:50%;animation:spin .8s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
.empty{color:var(--text-3);text-align:center;padding:48px 16px}

/* composer */
#logbox{flex:none;display:none;border-top:1px solid var(--border);max-height:34%;overflow:auto;background:var(--code-bg);margin:0;padding:8px 16px;font:11px/1.5 var(--mono);color:var(--text-2);white-space:pre-wrap;word-break:break-all}
#logbox.open{display:block}
#composer{flex:none;padding:8px 16px 16px}
.cbox{max-width:820px;margin:0 auto;border:1px solid var(--border-strong);border-radius:10px;background:var(--raised)}
.cbox:focus-within{border-color:color-mix(in srgb,var(--series-1) 55%,var(--border-strong))}
#steer{display:block;width:100%;resize:none;border:0;background:transparent;outline:none;padding:12px 16px 4px;min-height:44px;max-height:160px;line-height:1.5}
#steer::placeholder{color:var(--text-3)}
.ctrl{display:flex;align-items:center;gap:8px;padding:4px 8px 8px 16px;flex-wrap:wrap}
.ctrl label{display:inline-flex;align-items:center;gap:6px;color:var(--text-3);font-size:12px}
.ctrl input[type=number]{width:52px;height:28px;background:var(--pane);border:1px solid var(--border);border-radius:6px;padding:0 6px;outline:none;font-variant-numeric:tabular-nums}
.ctrl select{height:28px}
.btn{height:28px;padding:0 12px;border-radius:6px;border:1px solid var(--border-strong);background:var(--pane);cursor:pointer;font-size:12px;font-weight:500;white-space:nowrap}
.btn:hover:not(:disabled){background:var(--hover)}
.btn:disabled{opacity:.4;cursor:default}
.btn.primary{background:var(--series-1);border-color:var(--series-1);color:#fff}
.btn.primary:hover:not(:disabled){background:color-mix(in srgb,var(--series-1) 85%,#000)}
.btn.danger{color:var(--bad)}
.btn.toggle.on{border-color:var(--series-1);color:var(--series-1)}
.spacer{flex:1}
.hint{font-size:11px;color:var(--text-3)}
#toast{position:fixed;bottom:16px;left:50%;transform:translateX(-50%);background:var(--raised);border:1px solid var(--border-strong);border-radius:8px;padding:8px 16px;font-size:12px;display:none;z-index:9;box-shadow:0 4px 16px rgba(0,0,0,.3)}
#toast.bad{color:var(--bad)}

/* right pane */
#tabs{display:flex;align-items:flex-end;gap:0;height:40px;padding:0 8px;border-bottom:1px solid var(--border);overflow-x:auto;overflow-y:hidden;flex:none}
#tabs::-webkit-scrollbar{height:0}
.tab{flex:none;display:flex;align-items:center;gap:8px;height:32px;padding:0 8px 0 12px;margin-bottom:-1px;border:1px solid transparent;border-bottom:0;border-radius:6px 6px 0 0;cursor:pointer;color:var(--text-2);max-width:200px;font-size:12px}
.tab:hover{color:var(--text)}
.tab.active{background:var(--pane);border-color:var(--border);color:var(--text);position:relative}
.tab.active::after{content:"";position:absolute;left:0;right:0;bottom:-1px;height:1px;background:var(--pane)}
.tab .x{width:16px;height:16px;line-height:14px;text-align:center;border-radius:4px;color:var(--text-3);font-size:14px}
.tab .x:hover{background:var(--hover);color:var(--text)}
.tab.fixed{padding-right:12px}
#view{flex:1 1 auto;overflow:auto;min-height:0}
.vh{display:flex;align-items:center;gap:8px;padding:12px 16px;border-bottom:1px solid var(--border);flex-wrap:wrap;position:sticky;top:0;background:var(--pane);z-index:1}
.vh .title{font-weight:600;font-variant-numeric:tabular-nums}
.seg{display:inline-flex;border:1px solid var(--border);border-radius:6px;overflow:hidden;margin-left:auto}
.seg button{border:0;background:transparent;height:26px;padding:0 10px;font-size:12px;color:var(--text-2);cursor:pointer}
.seg button+button{border-left:1px solid var(--border)}
.seg button.on{background:var(--raised);color:var(--text)}
.meta{padding:12px 16px;display:grid;grid-template-columns:88px minmax(0,1fr);gap:4px 16px;font-size:12px;border-bottom:1px solid var(--border)}
.meta dt{color:var(--text-3)}.meta dd{margin:0;min-width:0;word-break:break-word}
.fname{padding:8px 16px;font:12px var(--mono);color:var(--text-2);border-bottom:1px solid var(--border);background:var(--raised);display:flex;gap:16px}
.code{font:12px/20px var(--mono);background:var(--code-bg);padding:4px 0 16px;min-width:max-content}
.ln{display:flex}
.ln:hover{background:var(--hover)}
.ln .n{flex:none;width:48px;padding-right:12px;text-align:right;color:var(--text-3);user-select:none;font-variant-numeric:tabular-nums}
.ln .s{flex:none;width:16px;color:var(--text-3);user-select:none}
.ln .t{white-space:pre;padding-right:16px}
.ln.add{background:var(--add-bg)}.ln.add .s{color:var(--good)}
.ln.del{background:var(--del-bg)}.ln.del .s{color:var(--bad)}
.ln.gap .t{color:var(--text-3);font-style:italic}
.md{padding:16px 24px 32px;max-width:760px;line-height:1.6}
.md h1{font-size:18px;margin:8px 0 16px}.md h2{font-size:15px;margin:24px 0 8px}.md h3{font-size:13px;margin:16px 0 8px}
.md p{margin:0 0 12px}.md ul,.md ol{margin:0 0 12px;padding-left:24px}.md li{margin:2px 0}
.md code{font:12px var(--mono);background:var(--raised);border:1px solid var(--border);border-radius:4px;padding:0 4px}
.md pre{background:var(--code-bg);border:1px solid var(--border);border-radius:6px;padding:12px;overflow:auto}
.md pre code{background:none;border:0;padding:0}
.md a{color:var(--series-1)}
.md blockquote{margin:0 0 12px;padding-left:12px;border-left:2px solid var(--border-strong);color:var(--text-2)}
table.t{border-collapse:collapse;width:100%;font-size:12px}
table.t th,table.t td{text-align:left;padding:6px 16px;border-bottom:1px solid var(--border);white-space:nowrap}
table.t th{color:var(--text-3);font-weight:500;position:sticky;top:0;background:var(--pane)}
table.t td.n,table.t th.n{text-align:right;font-variant-numeric:tabular-nums}
table.t td.w{white-space:normal}
.bar{display:inline-block;height:6px;border-radius:3px;background:var(--series-1);vertical-align:middle;margin-right:8px;opacity:.8}
.note{padding:12px 16px;color:var(--text-3);font-size:12px}
.cards{padding:8px 16px 24px;display:flex;flex-direction:column;gap:8px}
.cardlit{border:1px solid var(--border);border-radius:8px;padding:12px 16px}
.cardlit h4{margin:0 0 4px;font-size:13px}
.cardlit p{margin:4px 0 0;color:var(--text-2);font-size:12px}
.lessons{padding:0 16px 24px}.lessons li{margin:4px 0;color:var(--text-2)}
</style></head>
<body>
<div id="app">
 <header id="top">
  <div class="brand"><i></i>evidra</div>
  <div id="taskname" class="trunc"></div>
  <select id="runsel" class="sel" title="State directory"></select>
  <span id="pill" class="pill"><i></i><span>idle</span></span>
  <div class="stats">
   <div class="stat"><span id="champlabel">champion</span><b id="champ" class="champ">—</b></div>
   <div class="stat"><span>baseline</span><b id="baseline">—</b></div>
   <div class="stat" id="refwrap"><span id="reflabel">best known</span><b id="ref">—</b></div>
   <div class="stat"><span>attempts</span><b id="attempts">—</b></div>
   <div class="stat"><span>spend</span><b id="spend">—</b></div>
  </div>
 </header>
 <div id="main">
  <aside class="pane" id="left">
   <div class="sh">Ideas <span class="count" id="ideacount"></span></div>
   <div id="ideas"></div>
   <div class="sh" style="border-top:1px solid var(--border)">Files</div>
   <div id="files"></div>
  </aside>
  <section class="pane" id="center">
   <div class="head"><div class="sh" style="padding:0">Progress</div>
    <div class="legend"><span><i style="background:var(--series-1)"></i>attempt</span><span><i style="background:var(--series-2);border-radius:1px;height:2px;vertical-align:3px"></i>champion</span><span id="dirnote"></span></div><button id="logbtn" class="btn toggle" title="Tail run.log" style="height:24px;margin-left:8px">run.log</button></div>
   <div id="chart"></div>
   <div id="feed"><div class="feedin" id="feedin"></div><div class="feedin"><div id="working"></div></div></div>
   <pre id="logbox"></pre>
   <div id="composer"><div class="cbox">
    <textarea id="steer" rows="1" placeholder="Steer the search: what to try or avoid (Enter sends)" title="Enter sends; Shift+Enter adds a line"></textarea>
    <div class="ctrl">
     <label title="Attempts to make">Iterations <input id="iters" type="number" min="1" max="10000" value="10"></label>
     <label>Strategy <select id="strategy" class="sel"><option>evolve</option><option>greedy</option><option>independent</option></select></label>
     <label title="Parallel attempts">Parallel <input id="conc" type="number" min="1" max="64" value="1"></label>
     <span class="spacer"></span>
     <button id="stopbtn" class="btn danger" style="display:none" title="Finish the attempts in flight, then stop">Stop run</button>
     <button id="runbtn" class="btn primary" title="Start a detached run with these settings">Run</button>
    </div>
   </div></div>
  </section>
  <section class="pane" id="right">
   <div id="tabs"></div>
   <div id="view"></div>
  </section>
 </div>
</div>
<div id="toast"></div>
<script>
"use strict";
var S = { task: null, runs: [], files: [], run: null, data: null, es: null, feedKeys: [], tabs: [], active: "routing", logOpen: false, programCache: {} };
var $ = function (id) { return document.getElementById(id); };

function el(tag, props) {
  var node = document.createElement(tag);
  if (props) for (var k in props) {
    var v = props[k];
    if (v === undefined || v === null || v === false) continue;
    if (k === "text") node.textContent = v;
    else if (k === "cls") node.className = v;
    else if (k.slice(0, 2) === "on") node.addEventListener(k.slice(2), v);
    else if (k === "style") node.style.cssText = v;
    else node.setAttribute(k, v === true ? "" : v);
  }
  for (var i = 2; i < arguments.length; i++) add(node, arguments[i]);
  return node;
}
function add(node, child) {
  if (child === undefined || child === null || child === false) return;
  if (Array.isArray(child)) { child.forEach(function (c) { add(node, c); }); return; }
  node.appendChild(typeof child === "object" ? child : document.createTextNode(String(child)));
}
function svg(tag, attrs) {
  var node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (var k in attrs) node.setAttribute(k, attrs[k]);
  for (var i = 2; i < arguments.length; i++) if (arguments[i]) node.appendChild(arguments[i]);
  return node;
}
function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); return node; }

function fmt(x) {
  if (x === undefined || x === null || !isFinite(x)) return "—";
  var a = Math.abs(x);
  return a !== 0 && (a < 1e-3 || a >= 1e6) ? x.toExponential(3) : String(Number(x.toPrecision(6)));
}
function signed(d) { return (d > 0 ? "+" : d < 0 ? "−" : "±") + fmt(Math.abs(d)); }
function money(x) { return "$" + (x || 0).toFixed(x && x < 0.1 ? 3 : 2); }
function shortModel(m) { return m ? m.replace(/^claude-/, "") : ""; }
function clock(t) { var d = new Date(t); return isNaN(d) ? "" : d.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }); }
function maximize() { return S.task && S.task.direction === "maximize"; }
function better(a, b) { return maximize() ? a > b : a < b; }
function short(s, n) { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; }

var toastTimer;
function toast(msg, bad) {
  var t = $("toast"); t.textContent = msg; t.className = bad ? "bad" : ""; t.style.display = "block";
  clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.style.display = "none"; }, 3500);
}

function api(path, body) {
  var init = body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {};
  return fetch(path, init).then(function (r) {
    return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || r.statusText); return j; });
  });
}
function q(params) { return Object.keys(params).map(function (k) { return k + "=" + encodeURIComponent(params[k]); }).join("&"); }

/* ---------- boot ---------- */
function boot() {
  api("/api/runs").then(function (r) {
    S.task = r.task; S.runs = r.runs; S.files = r.files;
    document.title = "evidra · " + r.task.name;
    $("taskname").textContent = r.task.name; $("taskname").title = r.task.goal;
    $("strategy").value = r.task.strategy || "evolve";
    var fromHash = decodeURIComponent(location.hash.slice(1));
    var withState = r.runs.filter(function (x) { return x.iteration > 0 || x.running; });
    var pick = r.runs.some(function (x) { return x.stateDir === fromHash; }) ? fromHash : (withState[0] || r.runs[0]).stateDir;
    renderRunSelect(); renderFiles(); selectRun(pick);
  }).catch(function (e) { toast(e.message, true); });
}

function renderRunSelect() {
  var sel = clear($("runsel"));
  S.runs.forEach(function (r) {
    var label = r.stateDir + (r.strategy ? "  ·  " + r.strategy : "") + "  ·  " + r.iteration + " it" + (r.running ? "  ·  running" : "");
    sel.appendChild(el("option", { value: r.stateDir, text: label }));
  });
  if (S.run) sel.value = S.run;
}

function selectRun(name) {
  S.run = name; S.data = null; S.feedKeys = []; S.programCache = {};
  history.replaceState(null, "", "#" + encodeURIComponent(name));
  $("runsel").value = name;
  clear($("feedin")); clear($("ideas"));
  S.tabs = S.tabs.filter(function (t) { return t.kind === "file"; });
  if (!S.tabs.some(function (t) { return t.key === S.active; }) && S.active !== "routing" && S.active !== "families" && S.active !== "hypotheses") S.active = "routing";
  connect(); loadState(true);
  if (S.logOpen) loadLog();
}

function connect() {
  if (S.es) S.es.close();
  var es = new EventSource("/api/events?" + q({ run: S.run }));
  S.es = es;
  es.addEventListener("state", function () { loadState(false); });
  es.addEventListener("steer", function () { loadState(false); });
  es.addEventListener("status", function () { loadState(false); refreshRuns(); });
  es.addEventListener("log", function () { if (S.logOpen) loadLog(); });
}

function refreshRuns() { api("/api/runs").then(function (r) { S.runs = r.runs; S.files = r.files; renderRunSelect(); renderFiles(); }); }

var loading = false, again = false;
function loadState(first) {
  if (loading) { again = true; return; }
  loading = true;
  var run = S.run;
  api("/api/state?" + q({ run: run })).then(function (d) {
    if (run !== S.run) return;
    S.data = d; renderAll(first);
  }).catch(function (e) { toast(e.message, true); }).then(function () {
    loading = false; if (again) { again = false; loadState(false); }
  });
}

function renderAll(first) {
  renderTop(); renderIdeas(); renderChart(); renderFeed(first); renderControls(); renderTabs(); renderView(false);
}

/* ---------- top bar ---------- */
function programs() { return S.data && S.data.state ? S.data.state.programs : []; }
function byId(id) { var ps = programs(); for (var i = 0; i < ps.length; i++) if (ps[i].id === id) return ps[i]; return null; }

function renderTop() {
  var d = S.data, st = d.state;
  var pill = $("pill");
  pill.className = "pill" + (d.running ? " on" : "");
  pill.lastChild.textContent = d.running ? "running" + (d.inFlight ? " · " + d.inFlight + " in flight" : "") : "idle";
  pill.title = d.running ? "pid " + d.pid : "no active run";
  var champ = st ? byId(d.championId) : null, base = st ? byId(st.baselineId) : null;
  $("champ").textContent = champ ? fmt(champ.score) : "—";
  $("champlabel").textContent = champ ? "champion · " + champ.id : "champion";
  $("baseline").textContent = base ? fmt(base.score) : "—";
  var refs = S.task.references || {}, names = Object.keys(refs);
  var refName = names.filter(function (n) { return /best/i.test(n); })[0] || names[0];
  $("refwrap").style.display = refName ? "" : "none";
  if (refName) {
    $("reflabel").textContent = refName; $("reflabel").title = names.map(function (n) { return n + ": " + refs[n]; }).join("\n");
    var gap = champ && champ.score !== undefined ? (refs[refName] - champ.score) * (maximize() ? 1 : -1) : null;
    $("ref").textContent = fmt(refs[refName]) + (gap !== null ? "  · gap " + fmt(Number(gap.toPrecision(3))) : "");
  }
  var ps = programs(), att = ps.filter(function (p) { return p.mode !== "baseline"; });
  $("attempts").textContent = st ? att.length + " · " + att.filter(function (p) { return p.status === "ok"; }).length + " valid" : "—";
  $("spend").textContent = st ? money(st.costUsd) : "—";
  $("dirnote").textContent = S.task.direction === "maximize" ? "higher is better" : "lower is better";
}

/* ---------- ideas tree ---------- */
function renderIdeas() {
  var box = $("ideas"), keep = box.scrollTop;
  clear(box);
  var ps = programs();
  $("ideacount").textContent = ps.length ? ps.length - 1 + " attempts" : "";
  if (!ps.length) { box.appendChild(el("div", { cls: "note", text: "No programs yet." })); return; }
  var kids = {}, size = {};
  ps.forEach(function (p) { if (p.parent) (kids[p.parent] = kids[p.parent] || []).push(p); });
  function sz(p) { if (size[p.id]) return size[p.id]; var n = 1; (kids[p.id] || []).forEach(function (c) { n += sz(c); }); return (size[p.id] = n); }
  var rows = [];
  // Git-like layout: the largest subtree continues on the parent's level, side branches indent.
  function walk(p, depth) {
    rows.push([p, depth]);
    var cs = (kids[p.id] || []).slice().sort(function (a, b) { return a.iteration - b.iteration; });
    if (!cs.length) return;
    var main = cs.reduce(function (m, c) { return sz(c) > sz(m) ? c : m; }, cs[0]);
    cs.forEach(function (c) { if (c !== main) walk(c, depth + 1); });
    walk(main, depth);
  }
  ps.filter(function (p) { return !p.parent || !byId(p.parent); }).forEach(function (r) { walk(r, 0); });
  var activeId = activeProgramId();
  rows.forEach(function (r) {
    var p = r[0], depth = Math.min(r[1], 8), parent = byId(p.parent);
    var improved = p.status === "ok" && parent && parent.score !== undefined && p.score !== undefined && better(p.score, parent.score);
    var dotCls = p.mode === "baseline" ? "root" : p.champion ? "champ" : p.status !== "ok" ? p.status : improved ? "up" : "ok";
    var ind = el("span", { cls: "ind", style: "width:" + depth * 12 + "px" });
    for (var i = 0; i < depth; i++) ind.appendChild(el("b", { style: "left:" + (i * 12 + 3) + "px" }));
    var tip = p.id + " · " + p.mode + (p.model ? " · " + shortModel(p.model) : "") + " · " + p.family + "\n" + (p.idea || "") + "\n" + (p.score !== undefined ? "score " + fmt(p.score) + "\n" : "") + (p.verdict || "");
    box.appendChild(el("div", {
      cls: "row" + (p.id === S.data.championId ? " lead" : "") + (p.status === "duplicate" || p.status === "invalid" || p.status === "agent_error" ? " faded" : "") + (p.id === activeId ? " active" : ""),
      title: tip, onclick: function () { openProgram(p.id); }
    }, ind, el("span", { cls: "dot " + dotCls }), el("span", { cls: "id", text: "#" + (Number(p.id.replace(/\D/g, "")) || 0) }),
      p.fresh ? el("span", { cls: "chip", text: "fresh", title: "explore attempt started without carried state" }) : null,
      p.hypothesis ? el("span", { cls: "chip", text: p.hypothesis, title: "tested hypothesis " + p.hypothesis }) : null,
      el("span", { cls: "txt trunc", text: p.mode === "baseline" ? "baseline" : short(p.idea || p.family, 80) }),
      el("span", { cls: "sc", text: p.score !== undefined ? fmt(p.score) : p.status === "duplicate" ? "dup" : p.status === "ok" ? "—" : "✕" })));
  });
  box.scrollTop = keep;
}

/* ---------- files ---------- */
function renderFiles() {
  var box = clear($("files"));
  var editable = S.task.files, context = S.task.context;
  S.files.forEach(function (f) {
    var kind = editable.indexOf(f) >= 0 ? "editable" : context.indexOf(f) >= 0 ? "context" : "literature";
    var name = kind === "literature" ? f.replace(/^.*\/literature\//, "") : f;
    var owner = kind === "literature" ? f.split("/")[0] : "";
    var ext = (name.match(/\.([a-z0-9]+)$/i) || [, ""])[1].toLowerCase();
    var icon = ext === "md" ? "M↓" : ext === "py" ? "PY" : ext === "json" ? "{}" : ext.slice(0, 2).toUpperCase();
    box.appendChild(el("div", { cls: "frow", title: f, onclick: function () { openFile(f); } },
      el("span", { cls: "ficon", text: icon }), el("span", { cls: "trunc", text: name }),
      el("span", { cls: "tag", text: kind === "literature" ? (owner !== ".evidra" ? owner + " · lit" : "literature") : kind })));
  });
}

/* ---------- chart ---------- */
function renderChart() {
  var box = clear($("chart"));
  var all = programs(), pts = all.filter(function (p) { return p.status === "ok" && p.score !== undefined; });
  if (!pts.length) { box.appendChild(el("div", { cls: "note", text: "No valid programs yet." })); return; }
  var W = Math.max(300, box.clientWidth - 16), H = 136, L = 56, R = 12, T = 10, B = 22;
  var max = maximize(), refs = S.task.references || {};
  var maxX = Math.max(1, Math.max.apply(null, all.map(function (p) { return p.iteration; })));
  var attempts = pts.filter(function (p) { return p.mode !== "baseline"; }).map(function (p) { return p.score; });
  var champs = pts.filter(function (p) { return p.champion && p.mode !== "baseline"; }).map(function (p) { return p.score; });
  var sorted = attempts.slice().sort(function (a, b) { return max ? a - b : b - a; });
  var floor = sorted.length >= 5 ? sorted[Math.floor(sorted.length * 0.2)] : undefined;
  var focus = (floor !== undefined ? sorted.filter(function (s) { return !(max ? s < floor : s > floor); }) : attempts).concat(champs, Object.keys(refs).map(function (k) { return refs[k]; }));
  if (!focus.length) focus = pts.map(function (p) { return p.score; });
  var lo = Math.min.apply(null, focus), hi = Math.max.apply(null, focus);
  if (lo === hi) { lo -= Math.abs(lo) * 0.01 || 1; hi += Math.abs(hi) * 0.01 || 1; }
  var pad = (hi - lo) * 0.1; lo -= pad; hi += pad;
  var x = function (i) { return L + (i / maxX) * (W - L - R); };
  var y = function (v) { return T + (1 - (Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * (H - T - B); };
  var s = svg("svg", { width: W, height: H, viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": "Score per attempt with champion line" });
  for (var i = 0; i <= 3; i++) {
    var t = lo + ((hi - lo) * i) / 3, yy = y(t);
    s.appendChild(svg("line", { x1: L, x2: W - R, y1: yy, y2: yy, stroke: "var(--border)" }));
    var lab = svg("text", { x: L - 8, y: yy + 3, "text-anchor": "end" }); lab.textContent = fmt(Number(t.toPrecision(4))); s.appendChild(lab);
  }
  var step = Math.max(1, Math.ceil(maxX / Math.max(2, Math.floor((W - L - R) / 64))));
  for (var k = 0; k <= maxX; k += step) { var tx = svg("text", { x: x(k), y: H - 6, "text-anchor": "middle" }); tx.textContent = k; s.appendChild(tx); }
  var lastY = -1e9, side = 0;
  Object.keys(refs).sort(function (a, b) { return y(refs[a]) - y(refs[b]); }).forEach(function (name) {
    var yy = y(refs[name]); side = yy - lastY < 12 ? 1 - side : 0; lastY = yy;
    s.appendChild(svg("line", { x1: L, x2: W - R, y1: yy, y2: yy, stroke: "var(--ref)", "stroke-dasharray": "3 4" }));
    var rt = svg("text", { x: side ? L + 6 : W - R, y: yy - 4, "text-anchor": side ? "start" : "end" }); rt.textContent = name + " " + fmt(refs[name]); s.appendChild(rt);
  });
  var best, d = "";
  all.forEach(function (p) {
    if (p.champion && p.score !== undefined) {
      if (best !== undefined) d += "L" + x(p.iteration).toFixed(1) + "," + y(best).toFixed(1);
      best = p.score; d += (d ? "L" : "M") + x(p.iteration).toFixed(1) + "," + y(best).toFixed(1);
    }
  });
  if (best !== undefined) d += "L" + x(maxX).toFixed(1) + "," + y(best).toFixed(1);
  s.appendChild(svg("path", { d: d, fill: "none", stroke: "var(--series-2)", "stroke-width": 2, "stroke-linejoin": "round" }));
  pts.forEach(function (p) {
    var off = p.score < lo || p.score > hi, cx = x(p.iteration), cy = y(p.score);
    var g = svg("g", { style: "cursor:pointer" });
    var title = svg("title", {}); title.textContent = p.id + " · " + p.mode + " · " + p.family + "\nscore " + fmt(p.score) + (off ? " (off the focused range)" : "") + "\n" + (p.delta || p.idea || "") + "\n" + p.verdict;
    g.appendChild(title);
    if (off) g.appendChild(svg("path", { d: "M" + cx + "," + (cy > H / 2 ? cy - 1 : cy + 1) + " l-4," + (cy > H / 2 ? -7 : 7) + " h8 z", fill: "var(--text-3)" }));
    else g.appendChild(svg("circle", { cx: cx, cy: cy, r: p.champion ? 4.5 : 3.5, fill: p.champion ? "var(--series-2)" : "var(--series-1)", stroke: "var(--pane)", "stroke-width": 1.5 }));
    g.appendChild(svg("circle", { cx: cx, cy: cy, r: 9, fill: "transparent" }));
    g.addEventListener("click", function () { openProgram(p.id); });
    s.appendChild(g);
  });
  box.appendChild(s);
}

/* ---------- feed ---------- */
function feedItems() {
  var items = [];
  programs().forEach(function (p, i) { items.push({ key: "p:" + p.id, t: p.createdAt, o: i, p: p }); });
  (S.data.steer || []).forEach(function (n, i) { items.push({ key: "s:" + n.t + ":" + i, t: n.t, o: i, note: n }); });
  items.sort(function (a, b) { return a.t < b.t ? -1 : a.t > b.t ? 1 : a.o - b.o; });
  return items;
}

function renderFeed(first) {
  var feed = $("feed"), inner = $("feedin");
  var atBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 48;
  var items = S.data.state || (S.data.steer || []).length ? feedItems() : [];
  var keys = items.map(function (it) { return it.key; });
  var prefix = S.feedKeys.length <= keys.length && S.feedKeys.every(function (k, i) { return keys[i] === k; });
  if (!prefix) { clear(inner); S.feedKeys = []; }
  if (!items.length && !inner.firstChild) inner.appendChild(el("div", { cls: "empty", text: "No run in " + S.run + " yet. Set iterations and press Run." }));
  items.slice(S.feedKeys.length).forEach(function (it) {
    if (inner.firstChild && inner.firstChild.className === "empty") clear(inner);
    inner.appendChild(it.note ? noteView(it.note) : programCard(it.p));
  });
  S.feedKeys = keys;
  var w = clear($("working"));
  if (S.data.running) w.appendChild(el("div", { cls: "working" }, el("span", { cls: "spin" }),
    S.data.inFlight ? "Working on " + S.data.inFlight + " attempt" + (S.data.inFlight > 1 ? "s" : "") + "…" : "Run active…"));
  if (first || atBottom) feed.scrollTop = feed.scrollHeight;
}

function noteView(n) {
  return el("div", { cls: "user" }, n.text, el("small", { text: "steering · " + clock(n.t) }));
}

function programCard(p) {
  if (p.mode === "baseline") {
    return el("div", { cls: "basecard" }, el("span", { cls: "dot root" }), el("span", null, "Baseline ", el("b", { text: p.id })),
      el("span", null, "score ", el("b", { text: fmt(p.score) })),
      p.holdout !== undefined ? el("span", null, "holdout ", el("b", { text: fmt(p.holdout) })) : null,
      el("span", { cls: "spacer" }), el("span", { cls: "dim", text: clock(p.createdAt) }),
      el("button", { cls: "link", text: "code", onclick: function () { openProgram(p.id); } }));
  }
  var parent = byId(p.parent), change = null;
  if (p.score !== undefined && parent && parent.score !== undefined) {
    var dlt = p.score - parent.score;
    change = el("span", { cls: "chg " + (dlt === 0 ? "dim" : better(p.score, parent.score) ? "good" : "bad"), title: "vs parent " + parent.id + " (" + fmt(parent.score) + ")", text: signed(dlt) });
  } else change = el("span", { cls: "chg dim", text: "" });
  var faded = p.status !== "ok";
  var prompt = el("details", { cls: "prompt" }, el("summary", { text: "prompt" }));
  prompt.addEventListener("toggle", function () {
    if (!prompt.open || prompt.dataset.loaded) return;
    prompt.dataset.loaded = "1";
    var pre = el("pre", { text: "Loading…" }); prompt.appendChild(pre);
    getProgram(p.id).then(function (r) { pre.textContent = r.prompt || "(no prompt recorded)"; }).catch(function (e) { pre.textContent = e.message; });
  });
  return el("div", { cls: "card" + (p.champion ? " champ" : "") + (faded ? " faded" : "") },
    el("div", { cls: "c1" },
      el("span", { cls: "dot " + (p.champion ? "champ" : p.status !== "ok" ? p.status : "ok") }),
      el("span", { cls: "pid", text: p.id, title: "Open " + p.id, onclick: function () { openProgram(p.id); } }),
      el("span", { cls: "chip mode mode-" + p.mode, text: p.mode }),
      p.model ? el("span", { cls: "chip trunc", text: shortModel(p.model), title: p.routed || p.model }) : null,
      el("span", { cls: "chip trunc", text: p.family, title: "family: " + p.family }),
      p.status !== "ok" ? el("span", { cls: "chip st st-" + p.status, text: p.status.replace("_", " ") }) : null,
      p.champion ? el("span", { cls: "chip win", text: "★ champion" }) : null,
      p.repaired ? el("span", { cls: "chip", text: "repaired" }) : null,
      p.fresh ? el("span", { cls: "chip", text: "fresh", title: "explore attempt started without carried state" }) : null,
      p.hypothesis ? el("span", { cls: "chip", text: "tests " + p.hypothesis, title: "hypothesis " + p.hypothesis }) : null,
      el("span", { cls: "right" },
        el("span", { cls: "score", text: p.score !== undefined ? fmt(p.score) : "" }), change,
        el("span", { cls: "cost", text: p.costUsd !== undefined ? money(p.costUsd) : "", title: "agent cost" }))),
    p.idea ? el("div", { cls: "idea", title: p.idea, text: p.idea }) : null,
    p.delta && p.delta !== p.idea ? el("div", { cls: "delta", title: p.delta, text: p.delta }) : null,
    p.error ? el("div", { cls: "err", title: p.error, text: p.error.slice(0, 400) }) : null,
    el("div", { cls: "verdict" }, p.verdict || "", el("span", { cls: "dim", text: "  ·  " + clock(p.createdAt) + (parent ? "  ·  from " + parent.id : "") })),
    p.lesson ? el("div", { cls: "lesson" }, el("b", { text: "lesson" }), p.lesson) : null,
    el("div", null, prompt));
}

/* ---------- composer ---------- */
function renderControls() {
  var running = S.data && S.data.running;
  $("runbtn").disabled = false; $("stopbtn").disabled = false;
  $("runbtn").style.display = running ? "none" : ""; $("stopbtn").style.display = running ? "" : "none";
  if (S.data && S.data.state && !$("strategy").dataset.touched) $("strategy").value = S.data.state.strategy;
}
function autosize() { var t = $("steer"); t.style.height = "auto"; t.style.height = Math.min(160, t.scrollHeight) + "px"; }
$("steer").addEventListener("input", autosize);
$("steer").addEventListener("keydown", function (e) {
  if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
  e.preventDefault();
  var text = $("steer").value.trim(); if (!text) return;
  api("/api/steer", { run: S.run, text: text }).then(function (r) {
    $("steer").value = ""; autosize(); S.data.steer = r.steer; renderFeed(false); $("feed").scrollTop = $("feed").scrollHeight;
    toast("Steering note saved: the next prompts will include it.");
  }).catch(function (err) { toast(err.message, true); });
});
$("strategy").addEventListener("change", function () { $("strategy").dataset.touched = "1"; });
$("runbtn").addEventListener("click", function () {
  var body = { run: S.run, iterations: Number($("iters").value), strategy: $("strategy").value, concurrency: Number($("conc").value) };
  $("runbtn").disabled = true;
  api("/api/run", body).then(function (r) { toast("Started run (pid " + r.pid + ")."); setTimeout(function () { loadState(false); refreshRuns(); }, 600); })
    .catch(function (err) { toast(err.message, true); renderControls(); });
});
$("stopbtn").addEventListener("click", function () {
  api("/api/stop", { run: S.run }).then(function (r) { toast(r.ok ? "Stopping after the attempts in flight finish." : "No active run."); })
    .catch(function (err) { toast(err.message, true); });
});
$("logbtn").addEventListener("click", function () {
  S.logOpen = !S.logOpen;
  $("logbtn").classList.toggle("on", S.logOpen); $("logbox").classList.toggle("open", S.logOpen);
  if (S.logOpen) loadLog();
});
function loadLog() {
  api("/api/log?" + q({ run: S.run })).then(function (r) {
    var box = $("logbox"), atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 24;
    box.textContent = r.log || "(run.log is empty: runs started from the GUI write here)";
    if (atBottom || !box.dataset.seen) box.scrollTop = box.scrollHeight;
    box.dataset.seen = "1";
  });
}
$("runsel").addEventListener("change", function () { selectRun($("runsel").value); });

/* ---------- right pane ---------- */
function getProgram(id) {
  if (!S.programCache[id]) S.programCache[id] = api("/api/program?" + q({ run: S.run, id: id })).catch(function (e) { delete S.programCache[id]; throw e; });
  return S.programCache[id];
}
function activeProgramId() { var t = S.tabs.filter(function (t) { return t.key === S.active; })[0]; return t && t.kind === "program" ? t.id : null; }
function openTab(tab) {
  if (!S.tabs.some(function (t) { return t.key === tab.key; })) S.tabs.push(tab);
  S.active = tab.key; renderTabs(); renderView(true); if (S.data) renderIdeas();
}
function openProgram(id) { openTab({ key: "program:" + id, kind: "program", id: id, title: id, view: "code" }); }
function openFile(path) { openTab({ key: "file:" + path, kind: "file", path: path, title: path.split("/").pop() }); }

function renderTabs() {
  var bar = clear($("tabs"));
  var fixed = [{ key: "routing", title: "Routing" }, { key: "families", title: "Families" }, { key: "hypotheses", title: "Hypotheses" }];
  fixed.forEach(function (t) { bar.appendChild(el("div", { cls: "tab fixed" + (S.active === t.key ? " active" : ""), text: t.title, onclick: function () { S.active = t.key; renderTabs(); renderView(true); renderIdeas(); } })); });
  S.tabs.forEach(function (t) {
    var p = t.kind === "program" ? byId(t.id) : null;
    bar.appendChild(el("div", { cls: "tab" + (S.active === t.key ? " active" : ""), title: t.kind === "file" ? t.path : (p ? p.idea : t.id), onclick: function () { S.active = t.key; renderTabs(); renderView(true); renderIdeas(); } },
      el("span", { cls: "trunc num", text: t.title + (p && p.champion ? " ★" : "") }),
      el("span", { cls: "x", text: "×", title: "Close", onclick: function (e) { e.stopPropagation(); closeTab(t.key); } })));
  });
  var act = bar.querySelector(".tab.active"); if (act) act.scrollIntoView({ block: "nearest", inline: "nearest" });
}
function closeTab(key) {
  var i = S.tabs.findIndex(function (t) { return t.key === key; });
  S.tabs.splice(i, 1);
  if (S.active === key) S.active = S.tabs.length ? S.tabs[Math.max(0, i - 1)].key : "routing";
  renderTabs(); renderView(true); renderIdeas();
}

var viewToken = 0;
function renderView(force) {
  var view = $("view");
  var tab = S.tabs.filter(function (t) { return t.key === S.active; })[0];
  if (!force && tab) return; // program and file tabs do not change with state
  var token = ++viewToken, keep = force ? 0 : view.scrollTop;
  var done = function (node) { if (token !== viewToken) return; clear(view); view.appendChild(node); view.scrollTop = keep; };
  if (!S.data && S.active === "routing") return;
  if (S.active === "routing") return done(routingView());
  if (S.active === "families") return done(familiesView());
  if (S.active === "hypotheses") return done(hypothesesView());
  if (!tab) return;
  if (tab.kind === "program") getProgram(tab.id).then(function (r) { done(programView(tab, r)); }).catch(function (e) { done(el("div", { cls: "note", text: e.message })); });
  else api("/api/file?" + q({ path: tab.path })).then(function (r) { done(fileView(r)); }).catch(function (e) { done(el("div", { cls: "note", text: e.message })); });
}

function routingView() {
  var rows = (S.data && S.data.routes) || [];
  var wrap = el("div", null, el("div", { cls: "vh" }, el("span", { cls: "title", text: "Model routing" }), el("span", { cls: "dim", text: "learned per role · success / pulls" })));
  if (!rows.length) { wrap.appendChild(el("div", { cls: "note", text: "No routing data yet." })); return wrap; }
  var maxPulls = Math.max.apply(null, rows.map(function (r) { return r.pulls; }).concat([1]));
  wrap.appendChild(el("table", { cls: "t" },
    el("tr", null, el("th", { text: "role" }), el("th", { text: "model" }), el("th", { cls: "n", text: "pulls" }), el("th", { cls: "n", text: "successes" }), el("th", { cls: "n", text: "rate" }), el("th", { cls: "n", text: "avg cost" })),
    rows.slice().sort(function (a, b) { return a.role < b.role ? -1 : a.role > b.role ? 1 : b.pulls - a.pulls; }).map(function (r) {
      return el("tr", null, el("td", { text: r.role }), el("td", { text: shortModel(r.model) }),
        el("td", { cls: "n" }, el("span", { cls: "bar", style: "width:" + Math.round(48 * r.pulls / maxPulls) + "px" }), String(r.pulls)),
        el("td", { cls: "n", text: r.wins }), el("td", { cls: "n", text: Math.round(100 * r.wins / Math.max(1, r.pulls)) + "%" }),
        el("td", { cls: "n", text: money(r.costUsd / Math.max(1, r.pulls)) }));
    })));
  return wrap;
}

function hypothesesView() {
  var hyps = (S.data && S.data.state && S.data.state.hypotheses) || [];
  var wrap = el("div", null, el("div", { cls: "vh" }, el("span", { cls: "title", text: "Research hypotheses" }), el("span", { cls: "dim", text: hyps.length + " from the director" })));
  if (!hyps.length) { wrap.appendChild(el("div", { cls: "note", text: "No hypotheses yet." })); return wrap; }
  var cls = { supported: "good", refuted: "bad", promising: "warn", open: "dim" };
  wrap.appendChild(el("table", { cls: "t" },
    el("tr", null, el("th", { text: "id" }), el("th", { text: "status" }), el("th", { cls: "n", text: "tests" }), el("th", { text: "hypothesis" }), el("th", { text: "family" }), el("th", { text: "attempts" })),
    hyps.map(function (h) {
      return el("tr", { title: (h.rationale || "") + "\n" + (h.prediction ? "prediction: " + h.prediction : "") },
        el("td", { text: h.id }), el("td", { cls: cls[h.status] || "dim", text: h.status }), el("td", { cls: "n", text: (h.tests || []).length }),
        el("td", { cls: "w", style: "min-width:240px;white-space:normal", text: h.text }), el("td", { cls: "dim", text: h.family || "" }),
        el("td", { cls: "dim", text: (h.tests || []).join(", ") }));
    })));
  return wrap;
}

function familiesView() {
  var fams = (S.data && S.data.families) || [], st = S.data && S.data.state;
  var wrap = el("div", null, el("div", { cls: "vh" }, el("span", { cls: "title", text: "Technique families" }), el("span", { cls: "dim", text: fams.length + " families" })));
  if (!fams.length) wrap.appendChild(el("div", { cls: "note", text: "No attempts yet." }));
  else wrap.appendChild(el("table", { cls: "t" },
    el("tr", null, el("th", { text: "family" }), el("th", { cls: "n", text: "attempts" }), el("th", { cls: "n", text: "valid" }), el("th", { cls: "n", text: "beat parent" }), el("th", { cls: "n", text: "best" })),
    fams.map(function (f) {
      return el("tr", null, el("td", { cls: "trunc", style: "max-width:260px", title: f.family, text: f.family }), el("td", { cls: "n", text: f.attempts }), el("td", { cls: "n", text: f.valid }),
        el("td", { cls: "n" + (f.improvements ? " good" : ""), text: f.improvements }), el("td", { cls: "n", text: fmt(f.best) }));
    })));
  var cards = (S.data && S.data.cards) || [];
  if (cards.length) {
    wrap.appendChild(el("div", { cls: "sh", style: "margin-top:16px", text: "Literature cards" }));
    wrap.appendChild(el("table", { cls: "t" }, el("tr", null, el("th", { text: "technique" }), el("th", { text: "family" }), el("th", { cls: "n", text: "tried" })),
      cards.map(function (c) { return el("tr", { title: c.mechanism }, el("td", { cls: "trunc", style: "max-width:280px", text: c.name }), el("td", { cls: "trunc dim", style: "max-width:160px", text: c.family }), el("td", { cls: "n", text: c.used })); })));
  }
  if (st && st.lessons && st.lessons.length) {
    wrap.appendChild(el("div", { cls: "sh", style: "margin-top:16px", text: "Lessons" }));
    wrap.appendChild(el("ol", { cls: "lessons" }, st.lessons.map(function (l) { return el("li", { text: l }); })));
  }
  return wrap;
}

function programView(tab, r) {
  var p = r.program, parent = byId(p.parent);
  var seg = el("div", { cls: "seg" });
  [["code", "Code"], ["diff", "Diff vs parent"], ["prompt", "Prompt"]].forEach(function (o) {
    seg.appendChild(el("button", { cls: tab.view === o[0] ? "on" : "", text: o[1], disabled: o[0] === "diff" && !r.parentFiles, onclick: function () { tab.view = o[0]; renderView(true); } }));
  });
  var head = el("div", { cls: "vh" }, el("span", { cls: "dot " + (p.mode === "baseline" ? "root" : p.champion ? "champ" : p.status !== "ok" ? p.status : "ok") }),
    el("span", { cls: "title", text: p.id }), el("span", { cls: "score", text: p.score !== undefined ? fmt(p.score) : p.status }), seg);
  var meta = el("dl", { cls: "meta" });
  var addMeta = function (k, v) { if (v !== undefined && v !== null && v !== "") meta.appendChild(el("dt", { text: k })), meta.appendChild(el("dd", null, v)); };
  addMeta("mode", p.mode + (p.model ? " · " + p.model : "") + (p.routed ? " (" + p.routed + ")" : ""));
  addMeta("family", p.family);
  addMeta("parent", parent ? el("a", { href: "#", text: parent.id + " · " + fmt(parent.score), onclick: function (e) { e.preventDefault(); openProgram(parent.id); } }) : null);
  addMeta("idea", p.idea); addMeta("change", p.delta !== p.idea ? p.delta : "");
  addMeta("verdict", p.verdict);
  addMeta("holdout", p.holdout !== undefined ? fmt(p.holdout) : "");
  addMeta("cost", p.costUsd !== undefined ? money(p.costUsd) + (p.agentMs ? " · agent " + Math.round(p.agentMs / 1000) + " s" : "") + (p.evalMs ? " · eval " + Math.round(p.evalMs / 1000) + " s" : "") : "");
  var body = el("div");
  if (tab.view === "prompt") body.appendChild(el("pre", { cls: "code", style: "white-space:pre-wrap;padding:16px;margin:0;min-width:0", text: r.prompt || "(no prompt recorded)" }));
  else Object.keys(r.files).forEach(function (f) {
    var now = r.files[f].split("\n"), before = r.parentFiles && r.parentFiles[f] !== undefined ? r.parentFiles[f].split("\n") : null;
    if (tab.view === "diff" && before) {
      var ops = diffLines(before, now), adds = 0, dels = 0;
      ops.forEach(function (o) { if (o[0] === "+") adds++; else if (o[0] === "-") dels++; });
      body.appendChild(el("div", { cls: "fname" }, el("span", { text: f }), el("span", { cls: "good", text: "+" + adds }), el("span", { cls: "bad", text: "−" + dels })));
      body.appendChild(codeLines(ops, true));
    } else {
      body.appendChild(el("div", { cls: "fname" }, el("span", { text: f }), el("span", { cls: "dim", text: now.length + " lines" })));
      body.appendChild(codeLines(now.map(function (l, i) { return [" ", l, i + 1]; }), false));
    }
  });
  return el("div", null, head, meta, body);
}

/* Line diff: LCS over the lines between a common prefix and suffix; long unchanged runs fold. */
function diffLines(a, b) {
  var pre = 0, n = a.length, m = b.length;
  while (pre < n && pre < m && a[pre] === b[pre]) pre++;
  var suf = 0;
  while (suf < n - pre && suf < m - pre && a[n - 1 - suf] === b[m - 1 - suf]) suf++;
  var A = a.slice(pre, n - suf), B = b.slice(pre, m - suf), N = A.length, M = B.length, ops = [], i, j;
  for (i = 0; i < pre; i++) ops.push([" ", a[i], i + 1]);
  if (N * M > 4e6) { A.forEach(function (l) { ops.push(["-", l, 0]); }); B.forEach(function (l, k) { ops.push(["+", l, pre + k + 1]); }); }
  else {
    var W = M + 1, dp = new Uint32Array((N + 1) * W);
    for (i = N - 1; i >= 0; i--) for (j = M - 1; j >= 0; j--)
      dp[i * W + j] = A[i] === B[j] ? dp[(i + 1) * W + j + 1] + 1 : Math.max(dp[(i + 1) * W + j], dp[i * W + j + 1]);
    i = 0; j = 0;
    while (i < N || j < M) {
      if (i < N && j < M && A[i] === B[j]) { ops.push([" ", B[j], pre + j + 1]); i++; j++; }
      else if (i < N && (j >= M || dp[(i + 1) * W + j] >= dp[i * W + j + 1])) { ops.push(["-", A[i], 0]); i++; }
      else { ops.push(["+", B[j], pre + j + 1]); j++; }
    }
  }
  for (i = 0; i < suf; i++) ops.push([" ", b[m - suf + i], m - suf + i + 1]);
  return ops;
}

function codeLines(ops, fold) {
  var box = el("div", { cls: "code" }), CTX = 3;
  var near = ops.map(function () { return !fold; });
  if (fold) ops.forEach(function (o, i) { if (o[0] !== " ") for (var k = Math.max(0, i - CTX); k <= Math.min(ops.length - 1, i + CTX); k++) near[k] = true; });
  var skipped = 0;
  var flush = function () { if (skipped) box.appendChild(el("div", { cls: "ln gap" }, el("span", { cls: "n" }), el("span", { cls: "s" }), el("span", { cls: "t", text: "⋯ " + skipped + " unchanged line" + (skipped > 1 ? "s" : "") }))); skipped = 0; };
  ops.forEach(function (o, i) {
    if (!near[i]) { skipped++; return; }
    flush();
    box.appendChild(el("div", { cls: "ln" + (o[0] === "+" ? " add" : o[0] === "-" ? " del" : "") },
      el("span", { cls: "n", text: o[2] || "" }), el("span", { cls: "s", text: o[0] === " " ? "" : o[0] === "-" ? "−" : "+" }), el("span", { cls: "t", text: o[1] })));
  });
  flush();
  if (fold && !ops.some(function (o) { return o[0] !== " "; })) box.appendChild(el("div", { cls: "note", text: "No changes in this file." }));
  return box;
}

function fileView(r) {
  var head = el("div", { cls: "vh" }, el("span", { cls: "title mono", text: r.path }), el("span", { cls: "dim", text: (r.size / 1024).toFixed(1) + " KB" }));
  if (/\.md$/i.test(r.path)) { var md = el("div", { cls: "md" }); md.innerHTML = markdown(r.text); return el("div", null, head, md); }
  if (/cards\.json$/.test(r.path)) {
    try {
      var cards = JSON.parse(r.text);
      return el("div", null, head, el("div", { cls: "cards" }, cards.map(function (c) {
        var safe = /^https?:\/\//.test(c.source || "") ? c.source : null;
        return el("div", { cls: "cardlit" }, el("h4", { text: c.name }), el("div", { cls: "dim", style: "font-size:12px" }, c.family + (safe ? " · " : ""), safe ? el("a", { href: safe, target: "_blank", rel: "noopener", text: short(safe, 60), style: "color:var(--series-1)" }) : null),
          el("p", { text: c.mechanism }), c.application ? el("p", { text: c.application }) : null);
      })));
    } catch (e) { /* fall through to raw */ }
  }
  var text = /\.json$/.test(r.path) ? (function () { try { return JSON.stringify(JSON.parse(r.text), null, 2); } catch (e) { return r.text; } })() : r.text;
  return el("div", null, head, codeLines(text.split("\n").map(function (l, i) { return [" ", l, i + 1]; }), false));
}

/* Small markdown: headings, fences, lists, quotes, paragraphs, inline code, bold, italics, links. Input is escaped first. */
function markdown(src) {
  var esc = function (s) { return s.replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); };
  var inline = function (s) {
    var codes = [];
    s = esc(s).replace(/\x60([^\x60]+)\x60/g, function (_, c) { codes.push(c); return "\u0000" + (codes.length - 1) + "\u0000"; });
    s = s.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
      .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, "$1<i>$2</i>")
      .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>');
    return s.replace(/\u0000(\d+)\u0000/g, function (_, i) { return "<code>" + codes[+i] + "</code>"; });
  };
  var lines = src.replace(/\r/g, "").split("\n"), out = [], para = [], list = null, i = 0;
  var flushPara = function () { if (para.length) out.push("<p>" + inline(para.join(" ")) + "</p>"); para = []; };
  var flushList = function () { if (list) out.push("</" + list + ">"); list = null; };
  while (i < lines.length) {
    var line = lines[i], m;
    if (/^\s*(\x60\x60\x60|~~~)/.test(line)) {
      flushPara(); flushList();
      var code = []; i++;
      while (i < lines.length && !/^\s*(\x60\x60\x60|~~~)/.test(lines[i])) code.push(lines[i++]);
      out.push("<pre><code>" + esc(code.join("\n")) + "</code></pre>"); i++; continue;
    }
    if ((m = line.match(/^(#{1,6})\s+(.*)$/))) { flushPara(); flushList(); var lv = Math.min(3, m[1].length); out.push("<h" + lv + ">" + inline(m[2]) + "</h" + lv + ">"); }
    else if ((m = line.match(/^\s*([-*+]|\d+[.)])\s+(.*)$/))) {
      flushPara(); var kind = /\d/.test(m[1]) ? "ol" : "ul";
      if (list !== kind) { flushList(); out.push("<" + kind + (kind === "ol" && parseInt(m[1], 10) > 1 ? ' start="' + parseInt(m[1], 10) + '"' : "") + ">"); list = kind; }
      out.push("<li>" + inline(m[2]) + "</li>");
    }
    else if ((m = line.match(/^>\s?(.*)$/))) { flushPara(); flushList(); out.push("<blockquote>" + inline(m[1]) + "</blockquote>"); }
    else if (/^\s*$/.test(line)) { flushPara(); flushList(); }
    else if (/^\s*(---|\*\*\*)\s*$/.test(line)) { flushPara(); flushList(); out.push("<hr>"); }
    else { if (list && /^\s{2,}/.test(line)) { out[out.length - 1] = out[out.length - 1].replace(/<\/li>$/, " " + inline(line.trim()) + "</li>"); } else { flushList(); para.push(line.trim()); } }
    i++;
  }
  flushPara(); flushList();
  return out.join("\n");
}

var resizeTimer;
window.addEventListener("resize", function () { clearTimeout(resizeTimer); resizeTimer = setTimeout(function () { if (S.data) renderChart(); }, 120); });
renderTabs();
boot();
</script>
</body></html>`;
