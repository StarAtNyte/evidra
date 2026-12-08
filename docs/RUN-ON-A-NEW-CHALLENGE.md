# Run Evidra headless on a new challenge (cheat sheet)

All commands below were verified on a toy project (`competition.json` scoring `abs(PARAM-3)`), Node 22.

## Setup
```bash
source ~/.nvm/nvm.sh                       # Node 22
cd /path/to/evidra && npm install && npm run build
git checkout package-lock.json             # npm install rewrites it; do not commit that
alias evidra='node /path/to/evidra/dist/cli.js'
node dist/cli.js doctor --json             # need git, rg, a provider (codex/claude/local)
```
The project directory must be a git repo with `competition.json` at its root; commit your files first
(experiments run in git worktrees of HEAD). Evidra treats the cwd as the project root if it holds
`competition.json`, `details.md` or `.sota/`. Override with `EVIDRA_WORKSPACE_ROOT` and `EVIDRA_STATE_DIR`.
Run every command from the project dir.

## Minimal competition.json
```json
{"id":"toy","name":"Toy","taskType":"toy","datasetRevision":"v1","workspacePath":".",
 "metric":{"name":"adjusted_score","direction":"minimize"},
 "evaluator":{"command":["python3","score.py"],"estimatorPath":"param.txt",
   "holdoutCommand":["python3","holdout.py"],
   "unitScores":{"path":"units.csv","idColumn":"id","scoreColumn":"score","segmentColumns":["seg"]}},
 "baselineCommand":["python3","score.py"],"experimentCommand":["python3","score.py"],
 "ratchet":{"mode":"auto","minLowerBound":0,"minUnits":30,"clusterBy":"seg"},
 "scout":{"enabled":true,"width":2,"promoteTop":1},
 "execution":{"environment":{},"supportFiles":["score.py"],
   "reducedValidationCommand":["python3","score.py","--limit","4"]}}
```
(`holdoutCommand`, `clusterBy` and `reducedValidationCommand` are schema-valid optional extras; the toy run
verified the rest.)
- The evaluator prints JSON containing the metric name (`{"adjusted_score": 3.0}`).
- `execution.environment` is an object (NAME: value), not a list.
- `evaluator.unitScores`: file written by the evaluator (CSV/TSV/JSONL/JSON, parquet with pandas); enables the
  paired-bootstrap ratchet (`ratchet.*`: confidence, minLowerBound, clusterBy, requireSegments, guardSegments)
  and `evidra analyze loss|campaign|paired`. Needs at least `ratchet.minUnits` (default 30) units.
- `evaluator.holdoutCommand`: hidden-data evaluator; champion only if no holdout regression. Never shown to agents.
- `evaluator.seedEnv`: name of the environment variable your evaluator reads as its random seed. Replications (`rep_*`)
  rerun with a different value. If you do not set it (and no `*SEED` variable is in the experiment environment), a
  replication falls back to the hidden holdout with a different bootstrap seed, and with no holdout it is recorded as
  "deterministic evaluator: replication adds no evidence" and does not count as confirmation. Make your evaluator seedable
  or provide a holdout so replication means something.
- `compliance`: when set, each hypothesis must declare `dataAccess` (from `allowedData`), `ruleRisks`, `selfCritique` per rule
  and `scope.datasets` on its `theoryCard`. The director is prompted for them and re-asked once per cycle if they are
  missing; a refusal at the run gate is ledgered as `compliance_rejected` and is never an attempt, cooldown or pause.
- `execution.reducedValidationCommand`: cheap screen used by scout; without it, scout variants run the full evaluator.
- `execution.dataPaths` / `supportFiles`: untracked data/files copied into each worktree.
- `execution.worktreeLinks`: git-ignored paths the evaluator needs (`[".venv","runs","data"]`), symlinked from the
  main checkout into every worktree. Without it an evaluator that needs ignored files fails in the isolated worktree.
