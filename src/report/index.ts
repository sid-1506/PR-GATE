import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { MutationResult } from "../mutate/types.js";
import { resultPath } from "../mutate/index.js";

interface Cand { repo: string; pr_number: number; agent: string; url: string; title: string; merged?: boolean; state?: string }

const AGENT_LABEL: Record<string, string> = { Copilot: "Copilot", OpenAI_Codex: "OpenAI Codex", Cursor: "Cursor", Devin: "Devin", Claude_Code: "Claude Code" };
const agentName = (a: string) => AGENT_LABEL[a] ?? a;
const short = (repo: string) => repo.split("/")[1];
const pct = (x: number | null | undefined) => (x === null || x === undefined ? "" : `${Math.round(x * 10) / 10}%`);
const secs = (ms: number | null | undefined) => (ms === null || ms === undefined ? "" : (ms / 1000).toFixed(1));

const SKIP_TEXT: Record<string, string> = {
  "no-logic-lines": "fewer than 3 changed lines inside function bodies (renames, config, types)",
  "tests-fail-on-head": "the repo's own tests fail at the PR head on this machine",
  "install-failed": "dependencies or the pre-test build could not be installed",
  "no-runner": "no vitest/jest test files for the changed code",
  "stryker-failed": "Stryker could not run the tests",
  "mutation-time-limit": "Stryker exceeded the time limit",
  "fewer-than-3-mutants": "Stryker generated fewer than 3 mutants on the changed lines",
  "fetch-failed": "the PR head could not be fetched",
  "no-result": "no result file yet (batch not finished, or pr-gate crashed on it: see the batch log)",
};

export interface Row {
  repo: string; pr: number; url: string; agent: string; title: string; merged: boolean | null;
  status: "ran" | "skipped" | "missing"; skipCode: string; skipDetail: string;
  placeholderEnv: string; reusedFrom: string;
  testsPassedOnHead: boolean; testsRan: boolean; testsTotal: number | null;
  installS: string; testS: string; mutationS: string;
  mutants: number | null; killed: number | null; survived: number | null; noCoverage: number | null; timeout: number | null; score: number | null;
  newTests: number | null; weakFlags: number | null; flagRules: string;
  verdict: string; verdictReason: string;
}

export function buildRows(cands: Cand[], resultsDir: string): Row[] {
  return cands.map((c) => {
    const p = resultPath(resultsDir, { ...c, base_sha: "", head_sha: "" });
    const r: MutationResult | null = existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null;
    const m = r?.mutation;
    const ran = r?.status === "ran";
    const testsPassed = !!r && r.packages.length > 0 && r.packages.every((x) => x.tests.exitCode === 0)
      && r.skip?.code !== "tests-fail-on-head";
    return {
      repo: c.repo, pr: c.pr_number, url: c.url, agent: c.agent, title: c.title, merged: c.merged ?? null,
      status: r ? r.status : "missing", skipCode: r?.skip?.code ?? (r ? "" : "no-result"), skipDetail: r?.skip?.detail ?? (r ? "" : "no result file"),
      placeholderEnv: (r?.placeholderEnv ?? []).map((e) => `${e.name}=${e.value}`).join("; "),
      reusedFrom: r?.reusedFrom ? "Phase 3" : "",
      testsPassedOnHead: testsPassed, testsRan: !!r && r.packages.length > 0, testsTotal: r ? r.packages.reduce((n, x) => n + (x.tests.total ?? 0), 0) || null : null,
      installS: secs(r?.timings.installMs), testS: secs(r?.timings.testMs), mutationS: secs(r?.timings.mutationMs),
      mutants: ran && m ? m.generated : null, killed: ran && m ? m.killed : null, survived: ran && m ? m.survived : null,
      noCoverage: ran && m ? m.noCoverage : null, timeout: ran && m ? m.timeout : null, score: ran && m ? m.score : null,
      newTests: r?.scan && !r.scan.error ? r.scan.newTests : null, weakFlags: r?.scan && !r.scan.error ? r.scan.flags.length : null,
      flagRules: (r?.scan?.flags ?? []).map((f) => f.rule).join(" "),
      verdict: r?.verdict?.verdict ?? "", verdictReason: r?.verdict?.reason ?? "",
    };
  });
}

