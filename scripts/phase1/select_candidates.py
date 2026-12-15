#!/usr/bin/env python3
"""Phase 1: pick candidate PRs from the public AIDev dataset (hao-li/AIDev, v5).

Reads remote parquet files with DuckDB (HTTP range requests, no full download),
filters to JS/TS PRs that touch a source file AND a test file with a small diff,
then spreads 50 PRs over a fixed set of <=5 repos and the five agents.
Finally each pick is verified against the GitHub REST API (base/head SHA, real diff size).

Usage:  python3 -I scripts/phase1/select_candidates.py [--refresh]
Outputs: data/candidates.json, data/candidates.md, data/selection-log.json
"""
import duckdb, types, json, hashlib, os, sys, time, urllib.request, urllib.error, collections, pathlib

ROOT = pathlib.Path(__file__).resolve().parents[2]
CACHE = ROOT / ".cache" / "phase1"
CACHE.mkdir(parents=True, exist_ok=True)
HF = "https://huggingface.co/datasets/hao-li/AIDev/resolve/main/"

# Chosen after a search over all JS/TS repos for sets of <=5 repos that can supply
# >=10 eligible PRs for each of the five agents (see docs/dataset-notes.md).
REPOS = ["tokens-studio/figma-plugin", "giselles-ai/giselle", "liam-hq/liam",
         "scalar/scalar", "better-auth/better-auth"]
AGENTS = ["Copilot", "OpenAI_Codex", "Cursor", "Devin", "Claude_Code"]   # Google_Jules excluded (not in the brief)
PER_AGENT = 10
MAX_CHANGED_LINES = 300
MIN_ADDED = 3   # at least 3 added lines in a source file and in a test file (avoid trivial one-liners)

SRC_RE = r"\.(ts|tsx|js|jsx|mjs|cjs)$"
NOT_SRC_RE = (r"\.d\.ts$|(\.|-|_)(test|spec)\.|(^|/)(__tests__|tests?|e2e|playwright|__mocks__|fixtures?|scripts|docs)/"
              r"|\.stories\.|\.config\.|(^|/)(mock|mocks)\.")
TEST_RE = r"(\.|-)(test|spec)\.(ts|tsx|js|jsx|mjs|cjs)$"
NOT_TEST_RE = r"(^|/)(e2e|playwright)/"


def build_tables(con, refresh):
    pq_prs, pq_cd = CACHE / "prs.parquet", CACHE / "commit_details.parquet"
    if refresh or not (pq_prs.exists() and pq_cd.exists()):
        con.execute("INSTALL httpfs; LOAD httpfs; SET http_timeout=120000; SET http_retries=6;")
        con.execute(f"""COPY (SELECT p.id pr_id, p.number, p.agent, p.state, p.merged_at, p.html_url, p.title, p.repo_id,
              r.full_name, r.stars, r.language
            FROM read_parquet('{HF}pull_request.parquet') p JOIN read_parquet('{HF}repository.parquet') r ON p.repo_id=r.id
            WHERE r.language IN ('JavaScript','TypeScript') AND NOT r.is_forked AND p.agent<>'Google_Jules')
            TO '{pq_prs}' (FORMAT parquet)""")
        # `patch` is deliberately not selected: it is the heavy column.
        con.execute(f"""COPY (SELECT d.pr_id, d.sha, d.filename, d.status, d.additions, d.deletions
            FROM read_parquet('{HF}pr_commit_details.parquet') d
            WHERE d.pr_id IN (SELECT pr_id FROM read_parquet('{pq_prs}'))) TO '{pq_cd}' (FORMAT parquet)""")
    con.execute(f"CREATE VIEW prs AS SELECT * FROM read_parquet('{pq_prs}')")
    con.execute(f"CREATE VIEW cd AS SELECT * FROM read_parquet('{pq_cd}')")