- `execution.evaluatorPreflight` (default true) and `execution.preflightFull` (default false; also pre-flight the full
  `evaluator.command` when a reduced command exists): see "Pre-flight and evaluator failures" below.
- Trained models (60-150 min fine-tunes): `execution.trainCommand`, `trainTimeoutMinutes` (default 180), `trainResources`
  (`{gpu, memory}`), `trainCheckpointDir`, `trainOutputFile`, `trainOutputEnv` (default `EV_WEIGHTS`, handed to the
  reduced and full evaluator), `trainMaxResumes`. The director marks such ideas `needsTraining: true`; Evidra trains
  them as a detached, resumable, GPU-serialized background job (survives restarts and reboots; the train command must
  resume from `EVIDRA_TRAIN_CHECKPOINT_DIR` when `EVIDRA_TRAIN_RESUME=1`) and evaluates them in a later cycle. See
  README, "Long training experiments". `evidra training list` shows jobs.
- Also available: `maxParallelExperiments`, `smokeCommand`, `verificationCommand(s)`, `requiredArtifacts`.

## Launch
```bash
evidra init competition.json               # creates .sota/ and competitions/<id>/
evidra challenge baseline                  # canonical baseline (prints metrics JSON)
evidra challenge start --provider codex --budget 4h --lanes 3 --autonomy fast \
   --scout 4 --goal "Minimize adjusted_score" 2>&1 | tee -a campaign.log
```
Headless = this command, no TUI. For long jobs run it under `nohup ... &`, tmux, or a systemd unit.
Useful flags: `--skip-baseline` (reuse recorded baseline), `--model` (default gpt-6-luna), `--thinking`,
`--gpu-budget`, `--agent-token-budget`, `--lane-budget`, `--limit-policy auto|wait|fallback|stop`,
`--executor local|container|modal|slurm`, `--stop "<condition>"`.

## Scout rounds
- In a campaign: `--scout N` (2-5) or the `scout` block. The director proposes N hypotheses from different
  technique classes; one per class is screened, the best promoted.
- Standalone, no LLM: `evidra scout run variants.json --width 2 --parallel 2 [--promote-top 1] [--screen-only]`
  with `variants.json` = `[{"title":"p2","family":"alpha","env":{"PARAM":"2"}}, ...]` (env-var variants of the
  committed code). Then `evidra scout ledger | classes | classify <text> | judge [experiments...]`.
- Prior work: if the project already has experiment notes, list them in the manifest
  (`"priorResults":["autoresearch/STATUS.md","notes/*.md",{"path":"log.md","parser":"table"}]`) and run
  `evidra history import` (or pass files: `evidra history import a.md b.md [--llm] [--dry-run]`). Each
  attempt becomes a `prior` record (idea, technique class, outcome, metric before/after, transfer note, file:line),
  stored apart from this campaign's runs. The director gets them as `priorResults`; with scout on, a class with 3+
  prior negatives and no transferred gain starts on cooldown (a hypothesis overrides it by writing
  `differs from prior: <mechanism>` in its mechanism), and a class with a transferred positive is tried first.
  Check the extraction with `--dry-run`, then read it with `evidra history ledger [--json] [--class id]`.
  Re-importing a changed file supersedes its earlier records. Import before the first campaign cycle.
- Results: `evidra improvements [--verify]` (hash-chained ratchet ledger, also `.sota/IMPROVEMENTS.md`).

## Pre-flight and evaluator failures
- Before the first experiment (and after any `competition.json` change) Evidra runs every command a cycle can run in a
  throwaway worktree, with the real stage's environment, links and metric parsing: `smokeCommand`,
  `reducedValidationCommand`, `evaluator.command` (only if there is no reduced command or `execution.preflightFull`
  is true) and `holdoutCommand`. Each must print a finite primary metric, so make smoke and holdout commands print a
  score line. Per command it reports ok/fail, seconds and metric; results are cached per (config hash, command). If
  any fail, the campaign pauses at cycle start with all failures listed together (command, exit code, last output
  lines). Check by hand: `evidra launch evaluator-preflight`. Typical fix: list `.venv`, `runs`, `data` in
  `execution.worktreeLinks`.
