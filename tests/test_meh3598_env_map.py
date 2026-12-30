"""MEH-3598 — docs/ENVIRONMENT.md is the map of environment variables, made from code.

Five sources, one row per variable:
  1. `Settings` in backend/app/config.py (pydantic-settings: field name → ENV NAME);
  2. direct `os.getenv` / `os.environ` reads anywhere in backend/app, plus
     names read through a helper (`_int_env("DB_POOL_SIZE")`) or kept in an
     *ENV* constant (`REQUIRED_ENV_VARS = [...]`) — MEH-4234;
  3. `process.env.NAME` reads in frontend/ (site code and tooling, kept apart);
  4. the same Python reads in ops scripts (`scripts/`, `backend/scripts/`) —
     the backup cron lives there (MEH-4234);
  5. `secrets.X` / `vars.X` in .github/workflows (MEH-4234).

What each variable is FOR, who owns it and where it is set lives in
docs/env-registry.toml, checked by tests/test_meh4234_env_registry.py.

A variable added, removed or renamed without regenerating the map goes red
here, with the command below — so regression rule 8 («no new env var without
listing it») has a guard and not only a sentence.

Regenerate:  UPDATE_ENV_MAP=1 pytest tests/test_meh3598_env_map.py
Source-text by nature (it documents the code, testing.md MEH-3531). It never
prints a default VALUE, only whether one exists, so the map cannot carry a
secret.
"""

from __future__ import annotations

import ast
import os
import re
from collections import defaultdict
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
APP_DIR = REPO / "backend" / "app"
FRONTEND_DIR = REPO / "frontend"
DOC = REPO / "docs" / "ENVIRONMENT.md"
BEGIN = "<!-- BEGIN GENERATED: tests/test_meh3598_env_map.py -->"
END = "<!-- END GENERATED -->"
REGENERATE = "UPDATE_ENV_MAP=1 pytest tests/test_meh3598_env_map.py"

NONE = "אין."
_FRONTEND_SUFFIXES = {".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs"}
_FRONTEND_SKIP_DIRS = {"node_modules", ".next", "playwright-report", "test-results"}
# Tooling = code that never ships to a browser or the Next server.
_TOOLING_DIRS = {"e2e", "__tests__", "scripts", "qa-artifacts"}
# `next.config.js` and `sentry.*.config.js` run in the site, so «config» alone
# is not tooling: only the test runners' configs are.
_TOOLING_NAME = re.compile(r"\.(test|spec)\.|^playwright\.|^vitest\.|^qa-")
# A line that is only a comment names a variable without reading it.
_COMMENT_LINE = re.compile(r"^\s*(//|\*|/\*)")
_PROCESS_ENV = re.compile(
    r"""process\.env(?:\.([A-Z][A-Z0-9_]*)|\[\s*['"]([A-Z][A-Z0-9_]*)['"]\s*\])"""
)
_MAX_FILES_SHOWN = 3


# --- 1. Settings fields ------------------------------------------------------


def _comment_above(lines: list[str], lineno: int) -> str:
    """The comment block directly above line `lineno` (1-based), first sentence."""
    block: list[str] = []
    i = lineno - 2
    while i >= 0 and lines[i].strip().startswith("#"):
        block.append(lines[i].strip().lstrip("#").strip())
        i -= 1
    text = " ".join(reversed(block)).strip()
    if not text:
        return ""
    first = re.split(r"(?<=[.!?])\s", text, maxsplit=1)[0]
    return first if len(first) <= 160 else first[:157].rstrip() + "..."


