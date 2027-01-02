"""
Module:   prose_rules
Purpose:  Machine checks for rules that were written only in words in CLAUDE.md,
          .claude/rules/ and backend/app/routers/CLAUDE.md, so they cannot
          erode without a red guard. Called by scripts/checks/prose-rules-guard.sh.
Touches:  nothing — reads source files and prints violations as file:line.
Does NOT: judge prose, copy or design. Rules that need judgment stay prose
          (decisions.md, copy approval, placement research) — see MEH-3600.
Related:  scripts/checks/hebrew-detail-allowlist.tsv (rule 1 exceptions),
          backend/app/routers/CLAUDE.md («Hebrew errors», «Optional auth»),
          .claude/rules/db.md, .claude/rules/backend.md, .claude/rules/testing.md
History:  MEH-3601 (creation, under MEH-3600).

THE RULES
  R1 hebrew-detail — every literal `detail=` of an HTTPException raised in
     backend/app/routers/** or services/** contains Hebrew (routers/CLAUDE.md;
     services since MEH-4467, when shared refusals moved there). A literal that
     must stay non-Hebrew (a machine-facing webhook answer) goes in
     hebrew-detail-allowlist.tsv with its reason. An allowlist row that matches
     nothing fails, so the list can only shrink.
  R2 lenient-only-beacons — get_current_user_lenient is used only by the three
     beacon handlers in routers/producers.py (MEH-1627, MEH-2159).
  R3 one-schema-owner — `.create_all(` is called nowhere in backend/ but startup.py,
     and no `_migrate_columns` function exists in backend/ (db.md, MEH-267).
  R4 locked-deps — backend/app never imports smtplib (Resend only) or
     geoalchemy2, no SQL string in backend/ creates the postgis extension, and
     neither backend/pyproject.toml nor backend/uv.lock names postgis or
     geoalchemy (backend.md).
  R5 networkidle-bounded — every `networkidle` in code under
     frontend/e2e/flows/ and frontend/e2e/visual/ carries a `timeout` within the
     same statement (testing.md, MEH-215).

  Escape hatch for R2–R5: `guard-ok: <reason>` on the line or ±1, the same
  convention as the other guards here.

USAGE
  python3 scripts/checks/lib/prose_rules.py            # check the repo
  python3 scripts/checks/lib/prose_rules.py --self-test
"""
from __future__ import annotations

import ast
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
HEBREW = re.compile("[֐-׿]")
ALLOWLIST = Path("scripts/checks/hebrew-detail-allowlist.tsv")

LENIENT_ALLOWED = {
    ("backend/app/routers/producers.py", "record_producer_view"),
    ("backend/app/routers/producers.py", "record_whatsapp_click"),
    ("backend/app/routers/producers.py", "record_contact_click"),
}
CREATE_ALL_OWNER = "backend/app/startup.py"


def _suppressed(source: str, line: int) -> bool:
    lines = source.splitlines()
    window = lines[max(0, line - 2): line + 1]
    return any("guard-ok:" in chunk for chunk in window)


def _literal_text(node: ast.AST) -> str | None:
    """The constant text of a str literal, f-string or `+` of them; None if not literal."""
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Add):
        left, right = _literal_text(node.left), _literal_text(node.right)
        return None if left is None or right is None else left + right
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return node.value
    if isinstance(node, ast.JoinedStr):
        return "".join(
            v.value for v in node.values
            if isinstance(v, ast.Constant) and isinstance(v.value, str)
        )
    return None


def _aliases(tree: ast.AST, name: str) -> set[str]:
    """`name` plus every local name it is imported as (`import … as x`)."""
    out = {name}
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom):
            out |= {a.asname for a in node.names if a.name == name and a.asname}
    return out


def _call_name(func: ast.AST) -> str:
    if isinstance(func, ast.Name):
        return func.id
    if isinstance(func, ast.Attribute):
        return func.attr
    return ""


# ---------------------------------------------------------------- R1
def hebrew_detail(rel: str, source: str) -> list[tuple[int, str]]:
    """(line, literal) for every non-Hebrew literal detail in this file."""
    found = []
    tree = ast.parse(source)
    names = _aliases(tree, "HTTPException")
    for node in ast.walk(tree):
        if not isinstance(node, ast.Call) or _call_name(node.func) not in names:
            continue
        detail = next((k.value for k in node.keywords if k.arg == "detail"), None)
        if detail is None and len(node.args) >= 2:
            detail = node.args[1]
        text = _literal_text(detail) if detail is not None else None
        if text is not None and not HEBREW.search(text):
            found.append((node.lineno, text))
    return found


