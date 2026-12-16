import type { MutationResult, ScanBrief, Verdict } from "./mutate/types.js";
import type { ScanResult } from "./scan/index.js";

export const DEFAULT_THRESHOLD = 60;
export const WEAK_FLAG_LIMIT = 2;

export function briefScan(s: ScanResult): ScanBrief {
  return {
    newTests: s.summary.newTests,
    analysed: s.summary.testsAnalyzed,
    flags: s.flags.map((f) => ({ file: f.file, line: f.line, rule: f.rule, reason: f.reason, test: f.test })),
  };
}

/**
 * RED if the changed-line mutation score is below the threshold, or if the new tests carry 2+ weak-assertion flags.
 * Wording is deliberately factual: "tests did not catch N of M planted changes", never "bad tests".
 */
export function computeVerdict(r: Pick<MutationResult, "status" | "skip" | "mutation">, scan: ScanBrief | undefined, threshold = DEFAULT_THRESHOLD): Verdict {
  const flags = scan?.flags.length ?? 0;
  const flagText = scan ? `${flags} weak-assertion flag${flags === 1 ? "" : "s"} on ${scan.newTests} new test${scan.newTests === 1 ? "" : "s"}` : "weak-assertion scan did not run";
  const reasons: string[] = [];
  let red = false;
  if (flags >= WEAK_FLAG_LIMIT) { red = true; reasons.push(`${flagText} (limit ${WEAK_FLAG_LIMIT})`); }

  const m = r.mutation;
  if (r.status === "ran" && m && m.score !== null) {
    const caught = m.killed + m.timeout;
    const total = caught + m.survived + m.noCoverage;
    const missed = total - caught;
    const caughtText = `tests did not catch ${missed} of ${total} planted changes on the changed lines (score ${m.score}%, threshold ${threshold}%)`;
    if (m.score < threshold) { red = true; reasons.unshift(caughtText); }
    if (red) return { verdict: "RED", reason: reasons.join("; "), threshold };
    return { verdict: "GREEN", reason: `${caughtText}; ${flagText}`, threshold };
  }

  const code = r.skip?.code;
  if (code === "no-logic-lines" || code === "fewer-than-3-mutants") {
    // nothing meaningful to mutate: the verdict rests on the scan alone
    if (red) return { verdict: "RED", reason: reasons.join("; "), threshold };
    return { verdict: "GREEN", reason: `no changed logic to mutate (${code}); ${flagText}`, threshold };
  }
  if (red) return { verdict: "RED", reason: `${reasons.join("; ")}; mutation check did not run (${code ?? "unknown"})`, threshold };
  return { verdict: "NONE", reason: `mutation check did not run (${code ?? "unknown"}: ${r.skip?.detail ?? ""}); ${flagText}`, threshold };
}
