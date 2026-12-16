# Five reel ideas, all from real runs

Every number, file and line below comes from a committed result file or a hand check in this repo. PRs are named by
repo, number and the dataset's agent label, never by developer. No reel compares agents.

---

## Reel 1: one line deleted, all tests still green

- **PR:** https://github.com/better-auth/better-auth/pull/7430 (Copilot, merged): "fix(i18n): validate defaultLocale exists in translations"
- **Code:** `packages/i18n/src/index.ts`, line 86: `defaultLocale = "en" as Locales[number];`
  ([permalink](https://github.com/better-auth/better-auth/blob/44ab13705bf3903c1a9586545521d5817fa974c6/packages/i18n/src/index.ts#L86))
- **Test that should catch it:** `packages/i18n/src/i18n.test.ts`, line 307, "should use 'en' as default when available but not specified"
  ([permalink](https://github.com/better-auth/better-auth/blob/44ab13705bf3903c1a9586545521d5817fa974c6/packages/i18n/src/i18n.test.ts#L307))
- **Numbers:** Stryker deleted the body of that `else if` branch. All 14 tests in `packages/i18n` still passed. On the
  PR's changed lines: 15 mutants, 11 killed, 4 survived, raw score 73.33% (GREEN at the 60% threshold).
  Source: `results/better-auth__better-auth-7430.json`.
- **Why:** the test's expected "Invalid email or password" is the `en` translation the test supplies, and also,
  word for word, better-auth's built-in message (`packages/core/src/error/codes.ts:11`). With the line deleted,
  nothing is translated, and the built-in message comes through unchanged.
- **Hand check:** a throwaway test with a distinct `en` string passed on the original and failed on the mutant
  (`evidence/survivors.md`, section 1).
- **Story beats:** show the line → delete it → run the 14 tests → all green → show that the expected string equals
  the built-in default.
- **Caveat to say on camera:** "This PR still scored GREEN overall, and 3 of its other 4 survivors are mutants no
  test could ever catch. One missing assertion, not careless work."

---

## Reel 2: tests that cannot fail, or no longer run

Two findings. Use the merged one as the main beat and the unmerged one only with its label.

**2a. Side finding: 12 existing tests stop running (giselle#952)**

- **PR:** https://github.com/giselles-ai/giselle/pull/952 (OpenAI Codex, merged): "Add pull request diff retrieval"
- **File / line:** `packages/giselle-engine/src/core/github/trigger-utils.test.ts`, line 216: `describe(id, …)` became `describe.skip(id, …)`
  ([permalink](https://github.com/giselles-ai/giselle/blob/ea4e3441f0eeb149ddf2175ab3d873fe7f42302e/packages/giselle-engine/src/core/github/trigger-utils.test.ts#L216))
- **Numbers:** 3 PR cases × 4 table rows = 12 test cases that ran at the base and do not run at the head. In the
  batch run of this PR, `packages/giselle-engine` had 96 tests, of which 84 ran and passed and 12 were skipped.
  Stryker made 39 changes on the PR's changed lines; none were caught (0 killed, 39 survived).
  Source: `results/giselles-ai__giselle-952.json`, `evidence/weak-tests.md` section 1.
- **Caveat to say on camera:** "The diff doesn't say why these were skipped, and we didn't check whether
  turning them back on would catch those 39 changes. We only show what the diff does: tests that used to run, don't."
  Do not say or imply that anything was hidden.

**2b. A test whose title promises something it never checks (figma-plugin#3418)**

- **PR:** https://github.com/tokens-studio/figma-plugin/pull/3418 (Copilot, **not merged**): "Allow folder import for free users"
- **File / line:** `packages/tokens-studio-for-figma/src/app/store/providers/__tests__/file.test.tsx`, line 24
  ([permalink](https://github.com/tokens-studio/figma-plugin/blob/3491a595ba04e053ea02a8ae6fae037c01b97fae/packages/tokens-studio-for-figma/src/app/store/providers/__tests__/file.test.tsx#L20-L25))
- **The test:** "should always enable multi-file functionality regardless of user plan", whose only assertion is
  `expect(result.current.readTokensFromFileOrDirectory).toBeDefined()`. The hook takes no user plan and always
  returns that function, so the assertion holds whatever the code does about plans.
- **Caveat to say on camera:** "This PR was not merged. It's from the evidence pool, not the 50-PR study, and it's
  1 of only 3 flags in 239 new tests we scanned. Tests that can't fail were rare."

---

## Reel 3: mutation testing in 30 seconds

- **Run:** `DEMO_PAUSE=1 scripts/demo.sh` (live, default PR better-auth#7430) or `scripts/demo.sh --replay`
  (prints the recorded result, no install).
- **What appears on screen:** the weak-assertion scan, the repo's own tests passing on the PR head, Stryker on the
  changed lines only, then the survivor list with each row labelled from the hand review
  (`evidence/survivor-review.json`).
- **Numbers shown:** 15 mutants, 11 killed, 4 survived, 73.33%. Live mode writes to `.work/demo/`, never to
  `results/`.
- **Timing:** the recorded run took 48 s end to end (install 20 s, build 9 s, tests 4 s, Stryker 13 s;
  `timings` in the result file). A live re-run reuses the install and takes well under a minute. Only the first run
  on a fresh machine clones and installs, which takes minutes, so record a warm run.
- **Script (voice-over):** "Mutation testing changes your code on purpose, one small change at a time. If your tests
  still pass, they didn't notice. We do it only on the lines a PR changed."
- **Caveat to say on camera:** "A change that survives isn't automatically a bug. Some changes can't alter behaviour
  at all, and we check those by hand."

---

## Reel 4: the funnel and the headline table

- **Source:** `REPORT.md`, `results/summary.csv`, `results/report.html` (generated from the 50 result files).
- **The funnel (show first, in this order):**
  - attempted **50** agent PRs from 5 public repos (the Phase 1 candidates, 10 per agent label);
  - skipped **30**: 14 tests already fail on the PR head on our machine, 10 change no logic Stryker can mutate,
    4 Stryker could not run, 1 hit the 15-min limit, 1 had fewer than 3 mutants;
  - **20 ran**.
- **Headline numbers (the 20 that ran):** 486 planted changes on changed lines; tests caught 266; **155 survived**
  (a test ran the line and didn't notice); 65 were on lines no test runs. Raw changed-line score: median 64.9%,
  pooled 54.7%. At the 60% threshold: **7 RED, 13 GREEN**.
- **Table to show:** the "PRs that ran" table in `REPORT.md` (one row per PR: mutants, killed, survived, no coverage,
  score, "tests did not catch N of M planted changes"). `results/report.html` is the screen-ready version.
- **Do not show** the per-agent table as a ranking. If it appears at all, it appears with its warning: agent and
  repo are confounded (each agent's PRs that ran come from one or two repos), and 2–6 PRs per agent ran.
- **Caveat to say on camera:** "Twenty PRs, five repos: that's a description of these PRs, not of AI agents. And a
  survivor isn't automatically a bug. When we checked by hand, a good share were changes no test could ever catch."
- Never say "we analysed 50 PRs". Say "we tried 50; 20 could be run end to end".

---

## Reel 5: the live gate turns a PR red

- **Where:** scratch repository `pr-gate-demo`, a replay of real PRs (see `examples/fork-demo.md`; make it public
  before posting).
- **RED:** https://github.com/sid-1506/pr-gate-demo/pull/3, a replay of giselle#1162 (OpenAI Codex, merged):
  `🔴 pr-gate: RED`, "tests did not catch 8 of 10 planted changes on the changed lines (score 20%, threshold 60%)",
  red ✗ on the "Fail on RED" step. Comment: [comment](https://github.com/sid-1506/pr-gate-demo/pull/3#issuecomment-7761380686). Run: [run 49733978140](https://github.com/sid-1506/pr-gate-demo/actions/runs/49733978140).
- **GREEN:** https://github.com/sid-1506/pr-gate-demo/pull/4, a replay of giselle#2391 (Cursor, merged):
  `🟢 pr-gate: GREEN`, "tests did not catch 17 of 52 planted changes (score 67.31%)". Comment: [comment](https://github.com/sid-1506/pr-gate-demo/pull/4#issuecomment-7761400164).
  Run: [run 49733978367](https://github.com/sid-1506/pr-gate-demo/actions/runs/49733978367).
- **Row to zoom into on #3:** `packages/language-model/src/google.ts:39`, `startsWith("gemini-2.5-flash-lite-preview-")`
  → `false`. The PR's only new test line parses the exact id, so the new fallback branch never runs (hand-checked:
  `evidence/survivors.md`, section 2).
- **Story beats:** open the PR → the check goes red → scroll to the comment → zoom into the survivor table → open #4
  for contrast.
- **Caveat to say on camera:** "These are replays of PRs that were already merged, in our own scratch repo, not the
  original projects. RED means changes went unnoticed, not that the code is broken. And GREEN at 67% still let 17
  changes through."