def load_allowlist(text: str) -> dict[tuple[str, str], str]:
    rows = {}
    for raw in text.splitlines():
        if not raw.strip() or raw.startswith("#"):
            continue
        parts = raw.split("\t")
        if len(parts) != 3 or not parts[2].strip():
            raise ValueError(f"allowlist row needs path<TAB>literal<TAB>reason: {raw!r}")
        rows[(parts[0], parts[1])] = parts[2]
    return rows


# ---------------------------------------------------------------- R2
def lenient_uses(rel: str, source: str) -> list[tuple[int, str]]:
    """(line, enclosing function) for each reference to the lenient dep."""
    uses = []
    tree = ast.parse(source)
    names = _aliases(tree, "get_current_user_lenient")

    def visit(node: ast.AST, func: str) -> None:
        for child in ast.iter_child_nodes(node):
            name = func
            if isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef)):
                name = child.name
            if (isinstance(child, ast.Name) and child.id in names) or \
                    (isinstance(child, ast.Attribute) and child.attr == "get_current_user_lenient"):
                uses.append((child.lineno, func))
            visit(child, name)

    visit(tree, "<module>")
    return uses


def lenient_violations(rel: str, source: str) -> list[tuple[int, str]]:
    if rel == "backend/app/auth.py":
        return []
    return [
        (line, f"get_current_user_lenient in {func}() — only the beacon handlers "
               "may swallow an invalid token (MEH-1627); use get_current_user_optional")
        for line, func in lenient_uses(rel, source)
        if (rel, func) not in LENIENT_ALLOWED
    ]


# ---------------------------------------------------------------- R3
def schema_owner_violations(rel: str, source: str) -> list[tuple[int, str]]:
    out = []
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.Call) and _call_name(node.func) == "create_all" \
                and rel != CREATE_ALL_OWNER:
            out.append((node.lineno, f".create_all() outside {CREATE_ALL_OWNER} — "
                                     "Alembic is the one schema owner (MEH-267)"))
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) \
                and node.name == "_migrate_columns":
            out.append((node.lineno, "_migrate_columns is back — deleted in MEH-267, "
                                     "root cause of MEH-265"))
    return out


# ---------------------------------------------------------------- R4
BANNED_IMPORTS = {"smtplib": "email goes through Resend (backend.md)",
                  "geoalchemy2": "no PostGIS (backend.md)"}


def locked_dep_violations(rel: str, source: str) -> list[tuple[int, str]]:
    out = []
    for node in ast.walk(ast.parse(source)):
        mods = []
        if isinstance(node, ast.Import):
            mods = [a.name for a in node.names]
        elif isinstance(node, ast.ImportFrom) and node.module:
            mods = [node.module]
        for mod in mods:
            top = mod.split(".")[0]
            if top in BANNED_IMPORTS and rel.startswith("backend/app/"):
                out.append((node.lineno, f"import {mod} — {BANNED_IMPORTS[top]}"))
        if isinstance(node, ast.Constant) and isinstance(node.value, str) \
                and re.search(r"create\s+extension[^;]*postgis", node.value, re.I):
            out.append((node.lineno, "SQL creates the postgis extension — never add PostGIS"))
    return out


def dep_file_violations(rel: str, text: str) -> list[tuple[int, str]]:
    return [
        (n, "dependency names postgis/geoalchemy — never add PostGIS (backend.md)")
        for n, line in enumerate(text.splitlines(), 1)
        if re.search(r"postgis|geoalchemy", line, re.I) and not line.lstrip().startswith("#")
    ]


# ---------------------------------------------------------------- R5
def networkidle_violations(rel: str, source: str) -> list[tuple[int, str]]:
    out = []
    lines = source.splitlines()
    offsets = [0]
    for line in lines:
        offsets.append(offsets[-1] + len(line) + 1)
    for idx, line in enumerate(lines):
        code = line.split("//", 1)[0]
        stripped = code.lstrip()
        if "networkidle" not in code or stripped.startswith(("*", "/*")):
            continue
        if "timeout" not in _enclosing_call(source, offsets[idx] + code.index("networkidle")):
            out.append((idx + 1, "unbounded networkidle wait — banned in specs (MEH-215); "
                                 "pass { timeout } or gate on a testid/response"))
    return out


def _enclosing_call(source: str, pos: int) -> str:
    """The text of the innermost `( … )` holding position `pos`, parens balanced."""
    depth, start = 0, pos
    while start > 0:
        start -= 1
        if source[start] == ")":
            depth += 1
        elif source[start] == "(":
            if depth == 0:
                break
            depth -= 1
    depth, end = 0, start
    while end < len(source):
        if source[end] == "(":
            depth += 1
        elif source[end] == ")":
            depth -= 1
            if depth == 0:
                break
        end += 1
    return source[start: end + 1]


