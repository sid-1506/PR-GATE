export const RULE_IDS = [
  "no-assertion",
  "weak-matcher-only",
  "snapshot-only",
  "mock-called-only",
  "skipped-test",
  "swallowed-error",
  "tautology",
] as const;
export type RuleId = (typeof RULE_IDS)[number];

export interface Flag {
  file: string;
  /** Line of the offending statement (assertion, try/catch, or the test itself). */
  line: number;
  rule: RuleId;
  /** One-line, human-readable reason. */
  reason: string;
  /** Name of the test (or suite) the flag belongs to. */
  test: string;
  /** Line where that test starts. */
  testLine: number;
}

/** What the scanner saw in one new test: lets a human audit every decision, flagged or not. */
export interface TestDetail {
  name: string;
  line: number;
  status: "analysed" | "skipped" | "uninspectable";
  assertions: { line: number; matcher: string; negated: boolean; category: "weak" | "snapshot" | "mock" | "strong"; kind: "matcher" | "assert-fn" | "opaque" }[];
}

export interface FileScan {
  file: string;
  /** All test() / it() calls found in the file (new or old). */
  testsFound: number;
  /** Tests whose declaration line was added by the PR (all tests when scanning a whole file). */
  newTests: number;
  /** New tests that actually run and were inspected (excludes skipped/todo and tests whose body is not inline). */
  testsAnalyzed: number;
  /** New tests that are skipped or todo (including those inside a skipped suite). */
  testsSkipped: number;
  /** New tests whose body could not be inspected (e.g. `it("x", someFunction)`). */
  testsUninspectable: number;
  flags: Flag[];
  /** One entry per new test (see `newTests`). */
  tests: TestDetail[];
  parseError?: string;
}

export interface ScanSummary {
  testFilesScanned: number;
  testsFound: number;
  newTests: number;
  testsAnalyzed: number;
  testsSkipped: number;
  testsUninspectable: number;
  /** Distinct tests with at least one flag. */
  testsFlagged: number;
  totalFlags: number;
  byRule: Record<RuleId, number>;
  parseErrors: number;
}
