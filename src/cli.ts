#!/usr/bin/env node
import { parseArgs } from "node:util";
import { writeFileSync } from "node:fs";
import { formatSummary, scanDiff } from "./scan/index.js";
import { mutateCandidate } from "./mutate/index.js";
import { loadCandidates, selectAndRun } from "./mutate/select.js";
import { batchStatus, runBatch } from "./mutate/batch.js";
import { DEFAULT_THRESHOLD } from "./verdict.js";
import { renderComment, runGate } from "./gate.js";
import { writeReports } from "./report/index.js";

const USAGE = `pr-gate <command>

Commands:
  scan --repo <path> --base <sha> --head <sha> [--out <file>] [--quiet]
      Flag weak assertions in the test code added between <base> and <head>.
      JSON goes to stdout (or --out), the readable summary goes to stderr.

  mutate --candidates <file> --pr <owner/repo#N> [--results <dir>] [--concurrency <n>] [--time-limit <min>] [--force] [--cleanup]
      Install, run the repo's tests on the PR head, then run Stryker on the changed lines only.
      Writes <results>/<owner>__<repo>-<N>.json (skips are recorded with a reason, never hidden).

  mutate-select --candidates <file> [--results <dir>] [--concurrency <n>] [--time-limit <min>] [--per-agent <n>] [--max-per-repo <n>]
      Apply the Phase 3 selection rule (docs/phase3-selection.md): per agent, first PR that passes every gate.

  batch --candidates <file> [--results <dir>] [--progress <file>] [--concurrency <n>] [--time-limit <min>] [--threshold <pct>] [--keep-trees]
      Run every candidate (resumable), add the weak-assertion scan and the verdict to each result file.

  gate --base <sha> [--repo <dir>] [--head <sha>] [--threshold <pct>] [--concurrency <n>] [--time-limit <min>] [--out-json <f>] [--out-md <f>]
      Both checks on the current checkout (what the GitHub Action runs). Exit 1 when the verdict is RED.

  report --candidates <file> [--results <dir>] [--md <file>]
      Write results/summary.csv, results/summary.json, results/report.html and REPORT.md from the result files.

  batch-status --candidates <file> [--results <dir>] [--progress <file>]
      One status line for a running or finished batch.
`;