SPEC_GLOBS = ("*.ts", "*.tsx", "*.mts", "*.cts", "*.js", "*.jsx", "*.mjs", "*.cjs")


# ---------------------------------------------------------------- runner
def _py_files(root: Path, *dirs: str) -> list[Path]:
    files = []
    for d in dirs:
        files += sorted((root / d).rglob("*.py"))
    return [f for f in files if "__pycache__" not in f.parts]


def hebrew_detail_report(sources: dict[str, str], allow: dict[tuple[str, str], str]) -> list[str]:
    report, used = [], set()
    for rel, source in sources.items():
        for line, text in hebrew_detail(rel, source):
            if (rel, text) in allow:
                used.add((rel, text))
            else:
                report.append(f"{rel}:{line}: detail={text!r} is not Hebrew — "
                              "routers/CLAUDE.md requires Hebrew; a machine-facing "
                              f"answer goes in {ALLOWLIST} with its reason")
    for rel, text in sorted(set(allow) - used):
        report.append(f"{ALLOWLIST}:1: stale row {rel} {text!r} matches nothing — delete it")
    return report


def run(root: Path = ROOT) -> list[str]:
    report: list[str] = []

    def add(rel: str, source: str, hits: list[tuple[int, str]]) -> None:
        for line, msg in hits:
            if not _suppressed(source, line):
                report.append(f"{rel}:{line}: {msg}")

    allow = load_allowlist((root / ALLOWLIST).read_text(encoding="utf-8"))
    sources = {p.relative_to(root).as_posix(): p.read_text(encoding="utf-8")
               for p in _py_files(root, "backend/app/routers", "backend/app/services")}
    report += hebrew_detail_report(sources, allow)

    for path in _py_files(root, "backend/app", "backend/alembic", "backend/scripts"):
        rel = path.relative_to(root).as_posix()
        source = path.read_text(encoding="utf-8")
        if rel.startswith("backend/app/"):
            add(rel, source, lenient_violations(rel, source))
        add(rel, source, schema_owner_violations(rel, source))
        add(rel, source, locked_dep_violations(rel, source))

    for dep in ("backend/pyproject.toml", "backend/uv.lock"):
        if (root / dep).exists():
            text = (root / dep).read_text(encoding="utf-8")
            add(dep, text, dep_file_violations(dep, text))

    for d in ("frontend/e2e/flows", "frontend/e2e/visual"):
        for path in sorted(p for g in SPEC_GLOBS for p in (root / d).rglob(g)):
            rel = path.relative_to(root).as_posix()
            source = path.read_text(encoding="utf-8")
            add(rel, source, networkidle_violations(rel, source))
    return report


