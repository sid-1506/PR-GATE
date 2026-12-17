# Demo: watch pr-gate turn a real PR red (or green)

This runs the pr-gate GitHub Action on **real agent PRs from the study**, replayed in a scratch repository you own.
Nothing is planted: the base branch is the original repository at the PR's merge-base, and the PR branch is the
original diff applied as one commit.

## Live examples

Both run in the scratch repository `pr-gate-demo`. It is **private**; make it public (Settings → General → Danger
Zone → Change visibility) before you link it anywhere.

| replayed PR | agent | scratch PR | verdict | numbers | PR comment | Actions run |
|---|---|---|---|---|---|---|
| [giselle#1162](https://github.com/giselles-ai/giselle/pull/1162) | OpenAI Codex | [pr-gate-demo#3](https://github.com/sid-1506/pr-gate-demo/pull/3) | 🔴 RED | 10 mutants: 2 killed, 6 survived, 2 no coverage, score 20% | [comment](https://github.com/sid-1506/pr-gate-demo/pull/3#issuecomment-7761380686) | [run 49733978140](https://github.com/sid-1506/pr-gate-demo/actions/runs/49733978140) |
| [giselle#2391](https://github.com/giselles-ai/giselle/pull/2391) | Cursor | [pr-gate-demo#4](https://github.com/sid-1506/pr-gate-demo/pull/4) | 🟢 GREEN | 52 mutants: 35 killed, 17 survived, 0 no coverage, score 67.31% | [comment](https://github.com/sid-1506/pr-gate-demo/pull/4#issuecomment-7761400164) | [run 49733978367](https://github.com/sid-1506/pr-gate-demo/actions/runs/49733978367) |

PRs #1 and #2 in the same repository are the first live test of the same two replays. They ran an earlier version of
the Action (with checkout/setup-node v4), reached the same verdicts and numbers, and were closed when the branches
were rebuilt with the final code. #3 and #4 run the code in this commit. Their first runs (49733797338, 49733799635) failed before pr-gate started:
`actions/setup-node@v5` caches the repo's package manager by default and could not find `pnpm` before corepack was
enabled. `action.yml` now sets `package-manager-cache: false`. The runs linked above are the re-runs after that fix.

The numbers match the local batch run of the same PRs exactly (`results/giselles-ai__giselle-1162.json`,
`results/giselles-ai__giselle-2391.json`).

## Screenshot-ready description

**Shot 1: the PR page of pr-gate-demo#3.** At the bottom, the "Checks" box shows `pr-gate / pr-gate` with a red ✗.
Above it is one comment from `github-actions`:

- heading `🔴 pr-gate: RED`;
- the line `tests did not catch 8 of 10 planted changes on the changed lines (score 20%, threshold 60%)`;
- a small table: mutants 10, killed 2, survived 6, no coverage 2;
- a table of the planted changes no test caught. The row to zoom in on is
  `packages/language-model/src/google.ts:39`, `ConditionalExpression`,
  `ctx.value.startsWith("gemini-2.5-flash-lite-preview-")` → `false`;
- the note that not every survivor is a bug;
- "This PR adds no new test cases" under the weak-assertion heading. The PR changes one line of an existing test
  instead (see `evidence/survivors.md`, section 2).

**Shot 2: the Actions run of #3.** The job shows the step "Run ./.github/actions/pr-gate". Expand it to see the
Action's own steps: setup-node, "Enable corepack", "Install pr-gate", "Run both checks" (its log ends with
`pr-gate verdict: RED: tests did not catch 8 of 10 …`), "Comment on the pull request", and "Fail on RED", which
is where the job fails. The job summary repeats the comment.

**Shot 3: pr-gate-demo#4**, the same layout with `🟢 pr-gate: GREEN`, `tests did not catch 17 of 52 planted
changes on the changed lines (score 67.31%, threshold 60%)` and a green check.

On camera, say that the survivor table lists changes that went unnoticed, not proven bugs, and that GREEN at 67%
still means 17 planted changes went unnoticed.

## Replay any PR from the study yourself

```bash
# 1. clone + run the PR once locally, so .work/ has the original repo
npx tsx src/cli.ts mutate --candidates data/candidates.json --pr giselles-ai/giselle#1162

# 2. build the two replay branches in an empty scratch repo
scripts/replay-pr.sh giselles-ai/giselle#1162 ../pr-gate-demo

# 3. push both branches to a new GitHub repo you own, then open a PR  replay/1162/pr → replay/1162/base
cd ../pr-gate-demo
git remote add origin https://github.com/<you>/pr-gate-demo.git
git push -u origin replay/1162/base replay/1162/pr
```

Two things to know:

- **GitHub may not run the workflow for the first PR.** If the branches were created in the same push, GitHub
  sometimes doesn't register the workflow file and nothing happens when the PR is opened. Pushing one more commit to
  the PR branch (`git commit --allow-empty -m "Trigger pr-gate" && git push`) sends a `synchronize` event, and the
  run starts. This happened in our own demo.
- **PRs from forks get a read-only token.** For a PR opened *from* a fork *into* someone else's repo, GitHub gives
  the workflow a token that can't comment. pr-gate then logs a warning instead of failing, and the full verdict still
  appears in the run's **job summary**. Replaying in a repo you own (as above) avoids this.

## Use it on a fork of your own project

Copy [workflows/pr-gate.yml](workflows/pr-gate.yml) into `.github/workflows/` of your fork, replace
`sid-1506/PR-GATE@main` with where you host pr-gate (or vendor it under `.github/actions/pr-gate` and use
`./.github/actions/pr-gate`), and open a PR inside the fork. If your tests need env vars, set them on the pr-gate
step as you would in normal CI.
