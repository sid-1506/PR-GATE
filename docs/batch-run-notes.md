# Notes on the 50-PR batch run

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
