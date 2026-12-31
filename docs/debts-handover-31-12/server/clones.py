"""python clones.py <root> : backend clone pairs now, against the baseline, with the shared text (-v)."""
import sys, pathlib
root = pathlib.Path(sys.argv[1]); sys.path.insert(0, str(root / "scripts/checks/lib"))
import clone_ratchet as c
files = [f for f in c.tracked_sources(root) if f.startswith("backend/")]
now = c.clone_pairs(root, files)
base = {}
for l in (root / "scripts/checks/clone-baseline.txt").read_text().splitlines():
    if l and not l.startswith("#"):
        n, k = l.split(" ", 1); base[k] = int(n)
for k in sorted(set(now) | {b for b in base if b.startswith("backend")}):
    print(base.get(k, 0), "->", now.get(k, 0), k)
    if "-v" in sys.argv and k in now:
        a, b = [c.meaningful_lines((root / x).read_text()) for x in k.split("|")]
        wb = {tuple(b[i:i+8]) for i in range(len(b)-7)}
        seen = set()
        for i in range(len(a)-7):
            if tuple(a[i:i+8]) in wb: seen |= set(range(i, i+8))
        for i in sorted(seen): print("      ", a[i][:130])
