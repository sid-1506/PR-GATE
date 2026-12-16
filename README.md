# pr-gate

<!-- funnel:start -->
**Study:** 50 AI-agent PRs attempted, 30 skipped, **20 ran** (full table: [REPORT.md](REPORT.md)).

- **Attempted:** 50 PRs (the Phase 1 candidate list)
- **Skipped:** 30
  - 14 × `tests-fail-on-head`: the repo's own tests fail at the PR head on this machine
  - 10 × `no-logic-lines`: fewer than 3 changed lines inside function bodies (renames, config, types)
  - 4 × `stryker-failed`: Stryker could not run the tests
  - 1 × `mutation-time-limit`: Stryker exceeded the time limit
  - 1 × `fewer-than-3-mutants`: Stryker generated fewer than 3 mutants on the changed lines
- **Ran (tests pass on head, changed-line mutation completed):** 20

Of the 20 that ran: 7 RED, 13 GREEN; 486 planted changes, 155 survived, 65 on lines no test runs. Survivors are not all bugs (see Limitations).
<!-- funnel:end -->

## What it does

1. Takes a pull request on a JavaScript/TypeScript repo that uses vitest or jest.
2. Scans the test code the PR **adds** for assertions that cannot fail (no assertion, only `toBeDefined`, snapshot-only, only "mock was called", skipped tests, swallowed errors, `expect(x).toBe(x)`).
3. Runs the repo's own tests at the PR head, then lets [StrykerJS](https://stryker-mutator.io) plant small changes (mutants) on **only the lines the PR changed**.
4. Counts how many planted changes the tests did not catch, and lists each one with its file, line, original code and mutated code.
5. Gives a verdict: **RED** if the changed-line mutation score is below 60% (configurable) or the new tests carry 2+ weak-assertion flags, otherwise **GREEN**.

It was built to check pull requests written by AI coding agents, using the public [AIDev dataset](https://huggingface.co/datasets/hao-li/AIDev). It works on any PR.

## Quick start

Node 20+ and git are needed.

```bash
npm ci && npm run build

# weak-assertion scan of a PR (any local clone, any two commits)
node dist/cli.js scan --repo path/to/repo --base <base-sha> --head <head-sha>

# both checks on the current checkout (what the GitHub Action runs); exit code 1 means RED
PR_GATE_NODE=path node dist/cli.js gate --repo path/to/repo --base <base-sha>

# replay one PR from the study at a readable speed (screen recording)
scripts/demo.sh            # live
scripts/demo.sh --replay   # print the recorded result only
```

The batch study (`pr-gate batch`, `pr-gate report`) is described in [REPORT.md](REPORT.md).

## Run it on your repo

Add `.github/workflows/pr-gate.yml` (full file: [examples/workflows/pr-gate.yml](examples/workflows/pr-gate.yml)):

```yaml
on: pull_request
permissions: { contents: read, pull-requests: write, issues: write }
jobs:
  pr-gate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
        with: { ref: "${{ github.event.pull_request.head.sha }}", fetch-depth: 0 }
      - uses: OWNER/pr-gate@main   # where you host this repo, or a vendored copy: ./.github/actions/pr-gate
        with: { threshold: "60" }
```

Each PR gets **one comment** (updated on every push) with the verdict, a table of the planted changes no test caught, and the weak-assertion flags. The job fails when the verdict is RED (`fail-on-red: "false"` turns that off). Pass any env vars your tests need on the step, as in your normal CI.

To try it without touching your repo, [examples/fork-demo.md](examples/fork-demo.md) shows how to replay a real PR in a scratch repository with `scripts/replay-pr.sh`. Two live examples (one RED, one GREEN) are listed there.

## How to read a verdict

```
🔴 pr-gate: RED
tests did not catch 8 of 10 planted changes on the changed lines (score 20%, threshold 60%)
```

- **Killed**: Stryker changed the line and at least one test failed. The tests protect that line.
- **Survived**: a test runs the line, but none failed when it changed. Either an assertion is missing, or the change does not matter (see equivalent mutants below).
- **No coverage**: no test runs that line at all.
- **Score** = (killed + timeout) / (killed + timeout + survived + no coverage), on the changed lines only.
- **NONE**: the mutation check could not run (for example, the repo's tests already fail on the PR head). The comment says why.

A RED verdict says that planted changes went unnoticed. It does not say the tests are bad or the author was careless. Read the survivor table: some rows will be real gaps (a branch no test exercises); others will be strings or config that nobody tests, or changes that cannot alter behaviour.

## Limitations

- **JS/TS only**, and only vitest or jest. Other runners, and packages without test files, are reported as skipped.
- **Stryker's incremental limits.** Only lines changed by the PR are mutated, so code the PR touches indirectly is not covered. Stryker cannot mutate every construct (type-only code, some generated code), and a few repos' setups do not run under Stryker at all (recorded as `stryker-failed`).
- **Local test run, not the original CI.** pr-gate installs and tests the PR itself. A repo whose tests need secrets, databases or services fails "tests on head" and is skipped, even if its own CI was green.
- **Placeholder env.** In the batch study, a test-only env var that just builds the URL of a service the repo already mocks may be set to a `.invalid` placeholder ([config/placeholder-env.json](config/placeholder-env.json)). Each result records it, and the report shows a "ran with placeholder env" column. Real backends never get placeholders.
- **Equivalent mutants.** Some survivors cannot be caught by any test, because the mutated code behaves the same (for example, a value that is overwritten later). pr-gate does not remove them automatically; in a hand review of 27 survivors, 10 were equivalent or nearly so ([evidence/survivors.md](evidence/survivors.md)). The raw score is therefore a lower bound on how well the tests protect the change.
- **Runtime.** A monorepo install plus Stryker usually takes a few minutes; very large jest suites can hit the time limit.

## Repository layout

| path | what |
|---|---|
| `src/scan` | weak-assertion scanner (Babel AST), rules in [docs/scan-rules.md](docs/scan-rules.md) |
| `src/mutate` | worktree, install, tests on head, Stryker on changed lines, batch runner |
| `src/gate.ts`, `action.yml`, `action/` | GitHub Action |
| `src/report` | `summary.csv`, `summary.json`, `REPORT.md`, `report.html` |
| `data/` | the 50 candidate PRs and how they were chosen ([docs/dataset-notes.md](docs/dataset-notes.md)) |
| `results/` | one JSON per PR, plus the summaries |
| `evidence/` | hand-checked findings used in content |

Reports name the repository, PR number and agent label only, never individual developers. Per-agent numbers are not a ranking: agent and repository are confounded, and the sample is small.

MIT licensed.
