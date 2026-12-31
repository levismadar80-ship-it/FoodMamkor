"""python bodies_same.py <tree before> <tree after>: every top-level definition under backend/app has the same body, wherever it lives. Prints those that changed."""
import ast, collections, pathlib, sys
def load(root):
    out = collections.Counter(); where = {}
    for p in (pathlib.Path(root) / "backend/app").rglob("*.py"):
        for n in ast.parse(p.read_text("utf-8")).body:
            if isinstance(n, (ast.Import, ast.ImportFrom)) or (isinstance(n, ast.Expr) and isinstance(n.value, ast.Constant)): continue
            name = getattr(n, "name", None) or ast.unparse(n).split("=")[0].strip()
            k = (name, ast.dump(n)); out[k] += 1; where[k] = p.relative_to(root).as_posix(), n
    return out, where
a, wa = load(sys.argv[1]); b, wb = load(sys.argv[2])
gone, new = a - b, b - a
print("definitions:", sum(a.values()), "->", sum(b.values()), "| changed or gone:", sum(gone.values()), "| changed or new:", sum(new.values()))
import difflib
for k in sorted(gone, key=str):
    m = [j for j in new if j[0] == k[0]]
    print("==", wa[k][0], k[0], "" if m else "GONE")
    if m: print("\n".join(l for l in difflib.unified_diff(ast.unparse(wa[k][1]).splitlines(), ast.unparse(wb[m[0]][1]).splitlines(), n=0, lineterm="") if l[:2] not in ("--", "++", "@@")))
for k in new:
    if not any(j[0] == k[0] for j in gone): print("NEW", wb[k][0], k[0], ast.unparse(wb[k][1])[:100])
# --check: only the address of a name may differ (reviews.x -> review_writes.x), or an import line.
if "--check" in sys.argv:
    import re
    def bare(node):
        lines = [re.sub(r"[\w.]+\.(\w+)", r"\1", l) for l in ast.unparse(node).splitlines()]
        return [l for l in lines if not re.match(r"\s*from [\w.]+ import|\s*from \w+ import", l)]
    bad = [f"{wa[k][0]} {k[0]}" for k in gone if bare(wa[k][1]) not in [bare(wb[j][1]) for j in new if j[0] == k[0]]]
    extra = [f"{wb[k][0]} {k[0]}" for k in new if not any(j[0] == k[0] for j in gone) and k[0] not in ("logger", "log", "_log")]
    print("bodies:", "same" if not bad and not extra else f"CHANGED {bad} NEW {extra}")
    sys.exit(bool(bad or extra))
