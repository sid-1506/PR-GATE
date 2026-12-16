# pr-gate: batch report

## The funnel (read this first)

- **Attempted:** 50 PRs (the Phase 1 candidate list)
- **Skipped:** 30
  - 14 × `tests-fail-on-head`: the repo's own tests fail at the PR head on this machine
  - 10 × `no-logic-lines`: fewer than 3 changed lines inside function bodies (renames, config, types)
  - 4 × `stryker-failed`: Stryker could not run the tests
  - 1 × `mutation-time-limit`: Stryker exceeded the time limit
  - 1 × `fewer-than-3-mutants`: Stryker generated fewer than 3 mutants on the changed lines
- **Ran (tests pass on head, changed-line mutation completed):** 20

The numbers below describe the **20 PRs that ran**, not 50. This is a small sample from 5 repositories; treat every number as a description of these PRs, not of AI agents in general.

## Headline

- The repo's own tests were run at the PR head for 40 of 50 PRs (the other 10 stopped before that step, see the funnel). They passed in 26 of those 40 on this machine. 10 of the attempted PRs ran with a placeholder env var (see below).
- Across the 20 PRs that ran, Stryker made **486 planted changes** on changed lines. Tests caught 266 (246 failed a test, 20 timed out). **155 survived** (a test ran the line and did not notice), **65 were on lines no test runs**.
- Raw changed-line mutation score: mean 60.3% per PR, median 64.9%, pooled 54.7%.
- Verdicts (60% threshold, configurable): **7 RED**, 13 GREEN. RED because of the score: 7; because of 2+ weak-assertion flags: 0. (Skipped PRs: 11 with nothing to mutate (no logic lines, or fewer than 3 mutants) get GREEN, 0 RED from weak-assertion flags, the rest get no verdict.)
- Weak-assertion scan: 133 new tests in the 50 PRs, 1 flag(s): skipped-test 1.

### What a survivor is, and is not

A surviving mutant means: Stryker changed this line and no test failed. It is **not automatically a bug or a bad test**. In the hand review of Phase 3 (`evidence/survivors.md`), 10 of 27 survivors were equivalent or nearly equivalent mutants (no realistic input can tell them apart), and 10 more were model or config data that no test reads. In Phase 4, five survivors used in content were each confirmed non-equivalent with a throwaway test, while reading better-auth#8115 showed 11 of its 12 survivors in `get-field-name.ts` to be equivalent. A low raw score therefore does not make a PR's tests "weak"; the verdict only says how many planted changes went unnoticed.

## PRs that ran