def settings_rows(config_path: Path = APP_DIR / "config.py") -> list[tuple[str, ...]]:
    """(ENV NAME, type, default, comment) for every field of `class Settings`."""
    source = config_path.read_text(encoding="utf-8")
    lines = source.splitlines()
    rows = []
    for node in ast.walk(ast.parse(source)):
        if not (isinstance(node, ast.ClassDef) and node.name == "Settings"):
            continue
        for stmt in node.body:
            if not (
                isinstance(stmt, ast.AnnAssign) and isinstance(stmt.target, ast.Name)
            ):
                continue
            default = stmt.value
            empty = default is None or (
                isinstance(default, ast.Constant) and default.value in ("", None)
            )
            rows.append(
                (
                    stmt.target.id.upper(),
                    ast.unparse(stmt.annotation),
                    "ריק" if empty else "יש",
                    _comment_above(lines, stmt.lineno),
                )
            )
    return sorted(rows)


# --- 2. direct os.getenv / os.environ reads ----------------------------------


def _env_read(node: ast.AST) -> ast.expr | None:
    """The name argument when `node` reads the environment, else None."""
    if isinstance(node, ast.Call):
        f = node.func
        dotted = ast.unparse(f)
        if dotted in {"os.getenv", "getenv", "os.environ.get", "environ.get"}:
            return node.args[0] if node.args else None
    if isinstance(node, ast.Subscript) and ast.unparse(node.value) in {
        "os.environ",
        "environ",
    }:
        return node.slice
    return None


_ENV_NAME = re.compile(r"^[A-Z][A-Z0-9_]*[A-Z0-9]$")
# A helper that wraps the read (`_int_env("DB_POOL_SIZE", 10)`,
# `_env_first("GIT_SHA", "RAILWAY_GIT_COMMIT_SHA")`): a call whose function
# name says «env» and whose string arguments look like variable names.
_ENV_HELPER = re.compile(r"env", re.IGNORECASE)
# A constant that lists names read later in a loop
# (`REQUIRED_ENV_VARS = [...]`, `_WORKER_COUNT_ENV_VARS = (...)`), or one
# name kept in a constant (`PASSWORD_ENV = "DEMO_OWNER_PASSWORD"`).
# Name ends in `_ENV`, or holds `ENV_VARS` — not `ENVIRONMENTS`.
_ENV_LIST = re.compile(r"(^|_)ENV$|ENV_VARS")
# Writers, not readers (a test's `monkeypatch.setenv`).
_ENV_WRITERS = {"setenv", "delenv", "putenv", "unsetenv"}


def _literal_names(nodes) -> set[str]:
    return {
        n.value
        for n in nodes
        if isinstance(n, ast.Constant)
        and isinstance(n.value, str)
        and _ENV_NAME.match(n.value)
    }


def _helper_call_names(args: list[ast.expr]) -> set[str]:
    """The first argument is the name (`_int_env("DB_POOL_SIZE", 10)`). Later
    ones count only for a variadic helper (`_env_first("GIT_SHA",
    "RAILWAY_GIT_COMMIT_SHA")`) and must look like a variable — a default
    such as "INFO" has no underscore."""
    first = _literal_names(args[:1])
    if not first:
        return set()
    rest = {n for n in _literal_names(args[1:]) if "_" in n}
    return first | rest


def _helper_names(node: ast.AST) -> set[str]:
    """Names read through a helper call or listed in an *ENV* constant."""
    if isinstance(node, ast.Call) and _env_read(node) is None:
        f = node.func
        fname = f.attr if isinstance(f, ast.Attribute) else getattr(f, "id", "")
        if _ENV_HELPER.search(fname) and fname not in _ENV_WRITERS:
            return _helper_call_names(node.args)
    if isinstance(node, (ast.Assign, ast.AnnAssign)):
        targets = node.targets if isinstance(node, ast.Assign) else [node.target]
        if any(isinstance(t, ast.Name) and _ENV_LIST.search(t.id) for t in targets):
            if isinstance(node.value, (ast.List, ast.Tuple, ast.Set)):
                return _literal_names(node.value.elts)
            if isinstance(node.value, ast.Dict):  # new name → legacy name
                return _literal_names([*node.value.keys, *node.value.values])
            return _literal_names([node.value])
    return set()


