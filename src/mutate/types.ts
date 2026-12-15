export type SkipCode =
  | "no-logic-lines" | "repo-cap" | "fetch-failed" | "install-failed" | "no-runner"
  | "tests-fail-on-head" | "fewer-than-3-mutants" | "mutation-time-limit" | "stryker-failed";

export interface Timings {
  installMs: number | null;
  /** True when this run reused an earlier install of the same worktree; installMs is then the time that install took. */
  installReused?: boolean;
  /** Building the workspace packages the tested package imports (as CI does before testing). */
  buildMs: number | null;
  testMs: number | null;
  mutationMs: number | null;
  totalMs: number;
}

export interface Survivor {
  file: string;
  line: number;
  endLine: number;
  mutator: string;
  /** Exact source text Stryker replaced. */
  original: string;
  /** Exact text Stryker put there. */
  replacement: string;
  /** Full source line before / after the mutation (single-line mutants only, otherwise the first line). */
  originalLine: string;
  mutatedLine: string;
  status: "Survived" | "NoCoverage";
}

export interface MutationCounts {
  generated: number;
  killed: number;
  survived: number;
  noCoverage: number;
  timeout: number;
  compileError: number;
  runtimeError: number;
  ignored: number;
  /** (killed + timeout) / (killed + timeout + survived + noCoverage), percent; null when nothing was valid. */
  score: number | null;
}

export interface PackageRun {
  dir: string;
  runner: "vitest" | "jest";
  /** Version of the repo's own runner that was used (resolved inside the worktree). */
  runnerVersion: string;
  changedSourceFiles: string[];
  mutateRanges: string[];
  tests: { total: number | null; passed: number | null; failed: number | null; exitCode: number | null; retried: boolean };
  mutation: MutationCounts | null;
  note?: string;
}

export interface MutationResult {
  tool: "pr-gate";
  kind: "mutation";
  repo: string;
  pr: number;
  agent: string;
  url: string;
  head: string;
  base: string;
  mergeBase: string;
  status: "ran" | "skipped";
  skip?: { code: SkipCode; detail: string };
  timings: Timings;
  node?: string;
  packageManager?: string;
  logicLines?: number;
  changedSourceFiles?: string[];
  /** Changed source files that were NOT mutated (package without vitest/jest) */
  unmutatedFiles?: string[];
  packages: PackageRun[];
  mutation: MutationCounts | null;
  survivors: Survivor[];
  noCoverage: Survivor[];
  settings: { concurrency: number; timeLimitMin: number; strykerVersion: string };
  finishedAt: string;
}
