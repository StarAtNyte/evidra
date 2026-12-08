// Deterministic stand-in for an LLM agent: rewrites heuristic.py according to EVIDRA_PROMPT_FILE's
// mode, cycling through a fixed set of known heuristics. Lets the loop be tested without any API.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const prompt = readFileSync(process.env.EVIDRA_PROMPT_FILE, "utf8");
if (prompt.startsWith("# Fix a bug")) process.exit(0); // decline repairs: leaves the program unchanged
if (process.env.EVIDRA_STAGE === "director") {
  writeFileSync("hypotheses.json", JSON.stringify([
    { text: "prefer exact fits", rationale: "test", prediction: "-0.1", family: "exact-fit-bonus" },
    { text: "break ties by index", rationale: "test", prediction: "0", family: "best-fit-tiebreak" },
  ]));
  process.exit(0);
}
const variants = [
  ["first-fit", "return -np.arange(len(bins), dtype=float)", "first fit"],
  ["worst-fit", "return bins - item", "worst fit"],
  ["best-fit-tiebreak", "return -(bins - item) - 1e-6 * np.arange(len(bins))", "best fit with index tiebreak"],
  ["exact-fit-bonus", "r = bins - item\n    return -r + 1000.0 * (r == 0)", "best fit with exact-fit bonus"],
  ["best-fit", "return -(bins - item)", "plain best fit (duplicate of baseline)"],
  ["broken", "return np.zeros(1)", "wrong shape"],
];
// Counter file passed as argv[2]: the n-th call writes the n-th variant.
const counter = process.argv[2];
const n = existsSync(counter) ? Number(readFileSync(counter, "utf8")) : 0;
writeFileSync(counter, String(n + 1));
const [family, body, idea] = variants[n % variants.length];
writeFileSync("heuristic.py", `import numpy as np\n\n\ndef priority(item: float, bins: np.ndarray) -> np.ndarray:\n    ${body}\n`);
writeFileSync("evidra.json", JSON.stringify({ idea, family, delta: `switched to ${idea}`, lesson: `tried ${family}` }));
