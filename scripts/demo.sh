#!/usr/bin/env bash
# Replays one PR end to end at a readable speed, for screen recording.
#
#   scripts/demo.sh                 live: weak-assertion scan + Stryker on changed lines
#   scripts/demo.sh --replay        no runs: prints the recorded result from results/
#   PR=giselles-ai/giselle#1162 scripts/demo.sh
#
# Speed knobs: DEMO_PAUSE (seconds between steps, default 2), DEMO_TYPE (seconds per
# typed character, default 0.02). Set both to 0 for a quick dry run.
#
# Live mode writes to .work/demo/, never to results/, so the committed numbers stay
# as they were. The first live run of a PR clones and installs (minutes); later runs
# reuse the worktree under ~/.cache/pr-gate/trees and take under a minute.
set -euo pipefail

cd "$(dirname "$0")/.."
ROOT="$PWD"
PR="${PR:-better-auth/better-auth#7430}"
PAUSE="${DEMO_PAUSE:-2}"
TYPE="${DEMO_TYPE:-0.02}"
THRESHOLD="${PR_GATE_THRESHOLD:-60}"
MODE=live
[[ "${1:-}" == "--replay" ]] && MODE=replay

# Homebrew's default node can be broken on this kind of setup; prefer a known-good one.
for d in /opt/homebrew/opt/node@22/bin /usr/local/opt/node@22/bin; do
  [[ -x "$d/node" ]] && PATH="$d:$PATH" && break
done
node -e 'process.exit(+process.versions.node.split(".")[0] >= 20 ? 0 : 1)' \
  || { echo "need Node 20+ on PATH" >&2; exit 1; }

REPO="${PR%#*}"; NUM="${PR#*#}"; SLUG="${REPO/\//__}-$NUM"
OUT="$ROOT/.work/demo"; mkdir -p "$OUT"