function csv(rows: Row[]): string {
  const cols = Object.keys(rows[0]) as (keyof Row)[];
  const cell = (v: unknown) => { const s = v === null || v === undefined ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [cols.join(","), ...rows.map((r) => cols.map((k) => cell(r[k])).join(","))].join("\n") + "\n";
}

export function aggregate(rows: Row[]) {
  const ran = rows.filter((r) => r.status === "ran");
  const skipped = rows.filter((r) => r.status !== "ran");
  const byReason: Record<string, number> = {};
  for (const r of skipped) byReason[r.skipCode] = (byReason[r.skipCode] ?? 0) + 1;
  const sum = (k: keyof Row) => ran.reduce((n, r) => n + (Number(r[k]) || 0), 0);
  const scores = ran.map((r) => r.score).filter((s): s is number => s !== null);
  const rules: Record<string, number> = {};
  for (const r of rows) for (const f of r.flagRules.split(" ").filter(Boolean)) rules[f] = (rules[f] ?? 0) + 1;
  const agents = [...new Set(rows.map((r) => r.agent))].map((a) => {
    const all = rows.filter((r) => r.agent === a), rr = all.filter((r) => r.status === "ran");
    return {
      agent: agentName(a), attempted: all.length, ran: rr.length,
      red: rr.filter((r) => r.verdict === "RED").length, green: rr.filter((r) => r.verdict === "GREEN").length,
      mutants: rr.reduce((n, r) => n + (r.mutants ?? 0), 0), survived: rr.reduce((n, r) => n + (r.survived ?? 0), 0),
      noCoverage: rr.reduce((n, r) => n + (r.noCoverage ?? 0), 0),
      repos: [...new Set(rr.map((r) => short(r.repo)))].join(", "),
    };
  });
  return {
    attempted: rows.length, ran: ran.length, skipped: skipped.length, skippedByReason: byReason,
    testsPassedOnHead: rows.filter((r) => r.testsPassedOnHead).length,
    testsRunOnHead: rows.filter((r) => r.testsRan).length,
    skippedGreen: skipped.filter((r) => r.verdict === "GREEN").length,
    skippedRed: skipped.filter((r) => r.verdict === "RED").length,
    placeholderEnvRuns: rows.filter((r) => r.placeholderEnv && r.status !== "missing").length,
    red: ran.filter((r) => r.verdict === "RED").length, green: ran.filter((r) => r.verdict === "GREEN").length,
    redByScore: ran.filter((r) => r.score !== null && r.score < 60).length,
    redByFlags: ran.filter((r) => (r.weakFlags ?? 0) >= 2).length,
    mutants: sum("mutants"), killed: sum("killed"), survived: sum("survived"), noCoverage: sum("noCoverage"), timeout: sum("timeout"),
    meanScore: scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10 : null,
    medianScore: scores.length ? median(scores) : null,
    pooledScore: sum("mutants") ? Math.round(((sum("killed") + sum("timeout")) / (sum("killed") + sum("timeout") + sum("survived") + sum("noCoverage"))) * 1000) / 10 : null,
    newTestsScanned: rows.reduce((n, r) => n + (r.newTests ?? 0), 0),
    weakFlags: rows.reduce((n, r) => n + (r.weakFlags ?? 0), 0),
    weakFlagsByRule: rules,
    perAgent: agents,
  };
}
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : Math.round(((s[m - 1] + s[m]) / 2) * 10) / 10; };

function funnelLines(a: ReturnType<typeof aggregate>): string[] {
  const out = [`- **Attempted:** ${a.attempted} PRs (the Phase 1 candidate list)`];
  out.push(`- **Skipped:** ${a.skipped}`);
  for (const [k, v] of Object.entries(a.skippedByReason).sort((x, y) => y[1] - x[1])) out.push(`  - ${v} × \`${k}\`: ${SKIP_TEXT[k] ?? k}`);
  out.push(`- **Ran (tests pass on head, changed-line mutation completed):** ${a.ran}`);
  return out;
}

