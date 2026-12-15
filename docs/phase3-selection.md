# Phase 3: how the 5 PRs are chosen

**This rule was written before any Phase 3 install, test run or mutation run, and it is not changed afterwards.**
It never looks at mutation results (killed/survived); the only things that can reject a PR are "can it run at all"
and "is there real logic to mutate".

Pool: the 50 Phase 1 candidates in `data/candidates.json`. The Phase 2 evidence pool is **not** used.

## Order

1. Agents are visited in this fixed order: Copilot, Codex, Cursor, Devin, Claude Code.
2. Inside one agent, candidates are sorted by `md5(aidev_pr_id)` ascending (same deterministic order as Phase 1, no peeking at size or content).
3. For each agent, walk its sorted list and **take the first candidate that passes every gate below**. One PR per agent, so 5 PRs.
4. **Repo cap: at most 2 selected PRs per repo.** With 5 PRs this guarantees at least 3 different repos. A candidate whose repo already has 2 selected PRs is passed over (logged as `repo-cap`).
5. If an agent runs out of candidates without a pass, that agent is reported as "no PR passed" and we do not borrow from another agent.

## Gates (a candidate must pass all, in this order; the first failure is logged as its skip reason)

| # | gate | skip reason code |
|---|---|---|
| 1 | **Static: real logic.** At least 3 *logic lines* were added/changed in non-test source files. A logic line is a line inside the body of a function, method or arrow function (executable statements, or the expression body of an arrow). Imports, type/interface/enum declarations, comments, blank lines, JSX-only markup outside a function and pure renames are not logic. | `no-logic-lines` |
| 2 | Repo cap (see above). | `repo-cap` |
| 3 | Clone and fetch `pull/<n>/head` succeed; the merge-base with the recorded base SHA exists. | `fetch-failed` |
| 4 | Dependencies install (package manager detected from the lockfile; exact version from `packageManager` via corepack). | `install-failed` |
| 5 | A supported runner (vitest or jest) is found for the package that owns the changed source files. | `no-runner` |
| 6 | **The existing tests pass on the PR head** (run in that package, same config the repo uses). | `tests-fail-on-head` |
| 7 | Stryker generates **at least 3 mutants** on the changed lines. | `fewer-than-3-mutants` |
| 8 | Stryker finishes within the per-PR limit (default 15 minutes of mutation time). | `mutation-time-limit` |

Skips are never hidden: each one is stored with its reason and timings in `results/` and listed in the Phase 3 report.

## What is measured for every PR that runs

install time, test time (existing tests on head), mutation run time, mutants generated on changed lines, and the counts
killed / survived / no-coverage / timeout (plus compile-error / ignored / runtime-error if they occur).
**Changed-line mutation score = (killed + timeout) / (killed + timeout + survived + no-coverage)**, i.e. the standard Stryker "total" score restricted to changed lines.
No-coverage is reported next to survived but never merged into it.

## Note on how the checks differ from the brief

- The brief says "checkout base, fetch head". We check out the **head** into a git worktree (the tests and mutants must run against head); the base is used only to compute which lines the PR changed (`git diff <merge-base> <head>`).
- Tests are run per package (the package that contains the changed source files), not for the whole monorepo.
