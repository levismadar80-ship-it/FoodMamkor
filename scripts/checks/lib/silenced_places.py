"""
Module:   silenced_places
Purpose:  Count the places that silence a check or an error without a written
          reason, and compare a change with its base (silenced-places-ratchet.sh).
Touches:  nothing; reads files through git.
Does NOT: count markers in tests and scripts (there they are routine: a fixture
          import), a skip decided inside a test (pytest.skip()), middleware.ts,
          a catch with more in it than a fixed value, skipped browser tests (e2e-self-skip-ratchet.mjs owns them),
          generated files, or judge whether a written reason is a good one.
History:  MEH-4467 (creation).

    silenced_places.py --count            totals of the working tree
    silenced_places.py --compare <base>   what HEAD adds; exit 1 when a kind grew
    silenced_places.py --self-test
"""

from __future__ import annotations

import ast
import io
import re
import subprocess
import sys
import tokenize
import warnings
from collections import Counter
from collections.abc import Iterator
from pathlib import Path

KINDS = {
    "type-ignore": "a type error is ignored",
    "noqa": "a lint rule is ignored",
    "eslint-disable": "a lint rule is switched off",
    "ts-ignore": "a type error is ignored",
    "caught-unlogged": "a broad except neither logs nor re-raises",
    "caught-unlogged-js": "a catch that does nothing, or only returns a fixed value",
    "test-skip": "a test does not run",
}
ROOTS = ("backend/app/", "tests/", "scripts/", "frontend/")
SKIP = re.compile(
    r"(^|/)(node_modules|generated|\.next|qa-artifacts)/|^frontend/public/"
    r"|^scripts/checks/lib/silenced_places\.py$"
)
# A reason is words, not a code or a card number: at least two of them.
WORDS = re.compile(r"[^\W\d_]{2,}\W+(?:\w+\W+)*?[^\W\d_]{2,}")

PY_MARKS = {
    "type-ignore": re.compile(
        r"#\s*(?:type:\s*ignore(\[[^\]]*\])?|mypy:\s*ignore-errors)"
    ),
    "noqa": re.compile(r"#\s*(?:ruff:\s*)?noqa(:\s*[A-Z]+\d+(?:[,\s]+[A-Z]+\d+)*)?"),
}
JS_MARKS = {
    "eslint-disable": re.compile(r"(?://|/\*)\s*eslint-disable(?:-next-line|-line)?\b"),
    "ts-ignore": re.compile(r"(?://|/\*)\s*@ts-(?:ignore|expect-error|nocheck)\b"),
}
LOGS = re.compile(
    r"\b_?(?:log|logger|logging)\b\w*\.|capture_|_report|report_|print\(|log_\w+\(|skip_insight"
)
SUPPRESS = re.compile(r"(?:contextlib\.)?suppress\(.*\b(?:Base)?Exception\b")
JS_CATCH = re.compile(
    r"catch\s*(?:\([^)]*\))?\s*\{((?:[^{}]|\{\s*\})*)\}"
    r"|\.catch\(\s*(?:\(\w*\)|\w+)\s*=>\s*(?:\{((?:[^{}]|\{\s*\})*)\}|([^\n]*?))\s*,?\s*\)"
)
# «Could not read» that looks like «nothing there»: a bare return, or a fixed value.
_FIXED = r"(?:null|undefined|false|true|-?\d+|\[\s*\]|\(?\{\s*\}\)?|\"[^\"]*\"|'[^']*')"
JS_SILENT = re.compile(rf"(?:return(?:\s+{_FIXED})?\s*;?)?|{_FIXED}")
JS_SKIP = re.compile(r"\b(?:it|test|describe)\.skip\(|\bx(?:it|describe)\(")
PY_SKIP = re.compile(r"(?:pytest\.mark|unittest)\.(?:skip|xfail)\b(?!if)", re.I)
JS_PRODUCT = (
    "frontend/app/",
    "frontend/components/",
    "frontend/lib/",
    "frontend/hooks/",
)
COMMENT_JS = re.compile(r"//([^\n]*)|/\*(.*?)\*/", re.S)


