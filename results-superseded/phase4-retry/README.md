# First attempts of three PRs that were re-run in Phase 4

| PR | first attempt | why it was re-run | final result (in `results/`) |
|---|---|---|---|
| better-auth#7441 | `stryker-failed`: Stryker's initial test run hit its 5-min default (`dryRunTimeoutMinutes`) | limit raised to 12 min (inside the 15-min package limit) | `tests-fail-on-head`: 10 of 1,416 tests hit vitest's 5 s timeout, in the run and its retry |
| better-auth#7471 | same as #7441 | same | `tests-fail-on-head`: 6 of 1,417, same kind of timeout |
| scalar#6189 | `install-failed`: `EHOSTUNREACH` (network) during `pnpm install` | temporary network error | `tests-fail-on-head`: 3 of 697, the same files as other scalar PRs |

Each PR was re-run once. `logs/` keeps the Stryker and install logs of the first attempts. See `docs/batch-run-notes.md`.