| PR | agent | placeholder env | tests on head | mutants | killed | survived | no coverage | timeout | raw score | weak flags | verdict |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| [giselle#952](https://github.com/giselles-ai/giselle/pull/952) | OpenAI Codex | no | 96 | 39 | 0 | 39 | 0 | 0 | 0% | 1 | **RED**: tests did not catch 39 of 39 planted changes |
| [liam#2510](https://github.com/liam-hq/liam/pull/2510) | Devin | no | 27 | 6 | 0 | 4 | 2 | 0 | 0% | 0 | **RED**: tests did not catch 6 of 6 planted changes |
| [liam#3385](https://github.com/liam-hq/liam/pull/3385) | Devin | no | 136 | 14 | 0 | 10 | 4 | 0 | 0% | 0 | **RED**: tests did not catch 14 of 14 planted changes |
| [giselle#1162](https://github.com/giselles-ai/giselle/pull/1162) ¹ | OpenAI Codex | no | 18 | 10 | 2 | 6 | 2 | 0 | 20% | 0 | **RED**: tests did not catch 8 of 10 planted changes |
| [better-auth#8115](https://github.com/better-auth/better-auth/pull/8115) | OpenAI Codex | no | 77 | 80 | 30 | 34 | 16 | 0 | 37.5% | 0 | **RED**: tests did not catch 50 of 80 planted changes |
| [figma-plugin#3724](https://github.com/tokens-studio/figma-plugin/pull/3724) | Copilot | yes | 1524 | 13 | 3 | 3 | 3 | 4 | 53.9% | 0 | **RED**: tests did not catch 6 of 13 planted changes |
| [figma-plugin#3533](https://github.com/tokens-studio/figma-plugin/pull/3533) | Copilot | yes | 1410 | 48 | 26 | 6 | 16 | 0 | 54.2% | 0 | **RED**: tests did not catch 22 of 48 planted changes |
| [better-auth#8110](https://github.com/better-auth/better-auth/pull/8110) | OpenAI Codex | no | 76 | 15 | 9 | 1 | 5 | 0 | 60% | 0 | **GREEN**: tests did not catch 6 of 15 planted changes |
| [figma-plugin#3808](https://github.com/tokens-studio/figma-plugin/pull/3808) | Cursor | yes | 1559 | 44 | 27 | 17 | 0 | 0 | 61.4% | 0 | **GREEN**: tests did not catch 17 of 44 planted changes |
| [figma-plugin#3586](https://github.com/tokens-studio/figma-plugin/pull/3586) | Copilot | yes | 1471 | 40 | 18 | 4 | 11 | 7 | 62.5% | 0 | **GREEN**: tests did not catch 15 of 40 planted changes |
| [giselle#2391](https://github.com/giselles-ai/giselle/pull/2391) ¹ | Cursor | no | 70 | 52 | 35 | 17 | 0 | 0 | 67.3% | 0 | **GREEN**: tests did not catch 17 of 52 planted changes |
| [better-auth#8112](https://github.com/better-auth/better-auth/pull/8112) | OpenAI Codex | no | 61 | 27 | 19 | 2 | 6 | 0 | 70.4% | 0 | **GREEN**: tests did not catch 8 of 27 planted changes |
| [figma-plugin#3763](https://github.com/tokens-studio/figma-plugin/pull/3763) | Copilot | yes | 1544 | 14 | 7 | 4 | 0 | 3 | 71.4% | 0 | **GREEN**: tests did not catch 4 of 14 planted changes |
| [better-auth#7430](https://github.com/better-auth/better-auth/pull/7430) ¹ | Copilot | no | 14 | 15 | 11 | 4 | 0 | 0 | 73.3% | 0 | **GREEN**: tests did not catch 4 of 15 planted changes |
| [better-auth#8544](https://github.com/better-auth/better-auth/pull/8544) | Claude Code | no | 213 | 20 | 18 | 2 | 0 | 0 | 90% | 0 | **GREEN**: tests did not catch 2 of 20 planted changes |
| [liam#3067](https://github.com/liam-hq/liam/pull/3067) | Devin | no | 440 | 11 | 10 | 1 | 0 | 0 | 90.9% | 0 | **GREEN**: tests did not catch 1 of 11 planted changes |
| [figma-plugin#3621](https://github.com/tokens-studio/figma-plugin/pull/3621) | Copilot | yes | 1490 | 17 | 10 | 1 | 0 | 6 | 94.1% | 0 | **GREEN**: tests did not catch 1 of 17 planted changes |
| [figma-plugin#3824](https://github.com/tokens-studio/figma-plugin/pull/3824) | Cursor | yes | 1561 | 8 | 8 | 0 | 0 | 0 | 100% | 0 | **GREEN**: tests did not catch 0 of 8 planted changes |
| [liam#3649](https://github.com/liam-hq/liam/pull/3649) ¹ | Devin | no | 18 | 8 | 8 | 0 | 0 | 0 | 100% | 0 | **GREEN**: tests did not catch 0 of 8 planted changes |
| [liam#2723](https://github.com/liam-hq/liam/pull/2723) ¹ | Claude Code | no | 95 | 5 | 5 | 0 | 0 | 0 | 100% | 0 | **GREEN**: tests did not catch 0 of 5 planted changes |

¹ Result reused from the Phase 3 selection run (same code, same limits), as decided.

## Skipped PRs

| PR | agent | placeholder env | reason | detail |
|---|---|---|---|---|
| [better-auth#7579](https://github.com/better-auth/better-auth/pull/7579) ¹ | Copilot | no | `no-logic-lines` | 2 logic line(s) in 1 changed source file(s) |
| [figma-plugin#3537](https://github.com/tokens-studio/figma-plugin/pull/3537) | Copilot | yes | `tests-fail-on-head` | packages/tokens-studio-for-figma: exit 1, 6 failed of 1404; failing files: src/utils/checkIfTokenCanCreateVariable.test.ts, src/plugin/updateVariables.test.ts,  |
| [figma-plugin#3696](https://github.com/tokens-studio/figma-plugin/pull/3696) | Copilot | yes | `mutation-time-limit` | packages/tokens-studio-for-figma: exceeded 15 min, partial results discarded |
| [figma-plugin#3685](https://github.com/tokens-studio/figma-plugin/pull/3685) ¹ | Copilot | no | `no-logic-lines` | 1 logic line(s) in 1 changed source file(s) |
| [giselle#970](https://github.com/giselles-ai/giselle/pull/970) ¹ | OpenAI Codex | no | `no-logic-lines` | 0 logic line(s) in 2 changed source file(s) |
| [scalar#8424](https://github.com/scalar/scalar/pull/8424) | OpenAI Codex | no | `tests-fail-on-head` | packages/api-client: exit 1, 9 failed of 3582; failing files: src/libs/send-request/create-fetch-auth.test.ts, src/libs/send-request/create-request-operation.te |
| [scalar#8404](https://github.com/scalar/scalar/pull/8404) | OpenAI Codex | no | `stryker-failed` | packages/snippetz: Stryker exit 1: Unexpected error occurred while running Stryker Error: Something went wrong in the initial test run |
| [scalar#8470](https://github.com/scalar/scalar/pull/8470) | OpenAI Codex | no | `tests-fail-on-head` | packages/api-client: exit 1, 10 failed of 3590; failing files: src/libs/send-request/create-fetch-auth.test.ts, src/libs/send-request/create-request-operation.t |
| [giselle#1240](https://github.com/giselles-ai/giselle/pull/1240) | OpenAI Codex | no | `fewer-than-3-mutants` | Stryker generated 0 mutant(s) on the changed lines |
| [better-auth#7441](https://github.com/better-auth/better-auth/pull/7441) | Cursor | no | `tests-fail-on-head` | packages/better-auth: exit 1, 10 failed of 1416; failing files: src/db/db.test.ts, src/api/routes/account.test.ts, src/api/routes/sign-in.test.ts, src/plugins/l |
| [scalar#8474](https://github.com/scalar/scalar/pull/8474) | Cursor | no | `stryker-failed` | integrations/hono: Stryker exit 1: Unexpected error occurred while running Stryker Error: Something went wrong in the initial test run |
| [giselle#2393](https://github.com/giselles-ai/giselle/pull/2393) ¹ | Cursor | no | `stryker-failed` | internal-packages/workflow-designer-ui: Stryker exit 1: No tests were executed. Stryker will exit prematurely. Please check your configuration. |
| [better-auth#7556](https://github.com/better-auth/better-auth/pull/7556) | Cursor | no | `tests-fail-on-head` | packages/better-auth: exit 1, 3 failed of 1453; failing files: src/api/routes/update-user.test.ts, src/plugins/haveibeenpwned/haveibeenpwned.test.ts, src/plugin |
| [scalar#8623](https://github.com/scalar/scalar/pull/8623) | Cursor | no | `tests-fail-on-head` | packages/client-side-rendering: exit 1, no report |
| [better-auth#7471](https://github.com/better-auth/better-auth/pull/7471) | Cursor | no | `tests-fail-on-head` | packages/better-auth: exit 1, 6 failed of 1417; failing files: src/plugins/oidc-provider/oidc.test.ts, src/plugins/organization/organization.test.ts, src/plugin |
| [scalar#8520](https://github.com/scalar/scalar/pull/8520) | Cursor | no | `no-logic-lines` | 2 logic line(s) in 1 changed source file(s) |
| [liam#3077](https://github.com/liam-hq/liam/pull/3077) ¹ | Devin | no | `tests-fail-on-head` | frontend/internal-packages/agent: exit 1, 1 failed of 141; failing files: src/db-agent/tools/schemaDesignTool.test.ts |
| [liam#1074](https://github.com/liam-hq/liam/pull/1074) ¹ | Devin | no | `no-logic-lines` | 0 logic line(s) in 1 changed source file(s) |
| [liam#3344](https://github.com/liam-hq/liam/pull/3344) ¹ | Devin | no | `no-logic-lines` | 0 logic line(s) in 0 changed source file(s) |
| [liam#2067](https://github.com/liam-hq/liam/pull/2067) ¹ | Devin | no | `tests-fail-on-head` | frontend/apps/app: exit 1, 2 failed of 19; failing files: app/api/webhook/github/utils/__tests__/checkSchemaChanges.test.ts |
| [liam#3529](https://github.com/liam-hq/liam/pull/3529) | Devin | no | `no-logic-lines` | 0 logic line(s) in 0 changed source file(s) |
| [liam#3663](https://github.com/liam-hq/liam/pull/3663) | Devin | no | `no-logic-lines` | 2 logic line(s) in 1 changed source file(s) |
| [liam#3869](https://github.com/liam-hq/liam/pull/3869) ¹ | Claude Code | no | `tests-fail-on-head` | frontend/internal-packages/agent: exit 1, 3 failed of 259; failing files: src/workflow/nodes/validateInitialSchemaNode.test.ts |
| [giselle#1729](https://github.com/giselles-ai/giselle/pull/1729) | Claude Code | no | `stryker-failed` | apps/studio.giselles.ai: Stryker exit 1: No tests were executed. Stryker will exit prematurely. Please check your configuration. |
| [better-auth#8457](https://github.com/better-auth/better-auth/pull/8457) | Claude Code | no | `tests-fail-on-head` | packages/better-auth: exit 1, 2 failed of 1653; failing files: src/db/db.test.ts, src/plugins/oauth-proxy/oauth-proxy.test.ts |
| [scalar#8174](https://github.com/scalar/scalar/pull/8174) | Claude Code | no | `tests-fail-on-head` | packages/api-client: exit 1, 12 failed of 3535; failing files: src/libs/send-request/create-fetch-auth.test.ts, src/libs/send-request/create-request-operation.t |
| [figma-plugin#3490](https://github.com/tokens-studio/figma-plugin/pull/3490) | Claude Code | yes | `tests-fail-on-head` | packages/tokens-studio-for-figma: exit 1, 4 failed of 1357; failing files: src/app/components/TokenSetItem/TokenSetItem.test.tsx, src/app/components/TokenSetSel |
| [giselle#1688](https://github.com/giselles-ai/giselle/pull/1688) | Claude Code | no | `no-logic-lines` | 1 logic line(s) in 16 changed source file(s) |
| [scalar#6189](https://github.com/scalar/scalar/pull/6189) | Claude Code | no | `tests-fail-on-head` | packages/api-client: exit 1, 3 failed of 697; failing files: src/libs/send-request/create-fetch-auth.test.ts, src/libs/send-request/create-request-operation.tes |
| [liam#3119](https://github.com/liam-hq/liam/pull/3119) | Claude Code | no | `no-logic-lines` | 2 logic line(s) in 1 changed source file(s) |

## Per agent (counts only, not a ranking)

> **Warning.** Agent and repository are confounded: each agent's PRs come from one or two repos, and each repo has its own test culture, so differences here say more about the repos than the agents. The sample is tiny. Do not read this table as one agent being better or worse than another.

| agent | attempted | ran | RED | GREEN | mutants | survived | no coverage | repos of the PRs that ran |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| Copilot | 10 | 6 | 2 | 4 | 147 | 22 | 30 | figma-plugin, better-auth |
| OpenAI Codex | 10 | 5 | 3 | 2 | 171 | 82 | 29 | better-auth, giselle |
| Cursor | 10 | 3 | 0 | 3 | 104 | 34 | 0 | figma-plugin, giselle |
| Devin | 10 | 4 | 2 | 2 | 39 | 15 | 6 | liam |
| Claude Code | 10 | 2 | 0 | 2 | 25 | 2 | 0 | liam, better-auth |

## Placeholder env

Some tests need an env var only to build the URL of a service the repo itself mocks. For those, and only those, a placeholder on the reserved `.invalid` domain was set (`config/placeholder-env.json` has the rule and the evidence). Never for real backends (Supabase, databases). Every affected result file lists the variable under `placeholderEnv`; the tables above show it per PR.

## How this was run

- Each PR: worktree at the PR head, the repo's own package manager and lockfile, the workspace packages its `turbo.json` lists as test prerequisites, then the repo's own vitest/jest on the packages that own the changed source. Then StrykerJS 10.1.1 on the changed lines only (perTest coverage, concurrency 2, 15 min per Stryker package run; Stryker's own initial test run may take up to 12 min of that). Install is limited to 25 min and the test run on head to 10 min (one retry on failure). Tests run locally, not in the repo's original CI.
- Same gates as Phase 3 (`docs/phase3-selection.md`). Raw output per PR: `results/<owner>__<repo>-<pr>.json`; this table: `results/summary.csv` / `results/summary.json`; HTML: `results/report.html`.
- Generated 2026-12-16 06:18 UTC.

## Notes on this run

Everything that went wrong or was changed during the run, so the numbers can be checked against it.

- **Reused Phase 3 results.** 18 of the 50 PRs had already been attempted in the Phase 3 selection run with the same
  code and limits. 14 of those results were reused as they are (marked ¹ in the tables, `reusedFrom` in the JSON).
  The other 4 (figma-plugin#3724, #3808, #3537, #3696) had been `tests-fail-on-head` in Phase 3, before the
  `LICENSE_API_URL` placeholder existed, so they were re-run with it.
- **The laptop went to sleep.** At 21:38 UTC on 15 Dec the machine (on battery, lid closed) slept for about 6 hours.
  Every limit in the pipeline counts wall-clock time, so three PRs were wrongly skipped (figma-plugin#3533
  `mutation-time-limit`, scalar#8424 install "timeout", better-auth#8112 `mutation-time-limit`), and scalar#8404 was
  interrupted. Those four results were moved to `results-sleep-invalid/` (with the log) and the PRs were run again
  from scratch. The batch runner now compares wall-clock time with a monotonic clock that stops during sleep. If a
  run lost 60 s or more to sleep, it is discarded and repeated (up to 3 times). After the restart this never fired.
- **Stryker's initial test run timed out at its own default.** For better-auth#7441 and #7471, Stryker stopped after
  its built-in 5-minute limit for the initial test run (`dryRunTimeoutMinutes`), on `packages/better-auth`
  (about 1,450 tests with per-test coverage). The limit was raised to 12 minutes, which stays inside the 15-minute
  limit per package. Every other initial run in the batch had finished in under 5 minutes, so the change cannot
  affect any other result. Both PRs were re-run; the first attempts are in `results-superseded/phase4-retry/`.
  On the re-run both PRs then failed the earlier step, the repo's own tests on head, in both the run and its one
  retry. Different tests failed each time (7441: 10 of 1,416, in db, account and sign-in suites; 7471: 6 of 1,417,
  in oidc, organization and two-factor suites). The failures were vitest's 5 s per-test timeout under heavy load, and
  the first attempt had passed all of them. They are reported as `tests-fail-on-head` (flaky under load), as the rule
  says. They were not re-run again until they passed, because that would be picking results.
- **A network error during install.** scalar#6189 failed `pnpm install` with `EHOSTUNREACH`, a temporary network
  error and not a property of the PR. It was re-run once. The install then worked, and the PR failed
  its tests on head (3 of 697 in `packages/api-client`, in the same `send-request` test files that fail for scalar#8424,
  #8470 and #8174), so it is reported as `tests-fail-on-head`.
- **Genuine time limit.** figma-plugin#3696 hit the 15-minute Stryker limit at 20:37–20:55 UTC while the machine was
  awake. That result is kept.
- **Tests that fail on head are not fixed.** 14 PRs skip as `tests-fail-on-head`. Except for the documented
  `LICENSE_API_URL` placeholder for figma-plugin, no env var, service or test was changed to make them pass. Their
  failing test files are listed in the skipped table.
- **Stryker cannot run some suites.** scalar#8404 and #8474: the tests crash inside Stryker's sandbox
  (`Cannot destructure property 'mod' of 'threads.workerData'`). giselle#1729 and #2393: Stryker's vitest runner
  executes no tests in that app's config. These are tool limitations and recorded as `stryker-failed`.
