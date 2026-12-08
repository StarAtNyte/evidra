# Evidra

A small, honest autoresearch loop. You give it a program and a locked evaluator; it reads the
literature, has an LLM agent propose changes, evaluates every one, and keeps a champion only when
the gain is statistically real **and** survives a hidden holdout.

```
research → plan → agent edits → novelty check → evaluate → paired gate → holdout gate → record
```

About 2,200 lines of TypeScript for the core plus 2,000 for the TUI and web GUI, with no runtime
dependencies. The previous 42,000-line version is preserved at the git tag `legacy-v0`.

## Quick start

```bash
npm install && npm run build && npm link     # provides `evidra`
evidra init my-task --example binpack        # online bin packing, CPU only, ~1 s per eval
evidra research my-task                      # optional: papers → technique cards
evidra run my-task -n 20 --tui               # search (resumable; Ctrl-C stops cleanly)
evidra report my-task                        # self-contained HTML report
evidra apply my-task                         # write the champion back into heuristic.py
```

The default agent is Claude Code in headless mode (`claude -p`), which must be logged in. Codex
(`--agent codex`) and any shell command (`agent.kind = "command"`) also work.

## Results so far

Real runs on small CPU-only challenges, each checked on data the search never saw. See
[docs/results](docs/results/README.md).

| challenge | result | spend |
|---|---|---|
| Circle packing, n=26 | **2.6359830848**, the best known, exact-arithmetic valid; above AlphaEvolve's 2.63586 | $0.76 |
| Circle packing, n=32 | **2.9395727712**, the best known to 12 digits, exact-arithmetic valid; above AlphaEvolve's 2.937944 | $0.86 |
| Single-core SGEMM, sizes up to 256 | **1.06× single-thread OpenBLAS** (12 shapes including holdout); loses at 512³ | $3.3 |
| Char-level LM in numpy, 20 s budget | **1.52–1.65 bits/char**, beating xz primed with the training text by about 0.3 on every split | $1.8 |
| Online bin packing (Weibull) | beats the 2025 ab-WorstFit heuristic at n=1000 (significant), not at n=5000 | $2.9 |
| Control arm, independent sampling | found nothing on bin packing in 30 attempts | $1.3 |

## A task

A task is a directory with `task.json`, the editable program files, and an evaluator:

```json
{
  "name": "online-bin-packing-weibull",
  "goal": "Design a priority function that uses fewer bins than best fit…",
  "files": ["heuristic.py"],
  "context": ["README.md"],
  "evaluate": "python3 evaluate.py --split train",
  "holdout": "python3 evaluate.py --split holdout",
  "direction": "minimize",
  "agent": { "kind": "claude", "models": ["claude-sonnet-5-5"] }
}
```

The evaluator runs in a scratch copy of the task and prints one JSON line:
`{"score": 4.53, "units": {"instance-1": 4.9, …}, "info": {…}}`. `units` are optional
per-instance scores; providing them turns on the paired statistical gate.

The agent sees only `files` and `context`. The evaluator, its data and the holdout scores never
reach it.

## What the search does

| Technique | Where it comes from | In Evidra |
|---|---|---|
| Island archive with ring migration | FunSearch, AlphaEvolve | `search.islands`, `migrateEvery` |
| Rank-weighted parent sampling discounted by child count | ShinkaEvolve | `sampleParent` |
| Novelty rejection before evaluation | ShinkaEvolve | code-shingle Jaccard, `noveltyThreshold` |
| Best-shot inspirations from other lineages | FunSearch | `inspirations` |
| Parent→child change descriptions with outcomes (contrastive feedback) | DeltaEvolve, ReEvo | "Recent attempts" in every prompt |
| Explore quota for untried technique families | — | `mix.explore` |
| Research director: falsifiable hypotheses tested one per explore attempt, each with a verdict | AlphaResearch, AI co-scientist | `search.directorEvery` |
| Literature-grounded exploration | AlphaResearch, AI-Scientist | `evidra research` cards drive explore attempts |
| Learned, cost-aware model routing per role | ShinkaEvolve (bandit LLM ensemble) | `agent.models`, see below |
| Cheap repair pass for programs the evaluator rejects | — | `agent.repair` |
| Paired bootstrap champion gate | — | `search.confidence` |
| Hidden holdout gate | — | `holdout` |

