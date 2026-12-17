#!/usr/bin/env bash
# Replays a real PR from data/candidates.json as a pull request in a scratch repository, so the pr-gate GitHub Action
# can be watched on it. Nothing is invented: the base branch is the original repo at the PR's merge-base, and the PR
# branch applies the original diff (merge-base..PR head) as one commit.
#
#   scripts/replay-pr.sh giselles-ai/giselle#1162 <scratch-repo-dir>
#
# Creates (in <scratch-repo-dir>, a git repo) the branches  replay/<N>/base  and  replay/<N>/pr.
# The base branch also gets: .github/actions/pr-gate (a vendored copy of this tool) and .github/workflows/pr-gate.yml.
# The original repo's own workflows are removed from the snapshot (they need its secrets and would only fail).
# Push both branches and open a PR from replay/<N>/pr into replay/<N>/base; the Action runs on it.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
PRREF="${1:?usage: replay-pr.sh owner/repo#N <scratch-repo-dir>}"
DEST="${2:?usage: replay-pr.sh owner/repo#N <scratch-repo-dir>}"
REPO="${PRREF%#*}"; NUM="${PRREF#*#}"
CLONE="$ROOT/.work/${REPO/\//__}"

read -r BASE HEAD < <(node -e '
  const [repo, pr] = process.argv.slice(1);
  const c = require("./data/candidates.json").find((x) => x.repo === repo && x.pr_number === +pr);
  if (!c) process.exit(1);
  console.log(c.base_sha, c.head_sha);' "$REPO" "$NUM")
[[ -d "$CLONE/.git" ]] || { echo "no clone at $CLONE (run pr-gate mutate on this PR first)" >&2; exit 1; }
git -C "$CLONE" cat-file -e "$HEAD^{commit}" 2>/dev/null || git -C "$CLONE" fetch -q origin "pull/$NUM/head:refs/prgate/pr-$NUM"
MB=$(git -C "$CLONE" merge-base "$BASE" "$HEAD")

# 1. snapshot of the repo at the merge-base (a temporary worktree makes git fetch the blobs in one batch)
SNAP=$(mktemp -d)
git -C "$CLONE" worktree add -q --detach "$SNAP/tree" "$MB"
mkdir -p "$DEST"; git -C "$DEST" rev-parse --git-dir >/dev/null 2>&1 || git -C "$DEST" init -q
git -C "$DEST" checkout -q --orphan "replay/$NUM/base"
git -C "$DEST" rm -rq --cached . 2>/dev/null || true
find "$DEST" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
rsync -a --exclude .git "$SNAP/tree/" "$DEST/"
git -C "$CLONE" worktree remove --force "$SNAP/tree"; rm -rf "$SNAP"
rm -rf "$DEST/.github/workflows"

# 2. vendored pr-gate + workflow
VEND="$DEST/.github/actions/pr-gate"
mkdir -p "$VEND"
rsync -a --relative action.yml action/ src/ tools/stryker/package.json tools/stryker/package-lock.json tools/stryker/.npmrc \
  config/ package.json package-lock.json tsconfig.json LICENSE "$VEND/"
mkdir -p "$DEST/.github/workflows"
node -e '
  const fs = require("fs");
  let y = fs.readFileSync("examples/workflows/pr-gate.yml", "utf8");
  y = y.replace("uses: sid-1506/PR-GATE@main", "uses: ./.github/actions/pr-gate")
       .replace(/^on:\n  pull_request:\n/m, "on:\n  pull_request:\n    branches: [\"replay/**\"]\n");
  fs.writeFileSync(process.argv[1], y);' "$DEST/.github/workflows/pr-gate.yml"
grep -q './.github/actions/pr-gate' "$DEST/.github/workflows/pr-gate.yml"
cat > "$DEST/REPLAY.md" <<EOF
# Replay of $REPO#$NUM

This branch is a snapshot of https://github.com/$REPO at \`$MB\` (the merge-base of
https://github.com/$REPO/pull/$NUM), without its history and without its own workflows,
plus a vendored copy of pr-gate in \`.github/actions/pr-gate\`.
The PR branch \`replay/$NUM/pr\` applies the original PR's diff (\`$MB..$HEAD\`) as one commit.
It exists only to show the pr-gate GitHub Action on a real PR. All code belongs to its original authors.
EOF
git -C "$DEST" add -A
git -C "$DEST" -c user.name=pr-gate -c user.email=pr-gate@users.noreply.github.com commit -q \
  -m "Snapshot of $REPO at ${MB:0:10} (merge-base of #$NUM) + pr-gate workflow"

# 3. the PR itself: original diff, applied as is
git -C "$DEST" checkout -q -b "replay/$NUM/pr"
git -C "$CLONE" diff --binary "$MB" "$HEAD" | git -C "$DEST" apply --index --whitespace=nowarn
git -C "$DEST" -c user.name=pr-gate -c user.email=pr-gate@users.noreply.github.com commit -q \
  -m "Replay of $REPO#$NUM (diff ${MB:0:10}..${HEAD:0:10})"
echo "ready: $DEST  branches replay/$NUM/base and replay/$NUM/pr  ($(git -C "$DEST" diff --shortstat "replay/$NUM/base" "replay/$NUM/pr"))"
