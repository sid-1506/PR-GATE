# Superseded results (not used in any statistic)

These are real runs from intermediate Phase 3 selection passes, made while harness
bugs were still being fixed (see `docs/phase3-selection.md`, implementation notes).
After the fixes, the final pass (`results/phase3-selection.json`) stopped earlier in
each agent's list and never reached these PRs, so they are outside the selection.
They are kept so nothing is hidden.

- better-auth#8112 (OpenAI Codex): ran, 27 mutants, 19 killed, 2 survived, 6 no coverage, score 70.37.
- figma-plugin #3533, #3586, #3621, #3763 (Copilot), #3824 (Cursor): skipped, tests fail on head (`AddLicenseKey`, needs CI secret `LICENSE_API_URL`).
