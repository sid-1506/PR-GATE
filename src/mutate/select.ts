import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Candidate, MutateOptions, MutationResult, mutateCandidate, resultPath } from "./index.js";

export const AGENT_ORDER = ["Copilot", "OpenAI_Codex", "Cursor", "Devin", "Claude_Code"];

export interface SelectableCandidate extends Candidate { aidev_pr_id: number }

export interface Attempt {
  agent: string; repo: string; pr: number; url: string;
  outcome: "selected" | "skipped" | "repo-cap";
  reason?: string; detail?: string;
}

/** Selection rule from docs/phase3-selection.md: per agent, md5(aidev_pr_id) order, first PR that passes all gates, max 2 per repo. */
export async function selectAndRun(
  all: SelectableCandidate[], o: MutateOptions & { maxPerRepo: number; perAgent: number; log: (m: string) => void },
): Promise<{ selected: MutationResult[]; attempts: Attempt[] }> {
  const attempts: Attempt[] = [];
  const selected: MutationResult[] = [];
  const perRepo = new Map<string, number>();
  const logFile = join(o.resultsDir, "phase3-selection.json");
  const save = () => { mkdirSync(o.resultsDir, { recursive: true }); writeFileSync(logFile, JSON.stringify({ rule: "docs/phase3-selection.md", attempts }, null, 2) + "\n"); };
  for (const agent of AGENT_ORDER) {
    const list = all.filter((c) => c.agent === agent)
      .sort((a, b) => md5(a.aidev_pr_id).localeCompare(md5(b.aidev_pr_id)));
    let got = 0;
    for (const c of list) {
      if (got >= o.perAgent) break;
      const rec = { agent, repo: c.repo, pr: c.pr_number, url: c.url };
      if ((perRepo.get(c.repo) ?? 0) >= o.maxPerRepo) {
        attempts.push({ ...rec, outcome: "repo-cap", reason: "repo-cap", detail: `${c.repo} already has ${o.maxPerRepo} selected PRs` });
        save(); continue;
      }
      o.log(`--- ${agent}: trying ${c.repo}#${c.pr_number}`);
      const r = await mutateCandidate(c, o);
      if (r.status === "ran") {
        attempts.push({ ...rec, outcome: "selected" });
        selected.push(r); got++;
        perRepo.set(c.repo, (perRepo.get(c.repo) ?? 0) + 1);
      } else {
        attempts.push({ ...rec, outcome: "skipped", reason: r.skip?.code, detail: r.skip?.detail });
      }
      save();
    }
    if (got < o.perAgent) o.log(`!!! ${agent}: no PR passed all gates`);
  }
  return { selected, attempts };
}

const md5 = (n: number) => createHash("md5").update(String(n)).digest("hex");

export function loadCandidates(file: string): SelectableCandidate[] {
  return JSON.parse(readFileSync(file, "utf8")).map((x: Record<string, unknown>) => ({
    repo: x.repo, pr_number: x.pr_number, agent: x.agent, url: x.url, base_sha: x.base_sha, head_sha: x.head_sha, aidev_pr_id: x.aidev_pr_id,
  }));
}
export { resultPath, existsSync };