def python_reads(
    root: Path, files: list[Path] | None = None
) -> tuple[dict[str, list[str]], list[str]]:
    """({ENV NAME: [files]}, [files whose reads are not all literal names]).

    Decided per read: a bare variable (`os.getenv(name)`) is accounted for
    when the file has a helper or an *ENV* constant naming its variables (the
    loop over `REQUIRED_ENV_VARS` is not dynamic: the list is right there).
    A name built at run time (an f-string, `"STRIPE_" + x`, a call) always
    marks the file dynamic."""
    literal: dict[str, set[str]] = defaultdict(set)
    dynamic: set[str] = set()
    for path in files if files is not None else sorted(root.rglob("*.py")):
        rel = path.relative_to(root).as_posix()
        tree = ast.parse(path.read_text(encoding="utf-8"))
        bare = built = False
        helper: set[str] = set()
        for node in ast.walk(tree):
            helper |= _helper_names(node)
            arg = _env_read(node)
            if arg is None:
                continue
            if isinstance(arg, ast.Constant) and isinstance(arg.value, str):
                literal[arg.value].add(rel)
            elif isinstance(arg, ast.Name):
                bare = True
            else:
                built = True
        for name in helper:
            literal[name].add(rel)
        if built or (bare and not helper):
            dynamic.add(rel)
    return {k: sorted(v) for k, v in sorted(literal.items())}, sorted(dynamic)


def backend_reads(app_dir: Path = APP_DIR) -> tuple[dict[str, list[str]], list[str]]:
    """({ENV NAME: [files]}, [files that read a name only known at runtime])."""
    return python_reads(app_dir)


# Ops scripts that run against a real environment (the backup cron, restore,
# seeds, smoke checks). The guards in scripts/checks read knobs for themselves
# and are tooling, like tests/.
_OPS_ROOTS = ("scripts", "backend/scripts", ".github/scripts")
_OPS_SKIP = ("scripts/checks/",)


def ops_files(repo: Path = REPO) -> list[Path]:
    out = []
    for root in _OPS_ROOTS:
        for path in sorted((repo / root).rglob("*.py")):
            rel = path.relative_to(repo).as_posix()
            if not rel.startswith(_OPS_SKIP):
                out.append(path)
    return out


def ops_reads(repo: Path = REPO) -> tuple[dict[str, list[str]], list[str]]:
    return python_reads(repo, ops_files(repo))


# --- 2b. GitHub Actions secrets and variables --------------------------------

_GH_REF = re.compile(r"\b(secrets|vars)\.([A-Za-z_][A-Za-z0-9_]*)")


def workflow_reads(
    wf_dir: Path = REPO / ".github" / "workflows",
) -> dict[str, list[str]]:
    """{`secrets.X` / `vars.X`: [workflow files]}. GITHUB_TOKEN is the runner's."""
    found: dict[str, set[str]] = defaultdict(set)
    for path in sorted(wf_dir.glob("*.y*ml")):
        for line in path.read_text(encoding="utf-8").splitlines():
            line = re.sub(r"(^|\s)#.*$", "", line)
            for kind, name in _GH_REF.findall(line):
                if name != "GITHUB_TOKEN":
                    found[f"{kind}.{name}"].add(path.name)
    return {k: sorted(v) for k, v in sorted(found.items())}


# --- 3. frontend process.env reads -------------------------------------------


def _is_tooling(rel: Path) -> bool:
    return bool(set(rel.parts[:-1]) & _TOOLING_DIRS) or bool(
        _TOOLING_NAME.search(rel.name)
    )


def frontend_reads(
    frontend_dir: Path = FRONTEND_DIR,
) -> tuple[dict[str, list[str]], dict[str, list[str]]]:
    """({NAME: [files]} for site code, the same for tests and tooling)."""
    site: dict[str, set[str]] = defaultdict(set)
    tooling: dict[str, set[str]] = defaultdict(set)
    for path in sorted(frontend_dir.rglob("*")):
        rel = path.relative_to(frontend_dir)
        if (
            path.suffix not in _FRONTEND_SUFFIXES
            or set(rel.parts) & _FRONTEND_SKIP_DIRS
            or not path.is_file()
        ):
            continue
        bucket = tooling if _is_tooling(rel) else site
        for line in path.read_text(encoding="utf-8").splitlines():
            if _COMMENT_LINE.match(line):
                continue
            for m in _PROCESS_ENV.finditer(line):
                bucket[m.group(1) or m.group(2)].add(rel.as_posix())
    return (
        {k: sorted(v) for k, v in sorted(site.items())},
        {k: sorted(v) for k, v in sorted(tooling.items())},
    )


