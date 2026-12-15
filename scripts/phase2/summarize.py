#!/usr/bin/env python3
"""Summarise .work/scan/<set>/*.json into evidence/scan-summary.json and print a table (stdlib only)."""
import json, glob, collections, pathlib
ROOT = pathlib.Path(__file__).resolve().parents[2]
RULES = ["no-assertion", "weak-matcher-only", "snapshot-only", "mock-called-only", "skipped-test", "swallowed-error", "tautology"]
meta = {}
for name in ("candidates", "extra-pool"):
    for x in json.load(open(ROOT / "data" / f"{name}.json")):
        meta[(x["repo"].replace("/", "__"), str(x["pr_number"]))] = x
out = {}
for st in ("requested", "cand50", "extra50"):
    tot, br, prs, flags = collections.Counter(), collections.Counter(), [], []
    for f in sorted(glob.glob(str(ROOT / ".work" / "scan" / st / "*.json"))):
        key = pathlib.Path(f).stem.rsplit("-", 1)
        m = meta[(key[0], key[1])]
        d = json.load(open(f)); s = d["summary"]
        for k in ("testFilesScanned", "testsFound", "newTests", "testsAnalyzed", "testsSkipped", "testsUninspectable", "testsFlagged", "totalFlags", "parseErrors"):
            tot[k] += s[k]
        for r in RULES: br[r] += s["byRule"][r]
        prs.append({"repo": m["repo"], "pr": m["pr_number"], "agent": m["agent"], "url": m["url"], "newTests": s["newTests"], "flags": s["totalFlags"]})
        for fl in d["flags"]: flags.append({"repo": m["repo"], "pr": m["pr_number"], "agent": m["agent"], "url": m["url"], **fl})
    out[st] = {"prs": len(prs), "totals": dict(tot), "byRule": {r: br[r] for r in RULES}, "perPr": prs, "flags": flags}
(ROOT / "evidence").mkdir(exist_ok=True)
(ROOT / "evidence" / "scan-summary.json").write_text(json.dumps(out, indent=2) + "\n")
print(f"{'set':10} {'PRs':>4} {'testFiles':>9} {'testsInFiles':>12} {'newTests':>8} {'analysed':>8} {'skipped':>7} {'flagged':>7} {'flags':>5}  " + " ".join(r[:9] for r in RULES))
for st, v in out.items():
    t = v["totals"]
    print(f"{st:10} {v['prs']:>4} {t['testFilesScanned']:>9} {t['testsFound']:>12} {t['newTests']:>8} {t['testsAnalyzed']:>8} {t['testsSkipped']:>7} {t['testsFlagged']:>7} {t['totalFlags']:>5}  " + " ".join(f"{v['byRule'][r]:>9}" for r in RULES))
