import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { git, mergeBase } from "../scan/git.js";
import { run } from "./proc.js";
import { sourceChanges } from "./changed-lines.js";
import { addCounts, emptyCounts, runStryker, strykerError, strykerVersion } from "./stryker.js";
import { MutationCounts, MutationResult, PackageRun, SkipCode, Survivor } from "./types.js";
import { WORK, placeholderEnv, removeTree, buildEnv, buildWorkspaceDeps, detectPackageManager, detectRunner, installDeps, nearestPackageDir, nodePath, prepareWorktree, requiredNodeMajor } from "./workspace.js";

export * from "./types.js";
export { sourceChanges } from "./changed-lines.js";

export interface Candidate {
  repo: string; pr_number: number; agent: string; url: string; base_sha: string; head_sha: string;
}

export interface MutateOptions {
  concurrency: number;
  timeLimitMin: number;
  /** Where results/<repo>-<pr>.json is written. */
  resultsDir: string;
  /** Re-run even if a result file exists. */
  force?: boolean;
  /** Remove the worktree afterwards (keeps disk use down in batch runs). */
  cleanup?: boolean;
  log?: (msg: string) => void;
}

export const resultPath = (dir: string, c: Candidate) => join(dir, `${c.repo.replace("/", "__")}-${c.pr_number}.json`);

/** Reads a test-run report written by vitest (--reporter=json) or jest (--json). */
function readTestReport(file: string, root: string): { total: number; suites: number; passed: number; failed: number; failedFiles: string[] } | null {
  if (!existsSync(file)) return null;
  try {
    const j = JSON.parse(readFileSync(file, "utf8"));
    const failedFiles = ((j.testResults ?? []) as { name: string; status: string }[])
      .filter((t) => t.status === "failed").map((t) => relative(root, t.name));
    return { total: j.numTotalTests, suites: j.numTotalTestSuites, passed: j.numPassedTests, failed: j.numFailedTests, failedFiles };
  } catch { return null; }
}

export async function mutateCandidate(c: Candidate, o: MutateOptions): Promise<MutationResult> {
  const log = o.log ?? (() => undefined);
  const out = resultPath(o.resultsDir, c);
  if (!o.force && existsSync(out)) {
    log(`[${c.repo}#${c.pr_number}] result exists, skipping (use --force to redo)`);
    return JSON.parse(readFileSync(out, "utf8"));
  }
  const t0 = Date.now();
  const logDir = resolve(WORK, "logs", `${c.repo.replace("/", "__")}-${c.pr_number}`);
  rmSync(logDir, { recursive: true, force: true }); // fresh logs for a fresh run
  mkdirSync(logDir, { recursive: true });
  const base: MutationResult = {
    tool: "pr-gate", kind: "mutation", repo: c.repo, pr: c.pr_number, agent: c.agent, url: c.url, head: c.head_sha, base: c.base_sha,
    mergeBase: "", status: "skipped", timings: { installMs: null, buildMs: null, testMs: null, mutationMs: null, totalMs: 0 },
    packages: [], mutation: null, survivors: [], noCoverage: [],
    settings: { concurrency: o.concurrency, timeLimitMin: o.timeLimitMin, strykerVersion: strykerVersion() }, finishedAt: "",
  };
  const finish = (r: MutationResult, code?: SkipCode, detail?: string): MutationResult => {
    if (code) { r.status = "skipped"; r.skip = { code, detail: detail ?? "" }; }
    r.timings.totalMs = Date.now() - t0;
    r.finishedAt = new Date().toISOString();
    mkdirSync(o.resultsDir, { recursive: true });
    writeFileSync(out, JSON.stringify(r, null, 2) + "\n");
    log(`[${c.repo}#${c.pr_number}] ${r.status}${r.skip ? ` (${r.skip.code}: ${r.skip.detail})` : ""}`);
    return r;
  };

  // 1. fetch + worktree at head
  let tree: string;
  try {
    tree = prepareWorktree(c.repo, c.pr_number, c.head_sha);
    const clone = join(WORK, c.repo.replace("/", "__"));
    base.mergeBase = mergeBase(clone, c.base_sha, c.head_sha);
  } catch (e) {
    return finish(base, "fetch-failed", (e as Error).message.slice(0, 300));
  }
  const cleanup = () => { if (o.cleanup) removeTree(c.repo, tree); };
  base.placeholderEnv = placeholderEnv(c.repo);
  let sk: Skip;
  try {
    sk = await analyzeTree(base, { tree, head: c.head_sha, label: `${c.repo}#${c.pr_number}`, logDir, concurrency: o.concurrency, timeLimitMin: o.timeLimitMin, log });
  } finally {
    cleanup();
  }
  return sk ? finish(base, sk.code, sk.detail) : finish(base);
}