def has_reason(text: str) -> bool:
    return bool(WORDS.search(text))


def _broad(handler: ast.ExceptHandler) -> bool:
    kind = ast.unparse(handler.type) if handler.type else "BaseException"
    return bool(re.search(r"\b(?:Base)?Exception\b", kind))


def _handled(handler: ast.ExceptHandler) -> bool:
    if any(isinstance(n, ast.Raise) for b in handler.body for n in ast.walk(b)):
        return True
    return bool(LOGS.search("\n".join(ast.unparse(b) for b in handler.body)))


def _py_comments(comments: dict[int, str]) -> Iterator[tuple[str, int]]:
    for line, text in comments.items():
        if has_reason(_without_marks(text)):
            continue
        for kind, mark in PY_MARKS.items():
            if mark.search(text):
                yield kind, line


def _without_marks(text: str) -> str:
    for mark in PY_MARKS.values():
        text = mark.sub(" ", text)
    return text


def _py_handlers(tree: ast.AST, comments: dict[int, str]) -> Iterator[tuple[str, int]]:
    for node in ast.walk(tree):
        if isinstance(node, ast.Call) and SUPPRESS.match(ast.unparse(node)):
            if not has_reason(_without_marks(comments.get(node.lineno, ""))):
                yield "caught-unlogged", node.lineno
        if (
            not isinstance(node, ast.ExceptHandler)
            or not _broad(node)
            or _handled(node)
        ):
            continue
        near = range(node.lineno, node.body[0].lineno + 1)
        if not has_reason(_without_marks(" ".join(comments.get(n, "") for n in near))):
            yield "caught-unlogged", node.lineno


def _py_skips(tree: ast.AST) -> Iterator[tuple[str, int]]:
    for node in ast.walk(tree):
        marks = list(getattr(node, "decorator_list", []))
        if (
            isinstance(node, ast.Assign)
            and ast.unparse(node.targets[0]) == "pytestmark"
        ):
            many = isinstance(node.value, (ast.List, ast.Tuple))
            marks = list(node.value.elts) if many else [node.value]  # type: ignore[attr-defined]  # checked above
        for deco in marks:
            text = ast.unparse(deco)
            if PY_SKIP.match(text) and not has_reason(text.partition("(")[2]):
                yield "test-skip", deco.lineno


def scan_py(path: str, src: str) -> list[tuple[str, int]]:
    """(kind, line) of every silencing with no reason on its line."""
    try:
        comments = {
            tok.start[0]: tok.string
            for tok in tokenize.generate_tokens(io.StringIO(src).readline)
            if tok.type == tokenize.COMMENT
        }
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            tree = ast.parse(src)
    except (tokenize.TokenError, SyntaxError):
        return []  # a file that does not parse fails its own checks
    if not path.startswith("backend/app/"):
        return list(_py_skips(tree))
    return [*_py_comments(comments), *_py_handlers(tree, comments)]


def _js_words(text: str) -> str:
    return " ".join(a or b for a, b in COMMENT_JS.findall(text))


def _js_marks(line: str) -> Iterator[str]:
    for kind, mark in JS_MARKS.items():
        hit = mark.search(line)
        if hit is None:
            continue
        # ESLint's own form is «rule-name -- why»; TypeScript has none.
        rest = line[hit.end() :]
        if not has_reason(
            rest.partition("--")[2] if kind == "eslint-disable" else rest
        ):
            yield kind


def _js_catches(src: str) -> Iterator[tuple[str, int]]:
    for hit in JS_CATCH.finditer(src):
        body = next(g for g in hit.groups() if g is not None)
        left = COMMENT_JS.sub("", body).strip()
        if JS_SILENT.fullmatch(left) and not has_reason(_js_words(body)):
            yield "caught-unlogged-js", src.count("\n", 0, hit.start()) + 1


