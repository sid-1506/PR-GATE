# AIDev dataset notes

What was actually found when inspecting `hao-li/AIDev` (Hugging Face), not what was assumed.
Inspected with DuckDB over HTTP range requests (no full download), on 2026-12-15.

## Version and scope

- The `main` branch is **AIDev v5** (cutoff 2026-03-31, 7.6M PRs). Older versions are git tags (`v3`, `v4`).
- The **curated subset the brief asks for ("repos with 100+ stars, with PR commit details") is "AIDev-pop"**:
  the tables named `pull_request`, `repository`, `pr_commits`, `pr_commit_details`, `pr_comments`, `pr_reviews`,
  `pr_review_comments`, `pr_timeline`, `issue`, `related_issue`. The `all_*` tables cover every repo and have no commit details.
- Every repo in `repository.parquet` has `stars >= 101` (min 101, max 453,366). 25,402 repos, 331 of them forks.
- Six agents are in the data: `Claude_Code`, `Copilot`, `OpenAI_Codex`, `Cursor`, `Devin`, `Google_Jules`.
  The brief names five; **Google Jules is excluded**.
- Agent labels in `pull_request.agent` are `Claude_Code, Copilot, OpenAI_Codex, Cursor, Devin, Google_Jules`.

## Real schemas (DuckDB `DESCRIBE`)

| table | rows | columns |
|---|---|---|
| `repository` | 25,402 | `id, url, license, full_name, is_forked, language, forks, stars` |
| `pull_request` | 361,296 | `id, number, title, body, agent, user_id, user, state, created_at, closed_at, merged_at, repo_id, repo_url, html_url` |
| `pr_commits` | 1,718,829 | `sha, pr_id, author, committer, message` |
| `pr_commit_details` | 12,116,310 | `sha, pr_id, author, committer, message, commit_stats_total, commit_stats_additions, commit_stats_deletions, filename, status, additions, deletions, changes, patch` |
| `related_issue` | 100,050 | `pr_id, issue_id, source` |

Join keys: `pull_request.repo_id = repository.id`; `pr_commit_details.pr_id = pull_request.id`.
`pull_request.id` is the GitHub global PR id, `number` is the per-repo PR number.

`pr_commit_details` is ~12.4 GB; selecting only `pr_id, sha, filename, status, additions, deletions` (not `patch`)
over HTTP took ~80 s for all JS/TS repos.

## Gaps and surprises (and what we did about them)

1. **There is no base SHA or head SHA column anywhere.** Only per-commit SHAs (`pr_commits.sha`) and the PR number.
   The brief allows "a PR number we can fetch", so the pipeline fetches `refs/pull/<n>/head`.
   For convenience, `data/candidates.json` also stores `base_sha`/`head_sha` read from the public GitHub REST API
   (unauthenticated, `GET /repos/{repo}/pulls/{n}`). `base_sha` is the base branch tip when the PR was last updated,
   not necessarily the merge-base; Phase 2/3 compute `git merge-base` themselves.
2. **File-level data is per commit, not per PR.** Summing across commits over-counts lines that were edited more than
   once, so "changed lines" computed from the dataset is an *upper bound*. We use it as a coarse prefilter and then
   **re-check the real net diff size (additions + deletions) with the GitHub API** for every pick.
3. **`filename` is NULL in 25,431 of the 4.49M commit-detail rows** we pulled for JS/TS repos (large commits, per the dataset README:
   "file-level pr_commit_details may be missing for commits beyond the first 30 of very large PRs").
   Such PRs may be under-counted and are never selected on the strength of files we cannot see.
   Also, 559 of 113,460 JS/TS PRs have no commit-detail rows at all.
4. **`patch` is omitted by the GitHub API for large diffs**, so we do not use the dataset patches; diffs come from `git`.
5. **`pull_request.user` is a person for Codex/Claude Code/Cursor PRs.** Reports in this project refer to repo + PR number + agent only.
6. Dataset licence is CC-BY-4.0 but **each source repo keeps its own licence**; we only reference public repos and PR links.

## Filter funnel (JS/TS, forks excluded, Google Jules excluded)

| step | PRs |
|---|---|
| AIDev-pop PRs in repos with `language IN ('JavaScript','TypeScript')`, non-fork | 113,460 (Claude Code 64,428; Copilot 22,998; Codex 14,244; Cursor 6,840; Devin 4,950) |
| ...that also touch >=1 source file AND >=1 test file, with >=3 added lines in each, and `< 300` changed lines (dataset estimate) | **10,285** (Claude Code 5,452; Codex 2,274; Copilot 1,849; Cursor 448; Devin 262) across 1,422 repos |

File classification (regexes live in `scripts/phase1/select_candidates.py`):
- **test file**: `*.test.{ts,tsx,js,jsx,mjs,cjs}` or `*.spec.*`, not under `e2e/` or `playwright/`; not a deleted file.
- **source file**: a `.ts/.tsx/.js/.jsx/.mjs/.cjs` file that is not a test, `.d.ts`, story, config, mock/fixture, `scripts/` or `docs/` file.

"Language" is the repo's primary language from `repository.language`; a repo can be JS/TS and still contain other-language code.

## How the 5 repos were chosen

The constraint "at most 5 repos AND all five agents, as evenly as possible" is the binding one:
Devin (262 eligible PRs) and Cursor (448) are scarce, and only 13 JS/TS repos have PRs from all five agents at all.
We searched all combinations of 5 repos among the 45 best repos for the best total of `min(available, 10)` per agent;
many combinations reach the 50-PR maximum, so the final choice used practicality:

- test runner is **vitest or jest** (needed for Stryker),
- unit tests that look runnable without a database or secrets (to be **confirmed in Phase 3**, where failures are logged as skips),
- not enormous (grafana, openclaw, metamask-extension and next.js also reach the maximum but are impractical on a laptop).

Chosen: `tokens-studio/figma-plugin` (jest), `giselles-ai/giselle` (vitest), `liam-hq/liam` (vitest),
`scalar/scalar` (vitest), `better-auth/better-auth` (vitest). All five are turborepo monorepos (yarn or pnpm).

## Known confound in the sample (read before comparing agents)

Agents are **not spread evenly across repos**, because the data does not allow it:
all 10 Devin PRs are in `liam-hq/liam`, 8 of 10 Copilot PRs are in `tokens-studio/figma-plugin`.
Any per-agent result therefore mixes "agent" with "repo". See `data/candidates.md` for the exact matrix.
Per-agent numbers are small samples (n=10) and must not be read as a ranking.

## Selection procedure (reproducible)

`python3 -I scripts/phase1/select_candidates.py` (needs `pip install -r scripts/phase1/requirements.txt`; caches to `.cache/`):
1. Load JS/TS PRs and commit details, compute eligibility as above.
2. Per agent, take 10 PRs round-robin across the 5 repos, **merged PRs first, then a deterministic md5 order of the PR id**
   (not size-sorted, to avoid biasing toward trivial one-liners).
3. Verify each pick against the GitHub API: real net diff `< 300`; failed picks are logged in `data/selection-log.json`
   and replaced by the next in the pool. (This run: 0 rejections.)