Several 2026 papers report that plain independent sampling is competitive with elaborate
evolutionary search. Evidra therefore ships the control arm. Run

```bash
evidra run my-task -n 30 --strategy independent --state .evidra-indep
evidra compare my-task my-task --against .evidra-indep
```

and you will see whether the search earns its keep on your problem.

## State carry-over (construction problems)

For problems where the program builds a construction (a packing, a schedule, a design), set
`"carry": ["solution.json"]`. The file a program writes during evaluation is passed to its
children's evaluations. Compute then accumulates across generations instead of each
generation restarting cold, which is the difference between a plateau and the best-known
result on circle packing. The evaluator still validates every output.

Carry-over also has a cost: every attempt polishes the incumbent's basin. On the
autocorrelation problem that left the search stuck at 1.5138. So by default half of the explore
attempts (`search.freshExplore`, 0.5) start *without* the carried state and are asked for a
different region. A fresh solution can't compete straight away with an incumbent that has had
30× more compute, so each new fresh lineage gets its first `search.freshRefines` (3) refine
attempts reserved. Gains below `agent.routing.minGain` (relative, 1e-6) don't count as progress
for stall detection or routing, so micro-polishing can't hide a stall and keep every attempt on
the cheapest model.

## Resource limits

`"limits": {"threads": 2, "memoryMb": 4096, "nice": 10, "maxLoadPerCore": 1.25}` are the
defaults. Evaluators and agents run niced with BLAS and OpenMP threads capped, evaluators get a
memory cap, and new attempts wait while the machine's load average is high.

## Model routing

You list the models; Evidra learns who does what. Each role (refine, explore, crossover, repair)
has a Thompson-sampling bandit over the models. A success means:
- **refine and crossover:** beating the parent;
- **explore:** a valid program in a new family;
- **repair:** a program that now evaluates.

The sampled success rate is divided by relative cost^0.5, so a cheap model takes the work it
handles well and an expensive one has to earn its price. Other roles' statistics act as a weak
prior. After 8 attempts without a new champion, cost is ignored for the next picks. Optional
knobs: `agent.routing.{pin, costWeight, stallAfter, share}`. The TUI and the report show the
learned table.

## Sandboxing

When `bwrap` is installed, agents run with the task directory hidden behind an empty tmpfs.
They see only their work directory, so they cannot read the evaluator, the holdout or the
recorded holdout scores. Set `EVIDRA_SANDBOX=0` to turn this off.

## Literature review

`evidra research` searches arXiv and Hugging Face Papers using the task's `literature.queries`
plus generic algorithm-discovery queries. A web-enabled agent then reads at least `--depth`
sources in full (papers, HF pages, blogs), writes `.evidra/literature/review.md`, and produces
technique cards (`cards.json`). Each explore attempt is assigned the least-used card, so ideas
from the literature are each tried before any is repeated.

## Commands

`init`, `research`, `run`, `status`, `tui` (interactive dashboard: browse attempts, diffs and
prompts; start, stop and steer runs; `watch` is an alias), `report`,
`show <id>`, `apply [id]`, `compare`. Run `evidra --help` for the options.

## State

Everything lives in `<task>/.evidra/`:
- `state.json`: the archive, islands, champion, lessons and bandit stats, written atomically.
- `log.jsonl`: an append-only event log.
- `programs/<id>/`: each program's files plus the exact prompt that produced it.
- `literature/` and `report.html`.

Runs resume where they stopped. Use `--state DIR` to keep several runs side by side.