# --- render ------------------------------------------------------------------


def _cell(text: str) -> str:
    return text.replace("|", "\\|").replace("\n", " ") or "—"


def _files(files: list[str]) -> str:
    shown = ", ".join(f"`{f}`" for f in files[:_MAX_FILES_SHOWN])
    # No number of the rest: two PRs that each add a reader write the same new
    # number, git sees no conflict, and the merge-queue batch is red (30/12).
    return shown + (" and more" if len(files) > _MAX_FILES_SHOWN else "")


def _table(header: tuple[str, ...], rows: list[tuple[str, ...]]) -> list[str]:
    if not rows:
        return [NONE]
    out = ["| " + " | ".join(header) + " |", "|" + "---|" * len(header)]
    out += ["| " + " | ".join(_cell(c) for c in row) + " |" for row in rows]
    return out


def render(
    settings: list[tuple[str, ...]],
    literal: dict[str, list[str]],
    dynamic: list[str],
    by_source: dict[str, dict[str, list[str]]],
) -> str:
    """`by_source` keys: site, tooling, ops, workflows (a missing one is empty)."""
    site = by_source.get("site", {})
    tooling = by_source.get("tooling", {})
    ops = by_source.get("ops", {})
    workflows = by_source.get("workflows", {})

    def names(d: dict[str, list[str]]) -> list[tuple[str, ...]]:
        return [(f"`{k}`", _files(v)) for k, v in d.items()]

    # No totals line: one line that every PR touching any env var would edit makes
    # two independent PRs conflict only in a merge-queue batch (18/12, MEH-4467:
    # a 4-PR batch ran 111 min and failed on a 30-vs-29 count). Per-variable rows
    # sit on different lines, so independent additions merge cleanly.
    parts = [
        "### שרת: שדות `Settings` (`backend/app/config.py`)",
        "",
        *_table(
            ("משתנה", "טיפוס", "ברירת מחדל", "ההערה שמעל השדה"),
            [(f"`{n}`", f"`{t}`", d, c) for n, t, d, c in settings],
        ),
        "",
        "### שרת: קריאה ישירה מהסביבה (`os.getenv` / `os.environ`)",
        "",
        *_table(("משתנה", "קבצים (`backend/app/`)"), names(literal)),
        "",
        "קבצים שקוראים שם שנקבע רק בזמן ריצה: "
        + (_files(dynamic) if dynamic else NONE),
        "",
        "### אתר: `process.env` בקוד שרץ (`frontend/`)",
        "",
        *_table(("משתנה", "קבצים (`frontend/`)"), names(site)),
        "",
        "### אתר: `process.env` בבדיקות ובכלים (`e2e/`, `__tests__/`, `scripts/`, `qa-*`, קובצי config)",
        "",
        *_table(("משתנה", "קבצים (`frontend/`)"), names(tooling)),
        "",
        "### סקריפטים שרצים מול סביבה אמיתית (`scripts/`, `backend/scripts/`, בלי `scripts/checks/`)",
        "",
        *_table(("משתנה", "קבצים"), names(ops)),
        "",
        "### GitHub Actions: `secrets.*` ו-`vars.*` (`.github/workflows/`)",
        "",
        *_table(("משתנה", "workflows"), names(workflows)),
    ]
    return "\n".join(parts)


def build() -> str:
    literal, dynamic = backend_reads()
    site, tooling = frontend_reads()
    ops, _ops_dynamic = ops_reads()
    return render(
        settings_rows(),
        literal,
        dynamic,
        {"site": site, "tooling": tooling, "ops": ops, "workflows": workflow_reads()},
    )


