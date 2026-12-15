import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { analyzeSource, RULE_IDS } from "../../src/scan/index.js";

const DIR = join(__dirname, "..", "fixtures", "scan");
const files = readdirSync(DIR).filter((f) => f.includes(".fixture."));

/** `// FLAG: rule-a, rule-b` on a line means "exactly these flags are expected on this line". */
function expectedFlags(code: string): string[] {
  const out: string[] = [];
  code.split("\n").forEach((text, i) => {
    const m = /\/\/ FLAG: ([a-z, -]+)\s*$/.exec(text);
    if (m) for (const rule of m[1].split(",")) out.push(`${i + 1}:${rule.trim()}`);
  });
  return out.sort();
}

describe("rule fixtures", () => {
  for (const f of files.filter((x) => x.includes(".positive."))) {
    it(`positive: ${f} reports exactly the marked flags`, () => {
      const code = readFileSync(join(DIR, f), "utf8");
      const res = analyzeSource(code, f);
      expect(res.parseError).toBeUndefined();
      const actual = res.flags.map((x) => `${x.line}:${x.rule}`).sort();
      expect(actual).toEqual(expectedFlags(code));
      expect(expectedFlags(code).length).toBeGreaterThan(0);
    });
  }
  for (const f of files.filter((x) => x.includes(".negative.") || x.startsWith("clean-"))) {
    it(`negative: ${f} reports nothing`, () => {
      const code = readFileSync(join(DIR, f), "utf8");
      const res = analyzeSource(code, f);
      expect(res.parseError).toBeUndefined();
      expect(res.flags.map((x) => `${x.line}:${x.rule} ${x.reason}`)).toEqual([]);
    });
  }
  it("every rule has a positive and a negative fixture", () => {
    for (const rule of RULE_IDS) {
      expect(files.some((f) => f.startsWith(`${rule}.positive.`)), `${rule} positive`).toBe(true);
      expect(files.some((f) => f.startsWith(`${rule}.negative.`)), `${rule} negative`).toBe(true);
    }
  });
});

describe("flag shape", () => {
  it("has file, line, rule id and a one-line reason", () => {
    const res = analyzeSource(`it("x", () => { run(); });`, "a.test.ts");
    expect(res.flags).toHaveLength(1);
    const f = res.flags[0];
    expect(f).toMatchObject({ file: "a.test.ts", line: 1, rule: "no-assertion", test: "x", testLine: 1 });
    expect(f.reason).toMatch(/\S/);
    expect(f.reason).not.toContain("\n");
  });
});

describe("scope: only tests added by the PR are analysed", () => {
  const code = [
    `describe("s", () => {`,                 // 1
    `  it("old weak test", () => {`,         // 2
    `    expect(a()).toBeDefined();`,        // 3
    `  });`,                                 // 4
    `  it("new weak test", () => {`,         // 5
    `    expect(b()).toBeDefined();`,        // 6
    `  });`,                                 // 7
    `});`,
  ].join("\n");

  it("skips tests whose declaration line was not added", () => {
    const res = analyzeSource(code, "x.test.ts", { addedLines: new Set([5, 6, 7]) });
    expect(res.testsFound).toBe(2);
    expect(res.newTests).toBe(1);
    expect(res.testsAnalyzed).toBe(1);
    expect(res.flags.map((f) => f.testLine)).toEqual([5]);
  });
  it("analyses everything when no line filter is given", () => {
    const res = analyzeSource(code, "x.test.ts");
    expect(res.newTests).toBe(2);
    expect(res.flags).toHaveLength(2);
  });
  it("a PR that only edits the body of an existing test adds no new tests", () => {
    const res = analyzeSource(code, "x.test.ts", { addedLines: new Set([3]) });
    expect(res.newTests).toBe(0);
    expect(res.flags).toEqual([]);
  });
  it("counts skipped tests separately and does not analyse them", () => {
    const res = analyzeSource(`it.skip("a", () => {});\nit("b", () => { expect(1).toBe(1); });`, "x.test.ts");
    expect(res).toMatchObject({ testsFound: 2, newTests: 2, testsAnalyzed: 1, testsSkipped: 1 });
  });
  it("reports unparseable files instead of crashing", () => {
    const res = analyzeSource(`it("x", () => {`, "broken.test.ts");
    expect(res.parseError).toBeTruthy();
    expect(res.flags).toEqual([]);
  });
});
