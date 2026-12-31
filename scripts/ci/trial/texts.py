"""Trial, removed after it ran (MEH-3080): the texts of the site and what each past change edited together."""
import json, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, "scripts/checks")
from replaced_wording import flat, left
F = "frontend/messages/he.json"
def g(*a): return subprocess.run(["git", *a], capture_output=True).stdout
def one(c):
    try: a, b = (flat(json.loads(g("show", f"{c}{s}:{F}"))) for s in ("^", ""))
    except Exception: return None
    ch = {k: a[k] for k in a.keys() & b.keys() if a[k] != b[k] and "whats_new" not in k}
    if not 2 <= len(ch) <= 25: return None
    word = {}
    for k in ch:  # what the word check says after only this text was changed
        word[k] = sorted({p for v in left({k: a[k]}, {**a, k: b[k]}).values() for p in v})
    return {"c": c[:8], "s": g("log", "-1", "--format=%s", c).decode().strip()[:80], "old": ch, "word": word}
cs = g("log", "--no-merges", "--format=%H", "origin/staging", "--", F).decode().split()
with ThreadPoolExecutor(4) as e: commits = [x for x in e.map(one, cs) if x]
cur = {k: v for k, v in flat(json.load(open(F))).items() if "whats_new" not in k and len(v) > 6}
texts = sorted({t[:600] for t in cur.values()} | {t[:600] for c in commits for t in c["old"].values()})
json.dump({"cur": cur, "commits": commits, "texts": texts}, open(sys.argv[1], "w"), ensure_ascii=False)
print(len(commits), "commits", len(texts), "texts")