def _doc_block() -> str:
    text = DOC.read_text(encoding="utf-8")
    assert BEGIN in text and END in text, f"{DOC} lost its generated-block markers"
    return text.split(BEGIN, 1)[1].split(END, 1)[0].strip()


# --- tests -------------------------------------------------------------------


def test_scanners_see_what_they_claim_to_see(tmp_path: Path) -> None:
    """Self-test first (testing.md MEH-1619): a dead scanner would also print
    an empty, matching map."""
    app = tmp_path / "app"
    app.mkdir()
    (app / "config.py").write_text(
        "class Settings:\n"
        "    # What the key is for. A second sentence.\n"
        "    secret_thing: str = ''\n"
        "    with_default: int = 15\n",
        encoding="utf-8",
    )
    (app / "reads.py").write_text(
        "import os\n"
        "a = os.getenv('ALPHA')\n"
        "b = os.environ['BETA']\n"
        "c = os.environ.get('GAMMA', '1')\n"
        "def f(name):\n"
        "    return os.getenv(name)\n",
        encoding="utf-8",
    )
    (app / "helpers.py").write_text(
        "import os\n"
        "def _int_env(name, d):\n"
        "    return int(os.getenv(name) or d)\n"
        "POOL = _int_env('POOL_SIZE', 5)\n"
        "REQUIRED_ENV_VARS = ['BUCKET_KEY', 'BUCKET_SECRET']\n"
        "PASSWORD_ENV = 'DEMO_PW'\n"
        "LEGACY_ENV_VARS = {'NEW_NAME': 'OLD_NAME'}\n"
        "NOT_A_LIST = ['IGNORED_NAME']\n"
        "ENVIRONMENTS = ('PRODUCTION', 'STAGING')\n"
        "label = describe('NOT_READ')\n"
        "level = _str_env('LOG_LEVEL', 'INFO')\n"
        "sha = _env_first('GIT_SHA', 'RAILWAY_GIT_COMMIT_SHA')\n"
        "def t(monkeypatch):\n"
        "    monkeypatch.setenv('ONLY_WRITTEN', '1')\n",
        encoding="utf-8",
    )
    front = tmp_path / "frontend"
    (front / "lib").mkdir(parents=True)
    (front / "e2e").mkdir()
    (front / "node_modules" / "x").mkdir(parents=True)
    (front / "lib" / "api.js").write_text(
        "const u = process.env.NEXT_PUBLIC_API_URL; const v = process.env['OTHER'];",
        encoding="utf-8",
    )
    (front / "e2e" / "a.spec.ts").write_text("process.env.TEST_URL", encoding="utf-8")
    (front / "qa-probe.mjs").write_text(
        "// process.env.ONLY_IN_A_COMMENT\nconst b = process.env.QA_BASE_URL;",
        encoding="utf-8",
    )
    (front / "node_modules" / "x" / "i.js").write_text(
        "process.env.VENDORED", encoding="utf-8"
    )

    assert settings_rows(app / "config.py") == [
        ("SECRET_THING", "str", "ריק", "What the key is for."),
        ("WITH_DEFAULT", "int", "יש", ""),
    ]
    literal, dynamic = backend_reads(app)
    assert literal == {
        "ALPHA": ["reads.py"],
        "BETA": ["reads.py"],
        "BUCKET_KEY": ["helpers.py"],
        "BUCKET_SECRET": ["helpers.py"],
        "DEMO_PW": ["helpers.py"],
        "GAMMA": ["reads.py"],
        "GIT_SHA": ["helpers.py"],
        "LOG_LEVEL": ["helpers.py"],
        "NEW_NAME": ["helpers.py"],
        "OLD_NAME": ["helpers.py"],
        "POOL_SIZE": ["helpers.py"],
        "RAILWAY_GIT_COMMIT_SHA": ["helpers.py"],
    }
    # helpers.py reads `os.getenv(name)` too, but every name is accounted for.
    assert dynamic == ["reads.py"]
    # A name built at run time is dynamic even next to a helper (review of
    # MEH-4234: one helper used to silence the whole file).
    (app / "helpers.py").write_text(
        (app / "helpers.py").read_text(encoding="utf-8")
        + "def g(tenant):\n    return os.getenv(f'{tenant}_API_KEY')\n",
        encoding="utf-8",
    )
    assert backend_reads(app)[1] == ["helpers.py", "reads.py"]
    wf = tmp_path / "wf"
    wf.mkdir()
    (wf / "ci.yml").write_text(
        "env:\n"
        "  A: ${{ secrets.DEPLOY_TOKEN }}\n"
        "  B: ${{ vars.CI_MODE || 'public' }}\n"
        "  C: ${{ secrets.GITHUB_TOKEN }}\n"
        "  E: ${{ secrets.FIRST_ONE || secrets.SECOND_ONE }}  # ${{ secrets.TRAILING }}\n"
        "  # D: ${{ secrets.ONLY_IN_A_COMMENT }}\n",
        encoding="utf-8",
    )
    assert workflow_reads(wf) == {
        "secrets.DEPLOY_TOKEN": ["ci.yml"],
        "secrets.FIRST_ONE": ["ci.yml"],
        "secrets.SECOND_ONE": ["ci.yml"],
        "vars.CI_MODE": ["ci.yml"],
    }
    site, tooling = frontend_reads(front)
    assert site == {"NEXT_PUBLIC_API_URL": ["lib/api.js"], "OTHER": ["lib/api.js"]}
    assert tooling == {
        "QA_BASE_URL": ["qa-probe.mjs"],
        "TEST_URL": ["e2e/a.spec.ts"],
    }