def eligible(con):
    # Dataset rows are per-commit per-file. Collapse to per-PR per-file.
    # NOTE: summing across commits over-counts lines touched repeatedly, so the
    # "<300" check here is an upper bound; the GitHub API check later uses the real net diff.
    con.execute("""CREATE TABLE pf AS SELECT pr_id, filename,
        sum(coalesce(additions,0)) adds, sum(coalesce(additions,0)+coalesce(deletions,0)) ch,
        count(*) FILTER (WHERE status='removed') rem FROM cd GROUP BY 1,2""")
    con.execute(f"""CREATE TABLE pp AS SELECT pr_id, sum(ch) total_changes,
        count(*) FILTER (WHERE regexp_matches(filename,'{SRC_RE}') AND NOT regexp_matches(filename,'{NOT_SRC_RE}') AND rem=0 AND adds>={MIN_ADDED}) src,
        count(*) FILTER (WHERE regexp_matches(filename,'{TEST_RE}') AND NOT regexp_matches(filename,'{NOT_TEST_RE}') AND rem=0 AND adds>={MIN_ADDED}) tst
        FROM pf GROUP BY 1""")
    cur = con.execute(f"""SELECT p.*, pp.total_changes, pp.src, pp.tst FROM prs p JOIN pp USING(pr_id)
        WHERE pp.src>0 AND pp.tst>0 AND pp.total_changes<{MAX_CHANGED_LINES}""")
    cols = [d[0] for d in cur.description]
    return [types.SimpleNamespace(**dict(zip(cols, r))) for r in cur.fetchall()]


