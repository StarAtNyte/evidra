/** Shared types. Everything Evidra persists is one of these shapes, written as JSON. */

export type Direction = "maximize" | "minimize";

/** How a new attempt is generated.
 *  - evolve:      island archive + adaptive parent sampling + inspirations + feedback (default)
 *  - greedy:      autoresearch-style hill climbing: always mutate the champion
 *  - independent: control arm, every attempt starts from the baseline with no history */
export type Strategy = "evolve" | "greedy" | "independent";

/** What the agent is asked to do this iteration. */
export type Mode = "baseline" | "refine" | "explore" | "crossover" | "independent";

export interface AgentConfig {
  /** claude | codex | command */
  kind: "claude" | "codex" | "command";
  /** Model ids the router may use; it learns which suits each role (see router.ts). */
  models?: string[];
  /** Shell command for kind=command. Runs in the work dir with EVIDRA_PROMPT_FILE set. */
  command?: string;
  effort?: string;
  timeoutSec?: number;
  /** Let the agent run shell commands in its work dir (slower, more capable). */
  allowShell?: boolean;
  /** Give programs the evaluator rejects one cheap fix attempt (default true). */
  repair?: boolean;
  /** Optional routing knobs; see router.ts. */
  routing?: import("./router.js").Routing;
}

export interface TaskConfig {
  name: string;
  goal: string;
  /** Files the agent may edit; together they are "the program". */
  files: string[];
  /** Read-only files shown to the agent (docs, interfaces). Never the holdout. */
  context?: string[];
  /** Evaluator command. Runs in a scratch copy of the task dir; last stdout line is JSON
   *  {"score": number, "units"?: {id: number}, "info"?: {...}}. */
  evaluate: string;
  /** State files a program may write while being evaluated (e.g. "solution.json"). They are
   *  carried to its children's evaluations, so construction searches accumulate compute across
   *  generations instead of restarting cold. The evaluator still validates every output. */
  carry?: string[];
  /** Hidden evaluator over data the agent never sees. Gates champion updates. */
  holdout?: string;
  direction: Direction;
  timeoutSec?: number;
  /** Resource limits for evaluator processes (defaults keep a desktop responsive). */
  limits?: Limits;
  /** Known reference scores, e.g. {"best known": 2.635}. Shown in reports only. */
  references?: Record<string, number>;
  strategy?: Strategy;
  agent?: AgentConfig;
  search?: SearchConfig;
  literature?: { queries?: string[]; model?: string };
}

export interface SearchConfig {
  islands?: number;
  /** Probability weights for refine / explore / crossover in the evolve strategy. */
  mix?: { refine?: number; explore?: number; crossover?: number };
  migrateEvery?: number;
  /** Jaccard similarity of code shingles above which a candidate is a duplicate. */
  noveltyThreshold?: number;
  /** One-sided confidence for the paired bootstrap gate, e.g. 0.9. */
  confidence?: number;
  /** Allowed holdout regression relative to the champion's holdout score (absolute). */
  holdoutTolerance?: number;
  inspirations?: number;
  /** For tasks with carry: share of explore attempts that start without the carried state, so the
   *  search can leave the incumbent's basin. Default 0.5. */
  freshExplore?: number;
  /** Refine attempts reserved for each new fresh-basin lineage before it must compete. Default 3. */
  freshRefines?: number;
  /** Run the research director every this many attempts (evolve only; 0 disables). Default 8. */
  directorEvery?: number;
}

export type Status = "ok" | "invalid" | "duplicate" | "agent_error";

export interface Program {
  id: string;
  iteration: number;
  parent?: string;
  second?: string;
  island: number;
  mode: Mode;
  model?: string;
  /** Why this model was chosen (route, bandit, escalation). */
  routed?: string;
  /** Set when a cheap repair pass fixed an evaluator error. */
  repaired?: boolean;
  family: string;
  idea: string;
  /** Literature card this attempt was asked to apply. */
  card?: string;
  /** Explore attempt that started without the parent's carried state. */
  fresh?: boolean;
  /** Id of the fresh-basin program this lineage descends from, if any. */
  freshRoot?: string;
  /** Relative improvement over the previous champion, when this program became champion. */
  gain?: number;
  /** Director hypothesis this attempt tested. */
  hypothesis?: string;
  /** Short description of what changed relative to the parent. */
  delta: string;
  lesson?: string;
  status: Status;
  error?: string;
  score?: number;
  units?: Record<string, number>;
  info?: Record<string, unknown>;
  /** Hidden; never placed in prompts. */
  holdout?: number;
  /** Outcome of the champion gate. */
  verdict: string;
  champion: boolean;
  children: number;
  costUsd?: number;
  agentMs?: number;
  evalMs?: number;
  createdAt: string;
}

export interface State {
  version: 2;
  task: string;
  strategy: Strategy;
  iteration: number;
  championId?: string;
  baselineId?: string;
  programs: Program[];
  islands: string[][];
  lessons: string[];
  /** UCB1 statistics per model: pulls and improvements over parent. */
  /** Learned routing statistics: role → model → arm. See router.ts. */
  routes?: Record<string, Record<string, { pulls: number; wins: number; costUsd: number }>>;
  costUsd: number;
  /** Research agenda written by the director (see director.ts). */
  hypotheses?: Hypothesis[];
  lastDirected?: number;
  /** How often each literature card has been tried. */
  cardUsage?: Record<string, number>;
  startedAt: string;
  updatedAt: string;
}

export interface EvalResult {
  ok: boolean;
  /** Carry files the program wrote (see TaskConfig.carry). */
  carry?: Record<string, string>;
  score?: number;
  units?: Record<string, number>;
  info?: Record<string, unknown>;
  error?: string;
  ms: number;
}

export interface AgentOutcome {
  ok: boolean;
  idea: string;
  family: string;
  delta: string;
  lesson?: string;
  error?: string;
  costUsd?: number;
  ms: number;
}

export interface Limits {
  /** Threads for BLAS/OpenMP inside evaluators and programs. Default 2. */
  threads?: number;
  /** Address-space cap per evaluator in MB (ulimit -v). Default 4096; 0 disables. */
  memoryMb?: number;
  /** nice level for evaluators and agents. Default 10. */
  nice?: number;
  /** Wait before starting an attempt while the 1-minute load average exceeds cores × this. Default 1.25; 0 disables. */
  maxLoadPerCore?: number;
}

export interface Hypothesis {
  id: string;
  text: string;
  rationale: string;
  prediction: string;
  family: string;
  status: "open" | "supported" | "promising" | "refuted";
  tests: string[];
  createdAt: number;
}
