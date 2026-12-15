# Phase 3: changed-line mutation runs

The selection rule was fixed and committed before any run (`docs/phase3-selection.md`,
commit `50f6332`). The full attempt log is `results/phase3-selection.json`; the
per-PR raw output is `results/<owner>__<repo>-<pr>.json`.

Setup: macOS, 8 CPUs, 8 GB RAM. Node 22.
StrykerJS 10.1.1 with each repo's own vitest; concurrency 2; perTest coverage.
The tests run locally at the PR head, not in the repo's original CI.

## Selected PRs

Score = (killed + timeout) / (killed + timeout + survived + no-coverage), on the
lines the PR changed. Times are in seconds.

| PR | Agent | Install | Build | Tests | Mutation | Mutants | Killed | Survived | No cov. | Timeout | Score |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| [better-auth#7430](https://github.com/better-auth/better-auth/pull/7430) | Copilot | 20.0 | 8.7 | 3.8 | 13.2 | 15 | 11 | 4 | 0 | 0 | 73.3% |
| [giselle#1162](https://github.com/giselles-ai/giselle/pull/1162) | OpenAI Codex | 12.2* | 0.9 | 0.8 | 3.4 | 10 | 2 | 6 | 2 | 0 | 20.0% |
| [giselle#2391](https://github.com/giselles-ai/giselle/pull/2391) | Cursor | 15.5* | 14.3 | 2.3 | 13.6 | 52 | 35 | 17 | 0 | 0 | 67.3% |
| [liam#3649](https://github.com/liam-hq/liam/pull/3649) | Devin | 28.4 | 2.7 | 1.4 | 16.1 | 8 | 8 | 0 | 0 | 0 | 100% |
| [liam#2723](https://github.com/liam-hq/liam/pull/2723) | Claude Code | 17.0 | 9.4 | 2.9 | 4.8 | 5 | 5 | 0 | 0 | 0 | 100% |
| **Total** | | | | | | **90** | **61** | **27** | **2** | **0** | **67.8%** |

Notes on the times:

- Install times are measured on a warm pnpm store. The one cold install I timed
  (figma-plugin, the first PR attempted) took 184 s.
- \* For the two giselle PRs the dependencies were already installed in that
  worktree by an earlier attempt. The install time shown is the time recorded
  when that install actually ran; this run reused it.
- "Build" means building the workspace packages that the repo's `turbo.json`
  lists as test prerequisites.

Tests on head, all passing with no retries:

- better-auth#7430: `packages/i18n`, 14/14.
- giselle#1162: `packages/language-model`, 18/18.
- giselle#2391: `packages/language-model` 47/47 and `packages/node-registry` 23/23.
- liam#3649: `frontend/internal-packages/db`, 18/18.
- liam#2723: `frontend/internal-packages/agent`, 95/95.

Survivors vs no coverage: 27 mutants were run by at least one test and still
survived. 2 mutants (both giselle#1162, `google.ts` lines 39–40) were on lines
no test reaches at all. All survivors are hand-classified in
`evidence/survivors.md`.

## Skipped: 13 attempts before the 5 selections

| Reason | Count | PRs |
|---|---:|---|
| tests-fail-on-head | 7 | figma-plugin #3724, #3537, #3696, #3808; liam #3077, #2067, #3869 |
| no-logic-lines (fewer than 3 changed lines inside function bodies) | 5 | better-auth #7579 (2 lines); figma-plugin #3685 (1); giselle #970 (0); liam #1074 (0), #3344 (0) |
| stryker-failed | 1 | giselle #2393 |

What the failures were:

- **figma-plugin (4).** `AddLicenseKey` tests fail on head in every figma PR I
  ran. They need the CI secret `LICENSE_API_URL`; I did not invent a value. In
  #3537 and #3808, other suites also fail on head (`updateVariables`,
  `checkIfTokenCanCreateVariable`, `ImportedTokensDialog`).
- **liam #2067 and #3869.** The tests need Supabase credentials (URL and key, and
  `SUPABASE_SERVICE_ROLE_KEY`). These are secrets, so I did not invent them.
- **liam #3077.** PGlite crashed with "memory access out of bounds" in
  `schemaDesignTool.test.ts`, and failed again on the one retry.
- **giselle #2393.** The repo's tests pass on head, but Stryker's dry run reported
  "No tests were executed" for `internal-packages/workflow-designer-ui`. I did not
  find a config that fixes this without editing the repo, so I recorded it as a
  tool failure.

## Files outside the selection

- `results-attempt1/`: the first selection run. It hit harness bugs that were
  fixed afterwards; see the implementation notes in `docs/phase3-selection.md`.
  Kept for the record and not used in any number.
- `results-superseded/`: PRs that intermediate runs reached while those harness
  bugs were still being fixed. After the fixes, the final run stopped earlier in
  each agent's list, so these are outside the selection and outside every number
  above. better-auth#8112 (Codex) is one of them. It ran cleanly: 27 mutants,
  19 killed, 2 survived, 6 no coverage, 70.4%. The other five are figma-plugin
  skips with the same `AddLicenseKey` failure.
