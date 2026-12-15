#!/usr/bin/env node
import { parseArgs } from "node:util";
import { writeFileSync } from "node:fs";
import { formatSummary, scanDiff } from "./scan/index.js";
import { mutateCandidate } from "./mutate/index.js";
import { loadCandidates, selectAndRun } from "./mutate/select.js";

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
`;

async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === "--help" || cmd === "-h") {
    process.stdout.write(USAGE);
    return cmd ? 0 : 1;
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
