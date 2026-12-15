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

## Implementation notes added while running (the rule above is unchanged)

- **Workspace build (added after the first attempt).** In monorepos, a package's tests often import sibling packages through their build output
  (`dist/`). The repos' CI builds before testing, so after `install` pr-gate builds the workspace packages the tested package depends on
  (`turbo run build --filter=<pkg>^...` when the repo uses turbo, otherwise `pnpm --filter <pkg>^... run build`). A failure here counts as
  `install-failed`. Found because better-auth#7430 failed with `Cannot find package 'better-auth/test'`; that skip was the harness's fault and was re-run.
- **Pre-test steps follow the repo's own `turbo.json`** (`test.dependsOn`): better-auth declares `["^build", "build"]`, liam `["^build", "gen"]`,
  scalar `["^build"]`; giselle declares none, so the default `^build` (build the workspace packages the tested package imports) is used.
  An earlier version built the tested package itself for every repo; that broke liam#2067 (a Next.js app build that CI never runs before tests).
  The very first version built nothing, which broke better-auth (its `packages/core` imports itself by name, `@better-auth/core/async_hooks`).
  All affected PRs were re-run.
- **Broken symlinks** (e.g. a `.env` that links to a file only present in CI) are left out of Stryker's sandbox copy; they have no content (liam#3649; re-run).
- **A failed test run is retried once** (recorded as `tests.retried`), as CI commonly does, so a one-off crash on this 8 GB laptop
  (e.g. liam#3077: PGlite WebAssembly "memory access out of bounds") does not count against the PR. If it fails twice, the PR is skipped.
- **Worktrees live outside the project folder** (`~/.cache/pr-gate/trees`, override with `PR_GATE_TREES`). When they were under `.work/`, Node module
  resolution walked up into pr-gate's own `node_modules` and giselle's `apps/playground` was run with pr-gate's vitest instead of the repo's.
  The runner must now resolve inside the worktree, and its version is recorded. Every result that could have been affected was deleted and re-run.
- **Stryker is installed inside the package under test** (`<pkg>/.pr-gate-stryker/`, copy-on-write clone of a pinned kit from `tools/stryker/`),
  so its runner plugin resolves the package's own vitest/jest/typescript. When it sat at the repo root, giselle packages (whose vitest is not
  hoisted to the root) failed with "Cannot find plugin" (giselle#1162, #2393, #2391; re-run).
- **A package with no test files at all** (vitest: "No test files found") is not a test failure. Its changed files are listed as not mutated;
  if no tested package is left the PR is skipped as `no-runner` with that detail (giselle#952 was first mislabelled `tests-fail-on-head`; re-run).
- **jest runs with `--maxWorkers=2`** (laptop setting, same as Stryker concurrency). The first attempt used jest's default (7 workers on this 8-core, 8 GB machine)
  and one figma-plugin test timed out under that load. The other figma-plugin failures reproduce with 1 worker; see the Phase 3 report.
- **No secrets or env values are invented.** When a repo's tests need a value its CI injects from a secret, the PR is skipped with that reason.
- From the end of Phase 3, a result records `timings.installReused` when a run reused an earlier install of the same worktree (its `installMs` is the time that install took). The two giselle results predate this field; `evidence/mutation-runs.md` notes their reuse by hand.
- Runs made while the harness was being fixed are kept, outside every statistic, in `results-attempt1/` and `results-superseded/`.