def scan_js(path: str, src: str) -> list[tuple[str, int]]:
    lines = src.split("\n")
    if path.startswith(JS_PRODUCT):
        marks = [(k, n) for n, text in enumerate(lines, 1) for k in _js_marks(text)]
        return [*marks, *_js_catches(src)]
    if path.startswith(("frontend/e2e/", "scripts/")):
        return []
    return [
        ("test-skip", n)
        for n, text in enumerate(lines, 1)
        if JS_SKIP.search(text)
        and not has_reason(_js_words("\n".join(lines[max(0, n - 2) : n])))
    ]


def scans(path: str) -> bool:
    return bool(
        path.startswith(ROOTS)
        and not SKIP.search(path)
        and re.search(r"\.(?:py|jsx?|tsx?|mjs|cjs)$", path)
    )


def scan(path: str, src: str) -> list[tuple[str, int]]:
    if not scans(path):
        return []
    return scan_py(path, src) if path.endswith(".py") else scan_js(path, src)


def _git(*args: str) -> str:
    return subprocess.run(
        ["git", "-c", "core.quotePath=false", *args],
        check=True,
        capture_output=True,
        text=True,
    ).stdout


def _read_all(names: list[str]) -> dict[str, str]:
    """`<commit>:<path>` to its text, all in one git call."""
    out = subprocess.run(
        ["git", "cat-file", "--batch"],
        input="".join(f"{n}\n" for n in names).encode(),
        check=True,
        capture_output=True,
    ).stdout
    texts, at = {}, 0
    for name in names:
        end = out.index(b"\n", at)
        size = int(out[at:end].split()[-1])  # «missing» is a bug here: raise
        texts[name] = out[end + 1 : end + 1 + size].decode("utf-8", "replace")
        at = end + 2 + size
    return texts


def compare(base: str) -> list[str]:
    """The problems: one line per kind that has more unexplained places in HEAD
    than in `base`, with the lines of the files that gained them. Totals, not
    files, so moving code between files is free."""
    before: Counter[str] = Counter()
    after: Counter[str] = Counter()
    gained: dict[str, list[str]] = {}
    changed = [
        row.split("\t", 1)
        for row in _git(
            "diff", "--name-status", "--no-renames", base, "HEAD"
        ).splitlines()
    ]
    changed = [(s, p) for s, p in changed if scans(p)]
    texts = _read_all(
        [f"{base}:{p}" for s, p in changed if s != "A"]
        + [f"HEAD:{p}" for s, p in changed if s != "D"]
    )
    for _status, path in changed:
        old = scan(path, texts.get(f"{base}:{path}", ""))
        new = scan(path, texts.get(f"HEAD:{path}", ""))
        was, now = Counter(k for k, _ in old), Counter(k for k, _ in new)
        before += was
        after += now
        for kind in now:
            if now[kind] > was[kind]:
                spots = [line for k, line in new if k == kind]
                gained.setdefault(kind, []).append(f"{path}:{spots[-1]}")
    return [
        f"{spot}: {KINDS[kind]} with no reason written ({kind}, +{after[kind] - before[kind]} in this change)"
        for kind in KINDS
        if after[kind] > before[kind]
        for spot in gained.get(kind, [])
    ]


def count() -> Counter[str]:
    total: Counter[str] = Counter()
    for path in _git("ls-files", *ROOTS).splitlines():
        if scans(path) and Path(path).is_file():
            total.update(
                k for k, _ in scan(path, Path(path).read_text(encoding="utf-8"))
            )
    return total


