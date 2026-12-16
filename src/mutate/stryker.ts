import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "./proc.js";
import { MutationCounts, Survivor } from "./types.js";
import { RunnerInfo, WORK } from "./workspace.js";

/**
 * Stryker is NOT a dependency of pr-gate itself. It is pinned in tools/stryker/, installed once into .work/stryker-kit,
 * and cloned into each repo under test as `.pr-gate-stryker/node_modules`. Living inside the repo, Stryker and its runner
 * plugin resolve the repo's own vitest / jest / typescript, exactly as with a normal project install, and the repo's
 * lockfile is never touched.
 */
const KIT_SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "tools", "stryker");
const KIT = join(WORK, "stryker-kit");
export const KIT_DIR_IN_TREE = ".pr-gate-stryker";

export function strykerVersion(): string {
  return JSON.parse(readFileSync(join(KIT_SRC, "package.json"), "utf8")).dependencies["@stryker-mutator/core"];
}

export async function ensureKit(env: NodeJS.ProcessEnv, logFile: string): Promise<void> {
  if (existsSync(join(KIT, "node_modules", "@stryker-mutator", "core", "package.json"))) return;
  mkdirSync(KIT, { recursive: true });
  for (const f of ["package.json", "package-lock.json", ".npmrc"]) copyFileSync(join(KIT_SRC, f), join(KIT, f));
  const r = await run("npm", ["ci", "--no-audit", "--no-fund"], { cwd: KIT, env, timeoutMs: 10 * 60_000, logFile });
  if (r.code !== 0) throw new Error("could not install the pinned Stryker kit (see log)");
}

/**
 * Copy-on-write clone of the kit into the tested package's directory (instant on APFS, plain copy elsewhere).
 * Placed in the package (not the repo root) so the runner plugin's own `import "vitest/node"` walks up into
 * the package's node_modules, where pnpm puts the package's own vitest.
 */
export function placeKit(pkgDir: string): string {
  const dest = join(pkgDir, KIT_DIR_IN_TREE, "node_modules");
  if (!existsSync(join(dest, "@stryker-mutator", "core"))) {
    mkdirSync(dirname(dest), { recursive: true });
    // macOS: clone-on-write copy (fast, no extra disk); elsewhere a plain recursive copy
    if (process.platform === "darwin") {
      try { execFileSync("cp", ["-cR", join(KIT, "node_modules"), dest], { stdio: "ignore" }); return dest; } catch { /* fall through */ }
    }
    execFileSync("cp", ["-R", join(KIT, "node_modules"), dest]);
  }
  return dest;
}

export interface StrykerRun {
  ok: boolean;
  timedOut: boolean;
  ms: number;
  exitCode: number | null;
  counts: MutationCounts | null;
  survivors: Survivor[];
  noCoverage: Survivor[];
  reportFile: string;
}

interface RawMutant {
  mutatorName: string;
  replacement?: string;
  status: string;
  location: { start: { line: number; column: number }; end: { line: number; column: number } };
}
interface RawReport { files: Record<string, { source: string; mutants: RawMutant[] }> }

export function emptyCounts(): MutationCounts {
  return { generated: 0, killed: 0, survived: 0, noCoverage: 0, timeout: 0, compileError: 0, runtimeError: 0, ignored: 0, score: null };
}

export function score(c: MutationCounts): number | null {
  const valid = c.killed + c.timeout + c.survived + c.noCoverage;
  return valid === 0 ? null : Math.round(((c.killed + c.timeout) / valid) * 10000) / 100;
}

export function addCounts(a: MutationCounts, b: MutationCounts): MutationCounts {
  const out = emptyCounts();
  for (const k of ["generated", "killed", "survived", "noCoverage", "timeout", "compileError", "runtimeError", "ignored"] as const) out[k] = a[k] + b[k];
  out.score = score(out);
  return out;
}

/** Cut `source` between two (1-based line, 1-based column) positions as Stryker reports them. */
function slice(lines: string[], loc: RawMutant["location"]): string {
  const { start, end } = loc;
  if (start.line === end.line) return (lines[start.line - 1] ?? "").slice(start.column - 1, end.column - 1);
  const out = [(lines[start.line - 1] ?? "").slice(start.column - 1)];
  for (let l = start.line + 1; l < end.line; l++) out.push(lines[l - 1] ?? "");
  out.push((lines[end.line - 1] ?? "").slice(0, end.column - 1));
  return out.join("\n");
}

