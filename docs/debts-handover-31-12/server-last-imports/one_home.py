"""After a move into <module>: inside it the plain name is used, and a file that got it under two
names keeps one. python one_home.py <package.module>, repo root."""
import pathlib, re, sys
pkg, m = sys.argv[1].split(".")
home = pathlib.Path(f"backend/app/{pkg}/{m}.py")
for p in [*pathlib.Path("backend/app").rglob("*.py"), *pathlib.Path("tests").rglob("*.py")]:
    s = old = p.read_text("utf-8")
    if m not in s: continue
    if p == home:
        s = re.sub(rf"^from app\.{pkg} import {m}( as \w+)?\n", "", s, flags=re.M)
        s = re.sub(rf"(?<![\w./`]){m}(_mod)?\.(?!py\b)(\w+)", r"\2", s)
    elif re.search(rf"^from app\.{pkg} import {m}\n", s, re.M) or f"_{m}_mod" not in s and not re.search(rf"^\s*{m}\s*=|def {m}\b|[(,]\s*{m}\b", s, re.M):
        if f"{m}_mod" in s:
            s = re.sub(rf"^(\s*)from app\.{pkg} import {m} as {m}_mod\n", rf"\1from app.{pkg} import {m}\n", s, flags=re.M)
            s = re.sub(rf"\b{m}_mod\b", m, s)
    seen, out = set(), []
    for l in s.splitlines(keepends=True):
        k = l if re.match(rf"from app\.{pkg} import {m}\n", l) else None
        if k and k in seen: continue
        seen.add(k); out.append(l)
    s = "".join(out)
    if s != old: p.write_text(s, "utf-8"); print("one name:", p)
