import { mkdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { git, mergeBase } from "./scan/git.js";
import { scanDiff } from "./scan/index.js";
import { analyzeTree } from "./mutate/index.js";
import { strykerVersion } from "./mutate/stryker.js";
import type { MutationResult, Survivor } from "./mutate/types.js";
import { WORK } from "./mutate/workspace.js";
import { briefScan, computeVerdict, DEFAULT_THRESHOLD, WEAK_FLAG_LIMIT } from "./verdict.js";

export interface GateOptions {
  repoDir: string;
  base: string;
  head?: string;
  threshold?: number;
  concurrency?: number;
  timeLimitMin?: number;
  log?: (m: string) => void;
}

/** Both checks on the current checkout (what the GitHub Action runs). */
export async function runGate(o: GateOptions): Promise<MutationResult> {
  const log = o.log ?? (() => undefined);
  const tree = git(resolve(o.repoDir), ["rev-parse", "--show-toplevel"]).trim();
  const head = git(tree, ["rev-parse", o.head ?? "HEAD"]).trim();
  const mb = mergeBase(tree, o.base, head);
  const t0 = Date.now();
  const logDir = join(WORK, "logs", "gate");
  rmSync(logDir, { recursive: true, force: true });
  mkdirSync(logDir, { recursive: true });
  const repo = process.env.GITHUB_REPOSITORY ?? "local";
  const pr = Number(process.env.PR_GATE_PR_NUMBER ?? 0);
  const r: MutationResult = {
    tool: "pr-gate", kind: "mutation", repo, pr, agent: "", url: pr ? `https://github.com/${repo}/pull/${pr}` : "",
    head, base: o.base, mergeBase: mb, status: "skipped",
    timings: { installMs: null, buildMs: null, testMs: null, mutationMs: null, totalMs: 0 },
    packages: [], mutation: null, survivors: [], noCoverage: [],
    settings: { concurrency: o.concurrency ?? 2, timeLimitMin: o.timeLimitMin ?? 15, strykerVersion: strykerVersion() }, finishedAt: "",
  };
  log(`weak-assertion scan ${mb.slice(0, 10)}..${head.slice(0, 10)}`);
  r.scan = briefScan(scanDiff(tree, o.base, head));
  const skip = await analyzeTree(r, {
    tree, head, label: "gate", logDir, concurrency: r.settings.concurrency, timeLimitMin: r.settings.timeLimitMin, log,
  });
  if (skip) { r.status = "skipped"; r.skip = skip; }
  r.timings.totalMs = Date.now() - t0;
  r.finishedAt = new Date().toISOString();
  r.verdict = computeVerdict(r, r.scan, o.threshold ?? DEFAULT_THRESHOLD);
  return r;
}

export const COMMENT_MARKER = "<!-- pr-gate -->";

const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
const clip = (s: string, n = 80) => { const t = esc(s); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const code = (s: string) => `\`${clip(s).replace(/`/g, "ˋ")}\``;

/** The single PR comment: verdict, survivors table, weak-assertion list. */
export function renderComment(r: MutationResult, maxRows = 25): string {
  const v = r.verdict!;
  const icon = v.verdict === "RED" ? "🔴" : v.verdict === "GREEN" ? "🟢" : "⚪";
  const out: string[] = [COMMENT_MARKER, `## ${icon} pr-gate: ${v.verdict}`, "", v.reason, ""];
  const m = r.mutation;
  if (r.status === "ran" && m) {
    out.push("### Check 2: changed-line mutation (StrykerJS)", "");
    out.push("| mutants | killed | survived | no coverage | timeout | score |", "|---:|---:|---:|---:|---:|---:|");
    out.push(`| ${m.generated} | ${m.killed} | ${m.survived} | ${m.noCoverage} | ${m.timeout} | ${m.score}% |`, "");
    const rows: Survivor[] = [...r.survivors, ...r.noCoverage];
    if (rows.length) {
      out.push("Changes Stryker made to lines this PR touched that no test noticed:", "");
      out.push("| where | status | mutator | original | mutated |", "|---|---|---|---|---|");
      for (const s of rows.slice(0, maxRows)) {
        out.push(`| \`${s.file}:${s.line}\` | ${s.status === "NoCoverage" ? "no test runs this line" : "survived"} | ${s.mutator} | ${code(s.original)} | ${code(s.replacement)} |`);
      }
      if (rows.length > maxRows) out.push("", `…and ${rows.length - maxRows} more in the job log.`);
      out.push("", "_Not every survivor is a bug: some are equivalent mutants (no input can tell them apart) and some are config or data no test reads._", "");
    }
  } else {
    out.push(`### Check 2: changed-line mutation did not run`, "", `\`${r.skip?.code}\`: ${esc(r.skip?.detail ?? "")}`, "");
  }
  const s = r.scan;
  out.push("### Check 1: weak assertions in new tests", "");
  if (!s) out.push("Scan did not run.");
  else if (s.newTests === 0) out.push("This PR adds no new test cases (it may still change existing ones), so there is nothing to flag.");
  else if (!s.flags.length) out.push(`No flags on ${s.newTests} new test${s.newTests === 1 ? "" : "s"}.`);
  else {
    out.push(`${s.flags.length} flag${s.flags.length === 1 ? "" : "s"} on ${s.newTests} new tests (RED at ${WEAK_FLAG_LIMIT}+):`, "");
    for (const f of s.flags) out.push(`- \`${f.file}:${f.line}\` **${f.rule}**: ${esc(f.reason)} (test: ${clip(f.test, 60)})`);
  }
  out.push("", `<sub>pr-gate · Stryker ${r.settings.strykerVersion} · threshold ${v.threshold}% · tests run in this job, not in your original CI · ${r.head.slice(0, 7)}</sub>`);
  return out.join("\n") + "\n";
}
