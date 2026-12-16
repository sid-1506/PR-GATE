import { appendFileSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { scanDiff } from "../scan/index.js";
import { briefScan, computeVerdict, DEFAULT_THRESHOLD } from "../verdict.js";
import { Candidate, MutateOptions, MutationResult, mutateCandidate, resultPath } from "./index.js";
import { cloneDir, placeholderEnv } from "./workspace.js";

export interface BatchOptions extends MutateOptions {
  progressFile: string;
  threshold?: number;
  /** results/phase3-selection.json: PRs listed there keep their Phase 3 result. */
  phase3Selection?: string;
}

/**
 * Runs every candidate once, in candidates.json order. Resumable: a PR whose result file already carries a verdict is
 * left alone. Phase 3 results are reused as they are (and marked reusedFrom), except where a newer rule changes the
 * inputs of that run (a repo that now gets a placeholder env and whose Phase 3 run failed its tests): those re-run.
 */
export async function runBatch(cands: Candidate[], o: BatchOptions): Promise<void> {
  mkdirSync(dirname(o.progressFile), { recursive: true });
  const progress = (msg: string) => {
    const line = `${new Date().toISOString().slice(0, 19)}Z ${msg}`;
    appendFileSync(o.progressFile, line + "\n");
    o.log?.(msg);
  };
  const phase3 = new Set<string>();
  if (o.phase3Selection && existsSync(o.phase3Selection)) {
    for (const a of JSON.parse(readFileSync(o.phase3Selection, "utf8")).attempts ?? []) phase3.add(`${a.repo}#${a.pr}`);
  }
  progress(`batch start: ${cands.length} candidates, concurrency ${o.concurrency}, Stryker limit ${o.timeLimitMin} min/package`);
  let i = 0;
  for (const c of cands) {
    i++;
    const key = `${c.repo}#${c.pr_number}`;
    const out = resultPath(o.resultsDir, c);
    const prev: MutationResult | null = existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : null;
    if (prev?.verdict) { progress(`[${i}/${cands.length}] ${key} done earlier: ${prev.status} ${prev.verdict.verdict}`); continue; }

    let r: MutationResult | null = null;
    const envChanged = prev && prev.status === "skipped" && prev.skip?.code === "tests-fail-on-head"
      && placeholderEnv(c.repo).length > 0 && !(prev.placeholderEnv?.length);
    if (prev && phase3.has(key) && !envChanged) {
      r = { ...prev, reusedFrom: "phase3 (results/phase3-selection.json), reused as-is" };
      progress(`[${i}/${cands.length}] ${key} reusing Phase 3 result (${prev.status}${prev.skip ? `: ${prev.skip.code}` : ""})`);
    } else {
      if (envChanged) progress(`[${i}/${cands.length}] ${key} Phase 3 result predates the placeholder-env rule; re-running`);
      else progress(`[${i}/${cands.length}] ${key} running ...`);
      let attempt = 0;
      for (;;) {
        // Sleep guard: process.hrtime does not advance while macOS sleeps, Date.now() does. Every time limit in the
        // pipeline is wall-clock, so a run the machine slept through can hit a limit it never really used up.
        const wall0 = Date.now(), mono0 = process.hrtime.bigint();
        try {
          r = await mutateCandidate(c, { ...o, force: true });
        } catch (e) {
          // a crash in the harness itself: record it, never drop the PR
          progress(`[${i}/${cands.length}] ${key} HARNESS ERROR ${(e as Error).message}`);
          r = null as unknown as MutationResult;
          break;
        }
        const sleptMs = (Date.now() - wall0) - Number((process.hrtime.bigint() - mono0) / 1_000_000n);
        if (sleptMs < 60_000) break;
        attempt++;
        progress(`[${i}/${cands.length}] ${key} the machine slept ${Math.round(sleptMs / 60000)} min during this run; result discarded${attempt <= 3 ? ", re-running" : ", giving up for now (re-run the batch later)"}`);
        if (attempt > 3) { r = null as unknown as MutationResult; break; }
      }
      if (!r) {
        // leave no verdict behind, so a later resume picks this PR up again
        if (existsSync(out)) unlinkSync(out);
        continue;
      }
    }

    // weak-assertion scan of the same PR (git-only, no install needed)
    try {
      r.scan = briefScan(scanDiff(cloneDir(c.repo), c.base_sha, c.head_sha));
    } catch (e) {
      r.scan = { newTests: 0, analysed: 0, flags: [], error: (e as Error).message.slice(0, 300) };
    }
    r.verdict = computeVerdict(r, r.scan?.error ? undefined : r.scan, o.threshold ?? DEFAULT_THRESHOLD);
    writeFileSync(out, JSON.stringify(r, null, 2) + "\n");
    const m = r.mutation;
    progress(`[${i}/${cands.length}] ${key} ${r.status}${r.skip ? ` (${r.skip.code})` : ""}${m && r.status === "ran" ? ` score ${m.score}% ${m.killed + m.timeout}/${m.generated - m.compileError - m.runtimeError - m.ignored}` : ""} flags ${r.scan?.flags.length ?? "?"} -> ${r.verdict.verdict}`);
  }
  progress("batch done");
}

export function batchStatus(progressFile: string, resultsDir: string, cands: Candidate[]): string {
  const done = cands.filter((c) => {
    const p = resultPath(resultsDir, c);
    return existsSync(p) && JSON.parse(readFileSync(p, "utf8")).verdict;
  });
  const lines = existsSync(progressFile) ? readFileSync(progressFile, "utf8").trim().split("\n") : [];
  const last = lines[lines.length - 1] ?? "(no progress yet)";
  return `${done.length}/${cands.length} done | last: ${last}`;
}

export { join };
