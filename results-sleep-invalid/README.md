# Results invalidated by machine sleep (not used in any statistic)

The batch ran on a laptop on battery. At 21:38 UTC on 2026-12-15 the lid was closed and macOS went into
clamshell sleep (`pmset -g log`), which `caffeinate` cannot prevent on battery. pr-gate's time limits are
wall-clock, so runs that spanned the sleep hit limits they never really used:

- figma-plugin#3533: `mutation-time-limit` after 3 h of wall time (limit 15 min)
- scalar#8424: `install-failed`, install "timed out" after 33 min of wall time
- better-auth#8112: `mutation-time-limit` (the same PR ran in 39 s in an earlier pass, see results-superseded/)
- scalar#8404: still running when the batch was stopped

They were moved here and re-run. Since then the batch runner compares wall-clock time with a monotonic
clock that stops during sleep, and discards and re-runs any PR the machine slept through.
`batch-progress-until-restart.log` is the progress log up to the restart.
