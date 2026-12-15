#!/usr/bin/env bash
# Phase 2: run `pr-gate scan` over three PR sets and write raw JSON to .work/scan/<set>/.
#   requested  the 5 PRs asked for in the brief (first candidate of each agent, in data/candidates.json order)
#   cand50     all 50 Phase 1 candidates
#   extra50    data/extra-pool.json (second pool, evidence hunting only)
# Needs the clones in .work/<owner>__<repo> with PR refs fetched (see docs/phase2-notes.md).
set -euo pipefail
cd "$(dirname "$0")/../.."
export PATH=/opt/homebrew/opt/node@22/bin:$PATH
npx tsc -p tsconfig.json
python3 -I - <<'PY'
import json
c = json.load(open('data/candidates.json'))
def row(x, head): return "\t".join([x['repo'], str(x['pr_number']), x['agent'], x['base_sha'], head])
seen, req = set(), []
for x in c:
    if x['agent'] not in seen: seen.add(x['agent']); req.append(x)
open('.work/set-requested.tsv','w').write("\n".join(row(x, f"refs/prgate/pr-{x['pr_number']}") for x in req)+"\n")
open('.work/set-cand50.tsv','w').write("\n".join(row(x, f"refs/prgate/pr-{x['pr_number']}") for x in c)+"\n")
e = json.load(open('data/extra-pool.json'))
open('.work/set-extra50.tsv','w').write("\n".join("\t".join([x['repo'], str(x['pr_number']), x['agent'], x['base_sha'], x['head_sha']]) for x in e)+"\n")
PY
for set in requested cand50 extra50; do
  mkdir -p ".work/scan/$set"
  while IFS=$'\t' read -r repo pr agent base head; do
    node dist/cli.js scan --repo ".work/${repo//\//__}" --base "$base" --head "$head" --out ".work/scan/$set/${repo//\//__}-$pr.json" --quiet
  done < ".work/set-$set.tsv"
done
echo "scans written to .work/scan/"