/** Where the pipeline runs: a worktree at the PR head (batch) or the job's own checkout (GitHub Action). */
export interface TreeContext {
  tree: string;
  head: string;
  label: string;
  logDir: string;
  concurrency: number;
  timeLimitMin: number;
  log: (msg: string) => void;
}

type Skip = { code: SkipCode; detail: string } | null;

/**
 * Steps 2-6: static gate, install, workspace build, tests on head, Stryker on the changed lines.
 * Fills `base` in place; returns the skip reason, or null when the mutation run completed.
 */
export async function analyzeTree(base: MutationResult, ctx: TreeContext): Promise<Skip> {
  const { tree, head, label, logDir, log } = ctx;
  const o = { concurrency: ctx.concurrency, timeLimitMin: ctx.timeLimitMin };
  const skip = (code: SkipCode, detail: string): Skip => ({ code, detail });
  // 2. static gate: real logic lines
  const changes = sourceChanges(tree, base.mergeBase, head);
  const logicLines = changes.reduce((n, f) => n + f.logic.length, 0);
  base.logicLines = logicLines;
  base.changedSourceFiles = changes.map((f) => f.file);
  if (logicLines < 3) { return skip("no-logic-lines", `${logicLines} logic line(s) in ${changes.length} changed source file(s)`); }

  // 3. install
  const major = requiredNodeMajor(tree);
  base.node = `v${major}`;
  log(`[${label}] installing dependencies (node ${major}) ...`);
  let inst;
  try { inst = await installDeps(tree, major, join(logDir, "install.log")); }
  catch (e) { return skip("install-failed", (e as Error).message); }
  base.timings.installMs = inst.ms;
  base.timings.installReused = inst.reused;
  if (inst.reused) log(`[${label}] reused earlier install (${(inst.ms / 1000).toFixed(1)}s when it ran)`);
  base.packageManager = inst.pm;
  if (!inst.ok) { return skip("install-failed", `${inst.pm}: ${inst.detail} (see logs)`); }
  const env = buildEnv(major, Object.fromEntries((base.placeholderEnv ?? []).map((p) => [p.name, p.value])));
  const nodeBinary = nodePath(major);

  // 4. group changed files by package, find runners
  const byPkg = new Map<string, typeof changes>();
  const unmutated: string[] = [];
  for (const ch of changes) {
    const dir = nearestPackageDir(tree, ch.file);
    if (!dir) { unmutated.push(ch.file); continue; }
    byPkg.set(dir, [...(byPkg.get(dir) ?? []), ch]);
  }
  const plans = [...byPkg].flatMap(([dir, files]) => {
    const runner = detectRunner(dir, tree);
    if (!runner) { unmutated.push(...files.map((f) => f.file)); return []; }
    return [{ dir, files, runner }];
  });
  base.unmutatedFiles = unmutated;
  if (plans.length === 0) { return skip("no-runner", "no vitest or jest found for the package(s) with changed source"); }

  // 5a. build the workspace packages each tested package imports (CI does this before running tests)
  let buildMs = 0;
  for (const p of plans) {
    const rel = relative(tree, p.dir) || ".";
    log(`[${label}] building workspace dependencies of ${rel} ...`);
    const b = await buildWorkspaceDeps(tree, p.dir, detectPackageManager(tree).pm, env, join(logDir, "build.log"));
    buildMs += b.ms;
    base.timings.buildMs = buildMs;
    if (!b.ok) { return skip("install-failed", `${rel}: ${b.detail} (see logs)`); }
  }

  // 5b. run existing tests on head, per package
  let testMs = 0;
  const noTestPkgs: string[] = [];
  for (const p of plans) {
    const rel = relative(tree, p.dir) || ".";
    const rep = join(logDir, `tests-${rel.replace(/\W+/g, "_")}.json`);
    const args = p.runner.runner === "vitest"
      ? [p.runner.binPath, "run", "--reporter=json", `--outputFile=${rep}`]
      : [p.runner.binPath, "--ci", "--maxWorkers=2", "--json", `--outputFile=${rep}`];
    log(`[${label}] running existing tests in ${rel} (${p.runner.runner} ${p.runner.version}) ...`);
    let r = await run(nodeBinary, args, { cwd: p.dir, env, timeoutMs: 10 * 60_000, logFile: join(logDir, "tests.log") });
    testMs += r.ms;
    let t = readTestReport(rep, p.dir);
    let retried = false;
    if ((r.code !== 0 || r.timedOut) && !(t && t.total === 0 && t.suites === 0)) {
      // one retry, as CI commonly does, so a crash/flake on this machine does not count against the PR
      log(`[${label}] tests failed, retrying once ...`);
      retried = true;
      r = await run(nodeBinary, args, { cwd: p.dir, env, timeoutMs: 10 * 60_000, logFile: join(logDir, "tests.log") });
      testMs += r.ms;
      t = readTestReport(rep, p.dir);
    }
    if (t && t.total === 0 && t.suites === 0) {
      // the package that owns the changed code has no test files at all: nothing to run, nothing can kill a mutant
      unmutated.push(...p.files.map((f) => f.file));
      noTestPkgs.push(rel);
      continue;
    }
    const pr: PackageRun = {
      dir: rel, runner: p.runner.runner, runnerVersion: p.runner.version, changedSourceFiles: p.files.map((f) => f.file),
      mutateRanges: [], tests: { total: t?.total ?? null, passed: t?.passed ?? null, failed: t?.failed ?? null, exitCode: r.code, retried }, mutation: null,
    };
    base.packages.push(pr);
    if (r.code !== 0 || r.timedOut) {
      base.timings.testMs = testMs;
      return skip("tests-fail-on-head", `${rel}: ${r.timedOut ? "timed out after 10 min" : `exit ${r.code}`}, ${t ? `${t.failed} failed of ${t.total}; failing files: ${t.failedFiles.slice(0, 4).join(", ")}${t.failedFiles.length > 4 ? ", ..." : ""}` : "no report"}`);
    }
  }
  base.timings.testMs = testMs;
  const testedPlans = plans.filter((p) => !noTestPkgs.includes(relative(tree, p.dir) || "."));
  if (testedPlans.length === 0) {
    return skip("no-runner", `no test files in the package(s) that own the changed code: ${noTestPkgs.join(", ")}`);
  }

  // 6. mutate changed lines only, per package
  let mutationMs = 0;
  let total: MutationCounts = emptyCounts();
  const survivors: Survivor[] = [], noCov: Survivor[] = [];
  for (const p of testedPlans) {
    const rel = relative(tree, p.dir) || ".";
    const ranges = p.files.flatMap((f) => f.ranges.map(([a, b]) => `${relative(p.dir, join(tree, f.file))}:${a}-${b}`));
    const pr = base.packages.find((x) => x.dir === rel)!;
    pr.mutateRanges = ranges;
    log(`[${label}] Stryker on ${ranges.length} range(s) in ${rel} (concurrency ${o.concurrency}) ...`);
    const s = await runStryker({
      pkgDir: p.dir, pkgRel: rel, tree, runner: p.runner, node: nodeBinary, ranges, concurrency: o.concurrency, timeLimitMs: o.timeLimitMin * 60_000,
      env, outDir: join(logDir, `stryker-${rel.replace(/\W+/g, "_")}`), logFile: join(logDir, "stryker.log"),
    });
    mutationMs += s.ms;
    base.timings.mutationMs = mutationMs;
    if (s.timedOut) { return skip("mutation-time-limit", `${rel}: exceeded ${o.timeLimitMin} min, partial results discarded`); }
    if (!s.ok || !s.counts) { return skip("stryker-failed", `${rel}: Stryker exit ${s.exitCode}: ${strykerError(join(logDir, "stryker.log")) || "no report"}`); }
    pr.mutation = s.counts;
    total = addCounts(total, s.counts);
    survivors.push(...s.survivors);
    noCov.push(...s.noCoverage);
  }
  base.timings.mutationMs = mutationMs;
  base.mutation = total;
  base.survivors = survivors;
  base.noCoverage = noCov;
  if (total.generated < 3) { return skip("fewer-than-3-mutants", `Stryker generated ${total.generated} mutant(s) on the changed lines`); }
  base.status = "ran";
  return null;
}


export { git };
