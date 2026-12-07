// Deterministic stand-in for an LLM agent: rewrites heuristic.py according to EVIDRA_PROMPT_FILE's
// mode, cycling through a fixed set of known heuristics. Lets the loop be tested without any API.
import { readFileSync, writeFileSync } from "node:fs";
const prompt = readFileSync(process.env.EVIDRA_PROMPT_FILE, "utf8");
if (prompt.startsWith("# Fix a bug")) process.exit(0); // decline repairs: leaves the program unchanged
const variants = [
  ["first-fit", "return -np.arange(len(bins), dtype=float)", "first fit"],
  ["worst-fit", "return bins - item", "worst fit"],
  ["best-fit-tiebreak", "return -(bins - item) - 1e-6 * np.arange(len(bins))", "best fit with index tiebreak"],
  ["exact-fit-bonus", "r = bins - item\n    return -r + 1000.0 * (r == 0)", "best fit with exact-fit bonus"],
  ["best-fit", "return -(bins - item)", "plain best fit (duplicate of baseline)"],
  ["broken", "return np.zeros(1)", "wrong shape"],
];
const n = Number((prompt.match(/## Recent attempts[\s\S]*/)?.[0].match(/^- p/gm) ?? []).length);
const [family, body, idea] = variants[n % variants.length];
writeFileSync("heuristic.py", `import numpy as np\n\n\ndef priority(item: float, bins: np.ndarray) -> np.ndarray:\n    ${body}\n`);
writeFileSync("evidra.json", JSON.stringify({ idea, family, delta: `switched to ${idea}`, lesson: `tried ${family}` }));