- A screen or run with no metric stores its command, exit code and last 40 output lines (`experiment.evaluator.failure`
  event, ledger `reason`) and is shown to the director as UNEVALUATED, not refuted. Infrastructure failures (cannot
  start, missing file/interpreter, timeout, OOM) get verdict `infra_failed`, no cooldown, no attempt counted, and one
  automatic retry once a fresh pre-flight passes; they never count toward the "unchanged active decisions" pause.

## Resume / control
```bash
evidra challenge status
evidra challenge start --resume [--resume-run <startedAt>] [--autonomy fast] ...same provider/model/lanes...
evidra challenge pause | resume | stop | budget
evidra challenge finalize                  # runs submission.finalizeCommand on the best experiment
```
After a killed process, status still says "running"; run `challenge start --resume` (it recovers abandoned
cycle tickets and partial Codex traces). Provider/model/lanes/executor must match the saved run.
Submissions never happen automatically (`submissionPolicy.requireHumanApproval`).

## State and logs (all under the project dir)
- `.sota/database.sqlite` durable state; `.sota/improvements.json`, `.sota/IMPROVEMENTS.md`
- `.sota/transcripts/<date>/research-<cycle>-<ts>.jsonl` agent transcripts; `.sota/traces/`
- `.sota/worktrees/` experiment worktrees; `.sota/worker-home/` isolated codex home; `.sota/backups/`
- `competitions/<id>/` manifest copy, experiments, reports, submissions
- `evidra status`, `evidra usage`, `evidra attention`, `evidra dashboard` (web view)

## How the director calls codex headlessly
Via the Codex SDK (`src/agents/codex-exec.ts`, `runCodexSdkAttempt`), using the local `codex` login (ChatGPT
subscription; check `codex login status`). No extra flags: `--provider codex` is the default. Each lane gets an
isolated workspace/sandbox (read-only for research roles); turns have a 30 min cap or the remaining budget.
On usage limit, `--limit-policy auto` falls back to a local Ollama model (`--fallback-model`,
`EVIDRA_FALLBACK_MODEL`) or waits for the reset. Providers `claude` and `local` work the same way.

## Surviving reboots: `evidra daemon`
For multi-hour runs on a machine that reboots, replace `nohup`/hand-written scripts with the daemon:
```bash
evidra daemon install --provider codex --budget 8h --lanes 3 --autonomy fast --scout 4 --goal "..." \
   --memory-max 24G        # systemd --user unit + linger; flags are the `challenge start` flags
evidra daemon start
evidra daemon status       # state, phase, last 5 ledger rows, champion, heartbeat, budget, tail command
evidra daemon logs -f      # or: journalctl --user -u evidra-<project>.service -f
```
It starts fresh when there is no campaign, resumes otherwise, passes `--skip-baseline` only if a baseline event exists,
takes over a campaign left `running` by a killed controller (cleans orphan processes, recovers the cycle ticket), and
re-resumes with backoff after recoverable pauses ("unchanged active decisions", agent/provider failures). A pause that
needs you (budget, operator gate, manual pause) stays paused and shows as BLOCKED-ON-HUMAN in `daemon status`; fix it,
then `evidra challenge resume` (the daemon attaches to it). Finished experiment worktrees are pruned after 48 h
(`--worktree-max-age-hours`), keeping the champion lineage. Details: README, "Unattended runs that survive reboots".

## Soft budget, wind-down and handoff

`--budget` (time) and `--agent-token-budget` are **targets**, not cliffs. Optional `competition.json` blocks tune them:

```json
{
  "budget": { "mode": "soft", "windDownFraction": 0.85, "ceilingFraction": 1.5, "tokenCeilingFraction": 1.5,
              "stagnationCycles": 8, "improvementWindow": 3, "closingNearMisses": 3 },
  "notify": { "command": ["/path/to/notify.sh"] },
  "submission": { "finalizeCommand": ["python", "build_submission.py"] }
}
```

