/** Pure helpers for the terminal UI: ANSI-aware width and truncation, a line diff, list
 *  windowing, key parsing and pane layout. No I/O, so everything here is unit-tested. */

const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/y;
const ANSI_GLOBAL = /\x1b\[[0-9;?]*[A-Za-z]/g;

export const style = {
  dim: (s: string) => `\x1b[2m${s}\x1b[22m`,
  bold: (s: string) => `\x1b[1m${s}\x1b[22m`,
  inverse: (s: string) => `\x1b[7m${s}\x1b[27m`,
  green: (s: string) => `\x1b[32m${s}\x1b[39m`,
  red: (s: string) => `\x1b[31m${s}\x1b[39m`,
  yellow: (s: string) => `\x1b[33m${s}\x1b[39m`,
  cyan: (s: string) => `\x1b[36m${s}\x1b[39m`,
  magenta: (s: string) => `\x1b[35m${s}\x1b[39m`,
};

export function stripAnsi(s: string): string {
  return s.replace(ANSI_GLOBAL, "");
}

/** Make untrusted text (program code, LLM output, logs) safe to draw: expand tabs, drop control
 *  characters and escape sequences that would move the cursor or change colours. */
export function clean(s: string, tab = 4): string {
  return s
    .replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, "")
    .replace(/\t/g, " ".repeat(tab))
    .replace(/[\x00-\x08\x0a-\x1f\x7f\u0085\u2028\u2029]/g, (ch) => (ch === "\n" ? " " : ""));
}

/** Terminal column width of one code point: 0 for combining marks, 2 for wide CJK and emoji. */
export function charWidth(cp: number): number {
  if (cp < 0x20 || (cp >= 0x7f && cp < 0xa0)) return 0;
  if ((cp >= 0x300 && cp <= 0x36f) || (cp >= 0x200b && cp <= 0x200f) || (cp >= 0xfe00 && cp <= 0xfe0f)) return 0;
  if (
    (cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf && cp !== 0x303f) ||
    (cp >= 0xac00 && cp <= 0xd7a3) || (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xfe30 && cp <= 0xfe4f) ||
    (cp >= 0xff00 && cp <= 0xff60) || (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1f64f) || (cp >= 0x1f900 && cp <= 0x1f9ff) || (cp >= 0x20000 && cp <= 0x3fffd)
  ) return 2;
  return 1;
}

/** Visible width in columns, ignoring ANSI escapes. */
export function visibleWidth(s: string): number {
  let w = 0;
  for (const ch of stripAnsi(s)) w += charWidth(ch.codePointAt(0)!);
  return w;
}

/** Cut `s` to at most `width` visible columns, keeping escapes intact. Adds `…` when cut and a
 *  reset when styling was open, so a truncated coloured string never bleeds into the next cell. */
export function truncate(s: string, width: number, ellipsis = "…"): string {
  if (width <= 0) return "";
  if (visibleWidth(s) <= width) return s;
  const budget = width - visibleWidth(ellipsis);
  let out = "";
  let w = 0;
  let styled = false;
  let i = 0;
  while (i < s.length) {
    ANSI.lastIndex = i;
    const m = ANSI.exec(s);
    if (m) { out += m[0]; styled = true; i += m[0].length; continue; }
    const cp = s.codePointAt(i)!;
    const ch = String.fromCodePoint(cp);
    const cw = charWidth(cp);
    if (w + cw > budget) break;
    out += ch;
    w += cw;
    i += ch.length;
  }
  return out + (styled ? "\x1b[0m" : "") + (budget >= 0 ? ellipsis : "");
}

/** Exactly `width` columns: truncated or padded with spaces. */
export function fit(s: string, width: number): string {
  const t = truncate(s, width);
  return t + " ".repeat(Math.max(0, width - visibleWidth(t)));
}

/** A dim horizontal rule with a label, exactly `width` columns. */
export function rule(label: string, width: number): string {
  const head = label ? `── ${label} ` : "";
  return truncate(head, width) + "─".repeat(Math.max(0, width - visibleWidth(head)));
}

export function padStart(s: string, width: number): string {
  return " ".repeat(Math.max(0, width - visibleWidth(s))) + s;
}

/** Word-wrap plain text to `width` columns; very long words are hard-split. */
export function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (let word of clean(para).split(/ +/)) {
      while (visibleWidth(word) > width) {
        if (line) { out.push(line); line = ""; }
        let cut = "";
        for (const ch of word) { if (visibleWidth(cut + ch) > width) break; cut += ch; }
        out.push(cut);
        word = word.slice(cut.length);
      }
      if (!word) continue;
      if (!line) line = word;
      else if (visibleWidth(line) + 1 + visibleWidth(word) <= width) line += ` ${word}`;
      else { out.push(line); line = word; }
    }
    out.push(line);
  }
  return out;
}

export interface DiffLine { op: " " | "+" | "-"; text: string; a?: number; b?: number }

/** Line diff via LCS after trimming the common prefix and suffix. Line numbers are 1-based:
 *  `a` in the old text, `b` in the new. Very large changed regions fall back to replace-all. */