def gh_pull(repo, number, log):
    f = CACHE / f"gh_{repo.replace('/','_')}_{number}.json"
    if f.exists():
        return json.loads(f.read_text())
    req = urllib.request.Request(f"https://api.github.com/repos/{repo}/pulls/{number}",
                                 headers={"User-Agent": "pr-gate-select", "Accept": "application/vnd.github+json"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            d = json.load(r)
            remaining = r.headers.get("X-RateLimit-Remaining")
    except urllib.error.HTTPError as e:
        log.append({"repo": repo, "pr": number, "event": f"github_api_http_{e.code}"})
        if e.code in (403, 429):
            raise SystemExit("GitHub API rate limit reached; re-run later (results are cached).")
        return None
    keep = {"number": d["number"], "state": d["state"], "merged": d.get("merged"), "additions": d["additions"],
            "deletions": d["deletions"], "changed_files": d["changed_files"],
            "base_sha": d["base"]["sha"], "head_sha": d["head"]["sha"], "base_ref": d["base"]["ref"],
            "remaining": remaining}
    f.write_text(json.dumps(keep))
    return keep


def main():
    refresh = "--refresh" in sys.argv
    con = duckdb.connect()
    build_tables(con, refresh)
    el = eligible(con)
    log = []
    el = [e for e in el if e.full_name in REPOS]
    # deterministic pseudo-random order (md5 of PR id); merged PRs first
    el.sort(key=lambda e: (e.merged_at is None, hashlib.md5(str(e.pr_id).encode()).hexdigest()))
    picks = []
    for agent in AGENTS:
        pools = {r: [e for e in el if e.agent == agent and e.full_name == r] for r in REPOS}
        pools = {r: p for r, p in pools.items() if p}
        # round-robin across repos for balance, verify each pick against the GitHub API
        chosen, order = [], sorted(pools, key=lambda r: -len(pools[r]))
        while len(chosen) < PER_AGENT and any(pools.values()):
            for r in order:
                if len(chosen) >= PER_AGENT: break
                while pools[r]:
                    c = pools[r].pop(0)
                    g = gh_pull(c.full_name, int(c.number), log)
                    if g is None: continue
                    if g["additions"] + g["deletions"] >= MAX_CHANGED_LINES:
                        log.append({"repo": c.full_name, "pr": int(c.number), "event": "rejected_diff_too_large_per_github",
                                    "changes": g["additions"] + g["deletions"]}); continue
                    chosen.append((c, g)); break
        if len(chosen) < PER_AGENT:
            log.append({"agent": agent, "event": f"only_{len(chosen)}_of_{PER_AGENT}_available"})
        picks += chosen
    files = con.execute("SELECT pr_id, filename, adds FROM pf WHERE rem=0 AND filename IS NOT NULL ORDER BY pr_id, filename").fetchall()
    byfile = collections.defaultdict(list)
    for pid, fn, adds in files: byfile[pid].append(fn)
    shas = con.execute("SELECT pr_id, list(DISTINCT sha) FROM cd GROUP BY 1").fetchall()
    shamap = {a: b for a, b in shas}
    out = []
    import re
    for c, g in picks:
        fl = byfile[c.pr_id]
        out.append({
            "repo": c.full_name, "pr_number": int(c.number), "agent": c.agent, "url": c.html_url,
            "title": c.title, "state": g["state"], "merged": bool(g["merged"]), "repo_stars": int(c.stars),
            "language": c.language, "clone_url": f"https://github.com/{c.full_name}.git",
            "fetch_ref": f"pull/{int(c.number)}/head",
            "base_sha": g["base_sha"], "head_sha": g["head_sha"], "base_ref": g["base_ref"],
            "github_additions": g["additions"], "github_deletions": g["deletions"], "github_changed_files": g["changed_files"],
            "dataset_changed_lines_upper_bound": int(c.total_changes),
            "source_files": [f for f in fl if re.search(SRC_RE, f) and not re.search(NOT_SRC_RE, f)],
            "test_files": [f for f in fl if re.search(TEST_RE, f) and not re.search(NOT_TEST_RE, f)],
            "other_files": [f for f in fl if not (re.search(SRC_RE, f) and not re.search(NOT_SRC_RE, f)) and not re.search(TEST_RE, f)],
            "dataset_commit_shas": shamap.get(c.pr_id, []),
            "aidev_pr_id": int(c.pr_id),
        })
    (ROOT / "data").mkdir(exist_ok=True)
    (ROOT / "data" / "candidates.json").write_text(json.dumps(out, indent=2) + "\n")
    (ROOT / "data" / "selection-log.json").write_text(json.dumps(log, indent=2) + "\n")
    write_md(out)
    print(f"wrote {len(out)} candidates; log entries: {len(log)}")


def write_md(out):
    lab = {"Copilot": "Copilot", "OpenAI_Codex": "Codex", "Cursor": "Cursor", "Devin": "Devin", "Claude_Code": "Claude Code"}
    L = ["# Candidate PRs", "",
         "Source: public AIDev dataset (`hao-li/AIDev`, v5, AIDev-pop subset). Generated by `scripts/phase1/select_candidates.py`.",
         "Diff size is the real net diff reported by the GitHub API (additions + deletions). See [docs/dataset-notes.md](../docs/dataset-notes.md).", "",
         f"**{len(out)} PRs** over **{len({o['repo'] for o in out})} repos**.", "", "## Counts", "",
         "| Agent | " + " | ".join(sorted({o['repo'] for o in out})) + " | Total |",
         "|---|" + "---|" * (len({o['repo'] for o in out}) + 1)]
    repos = sorted({o['repo'] for o in out})
    for a in AGENTS:
        row = [sum(1 for o in out if o['agent'] == a and o['repo'] == r) for r in repos]
        L.append(f"| {lab[a]} | " + " | ".join(map(str, row)) + f" | {sum(row)} |")
    L += ["", "## PRs", "", "| # | Repo | PR | Agent | Merged | Changed lines | Source files | Test files |", "|---|---|---|---|---|---|---|---|"]
    for i, o in enumerate(out, 1):
        sf = "<br>".join(f"`{f}`" for f in o["source_files"]) or "-"
        tf = "<br>".join(f"`{f}`" for f in o["test_files"]) or "-"
        L.append(f"| {i} | {o['repo']} | [#{o['pr_number']}]({o['url']}) | {lab[o['agent']]} | {'yes' if o['merged'] else 'no'} | "
                 f"+{o['github_additions']}/-{o['github_deletions']} | {sf} | {tf} |")
    (ROOT / "data" / "candidates.md").write_text("\n".join(L) + "\n")


if __name__ == "__main__":
    main()
