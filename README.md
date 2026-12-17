# pr-gate

A GitHub Action that checks whether the tests in a pull request would notice if the changed code were broken.

AI agents often add tests that pass but protect nothing. pr-gate runs on each pull request and tells you which changed lines have no real test behind them.

## How it works

1. **Scan the new tests.** Flags assertions that cannot fail: no assertion, only `toBeDefined`, snapshot-only, only "mock was called", skipped tests, swallowed errors, `expect(x).toBe(x)`.
2. **Mutate the changed lines.** Runs the repo's tests, then uses [StrykerJS](https://stryker-mutator.io) to make small changes (mutants, e.g. `a + b` to `a - b`) on only the lines the PR changed.
3. **Count the survivors.** A mutant that no test fails on has survived. Each survivor is listed with file, line, original code and mutated code.
4. **Verdict.** RED if the changed-line mutation score is below the threshold (default 60%) or the new tests carry 2 or more weak-assertion flags. Otherwise GREEN.

## Use it

Needs a JavaScript or TypeScript repo that uses vitest or jest, with tests that pass in CI.

Create `.github/workflows/pr-gate.yml` in your repository:

```yaml
name: pr-gate
on: pull_request

permissions:
  contents: read
  pull-requests: write
  issues: write

jobs:
  pr-gate:
    runs-on: ubuntu-latest
    timeout-minutes: 45
    steps:
      - uses: actions/checkout@v5
        with:
          ref: ${{ github.event.pull_request.head.sha }}
          fetch-depth: 0
      - uses: sid-1506/PR-GATE@main
        with:
          threshold: "60"
```

That is all. On every pull request, pr-gate posts one comment (updated on each push) with the verdict, the survivor table and the weak-assertion flags. The job fails when the verdict is RED.

If your tests need environment variables, add them under `env:` on the `pr-gate` step, the same way you do in your normal CI. A full template with comments is in [examples/workflows/pr-gate.yml](examples/workflows/pr-gate.yml).

### Inputs

| input | default | meaning |
|---|---|---|
| `threshold` | `60` | RED when the changed-line mutation score is below this percentage |
| `fail-on-red` | `true` | fail the job on RED; set `false` to only comment |
| `comment` | `true` | post or update the PR comment |
| `time-limit` | `15` | minutes Stryker may spend per package before the run is recorded as skipped |
| `concurrency` | `2` | parallel test-runner processes |
| `node-version` | `22` | Node version used to install and test your repo |
| `working-directory` | `.` | where the repo is checked out |

Outputs: `verdict` (RED, GREEN or NONE) and `score` (percent).

## Reading the result

- **Killed**: a mutant was planted and at least one test failed. The line is protected.
- **Survived**: a test runs the line but none failed when it changed.
- **No coverage**: no test runs the line.
- **Score** = (killed + timeout) / (killed + timeout + survived + no coverage), on changed lines only.
- **NONE**: the check could not run, for example because your tests already fail on the PR head. The comment gives the reason.

A survivor is not automatically a bug. Some are a missing assertion; others are strings, config, or changes that cannot alter behaviour (equivalent mutants). Read the table before acting on a RED.

## Run it locally

Node 20 or newer and git.

```bash
npm ci && npm run build

# weak-assertion scan between two commits of any local clone
node dist/cli.js scan --repo path/to/repo --base <base-sha> --head <head-sha>

# both checks on the current checkout; exit code 1 means RED
PR_GATE_NODE=path node dist/cli.js gate --repo path/to/repo --base <base-sha>
```

To see the Action work on a real agent PR without touching your own repository, see [examples/fork-demo.md](examples/fork-demo.md).

## Limitations

- JavaScript and TypeScript only, and only vitest or jest. Other runners and packages without tests are reported as skipped.
- Only the lines the PR changed are mutated. Code it affects indirectly is not covered.
- pr-gate installs and runs your tests itself. If they need secrets, databases or services that the job does not provide, they fail and the check reports NONE.
- On pull requests from forks the default token is read-only, so the comment cannot be posted. The verdict is still in the job summary.
- A monorepo install plus Stryker usually takes a few minutes. Very large jest suites can hit the time limit.

## Study

pr-gate was built and tried on pull requests written by AI coding agents from the public [AIDev dataset](https://huggingface.co/datasets/hao-li/AIDev). Full table and method: [REPORT.md](REPORT.md).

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

The sample is small (20 PRs from 5 repositories) and says nothing about AI agents in general. Reports name the repository, PR number and agent label only, never individual developers.

## Repository layout

| path | what |
|---|---|
| `action.yml`, `action/` | the GitHub Action |
| `src/scan` | weak-assertion scanner, rules in [docs/scan-rules.md](docs/scan-rules.md) |
| `src/mutate` | install, tests on head, Stryker on changed lines, batch runner |
| `src/report` | summary and report generation |
| `data/`, `results/`, `evidence/` | the 50 candidate PRs, per-PR results, hand-checked findings |

MIT licensed.