export function lineDiff(oldText: string, newText: string): DiffLine[] {
  const a = oldText.split("\n");
  const b = newText.split("\n");
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  const out: DiffLine[] = [];
  for (let i = 0; i < pre; i++) out.push({ op: " ", text: a[i], a: i + 1, b: i + 1 });
  const am = a.slice(pre, a.length - suf);
  const bm = b.slice(pre, b.length - suf);
  const n = am.length, m = bm.length;
  if (n * m > 4_000_000) {
    am.forEach((text, i) => out.push({ op: "-", text, a: pre + i + 1 }));
    bm.forEach((text, j) => out.push({ op: "+", text, b: pre + j + 1 }));
  } else {
    // lcs[i][j] = LCS length of am[i..] and bm[j..]
    const lcs = new Uint32Array((n + 1) * (m + 1));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        lcs[i * (m + 1) + j] = am[i] === bm[j] ? lcs[(i + 1) * (m + 1) + j + 1] + 1 : Math.max(lcs[(i + 1) * (m + 1) + j], lcs[i * (m + 1) + j + 1]);
      }
    }
    let i = 0, j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && am[i] === bm[j]) { out.push({ op: " ", text: am[i], a: pre + i + 1, b: pre + j + 1 }); i++; j++; }
      else if (i < n && (j >= m || lcs[(i + 1) * (m + 1) + j] >= lcs[i * (m + 1) + j + 1])) { out.push({ op: "-", text: am[i], a: pre + i + 1 }); i++; }
      else { out.push({ op: "+", text: bm[j], b: pre + j + 1 }); j++; }
    }
  }
  for (let k = 0; k < suf; k++) {
    const ai = a.length - suf + k, bi = b.length - suf + k;
    out.push({ op: " ", text: a[ai], a: ai + 1, b: bi + 1 });
  }
  return out;
}

/** Keep changed lines plus `context` unchanged lines around them; gaps become `null`. */
export function diffHunks(diff: DiffLine[], context = 3): Array<DiffLine | null> {
  const keep = diff.map(() => false);
  diff.forEach((line, i) => {
    if (line.op === " ") return;
    for (let k = Math.max(0, i - context); k <= Math.min(diff.length - 1, i + context); k++) keep[k] = true;
  });
  const out: Array<DiffLine | null> = [];
  diff.forEach((line, i) => {
    if (keep[i]) out.push(line);
    else if (out.length && out[out.length - 1] !== null) out.push(null);
  });
  if (out[out.length - 1] === null) out.pop();
  return out;
}

/** The slice of a list to show so the selection stays visible, scrolling as little as possible
 *  from the previous offset. */
export function windowList(total: number, selected: number, height: number, offset = 0): { start: number; end: number } {
  if (height <= 0 || total <= 0) return { start: 0, end: 0 };
  let start = Math.max(0, Math.min(offset, total - height));
  if (selected < start) start = selected;
  if (selected >= start + height) start = selected - height + 1;
  start = Math.max(0, Math.min(start, Math.max(0, total - height)));
  return { start, end: Math.min(total, start + height) };
}

export interface Layout {
  cols: number;
  rows: number;
  header: number;
  body: number;
  listWidth: number;
  detailWidth: number;
}

/** Header (3 lines) + tab bar + body + footer; the attempts view splits the body into a list
 *  and a detail pane separated by one column. */
export function layout(cols: number, rows: number): Layout {
  const header = 4;
  const body = Math.max(1, rows - header - 1);
  const listWidth = Math.max(40, Math.min(64, Math.floor(cols * 0.42)));
  const detailWidth = Math.max(1, cols - listWidth - 1);
  return { cols, rows, header, body, listWidth, detailWidth };
}

/** Split raw stdin data into key names: printable characters stay as they are, and escape
 *  sequences become up, down, pgup, pgdn, home, end, left, right, enter, tab, backspace,
 *  esc, ctrl-c, ctrl-u, shift-tab. */
export function parseKeys(data: string): string[] {
  const seqs: Record<string, string> = {
    "\x1b[A": "up", "\x1b[B": "down", "\x1b[C": "right", "\x1b[D": "left",
    "\x1bOA": "up", "\x1bOB": "down", "\x1bOC": "right", "\x1bOD": "left",
    "\x1b[5~": "pgup", "\x1b[6~": "pgdn", "\x1b[H": "home", "\x1b[F": "end", "\x1bOH": "home", "\x1bOF": "end",
    "\x1b[1~": "home", "\x1b[4~": "end", "\x1b[Z": "shift-tab",
  };
  const out: string[] = [];
  let i = 0;
  while (i < data.length) {
    const ch = data[i];
    if (ch === "\x1b") {
      const seq = Object.keys(seqs).find((s) => data.startsWith(s, i));
      if (seq) { out.push(seqs[seq]); i += seq.length; continue; }
      const m = /^\x1b(\[[0-9;]*[ -\/]*[@-~]|O.)/.exec(data.slice(i));
      if (m) { i += m[0].length; continue; } // unknown sequence: ignore
      out.push("esc"); i++; continue;
    }
    if (ch === "\r" || ch === "\n") out.push("enter");
    else if (ch === "\t") out.push("tab");
    else if (ch === "\x7f" || ch === "\b") out.push("backspace");
    else if (ch === "\x03") out.push("ctrl-c");
    else if (ch === "\x15") out.push("ctrl-u");
    else if (ch >= " ") { const cp = data.codePointAt(i)!; const s = String.fromCodePoint(cp); out.push(s); i += s.length; continue; }
    i++;
  }
  return out;
}

export function shortModel(model: string | undefined): string {
  if (!model) return "—";
  return model.replace(/^claude-/, "").replace(/^(haiku|sonnet|opus)-.*$/, "$1");
}

export function duration(ms: number | undefined): string {
  if (ms === undefined) return "—";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)}s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m}m${String(Math.round(s % 60)).padStart(2, "0")}s` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}m`;
}
