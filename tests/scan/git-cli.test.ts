import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseUnifiedZero } from "../../src/scan/git.js";
import { scanDiff } from "../../src/scan/index.js";

describe("parseUnifiedZero", () => {
  it("collects added line numbers per new file path", () => {
    const diff = [
      "diff --git a/a.test.ts b/a.test.ts", "--- a/a.test.ts", "+++ b/a.test.ts",
      "@@ -3,0 +4,2 @@ foo", "+x", "+y",
      "@@ -10 +12 @@", "-old", "+new",
      "@@ -20,2 +22,0 @@", "-gone", "-gone2",
      "diff --git a/b.ts b/b.ts", "--- /dev/null", "+++ b/b.ts", "@@ -0,0 +1,3 @@", "+1", "+2", "+3",
    ].join("\n");
    const r = parseUnifiedZero(diff);
    expect(r.map((x) => x.path)).toEqual(["a.test.ts", "b.ts"]);
    expect([...r[0].added]).toEqual([4, 5, 12]);
    expect([...r[1].added]).toEqual([1, 2, 3]);
  });
});

describe("scanDiff on a real git repo", () => {
  let dir: string;
  const g = (...a: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { encoding: "utf8" }).trim();
  let base = "";
  let head = "";
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "pr-gate-scan-"));
    g("init", "-q", "-b", "main");
    mkdirSync(join(dir, "src"));
    writeFileSync(join(dir, "src", "old.test.ts"), `it("old weak", () => {\n  expect(a()).toBeDefined();\n});\n`);
    writeFileSync(join(dir, "src", "lib.ts"), "export const a = () => 1;\n");
    g("add", "-A"); g("commit", "-q", "-m", "base");
    base = g("rev-parse", "HEAD");
    g("checkout", "-q", "-b", "feature");
    writeFileSync(join(dir, "src", "old.test.ts"), `it("old weak", () => {\n  expect(a()).toBeDefined();\n});\n\nit("new smoke", () => {\n  a();\n});\n`);
    writeFileSync(join(dir, "src", "new.test.ts"), `it("new tautology", () => {\n  const v = 1;\n  expect(v).toBe(v);\n});\n`);
    writeFileSync(join(dir, "src", "lib.ts"), "export const a = () => 2;\n");
    g("add", "-A"); g("commit", "-q", "-m", "feature");
    head = g("rev-parse", "HEAD");
    g("checkout", "-q", "main");
    writeFileSync(join(dir, "src", "unrelated.test.ts"), `it("later on main", () => { run(); });\n`);
    g("add", "-A"); g("commit", "-q", "-m", "main moves on");
    base = g("rev-parse", "HEAD"); // base has advanced past the merge-base: only the PR's own changes may be scanned
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("flags only tests added by the PR, relative to the merge-base", () => {
    const r = scanDiff(dir, base, head);
    expect(r.summary.testFilesScanned).toBe(2);
    expect(r.flags.map((f) => `${f.file}:${f.line}:${f.rule}`).sort()).toEqual([
      "src/new.test.ts:3:tautology",
      "src/old.test.ts:5:no-assertion",
    ]);
    expect(r.summary.newTests).toBe(2);
    expect(r.summary.testsFlagged).toBe(2);
    expect(r.summary.byRule.tautology).toBe(1);
    expect(r.summary.byRule["skipped-test"]).toBe(0);
  });

  it("CLI prints JSON on stdout and a summary on stderr", () => {
    const cli = join(__dirname, "..", "..", "src", "cli.ts");
    const out = execFileSync(join(__dirname, "..", "..", "node_modules", ".bin", "tsx"), [cli, "scan", "--repo", dir, "--base", base, "--head", head], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    const json = JSON.parse(out);
    expect(json.summary.totalFlags).toBe(2);
    expect(json.flags[0]).toHaveProperty("rule");
  });
});