export function renderMarkdown(rows: Row[], a: ReturnType<typeof aggregate>, generatedAt: string): string {
  const ran = rows.filter((r) => r.status === "ran");
  const skipped = rows.filter((r) => r.status !== "ran");
  const L: string[] = [];
  L.push("# pr-gate: batch report", "");
  L.push("## The funnel (read this first)", "", ...funnelLines(a), "");
  L.push(`The numbers below describe the **${a.ran} PRs that ran**, not ${a.attempted}. This is a small sample from 5 repositories; treat every number as a description of these PRs, not of AI agents in general.`, "");
  L.push("## Headline", "");
  L.push(`- The repo's own tests were run at the PR head for ${a.testsRunOnHead} of ${a.attempted} PRs (the other ${a.attempted - a.testsRunOnHead} stopped before that step, see the funnel). They passed in ${a.testsPassedOnHead} of those ${a.testsRunOnHead} on this machine. ${a.placeholderEnvRuns} of the attempted PRs ran with a placeholder env var (see below).`);
  L.push(`- Across the ${a.ran} PRs that ran, Stryker made **${a.mutants} planted changes** on changed lines. Tests caught ${a.killed + a.timeout} (${a.killed} failed a test, ${a.timeout} timed out). **${a.survived} survived** (a test ran the line and did not notice), **${a.noCoverage} were on lines no test runs**.`);
  L.push(`- Raw changed-line mutation score: mean ${pct(a.meanScore)} per PR, median ${pct(a.medianScore)}, pooled ${pct(a.pooledScore)}.`);
  L.push(`- Verdicts (60% threshold, configurable): **${a.red} RED**, ${a.green} GREEN. RED because of the score: ${a.redByScore}; because of 2+ weak-assertion flags: ${a.redByFlags}. (Skipped PRs: ${a.skippedGreen} with nothing to mutate (no logic lines, or fewer than 3 mutants) get GREEN, ${a.skippedRed} RED from weak-assertion flags, the rest get no verdict.)`);
  L.push(`- Weak-assertion scan: ${a.newTestsScanned} new tests in the ${a.attempted} PRs, ${a.weakFlags} flag(s)${Object.keys(a.weakFlagsByRule).length ? `: ${Object.entries(a.weakFlagsByRule).map(([k, v]) => `${k} ${v}`).join(", ")}` : ""}.`, "");
  L.push("### What a survivor is, and is not", "");
  L.push("A surviving mutant means: Stryker changed this line and no test failed. It is **not automatically a bug or a bad test**. In the hand review of Phase 3 (`evidence/survivors.md`), 10 of 27 survivors were equivalent or nearly equivalent mutants (no realistic input can tell them apart), and 10 more were model or config data that no test reads. In Phase 4, five survivors used in content were each confirmed non-equivalent with a throwaway test, while reading better-auth#8115 showed 11 of its 12 survivors in \`get-field-name.ts\` to be equivalent. A low raw score therefore does not make a PR's tests \"weak\"; the verdict only says how many planted changes went unnoticed.", "");
  L.push("## PRs that ran", "");
  L.push("| PR | agent | placeholder env | tests on head | mutants | killed | survived | no coverage | timeout | raw score | weak flags | verdict |");
  L.push("|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|");
  for (const r of [...ran].sort((x, y) => (x.score ?? 0) - (y.score ?? 0))) {
    L.push(`| [${short(r.repo)}#${r.pr}](${r.url})${r.reusedFrom ? " ¹" : ""} | ${agentName(r.agent)} | ${r.placeholderEnv ? "yes" : "no"} | ${r.testsTotal ?? ""} | ${r.mutants} | ${r.killed} | ${r.survived} | ${r.noCoverage} | ${r.timeout} | ${pct(r.score)} | ${r.weakFlags ?? "?"} | **${r.verdict}**: tests did not catch ${(r.survived ?? 0) + (r.noCoverage ?? 0)} of ${(r.killed ?? 0) + (r.timeout ?? 0) + (r.survived ?? 0) + (r.noCoverage ?? 0)} planted changes${(r.weakFlags ?? 0) >= 2 ? `, ${r.weakFlags} weak-assertion flags` : ""} |`);
  }
  L.push("", "¹ Result reused from the Phase 3 selection run (same code, same limits), as decided.", "");
  L.push("## Skipped PRs", "", "| PR | agent | placeholder env | reason | detail |", "|---|---|---|---|---|");
  for (const r of skipped) L.push(`| [${short(r.repo)}#${r.pr}](${r.url})${r.reusedFrom ? " ¹" : ""} | ${agentName(r.agent)} | ${r.placeholderEnv ? "yes" : "no"} | \`${r.skipCode}\` | ${r.skipDetail.replace(/\|/g, "\\|").slice(0, 160)} |`);
  L.push("");
  L.push("## Per agent (counts only, not a ranking)", "");
  L.push("> **Warning.** Agent and repository are confounded: each agent's PRs come from one or two repos, and each repo has its own test culture, so differences here say more about the repos than the agents. The sample is tiny. Do not read this table as one agent being better or worse than another.", "");
  L.push("| agent | attempted | ran | RED | GREEN | mutants | survived | no coverage | repos of the PRs that ran |", "|---|---:|---:|---:|---:|---:|---:|---:|---|");
  for (const g of a.perAgent) L.push(`| ${g.agent} | ${g.attempted} | ${g.ran} | ${g.red} | ${g.green} | ${g.mutants} | ${g.survived} | ${g.noCoverage} | ${g.repos} |`);
  L.push("");
  L.push("## Placeholder env", "");
  L.push("Some tests need an env var only to build the URL of a service the repo itself mocks. For those, and only those, a placeholder on the reserved `.invalid` domain was set (`config/placeholder-env.json` has the rule and the evidence). Never for real backends (Supabase, databases). Every affected result file lists the variable under `placeholderEnv`; the tables above show it per PR.", "");
  L.push("## How this was run", "");
  L.push("- Each PR: worktree at the PR head, the repo's own package manager and lockfile, the workspace packages its `turbo.json` lists as test prerequisites, then the repo's own vitest/jest on the packages that own the changed source. Then StrykerJS 10.1.1 on the changed lines only (perTest coverage, concurrency 2, 15 min per Stryker package run; Stryker's own initial test run may take up to 12 min of that). Install is limited to 25 min and the test run on head to 10 min (one retry on failure). Tests run locally, not in the repo's original CI.");
  L.push("- Same gates as Phase 3 (`docs/phase3-selection.md`). Raw output per PR: `results/<owner>__<repo>-<pr>.json`; this table: `results/summary.csv` / `results/summary.json`; HTML: `results/report.html`.");
  L.push(`- Generated ${generatedAt}.`, "");
  const notes = join(process.cwd(), "docs", "batch-run-notes.md");
  if (existsSync(notes)) L.push("## Notes on this run", "", readFileSync(notes, "utf8").replace(/^# .*\n+/, "").trim(), "");
  return L.join("\n");
}

const escH = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function renderHtml(rows: Row[], a: ReturnType<typeof aggregate>, generatedAt: string): string {
  const tr = (r: Row) => {
    const cls = r.status !== "ran" ? "skip" : r.verdict === "RED" ? "red" : "green";
    const label = r.status !== "ran" ? "SKIPPED" : r.verdict;
    const reason = r.status !== "ran" ? `${r.skipCode}: ${r.skipDetail}` : r.verdictReason;
    return `<tr class="${cls}"><td><span class="pill ${cls}">${label}</span></td><td><a href="${escH(r.url)}">${escH(short(r.repo))}#${r.pr}</a></td><td>${escH(r.repo)}</td><td>${escH(agentName(r.agent))}</td><td class="n">${r.score === null ? "" : pct(r.score)}</td><td class="n">${r.survived ?? ""}</td><td class="n">${r.noCoverage ?? ""}</td><td class="n">${r.weakFlags ?? ""}</td><td>${r.placeholderEnv ? `<span title="${escH(r.placeholderEnv)}">yes</span>` : "no"}</td><td>${escH(reason)}</td></tr>`;
  };
  const order = (r: Row) => (r.status !== "ran" ? 2 : r.verdict === "RED" ? 0 : 1);
  const sorted = [...rows].sort((x, y) => order(x) - order(y) || (x.score ?? 0) - (y.score ?? 0));
  const reasons = Object.entries(a.skippedByReason).sort((x, y) => y[1] - x[1]).map(([k, v]) => `<li>${v} × <code>${escH(k)}</code>: ${escH(SKIP_TEXT[k] ?? k)}</li>`).join("");
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>pr-gate: batch report</title>
<style>
:root{color-scheme:light dark;--fg:#1d1d1f;--bg:#fff;--mute:#6b6b70;--line:#e3e3e6;--red:#c62828;--redbg:#fdecec;--green:#2e7d32;--greenbg:#eaf6eb;--skip:#757575;--skipbg:#f2f2f3}
@media (prefers-color-scheme:dark){:root{--fg:#ececef;--bg:#151517;--mute:#a0a0a8;--line:#2c2c30;--redbg:#3a1a1a;--greenbg:#16301a;--skipbg:#222226;--red:#ff8a80;--green:#81c784;--skip:#b0b0b0}}
body{font:15px/1.5 system-ui,-apple-system,Segoe UI,sans-serif;color:var(--fg);background:var(--bg);margin:2rem auto;max-width:1200px;padding:0 1rem}
h1{font-size:1.5rem;margin:0 0 .25rem}h2{font-size:1.1rem;margin:2rem 0 .5rem}.mute{color:var(--mute)}
.funnel{display:flex;gap:1rem;flex-wrap:wrap;margin:1rem 0}.funnel div{border:1px solid var(--line);border-radius:8px;padding:.75rem 1rem;min-width:9rem}
.funnel b{display:block;font-size:1.6rem;font-variant-numeric:tabular-nums}
table{border-collapse:collapse;width:100%;font-size:14px}th,td{text-align:left;padding:.45rem .5rem;border-bottom:1px solid var(--line);vertical-align:top}
th{font-weight:600;color:var(--mute)}td.n{text-align:right;font-variant-numeric:tabular-nums}
.pill{display:inline-block;font-weight:600;font-size:12px;padding:.1rem .5rem;border-radius:999px}
.pill.red{color:var(--red);background:var(--redbg)}.pill.green{color:var(--green);background:var(--greenbg)}.pill.skip{color:var(--skip);background:var(--skipbg)}
tr.skip td{color:var(--mute)}a{color:inherit}.note{border-left:3px solid var(--line);padding:.25rem .75rem;color:var(--mute)}
</style></head><body>
<h1>pr-gate: do the tests in these PRs catch bugs?</h1>
<p class="mute">${a.attempted} AI-agent PRs attempted from 5 public repos (AIDev dataset). Generated ${escH(generatedAt)}.</p>
<div class="funnel"><div>attempted<b>${a.attempted}</b></div><div>skipped<b>${a.skipped}</b></div><div>ran<b>${a.ran}</b></div><div>RED<b>${a.red}</b></div><div>GREEN<b>${a.green}</b></div></div>
<ul>${reasons}</ul>
<p class="note">Numbers describe the ${a.ran} PRs that ran, not ${a.attempted}. A verdict says how many planted changes the tests did not catch; it is not a judgement of the tests or the agent. Survivors include equivalent mutants and untested config/data. Agent and repo are confounded and the sample is tiny: this is not a ranking.</p>
<h2>All PRs</h2>
<table><thead><tr><th>verdict</th><th>PR</th><th>repo</th><th>agent</th><th>raw score</th><th>survived</th><th>no coverage</th><th>weak flags</th><th>ran with placeholder env</th><th>reason</th></tr></thead>
<tbody>${sorted.map(tr).join("\n")}</tbody></table>
<p class="mute">Totals over the PRs that ran: ${a.mutants} mutants, ${a.killed} killed, ${a.survived} survived, ${a.noCoverage} no coverage, ${a.timeout} timeout. Mean raw score ${pct(a.meanScore)}, median ${pct(a.medianScore)}. Source: results/summary.json.</p>
</body></html>
`;
}

export function writeReports(candFile: string, resultsDir: string, mdOut: string): ReturnType<typeof aggregate> {
  const cands: Cand[] = JSON.parse(readFileSync(candFile, "utf8"));
  const rows = buildRows(cands, resultsDir);
  const a = aggregate(rows);
  const at = new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC";
  writeFileSync(join(resultsDir, "summary.csv"), csv(rows));
  writeFileSync(join(resultsDir, "summary.json"), JSON.stringify({ generatedAt: at, funnel: { attempted: a.attempted, skipped: a.skipped, skippedByReason: a.skippedByReason, ran: a.ran }, aggregate: a, prs: rows }, null, 2) + "\n");
  writeFileSync(mdOut, renderMarkdown(rows, a, at));
  writeFileSync(join(resultsDir, "report.html"), renderHtml(rows, a, at));
  updateReadme("README.md", a);
  return a;
}

/** The README opens with the same funnel as the report, regenerated from the results so the numbers never drift. */
function updateReadme(path: string, a: ReturnType<typeof aggregate>): void {
  if (!existsSync(path)) return;
  const s = readFileSync(path, "utf8");
  const start = "<!-- funnel:start -->", end = "<!-- funnel:end -->";
  const i = s.indexOf(start), j = s.indexOf(end);
  if (i < 0 || j < i) return;
  const block = [
    start,
    `**Study:** ${a.attempted} AI-agent PRs attempted, ${a.skipped} skipped, **${a.ran} ran** (full table: [REPORT.md](REPORT.md)).`,
    "",
    ...funnelLines(a),
    "",
    `Of the ${a.ran} that ran: ${a.red} RED, ${a.green} GREEN; ${a.mutants} planted changes, ${a.survived} survived, ${a.noCoverage} on lines no test runs. Survivors are not all bugs (see Limitations).`,
    end,
  ].join("\n");
  writeFileSync(path, s.slice(0, i) + block + s.slice(j + end.length));
}