def test_scanners_are_anchored_on_the_real_tree() -> None:
    names = {row[0] for row in settings_rows()}
    assert "DATABASE_URL" in names
    assert "RESEND_API_KEY" in names
    literal, _dynamic = backend_reads()
    assert "sentry.py" in literal["BACKEND_SENTRY_DSN"]
    site, tooling = frontend_reads()
    assert "NEXT_PUBLIC_API_URL" in site
    # next.config.js runs in the site; a «config» in the name is not tooling.
    assert "next.config.js" in site["BACKEND_URL"]
    assert "playwright.config.ts" in {f for files in tooling.values() for f in files}
    # MEH-4234: the two blind spots that let a backup key look unused.
    assert "database.py" in literal["DB_POOL_SIZE"]
    ops, _ = ops_reads()
    assert "scripts/backup_production_db.py" in ops["R2_ACCESS_KEY_ID"]
    assert (
        "backup-restore-verify.yml"
        in workflow_reads()["secrets.STAGING_DATABASE_URL_READONLY"]
    )


def test_the_map_never_prints_a_default_value() -> None:
    assert {row[2] for row in settings_rows()} <= {"ריק", "יש"}


def test_an_empty_section_says_so_instead_of_an_empty_table() -> None:
    empty = render([], {}, [], {})
    assert empty.count(NONE) == 7
    assert "|---|" not in empty
    one = render([("A", "str", "ריק", "")], {}, [], {})
    assert one.count(NONE) == 6
    assert "| `A` | `str` | ריק | — |" in one


def test_environment_doc_matches_the_code() -> None:
    generated = build()
    if os.environ.get("UPDATE_ENV_MAP") == "1":
        text = DOC.read_text(encoding="utf-8")
        head, rest = text.split(BEGIN, 1)
        tail = rest.split(END, 1)[1]
        DOC.write_text(f"{head}{BEGIN}\n\n{generated}\n\n{END}{tail}", encoding="utf-8")
    assert _doc_block() == generated, (
        "docs/ENVIRONMENT.md is out of date: an environment variable was added, "
        f"removed or moved. Regenerate with:\n  {REGENERATE}\n"
        "then read the new row and list the variable for Sapir (regression rule 8)."
    )