CASES = [
    ("backend/app/a.py", "x = 1  # type: ignore[assignment]\n", ["type-ignore"]),
    ("backend/app/a.py", "x = 1  # type: ignore[assignment]  # old style column\n", []),
    ("backend/app/a.py", "x = 1  # noqa: BLE001\n", ["noqa"]),
    ("backend/app/a.py", "x = 1  # noqa: BLE001, S110 (MEH-1)\n", ["noqa"]),
    ("backend/app/a.py", "x = 1  # noqa: BLE001 — never fails the save\n", []),
    ("backend/app/a.py", 's = "# noqa: X1"\n', []),
    (
        "backend/app/a.py",
        "try:\n    f()\nexcept Exception:\n    pass\n",
        ["caught-unlogged"],
    ),
    (
        "backend/app/a.py",
        "try:\n    f()\nexcept Exception:\n    log.warning('x')\n",
        [],
    ),
    ("backend/app/a.py", "try:\n    f()\nexcept Exception:\n    raise\n", []),
    ("backend/app/a.py", "try:\n    f()\nexcept ValueError:\n    pass\n", []),
    (
        "backend/app/a.py",
        "try:\n    f()\nexcept Exception:\n    # the caller shows it\n    pass\n",
        [],
    ),
    (
        "tests/test_a.py",
        "import pytest\n@pytest.mark.skip\ndef test_a(): pass\n",
        ["test-skip"],
    ),
    (
        "tests/test_a.py",
        "import pytest\n@pytest.mark.skip(reason='needs a real phone')\ndef test_a(): pass\n",
        [],
    ),
    ("tests/test_a.py", "x = 1  # noqa: F811\n", []),
    ("frontend/__tests__/a.test.js", "// eslint-disable-next-line no-x\n", []),
    ("frontend/lib/a.js", "// eslint-disable-next-line no-x\n", ["eslint-disable"]),
    (
        "frontend/lib/a.js",
        "// eslint-disable-next-line no-x -- drawn once, after load\n",
        [],
    ),
    ("frontend/lib/a.js", "// @ts-ignore\n", ["ts-ignore"]),
    ("frontend/lib/a.js", "try { f(); } catch {}\n", ["caught-unlogged-js"]),
    (
        "frontend/lib/a.js",
        "try { f(); } catch { /* private mode: no storage */ }\n",
        [],
    ),
    ("frontend/lib/a.js", "try { f(); } catch (e) { show(e); }\n", []),
    ("frontend/lib/a.js", "try { f(); } catch { return 0; }\n", ["caught-unlogged-js"]),
    (
        "frontend/lib/a.js",
        "try { f(); } catch { return {}; }\n",
        ["caught-unlogged-js"],
    ),
    ("frontend/lib/a.js", "f().catch(() => null);\n", ["caught-unlogged-js"]),
    ("frontend/lib/a.js", "f().catch(() => {});\n", ["caught-unlogged-js"]),
    ("frontend/lib/a.js", "f().catch(() => setFailed(true));\n", []),
    ("frontend/lib/a.js", "try { f(); } catch { return retry(); }\n", []),
    (
        "backend/app/a.py",
        "with contextlib.suppress(Exception):\n    f()\n",
        ["caught-unlogged"],
    ),
    ("backend/app/a.py", "with suppress(ValueError):\n    f()\n", []),
    ("backend/app/a.py", "# mypy: ignore-errors\n", ["type-ignore"]),
    ("tests/test_a.py", "pytestmark = [pytest.mark.skip]\n", ["test-skip"]),
    ("tests/test_a.py", "@pytest.mark.xfail\ndef test_a(): pass\n", ["test-skip"]),
    ("frontend/__tests__/a.test.js", "it.skip('x', () => {});\n", ["test-skip"]),
    ("frontend/e2e/a.spec.ts", "test.skip('x', () => {});\n", []),
]


def self_test() -> int:
    bad = 0
    for path, src, want in CASES:
        got = [k for k, _ in scan(path, src)]
        if got != want:
            bad += 1
            print(f"self-test FAIL: {src!r} gave {got}, expected {want}")
    return 1 if bad else 0


def main(argv: list[str]) -> int:
    if argv == ["--self-test"]:
        return self_test()
    if argv == ["--count"]:
        for kind, n in sorted(count().items()):
            print(f"{n}\t{kind}")
        return 0
    if len(argv) == 2 and argv[0] == "--compare":
        problems = compare(argv[1])
        print("\n".join(problems), end="\n" if problems else "")
        return 1 if problems else 0
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