- **Wind-down** starts at `windDownFraction` of the target (time or tokens, whichever is further along). It is progress-aware:
  while a kept improvement landed in the last `improvementWindow` cycles, or a training job is in flight whose ETA fits before the
  ceiling, or a high-prior hypothesis (`priorScore >= highPriorScore`) is waiting, the wind-down start slides later (one
  `slideStepFraction` at a time, each slide recorded as a `research.campaign.budget.extended` event with its reasons).
- **Ceiling** (`ceilingFraction` of the time target, `tokenCeilingFraction` of the token target) is the only hard stop. At the ceiling,
  or on an explicit stop, in-flight training jobs are **suspended with a resume token** (checkpoint kept), never killed.
- **Wind-down** stops executing new hypotheses and new training jobs (they stay in the handoff queue), lets in-flight work finish
  (jobs that cannot finish before the ceiling are suspended), then runs the closing steps: independent replication of the champion if it
  has none, a closing holdout on the champion and the top `closingNearMisses` near-misses (events `experiment.holdout.closing`), and
  `submission.finalizeCommand`. The finalize command runs in the champion's worktree with `EVIDRA_CHAMPION_DIR`,
  `EVIDRA_CHAMPION_WEIGHTS`, `EVIDRA_CHAMPION_EXPERIMENT` and `EVIDRA_FINAL_DIR`. It must only build artifacts; evidra never submits
  externally, and `submissionCandidate` in the handoff is true only when the ratchet kept the champion, the holdout did not regress, and
  validation did not reject it.
- **Early finish**: if there is no kept result and no resolved evidence for `stagnationCycles` cycles (and no training job that can still
  finish), the campaign winds down immediately with a written diagnosis even though budget remains.
- **notify** runs your command with `EVIDRA_EVENT` (`new-champion`, `wind-down-start`, `budget-extended`, `campaign-finished`,
  `blocked-on-human`), `EVIDRA_PAYLOAD` (JSON), `EVIDRA_HANDOFF`, `EVIDRA_FINAL_REPORT`. Failures are logged to `.sota/notify.log`, never fatal.
- **Handoff**: `.sota/HANDOFF.json` and `.sota/FINAL_REPORT.md` are written at every wind-down, on SIGTERM/stop (systemd stop),
  at the ceiling, and on stale-heartbeat takeover. They hold the champion and its evidence (paired CI, holdout), the ledger by technique
  class (kept / refuted / inconclusive / UNEVALUATED), jobs with exact resume commands, ranked open hypotheses, every candidate
  artifact path, budget used, and the next 5 actions. `evidra handoff [--print [--json]]` regenerates it;
  `evidra daemon status` shows the budget (target, used, ceiling, projected end, why it may extend) and whether a handoff exists.
- **Continue from the handoff alone**: `evidra resume --from-handoff [--extend 2h] [--dry-run]` re-queues suspended jobs from their
  checkpoints, reopens a campaign that ended by wind-down or at the ceiling, and starts the controller.

## Gotchas
- Default autonomy is `safe`: experiments are only proposed ("held by SAFE permissions ... ready for explicit
  approval") and nothing runs unattended. Use `--autonomy fast` for unattended runs (resume can change it).
- Commit the competition files before `init`/experiments; worktrees are cut from the committed HEAD. Untracked
  data must be listed in `execution.dataPaths` / `supportFiles`; ignored environments or datasets the evaluator reads
  go in `execution.worktreeLinks`.
- `npm install` modifies `package-lock.json`; leave it out of commits.
- `doctor` reports podman/slurm/modal-auth missing: irrelevant for `--executor local`.
- Short budgets (5m) are smoke tests: each cycle takes minutes of LLM time and ~50k+ tokens.
- Killing `challenge start` is not a clean stop; prefer `evidra challenge pause|stop` from a second shell.
- Do not `pkill -f "challenge start"` from a shell whose own command line contains that text.
