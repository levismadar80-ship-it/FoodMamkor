"""python casts_only.py <tree before> <tree after>: outside models/, step 1 changed only casts and comments. Prints the rest."""
import ast, difflib, pathlib, sys
class U(ast.NodeTransformer):
    def visit_Call(s, n):
        s.generic_visit(n)
        return n.args[1] if isinstance(n.func, ast.Name) and n.func.id == "cast" and len(n.args) == 2 else n
A, B = [pathlib.Path(x) / "backend/app" for x in sys.argv[1:3]]
tot = diff = 0
for p in sorted(A.rglob("*.py")):
    if "models" in p.relative_to(A).parts: continue
    a, b = [ast.unparse(U().visit(ast.parse(x.read_text("utf-8")))) for x in (p, B / p.relative_to(A))]
    tot += 1
    if a != b:
        d = [l for l in difflib.unified_diff(a.splitlines(), b.splitlines(), n=0, lineterm="") if l[:2] not in ("--", "++", "@@")]
        diff += 1; print(p.relative_to(A), len(d), *[x.strip()[:170] for x in d[:4]], sep="\n   ")
print(tot, "files,", diff, "with another change")