export function parseReport(reportFile: string, pkgRelativeToRepo: string): { counts: MutationCounts; survivors: Survivor[]; noCoverage: Survivor[] } {
  const raw = JSON.parse(readFileSync(reportFile, "utf8")) as RawReport;
  const counts = emptyCounts();
  const survivors: Survivor[] = [];
  const noCoverage: Survivor[] = [];
  for (const [file, data] of Object.entries(raw.files)) {
    const lines = data.source.split("\n");
    for (const m of data.mutants) {
      counts.generated++;
      switch (m.status) {
        case "Killed": counts.killed++; break;
        case "Timeout": counts.timeout++; break;
        case "Survived": counts.survived++; break;
        case "NoCoverage": counts.noCoverage++; break;
        case "CompileError": counts.compileError++; break;
        case "RuntimeError": counts.runtimeError++; break;
        default: counts.ignored++;
      }
      if (m.status !== "Survived" && m.status !== "NoCoverage") continue;
      const original = slice(lines, m.location);
      const replacement = m.replacement ?? "";
      const l0 = lines[m.location.start.line - 1] ?? "";
      const mutatedLine =
        m.location.start.line === m.location.end.line
          ? l0.slice(0, m.location.start.column - 1) + replacement + l0.slice(m.location.end.column - 1)
          : l0.slice(0, m.location.start.column - 1) + replacement;
      (m.status === "Survived" ? survivors : noCoverage).push({
        file: join(pkgRelativeToRepo, file), line: m.location.start.line, endLine: m.location.end.line,
        mutator: m.mutatorName, original, replacement, originalLine: l0, mutatedLine, status: m.status,
      });
    }
  }
  counts.score = score(counts);
  const byPos = (a: Survivor, b: Survivor) => a.file.localeCompare(b.file) || a.line - b.line;
  return { counts, survivors: survivors.sort(byPos), noCoverage: noCoverage.sort(byPos) };
}

/** Broken symlinks (e.g. `.env -> ../../.env` that only exists in CI) make Stryker's sandbox copy fail; they carry no content, so skip them. */
export function brokenSymlinks(dir: string, rel = ""): string[] {
  const out: string[] = [];
  for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
    if (["node_modules", ".git", ".stryker-tmp", KIT_DIR_IN_TREE, "dist", ".next", ".turbo"].includes(e.name)) continue;
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isSymbolicLink()) { if (!existsSync(join(dir, r))) out.push(`/${r}`); }
    else if (e.isDirectory() && out.length < 200) out.push(...brokenSymlinks(dir, r));
  }
  return out;
}

/** First ERROR line Stryker logged, for a readable skip reason. */
export function strykerError(logFile: string): string {
  try {
    const lines = readFileSync(logFile, "utf8").replace(/\x1b\[[0-9;]*m/g, "").split("\n");
    const l = lines.reverse().find((x) => / ERROR /.test(x));
    return l ? l.replace(/^.*? ERROR \S+ /, "").slice(0, 200) : "";
  } catch { return ""; }
}

export async function runStryker(opts: {
  pkgDir: string; pkgRel: string; tree: string; runner: RunnerInfo; node: string; ranges: string[]; concurrency: number;
  timeLimitMs: number; env: NodeJS.ProcessEnv; outDir: string; logFile: string;
}): Promise<StrykerRun> {
  mkdirSync(opts.outDir, { recursive: true });
  const reportFile = resolve(opts.outDir, "mutation.json");
  rmSync(reportFile, { force: true });
  const config: Record<string, unknown> = {
    testRunner: opts.runner.runner,
    plugins: [`@stryker-mutator/${opts.runner.runner}-runner`],
    mutate: opts.ranges,
    concurrency: opts.concurrency,
    coverageAnalysis: "perTest",
    reporters: ["json", "clear-text"],
    jsonReporter: { fileName: reportFile },
    clearTextReporter: { allowColor: false, logTests: false, maxTestsToLog: 0 },
    timeoutMS: 15000,
    timeoutFactor: 2,
    // Stryker's default is 5 min. Large suites with perTest coverage (better-auth core: ~1,450 tests) need longer for
    // the initial run; 12 min stays inside the 15-min per-package limit. Every dry run that finished did so in < 5 min.
    dryRunTimeoutMinutes: 12,
    tempDirName: ".stryker-tmp",
    cleanTempDir: true,
    inPlace: false,
    ignorePatterns: [KIT_DIR_IN_TREE, ".pr-gate-installed", ...brokenSymlinks(opts.pkgDir)],
    allowConsoleColors: false,
    disableTypeChecks: false,
    // The repo's own test config is used unchanged.
    ...(opts.runner.runner === "vitest" ? { vitest: {} } : { jest: { enableFindRelatedTests: true } }),
  };
  const cfgFile = resolve(opts.outDir, "stryker.config.json");
  writeFileSync(cfgFile, JSON.stringify(config, null, 2));
  await ensureKit(opts.env, opts.logFile);
  const kitModules = placeKit(opts.pkgDir);
  const corePkg = join(kitModules, "@stryker-mutator", "core", "package.json");
  const binField = JSON.parse(readFileSync(corePkg, "utf8")).bin;
  const strykerBin = join(dirname(corePkg), typeof binField === "string" ? binField : binField.stryker);
  const r = await run(opts.node, [strykerBin, "run", cfgFile], {
    cwd: opts.pkgDir, env: opts.env, timeoutMs: opts.timeLimitMs, logFile: opts.logFile,
  });
  let counts: MutationCounts | null = null;
  let survivors: Survivor[] = [], noCoverage: Survivor[] = [];
  if (existsSync(reportFile)) {
    const p = parseReport(reportFile, opts.pkgRel);
    counts = p.counts; survivors = p.survivors; noCoverage = p.noCoverage;
  }
  return { ok: r.code === 0 && counts !== null, timedOut: r.timedOut, ms: r.ms, exitCode: r.code, counts, survivors, noCoverage, reportFile };
}
