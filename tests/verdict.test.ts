import { describe, expect, it } from "vitest";
import { computeVerdict } from "../src/verdict.js";
import { renderComment, COMMENT_MARKER } from "../src/gate.js";
import type { MutationCounts, MutationResult, ScanBrief } from "../src/mutate/types.js";

const counts = (killed: number, survived: number, noCoverage = 0, timeout = 0): MutationCounts => {
  const valid = killed + survived + noCoverage + timeout;
  return { generated: valid, killed, survived, noCoverage, timeout, compileError: 0, runtimeError: 0, ignored: 0, score: Math.round(((killed + timeout) / valid) * 10000) / 100 };
};
const scan = (flags: number, newTests = 3): ScanBrief => ({
  newTests, analysed: newTests, flags: Array.from({ length: flags }, (_, i) => ({ file: "a.test.ts", line: i + 1, rule: "weak-matcher-only", reason: "only toBeDefined", test: `t${i}` })),
});

describe("computeVerdict", () => {
  it("is RED below the threshold and says how many planted changes went unnoticed", () => {
    const v = computeVerdict({ status: "ran", mutation: counts(2, 6, 2) }, scan(0));
    expect(v.verdict).toBe("RED");
    expect(v.reason).toContain("tests did not catch 8 of 10 planted changes");
    expect(v.reason).toContain("score 20%");
  });

  it("is GREEN at exactly the threshold", () => {
    expect(computeVerdict({ status: "ran", mutation: counts(6, 4) }, scan(0)).verdict).toBe("GREEN");
  });

  it("respects a custom threshold", () => {
    expect(computeVerdict({ status: "ran", mutation: counts(7, 3) }, scan(0), 80).verdict).toBe("RED");
  });

  it("counts timeouts as caught", () => {
    const v = computeVerdict({ status: "ran", mutation: counts(5, 3, 0, 2) }, scan(0));
    expect(v.verdict).toBe("GREEN");
    expect(v.reason).toContain("did not catch 3 of 10");
  });

  it("is RED with 2+ weak-assertion flags even when the score is high", () => {
    const v = computeVerdict({ status: "ran", mutation: counts(10, 0) }, scan(2));
    expect(v.verdict).toBe("RED");
    expect(v.reason).toContain("2 weak-assertion flags");
  });

  it("one flag alone does not make it RED", () => {
    expect(computeVerdict({ status: "ran", mutation: counts(10, 0) }, scan(1)).verdict).toBe("GREEN");
  });

  it("rests on the scan alone when there is no changed logic to mutate", () => {
    expect(computeVerdict({ status: "skipped", skip: { code: "no-logic-lines", detail: "0" }, mutation: null }, scan(0)).verdict).toBe("GREEN");
    expect(computeVerdict({ status: "skipped", skip: { code: "no-logic-lines", detail: "0" }, mutation: null }, scan(3)).verdict).toBe("RED");
  });

  it("gives no verdict when the mutation check could not run", () => {
    const v = computeVerdict({ status: "skipped", skip: { code: "tests-fail-on-head", detail: "2 failed" }, mutation: null }, scan(0));
    expect(v.verdict).toBe("NONE");
    expect(v.reason).toContain("tests-fail-on-head");
  });
});

describe("renderComment", () => {
  const base: MutationResult = {
    tool: "pr-gate", kind: "mutation", repo: "o/r", pr: 1, agent: "", url: "", head: "abcdef1234", base: "b", mergeBase: "b", status: "ran",
    timings: { installMs: 1, buildMs: 1, testMs: 1, mutationMs: 1, totalMs: 4 }, packages: [], mutation: counts(1, 1),
    survivors: [{ file: "src/a.ts", line: 3, endLine: 3, mutator: "StringLiteral", original: '"a|b"', replacement: '""', originalLine: "", mutatedLine: "", status: "Survived" }],
    noCoverage: [], settings: { concurrency: 2, timeLimitMin: 15, strykerVersion: "10.1.1" }, finishedAt: "",
  };
  it("starts with the marker, shows the verdict, escapes table pipes and explains survivors", () => {
    const r = { ...base, scan: scan(0) };
    r.verdict = computeVerdict(r, r.scan);
    const md = renderComment(r);
    expect(md.startsWith(COMMENT_MARKER)).toBe(true);
    expect(md).toContain("pr-gate: RED");
    expect(md).toContain('`"a\\|b"`');
    expect(md).toContain("Not every survivor is a bug");
  });
});
