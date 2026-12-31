"""Comments and docs that name a moved function by file point at its new file. python pointers.py <area>, repo root."""
import ast, json, pathlib, re, subprocess, sys
M = {k: v for k, v in json.load(open(pathlib.Path(__file__).parent / "moves.json")).items() if v["area"] == sys.argv[1]}
files = [f for f in subprocess.run(["git", "ls-files", "backend/app", "tests", "docs", ".claude", "scripts/checks", "frontend"], capture_output=True, text=True, check=True).stdout.split("\n")
         if re.search(r"\.(py|md|txt|sh|js|jsx|mjs)$", f) and not re.search(r"CHANGELOG|audits/|rules-history|archive|HANDOFF|decisions/", f)]
for cfg in M.values():
    fp, tp, a, b = cfg.get("from_pkg", "routers"), cfg.get("to_pkg", "services"), cfg["from"], cfg["to"]
    names = [n.name if hasattr(n, "name") else getattr(n.targets[0] if isinstance(n, ast.Assign) else n.target, "id", "") for n in ast.parse(open(f"backend/app/{tp}/{b}.py").read()).body
             if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Assign, ast.AnnAssign))]
    names = [x for x in names if x and x not in ("logger", "log")]
    rx = re.compile(rf"\b{fp}/{a}(\.py)?((?:::|:|\.|,| )?[ `(]*)({'|'.join(map(re.escape, names))})\b(?!`? / )")
    for f in files:
        p = pathlib.Path(f)
        if not p.exists(): continue
        s = p.read_text("utf-8", errors="surrogateescape")
        n = rx.sub(lambda m: f"{tp}/{b}{m[1] or ''}{m[2]}{m[3]}", s)
        if n != s:
            p.write_text(n, "utf-8", errors="surrogateescape"); print("pointer:", f)