async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === "--help" || cmd === "-h") {
    process.stdout.write(USAGE);
    return cmd ? 0 : 1;
  }
  if (cmd === "report") {
    const { values } = parseArgs({ args: rest, options: { candidates: { type: "string" }, results: { type: "string", default: "results" }, md: { type: "string", default: "REPORT.md" } } });
    if (!values.candidates) { process.stderr.write("report needs --candidates\n"); return 1; }
    const a = writeReports(values.candidates, values.results!, values.md!);
    process.stdout.write(`attempted ${a.attempted} | skipped ${a.skipped} ${JSON.stringify(a.skippedByReason)} | ran ${a.ran} | RED ${a.red} GREEN ${a.green}\n`);
    return 0;
  }
  if (cmd === "gate") {
    const { values } = parseArgs({
      args: rest,
      options: {
        base: { type: "string" }, head: { type: "string" }, repo: { type: "string", default: "." },
        threshold: { type: "string", default: String(DEFAULT_THRESHOLD) }, concurrency: { type: "string", default: "2" },
        "time-limit": { type: "string", default: "15" }, "out-json": { type: "string" }, "out-md": { type: "string" },
      },
    });
    if (!values.base) { process.stderr.write("gate needs --base <sha>\n"); return 1; }
    const log = (m: string) => process.stderr.write(`[${new Date().toISOString().slice(11, 19)}] ${m}\n`);
    const r = await runGate({
      repoDir: values.repo!, base: values.base, head: values.head, threshold: Number(values.threshold),
      concurrency: Number(values.concurrency), timeLimitMin: Number(values["time-limit"]), log,
    });
    const md = renderComment(r);
    if (values["out-json"]) writeFileSync(values["out-json"], JSON.stringify(r, null, 2) + "\n");
    if (values["out-md"]) writeFileSync(values["out-md"], md);
    process.stdout.write(md);
    return r.verdict?.verdict === "RED" ? 1 : 0;
  }
  if (cmd === "batch" || cmd === "batch-status") {
    const { values } = parseArgs({
      args: rest,
      options: {
        candidates: { type: "string" }, results: { type: "string", default: "results" },
        progress: { type: "string", default: ".work/logs/batch-progress.log" },
        concurrency: { type: "string", default: "2" }, "time-limit": { type: "string", default: "15" },
        threshold: { type: "string", default: String(DEFAULT_THRESHOLD) }, "keep-trees": { type: "boolean", default: false },
      },
    });
    if (!values.candidates) { process.stderr.write(`${cmd} needs --candidates\n`); return 1; }
    const all = loadCandidates(values.candidates);
    if (cmd === "batch-status") { process.stdout.write(batchStatus(values.progress!, values.results!, all) + "\n"); return 0; }
    const log = (m: string) => process.stderr.write(`[${new Date().toISOString().slice(11, 19)}] ${m}\n`);
    await runBatch(all, {
      concurrency: Number(values.concurrency), timeLimitMin: Number(values["time-limit"]), resultsDir: values.results!,
      cleanup: !values["keep-trees"], log, progressFile: values.progress!, threshold: Number(values.threshold),
      phase3Selection: `${values.results}/phase3-selection.json`,
    });
    return 0;
  }
  if (cmd === "mutate" || cmd === "mutate-select") {
    const { values } = parseArgs({
      args: rest,
      options: {
        candidates: { type: "string" }, pr: { type: "string" }, results: { type: "string", default: "results" },
        concurrency: { type: "string", default: "2" }, "time-limit": { type: "string", default: "15" },
        "per-agent": { type: "string", default: "1" }, "max-per-repo": { type: "string", default: "2" },
        force: { type: "boolean", default: false }, cleanup: { type: "boolean", default: false },
      },
    });
    if (!values.candidates) { process.stderr.write(`${cmd} needs --candidates\n`); return 1; }
    const all = loadCandidates(values.candidates);
    const log = (m: string) => process.stderr.write(`[${new Date().toISOString().slice(11, 19)}] ${m}\n`);
    const opts = {
      concurrency: Number(values.concurrency), timeLimitMin: Number(values["time-limit"]), resultsDir: values.results!,
      force: values.force, cleanup: values.cleanup, log,
    };
    if (cmd === "mutate") {
      const m = /^(.+)#(\d+)$/.exec(values.pr ?? "");
      if (!m) { process.stderr.write("--pr must look like owner/repo#123\n"); return 1; }
      const c = all.find((x) => x.repo === m[1] && x.pr_number === Number(m[2]));
      if (!c) { process.stderr.write(`${values.pr} is not in ${values.candidates}\n`); return 1; }
      const r = await mutateCandidate(c, opts);
      process.stdout.write(JSON.stringify({ status: r.status, skip: r.skip, timings: r.timings, mutation: r.mutation }, null, 2) + "\n");
      return 0;
    }
    const { selected, attempts } = await selectAndRun(all, { ...opts, maxPerRepo: Number(values["max-per-repo"]), perAgent: Number(values["per-agent"]) });
    process.stdout.write(JSON.stringify({ selected: selected.map((s) => `${s.repo}#${s.pr}`), attempts }, null, 2) + "\n");
    return 0;
  }
  if (cmd !== "scan") {
    process.stderr.write(`unknown command: ${cmd}\n\n${USAGE}`);
    return 1;
  }
  const { values } = parseArgs({
    args: rest,
    options: {
      repo: { type: "string" }, base: { type: "string" }, head: { type: "string" },
      out: { type: "string" }, quiet: { type: "boolean", default: false },
    },
  });
  if (!values.repo || !values.base || !values.head) {
    process.stderr.write("scan needs --repo, --base and --head\n");
    return 1;
  }
  const result = scanDiff(values.repo, values.base, values.head);
  const json = JSON.stringify(result, null, 2) + "\n";
  if (values.out) writeFileSync(values.out, json);
  else process.stdout.write(json);
  if (!values.quiet) process.stderr.write(formatSummary(result) + "\n");
  return 0;
}

main(process.argv.slice(2)).then(
  (code) => { process.exitCode = code; },
  (e) => { process.stderr.write(`pr-gate: ${(e as Error).message}\n`); process.exitCode = 2; },
);
