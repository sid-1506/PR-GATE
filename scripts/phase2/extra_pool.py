#!/usr/bin/env python3
"""Evidence hunting: a SECOND pool of PRs (not the Phase 1 candidates).

Same repos, same eligibility filter and the same deterministic ordering as scripts/phase1/select_candidates.py,
continuing past the PRs already chosen. Writes data/extra-pool.json. Used only to look for striking examples;
never mixed into candidate statistics.

No GitHub API is used. The base commit is derived with git: the parent of the PR's earliest commit among the
commits AIDev lists for it. A PR is accepted only if `git diff base..head` touches no file that AIDev does not
list for that PR (guards against merge-from-main noise) and the net diff is < 300 changed lines.
Requires the clones in .work/<owner>__<repo> (blobless clones are fine).
"""
import sys, json, hashlib, pathlib, subprocess
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "phase1"))
import duckdb, select_candidates as s

ROOT = s.ROOT
PER_AGENT = int(sys.argv[1]) if len(sys.argv) > 1 else 10
taken = {(c["repo"], c["pr_number"]) for c in json.load(open(ROOT / "data" / "candidates.json"))}
con = duckdb.connect()
s.build_tables(con, False)
el = [e for e in s.eligible(con) if e.full_name in s.REPOS and (e.full_name, int(e.number)) not in taken]
el.sort(key=lambda e: (e.merged_at is None, hashlib.md5(str(e.pr_id).encode()).hexdigest()))


def git(repo, *a):
    r = subprocess.run(["git", "-C", repo, *a], capture_output=True, text=True)
    return r.returncode, r.stdout.strip()


def derive(c, log):
    repo = ROOT / ".work" / c.full_name.replace("/", "__")
    ref = f"refs/prgate/pr-{c.number}"
    if git(repo, "rev-parse", "-q", "--verify", ref)[0] != 0:
        if git(repo, "fetch", "-q", "origin", f"pull/{c.number}/head:{ref}")[0] != 0:
            log.append({"repo": c.full_name, "pr": int(c.number), "event": "fetch_failed"}); return None
    head = git(repo, "rev-parse", ref)[1]
    shas = [r[0] for r in con.execute("SELECT DISTINCT sha FROM cd WHERE pr_id=?", [c.pr_id]).fetchall()]
    present = [x for x in shas if git(repo, "cat-file", "-e", x)[0] == 0]
    if not present:
        log.append({"repo": c.full_name, "pr": int(c.number), "event": "dataset_commits_not_in_repo"}); return None
    dates = sorted((int(git(repo, "show", "-s", "--format=%ct", x)[1]), x) for x in present)
    parents = git(repo, "rev-list", "--parents", "-n", "1", dates[0][1])[1].split()[1:]
    if len(parents) != 1:
        log.append({"repo": c.full_name, "pr": int(c.number), "event": "earliest_commit_has_no_single_parent"}); return None
    base = parents[0]
    files = set(git(repo, "diff", "--name-only", base, head)[1].splitlines())
    known = {r[0] for r in con.execute("SELECT DISTINCT filename FROM cd WHERE pr_id=? AND filename IS NOT NULL", [c.pr_id]).fetchall()}
    extra = files - known
    if extra or not files:
        log.append({"repo": c.full_name, "pr": int(c.number), "event": "diff_touches_files_not_in_dataset", "n": len(extra)}); return None
    ns = git(repo, "diff", "--numstat", base, head)[1].splitlines()
    changed = sum(int(p[0]) + int(p[1]) for p in (l.split("\t") for l in ns) if p[0].isdigit() and p[1].isdigit())
    if changed >= s.MAX_CHANGED_LINES:
        log.append({"repo": c.full_name, "pr": int(c.number), "event": "diff_too_large", "changes": changed}); return None
    return base, head, changed


out, log = [], []
for agent in s.AGENTS:
    pools = {r: [e for e in el if e.agent == agent and e.full_name == r] for r in s.REPOS}
    pools = {r: p for r, p in pools.items() if p}
    order = sorted(pools, key=lambda r: -len(pools[r]))
    chosen = []
    while len(chosen) < PER_AGENT and any(pools.values()):
        for r in order:
            if len(chosen) >= PER_AGENT: break
            while pools[r]:
                c = pools[r].pop(0)
                d = derive(c, log)
                if not d: continue
                chosen.append({"repo": c.full_name, "pr_number": int(c.number), "agent": c.agent, "url": c.html_url, "title": c.title,
                               "merged": c.merged_at is not None, "base_sha": d[0], "head_sha": d[1], "changed_lines": d[2]})
                break
    if len(chosen) < PER_AGENT: log.append({"agent": agent, "event": f"only_{len(chosen)}_of_{PER_AGENT}"})
    out += chosen
(ROOT / "data" / "extra-pool.json").write_text(json.dumps(out, indent=2) + "\n")
(ROOT / "data" / "extra-pool-log.json").write_text(json.dumps(log, indent=2) + "\n")
import collections
print(len(out), "extra PRs;", collections.Counter(o["agent"] for o in out), "| rejected/log entries:", len(log))
print(collections.Counter(l["event"] for l in log))