bold=$'\e[1m'; dim=$'\e[2m'; red=$'\e[31m'; green=$'\e[32m'; yellow=$'\e[33m'; off=$'\e[0m'
type_line() { local s="$1" i; for ((i = 0; i < ${#s}; i++)); do printf '%s' "${s:i:1}"; sleep "$TYPE"; done; printf '\n'; }
step() { sleep "$PAUSE"; printf '\n%s' "$bold"; type_line "▶ $1"; printf '%s' "$off"; }
cmd() { printf '%s$ %s%s\n' "$dim" "$*" "$off"; sleep "$TYPE"; }

# --- 1. The PR --------------------------------------------------------------
INFO=$(node -e '
  const [repo, pr] = process.argv.slice(1);
  const c = require("./data/candidates.json").find((x) => x.repo === repo && x.pr_number === +pr);
  if (!c) { console.error("not in data/candidates.json: " + repo + "#" + pr); process.exit(1); }
  console.log([c.url, c.agent, c.title.replace(/\s+/g, " "), c.head_sha].join("\t"));
' "$REPO" "$NUM")
IFS=$'\t' read -r URL AGENT TITLE HEAD <<<"$INFO"

clear 2>/dev/null || true
printf '%spr-gate%s: do the tests in this PR catch bugs?\n\n' "$bold" "$off"
type_line "PR:     $URL"
type_line "Title:  $TITLE"
type_line "Agent:  $AGENT (label from the AIDev dataset)"

if [[ "$MODE" == live ]]; then
  # --- 2. Mutation run (also prepares the worktree the scan reads from) ------
  step "Run the repo's own tests at the PR head, then let Stryker mutate only the lines this PR changed"
  cmd "pr-gate mutate --pr $PR"
  npx --no-install tsx src/cli.ts mutate --candidates data/candidates.json --pr "$PR" \
    --results "$OUT" --force >"$OUT/mutate-stdout.json"
  RESULT="$OUT/$SLUG.json"
else
  RESULT="$ROOT/results/$SLUG.json"
  step "Replaying the recorded run from results/$SLUG.json (nothing is executed)"
fi
[[ -f "$RESULT" ]] || { echo "no result at $RESULT" >&2; exit 1; }

STATUS=$(node -p 'require(process.argv[1]).status' "$RESULT")
if [[ "$STATUS" != ran ]]; then
  node -e 'const r=require(process.argv[1]);console.log(`${"\x1b[33m"}skipped: ${r.skip.code}: ${r.skip.detail}\x1b[0m`)' "$RESULT"
  exit 0
fi
MERGE_BASE=$(node -p 'require(process.argv[1]).mergeBase' "$RESULT")

# --- 3. What changed ----------------------------------------------------------
step "What the PR changed in source code"
CLONE="$ROOT/.work/${REPO/\//__}"
if [[ -d "$CLONE/.git" ]] && git -C "$CLONE" cat-file -e "$HEAD^{commit}" 2>/dev/null; then
  cmd "git diff --stat <merge-base> <head>"
  git -C "$CLONE" --no-pager diff --stat=100 "$MERGE_BASE" "$HEAD" | sed 's/^/  /'
else
  node -e 'const r=require(process.argv[1]);for(const f of r.changedSourceFiles)console.log("  "+f)' "$RESULT"
fi

# --- 4. Weak-assertion scan --------------------------------------------------
step "Check 1: are the new tests able to fail at all? (weak-assertion scan)"
FLAGS=0
if [[ -d "$CLONE/.git" ]] && git -C "$CLONE" cat-file -e "$HEAD^{commit}" 2>/dev/null; then
  cmd "pr-gate scan --base <merge-base> --head <head>"
  npx --no-install tsx src/cli.ts scan --repo "$CLONE" --base "$MERGE_BASE" --head "$HEAD" --out "$OUT/scan-$SLUG.json" 2>&1 | sed 's/^/  /'
  FLAGS=$(node -p 'require(process.argv[1]).flags.length' "$OUT/scan-$SLUG.json")
else
  echo "  (repo clone not on this machine; run live once to fetch it)"
fi

# --- 5. Mutation numbers -----------------------------------------------------
step "Check 2: if we plant a bug on a changed line, does a test notice? (StrykerJS)"
node -e '
  const r = require(process.argv[1]), m = r.mutation, t = r.timings, s = (x) => (x / 1000).toFixed(1) + "s";
  for (const p of r.packages) console.log(`  tests on head: ${p.dir}  ${p.tests.passed}/${p.tests.total} passing (${p.runner} ${p.runnerVersion})`);
  console.log(`  install ${s(t.installMs)}${t.installReused ? " (earlier install, reused this run)" : ""}  build ${s(t.buildMs)}  tests ${s(t.testMs)}  mutation ${s(t.mutationMs)}`);
  console.log("");
  console.log(`  mutants on changed lines: ${m.generated}`);
  console.log(`  killed      ${m.killed}   (a test failed: good)`);
  console.log(`  survived    ${m.survived}   (a test ran the line but did not notice the change)`);
  console.log(`  no coverage ${m.noCoverage}   (no test runs this line at all)`);
  console.log(`  timeout     ${m.timeout}`);
  console.log(`  changed-line mutation score: \x1b[1m${m.score}%\x1b[0m`);
' "$RESULT"

# --- 6. Survivors ------------------------------------------------------------
step "The bugs no test caught (every one generated by Stryker, none written by hand)"
node -e '
  const fs = require("fs");
  const r = require(process.argv[1]);
  const pr = `${r.repo}#${r.pr}`;
  // Hand review (evidence/survivor-review.json), matched on file, line, mutator and replacement.
  const review = fs.existsSync("evidence/survivor-review.json") ? require("./evidence/survivor-review.json").mutants : [];
  const label = (s) => review.find((m) => m.pr === pr && m.file === s.file && m.line === s.line && m.mutator === s.mutator && m.replacement === s.replacement);
  const flat = (x) => { const t = x.replace(/\s+/g, " ").trim(); return t.length > 100 ? t.slice(0, 97) + "..." : t; };
  const all = [...r.survivors, ...r.noCoverage];
  if (!all.length) { console.log("  none"); process.exit(0); }
  for (const s of all) {
    const h = label(s);
    console.log(`  \x1b[1m${s.file}:${s.line}\x1b[0m  ${s.mutator}  [${s.status}]` + (h ? `  \x1b[2mhand review: ${h.category}\x1b[0m` : ""));
    console.log(`    \x1b[31m- ${flat(s.original)}\x1b[0m`);
    console.log(`    \x1b[32m+ ${flat(s.replacement)}\x1b[0m`);
    if (h && h.category !== "real-data") console.log(`    \x1b[2m${h.why}\x1b[0m`);
  }
' "$RESULT"

# --- 7. Verdict --------------------------------------------------------------
step "Verdict"
SCORE=$(node -p 'require(process.argv[1]).mutation.score' "$RESULT")
if node -e 'process.exit(+process.argv[1] < +process.argv[2] ? 0 : 1)' "$SCORE" "$THRESHOLD"; then
  printf '  %sRED%s: changed-line mutation score %s%% is below %s%%\n' "$red$bold" "$off" "$SCORE" "$THRESHOLD"
elif (( FLAGS >= 2 )); then
  printf '  %sRED%s: %s weak-assertion flags on new tests\n' "$red$bold" "$off" "$FLAGS"
else
  printf '  %sGREEN%s: changed-line mutation score %s%% (threshold %s%%), %s weak-assertion flag(s)\n' "$green$bold" "$off" "$SCORE" "$THRESHOLD" "$FLAGS"
  (( $(node -p 'require(process.argv[1]).mutation.survived' "$RESULT") > 0 )) \
    && printf '  %sGreen does not mean perfect: the survivors above are still worth a test.%s\n' "$yellow" "$off"
fi
printf '\n%sFull record: %s%s\n' "$dim" "${RESULT#$ROOT/}" "$off"
