import { analyzeSource } from "./analyze.js";
import { changedFiles, git, mergeBase, showFile } from "./git.js";
import { FileScan, Flag, RULE_IDS, RuleId, ScanSummary } from "./types.js";

export * from "./types.js";
export { analyzeSource } from "./analyze.js";

const JS_TS = /\.(c|m)?(t|j)sx?$/;
const TEST_FILE = /\.(test|spec)\.|(^|\/)(__tests__|tests?)\//;
const MAX_BYTES = 1_000_000;

export interface ScanResult {
  tool: "pr-gate";
  repo: string;
  base: string;
  head: string;
  mergeBase: string;
  summary: ScanSummary;
  files: FileScan[];
  flags: Flag[];
}

export function isTestFile(path: string): boolean {
  return JS_TS.test(path) && TEST_FILE.test(path) && !/\.d\.ts$/.test(path);
}

export function summarize(files: FileScan[]): ScanSummary {
  const byRule = Object.fromEntries(RULE_IDS.map((r) => [r, 0])) as Record<RuleId, number>;
  const flaggedTests = new Set<string>();
  const s: ScanSummary = {
    testFilesScanned: files.length, testsFound: 0, newTests: 0, testsAnalyzed: 0, testsSkipped: 0, testsUninspectable: 0,
    testsFlagged: 0, totalFlags: 0, byRule, parseErrors: 0,
  };
  for (const f of files) {
    s.testsFound += f.testsFound; s.newTests += f.newTests; s.testsAnalyzed += f.testsAnalyzed;
    s.testsSkipped += f.testsSkipped; s.testsUninspectable += f.testsUninspectable;
    if (f.parseError) s.parseErrors++;
    for (const fl of f.flags) {
      byRule[fl.rule]++;
      s.totalFlags++;
      flaggedTests.add(`${fl.file}:${fl.testLine}`);
    }
  }
  s.testsFlagged = flaggedTests.size;
  return s;
}

/** Scan the test code a PR added: tests whose declaration line is new in `head` relative to the merge-base of `base` and `head`. */
export function scanDiff(repo: string, base: string, head: string): ScanResult {
  const mb = mergeBase(repo, base, head);
  const headSha = git(repo, ["rev-parse", head]).trim();
  const files: FileScan[] = [];
  for (const cf of changedFiles(repo, mb, headSha)) {
    if (!isTestFile(cf.path)) continue;
    const code = showFile(repo, headSha, cf.path);
    if (code === null) continue;
    if (code.length > MAX_BYTES) {
      files.push({ file: cf.path, testsFound: 0, newTests: 0, testsAnalyzed: 0, testsSkipped: 0, testsUninspectable: 0, flags: [], tests: [], parseError: "file larger than 1 MB, skipped" });
      continue;
    }
    files.push(analyzeSource(code, cf.path, { addedLines: cf.added }));
  }
  return {
    tool: "pr-gate", repo, base, head: headSha, mergeBase: mb,
    summary: summarize(files), files, flags: files.flatMap((f) => f.flags),
  };
}

export function formatSummary(r: ScanResult): string {
  const s = r.summary;
  const L: string[] = [];
  L.push(`pr-gate scan  ${r.base.slice(0, 10)}..${r.head.slice(0, 10)}  (merge-base ${r.mergeBase.slice(0, 10)})`);
  L.push(`  test files: ${s.testFilesScanned} | tests in those files: ${s.testsFound} | new tests: ${s.newTests} | analysed: ${s.testsAnalyzed} | skipped/todo: ${s.testsSkipped} | not inspectable: ${s.testsUninspectable}`);
  L.push(`  flags: ${s.totalFlags} on ${s.testsFlagged} test(s)` + (s.parseErrors ? ` | files that failed to parse: ${s.parseErrors}` : ""));
  for (const id of RULE_IDS) if (s.byRule[id]) L.push(`    ${id.padEnd(18)} ${s.byRule[id]}`);
  if (r.flags.length) L.push("");
  for (const f of r.flags) L.push(`  ${f.file}:${f.line}  [${f.rule}]  ${f.reason}\n      in: ${f.test}`);
  for (const f of r.files) if (f.parseError) L.push(`  ! ${f.file}: ${f.parseError}`);
  return L.join("\n");
}