def self_test() -> int:
    fails = []

    def expect(name: str, got: int, want: int) -> None:
        if got != want:
            fails.append(f"{name}: expected {want}, got {got}")

    # R1 — English literal, f-string, positional; Hebrew passes; variable is not literal.
    r1 = ('from fastapi import HTTPException\n'
          'raise HTTPException(status_code=400, detail="Forbidden")\n'
          'raise HTTPException(400, f"bad {x}")\n'
          'raise HTTPException(status_code=400, detail="אין הרשאה")\n'
          'raise HTTPException(status_code=400, detail=msg)\n')
    expect("R1 synthetic", len(hebrew_detail("r.py", r1)), 2)
    real = (ROOT / "backend/app/routers/whatsapp_webhook.py").read_text(encoding="utf-8")
    expect("R1 anchored whatsapp_webhook.py has English answers",
           int(len(hebrew_detail("x", real)) >= 1), 1)
    expect("R1 alias + concat", len(hebrew_detail("r.py",
           'from fastapi import HTTPException as HE\nraise HE(400, detail="a" + "b")\n')), 1)
    expect("R1 stale allowlist row fails", len(hebrew_detail_report(
           {"r.py": 'HTTPException(400, detail="שגיאה")\n'}, {("r.py", "Gone"): "x"})), 1)
    expect("R1 allowlisted literal passes", len(hebrew_detail_report(
           {"r.py": 'HTTPException(400, detail="Forbidden")\n'}, {("r.py", "Forbidden"): "x"})), 0)
    try:
        load_allowlist("a\tb\t\n")
        fails.append("R1 allowlist row without a reason was accepted")
    except ValueError:
        pass

    # R2 — the real producers.py must show exactly the three allowed beacons.
    rel = "backend/app/routers/producers.py"
    real = (ROOT / rel).read_text(encoding="utf-8")
    funcs = {f for _, f in lenient_uses(rel, real)}
    expect("R2 anchored: beacon handlers found", len(funcs & {f for _, f in LENIENT_ALLOWED}), 3)
    # An allowance whose function no longer takes the lenient user is stale.
    stale = [(f, fn) for f, fn in LENIENT_ALLOWED if not (ROOT / f).is_file()
             or fn not in {u for _, u in lenient_uses(f, (ROOT / f).read_text(encoding="utf-8"))}]
    expect(f"R2 LENIENT_ALLOWED stale entries {stale}", len(stale), 0)
    expect("R2 anchored: producers.py clean", len(lenient_violations(rel, real)), 0)
    r2 = "def update_x(u=Depends(get_current_user_lenient)):\n    pass\n"
    expect("R2 synthetic", len(lenient_violations("backend/app/routers/x.py", r2)), 1)
    r2b = ("from app import auth\nfrom app.auth import get_current_user_lenient as gl\n"
           "def a(u=Depends(auth.get_current_user_lenient)):\n    pass\n"
           "def b(u=Depends(gl)):\n    pass\n")
    expect("R2 attribute + alias", len(lenient_violations("backend/app/routers/x.py", r2b)), 2)

    # R3
    r3 = "Base.metadata.create_all(bind=e)\ndef _migrate_columns():\n    pass\n"
    expect("R3 synthetic outside owner", len(schema_owner_violations("backend/app/main.py", r3)), 2)
    expect("R3 owner may create_all", len(schema_owner_violations(CREATE_ALL_OWNER,
                                                                   "Base.metadata.create_all()\n")), 0)
    real = (ROOT / CREATE_ALL_OWNER).read_text(encoding="utf-8")
    expect("R3 anchored: startup.py really calls create_all",
           int(any(isinstance(n, ast.Call) and _call_name(n.func) == "create_all"
                   for n in ast.walk(ast.parse(real)))), 1)

    # R4
    r4 = 'import smtplib\nfrom geoalchemy2 import Geometry\nq = "CREATE EXTENSION IF NOT EXISTS postgis"\n'
    expect("R4 synthetic", len(locked_dep_violations("backend/app/x.py", r4)), 3)
    expect("R4 comment is not code", len(locked_dep_violations("backend/app/x.py",
                                                                "# no smtplib, no postgis\n")), 0)
    expect("R4 dep file", len(dep_file_violations("p", 'deps = ["geoalchemy2>=0.14"]\n')), 1)
    lock = (ROOT / "backend/uv.lock").read_text(encoding="utf-8")
    expect("R4 anchored: uv.lock is a real lock file", int('name = "sqlalchemy"' in lock.lower()), 1)

    # R5 — the real parity.spec.ts holds the one sanctioned bounded wait.
    r5 = ('await page.waitForLoadState("networkidle");\n'
          '// a comment about networkidle\n'
          'await page.goto(u, { waitUntil: "networkidle" });\n'
          'await page.waitForLoadState("networkidle", { timeout: 5_000 });\n')
    expect("R5 synthetic", len(networkidle_violations("s.ts", r5)), 2)
    r5b = ('await page.waitForLoadState("networkidle")\n'
           'await page.goto(u, { timeout: 5 })\n'
           '/* networkidle in a block comment */\n'
           'await page.waitForLoadState(\n  "networkidle",\n  { timeout: 5_000 },\n)\n')
    expect("R5 timeout in the NEXT statement does not count", len(networkidle_violations("s.ts", r5b)), 1)
    real = (ROOT / "frontend/e2e/visual/parity.spec.ts").read_text(encoding="utf-8")
    expect("R5 anchored: parity.spec.ts bounded wait passes", len(networkidle_violations("p", real)), 0)
    expect("R5 anchored: parity.spec.ts really waits on networkidle",
           int("waitForLoadState(\"networkidle\"" in real), 1)

    for line in fails:
        print(f"prose_rules self-test FAIL — {line}")
    if not fails:
        print("prose_rules self-test PASS")
    return 1 if fails else 0


def main(argv: list[str]) -> int:
    if argv[1:] == ["--self-test"]:
        return self_test()
    try:
        report = run()
    except SyntaxError as err:
        print(f"  VIOLATION {err.filename}:{err.lineno}: cannot parse — {err.msg}")
        return 1
    for line in report:
        print(f"  VIOLATION {line}")
    return 1 if report else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
