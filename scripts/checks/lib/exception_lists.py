#!/usr/bin/env python3
"""Module:   exception_lists.py
Purpose:  Keep every exception list honest: each one is registered in
          exception-lists.tsv, and the guard that reads it fails once a line in
          it allows something nobody does any more.
Touches:  a copy of the tracked files in a temp folder (--probe), the lists
          themselves (--prune). Nothing else.
          Since 31/12/2026 it also finds lists typed inside check code (a
          constant named like ALLOWED, EXEMPT, ELSEWHERE in scripts/, tests/,
          frontend/e2e/, frontend/__tests__/); those register as path::NAME.
Does NOT: judge whether an exception is right. An inline list is found by its
          name only: one named otherwise (SKIP_*, IGNORE_*, a lower-case local)
          or built by code is not seen.
Related:  scripts/checks/exception-lists-guard.sh, exception-lists.tsv.
History:  MEH-4467 (creation, 26/12/2026: Sapir asked for a tool that catches
          lists that went stale; 12 of 26 guards passed a line that matched nothing).

Usage:  exception_lists.py [<changed file>…]   register check, and a probe of the
                                               guards those files belong to
        exception_lists.py --probe             probe every guard (weekly)
        exception_lists.py --prune             drop stale lines from every list
        exception_lists.py --self-test
"""

from __future__ import annotations

import concurrent.futures as cf
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
REGISTRY = "scripts/checks/exception-lists.tsv"
# A list is recognised by its name, so a new one cannot arrive unregistered.
LIST_NAME = re.compile(r"(baseline|allowlist|exempt|_accepted)[^/]*\.(txt|tsv|json)$")
# Not exception lists: skill sources, reports of one run, a test's fake input.
NOT_LISTS = re.compile(
    r"^(\.claude/(skills-allowlist|audit-baseline|scripts/)|qa-artifacts/)"
)
HOWS = ("probe", "test", "note")
# Lists typed inside check code (Sapir 31/12/2026): where to look, and the
# words of a constant's name that mark it as an exception list.
INLINE_ROOTS = ("scripts/", "tests/", "frontend/e2e/", "frontend/__tests__/")
INLINE_EXT = (".py", ".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".sh")
EXCEPTION_WORDS = {
    "ALLOW", "ALLOWED", "ALLOWLIST", "EXEMPT", "EXEMPTIONS", "EXCEPTIONS",
    "ELSEWHERE", "WAIVED", "GRANDFATHERED", "TOLERATED", "KNOWN",
}
_ASSIGN = re.compile(
    r"^(?:export\s+)?(?:(?:const|let|var)\s+)?([A-Z_][A-Z0-9_]*)\b\s*(?::[^=\n]*)?=\s*(.*)$"
)
_OPENERS = re.compile(r"^(?:new\s+Set\s*\(|Object\.freeze\s*\(|frozenset\s*\(|set\s*\(|[\[{(])")
# The words of a check that fails on an entry nobody needs. Only a hint: each
# inline `test` row was read by a person, and its reason names the assertion.
INLINE_STALE = r"stale|no longer|unused|still exists?|no screen uses|exempt surface seen"
# Entries that only keep a scan out of build output are scope, not exceptions.
_BUILD_DIRS = {"node_modules", ".next", "__pycache__", "dist", "build", "out", "coverage", ".git", ".venv"}
TIMEOUT = 120


def rows(text: str) -> list[list[str]]:
    lines = [ln for ln in text.splitlines() if ln.strip() and not ln.startswith("#")]
    return [(ln.split("\t") + ["", "", "", ""])[:5] for ln in lines]


def tracked(root: Path) -> list[str]:
    cmd = ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"]
    out = subprocess.run(
        cmd, cwd=root, capture_output=True, text=True, check=True
    ).stdout
    return [f for f in out.split("\0") if f and (root / f).is_file()]


def _literal(lines: list[str], start: int, rest: str) -> str:
    """The collection literal that begins on `rest`, up to its closing bracket."""
    text, depth = "", 0
    for line in [rest, *lines[start + 1 : start + 400]]:
        for ch in line:
            text += ch
            depth += ch in "[{("
            depth -= ch in "]})"
            if depth <= 0 and text.strip():
                return text
        text += "\n"
    return text


def inline_lists(text: str) -> dict[str, tuple[int, bool]]:
    """Each top-level constant named like an exception list: NAME -> (line, has entries)."""
    lines = text.splitlines()
    found: dict[str, tuple[int, bool]] = {}
    for i, line in enumerate(lines):
        m = _ASSIGN.match(line)
        if not m or not set(m.group(1).strip("_").split("_")) & EXCEPTION_WORDS:
            continue
        rest = m.group(2).strip()
        if not _OPENERS.match(rest):
            continue  # a string, a number, a regex, a call: not a typed list
        body = _literal(lines, i, rest)
        body = re.sub(r"(?m)(#|//).*$", "", body)
        words = re.findall(r"[\"'`]([^\"'`]*)[\"'`]|([A-Za-z0-9_./@-]+)", body)
        entries = [a or b for a, b in words if (a or b) not in ("new", "Set", "Object", "freeze", "frozenset", "set")]
        if entries and set(entries) <= _BUILD_DIRS:
            continue
        found.setdefault(m.group(1), (i + 1, bool(entries)))
    return found


def inline_keys(files: list[str], read) -> tuple[set[str], set[str]]:
    """(keys of lists that hold entries, keys of every list named like one)."""
    full, every = set(), set()
    for f in files:
        if not f.startswith(INLINE_ROOTS) or not f.endswith(INLINE_EXT) or f == "scripts/checks/lib/exception_lists.py":
            continue
        try:
            got = inline_lists(read(f))
        except (OSError, UnicodeDecodeError):
            continue
        every |= {f"{f}::{n}" for n in got}
        full |= {f"{f}::{n}" for n, (_, entries) in got.items() if entries}
    return full, every


def register_problems(files: list[str], table: list[list[str]], read) -> list[str]:
    listed = {r[0] for r in table}
    lists = {f for f in files if LIST_NAME.search(f) and not NOT_LISTS.match(f)}
    full, every = inline_keys(files, read)
    lists |= full
    out = [
        f"{f.split('::')[0]}:1: an exception list{' (' + f.split('::')[1] + ')' if '::' in f else ''} that "
        f"{REGISTRY} does not name. Replace it with what the code can tell by itself, or add a line "
        "that says which check fails when a line in it goes stale."
        for f in sorted(lists - listed)
    ]
    for path, how, detail, stale, _ in table:
        if "::" in path:
            if path.split("::")[0] not in files or path not in every:
                out.append(f"{REGISTRY}:1: {path} is gone, delete its line")
            elif how not in ("test", "note") or not detail:
                out.append(f"{REGISTRY}:1: {path}: a list inside code takes test or note, and a detail")
            elif how == "test" and (detail not in files or not re.search(INLINE_STALE, read(detail))):
                out.append(f"{REGISTRY}:1: {path}: {detail} has no check for a stale line")
            continue
        if path not in files:
            out.append(f"{REGISTRY}:1: {path} is gone, delete its line")
        elif how not in HOWS or not detail or (how == "probe" and not stale):
            out.append(
                f"{REGISTRY}:1: {path}: needs one of {HOWS}, a detail, and a stale line for a probe"
            )
        elif how == "test" and (
            detail not in files or not re.search("stale|no longer", read(detail))
        ):
            out.append(f"{REGISTRY}:1: {path}: {detail} has no check for a stale line")
    return out


def owns(guard: str, text: str, changed: set[str]) -> bool:
    """Did the guard, or a module its script names, change?"""
    names = set(re.findall(r"[\w-]+\.(?:py|mjs|sh)", text)) | {Path(guard).name}
    return any(
        c.startswith("scripts/checks/") and Path(c).name in names for c in changed
    )


def probe(tree: Path, row: list[str]) -> str | None:
    """None when the guard fails because of the stale line; else what went wrong."""
    path, _, guard, stale, _ = row
    target = tree / path
    before = target.read_text(encoding="utf-8")
    stale = stale.replace("{TAB}", "\t")

    # The copy has one commit and no PR, so a guard that is told of one looks
    # for a base that is not there. The nightly probe runs without these too.
    env = {k: v for k, v in os.environ.items() if not k.startswith("GITHUB_")}

    def run() -> tuple[int, str]:
        try:
            p = subprocess.run(
                ["bash", guard],
                cwd=tree,
                env=env,
                capture_output=True,
                text=True,
                timeout=TIMEOUT,
            )
        except subprocess.TimeoutExpired:
            return -1, "timed out"
        return p.returncode, p.stdout + p.stderr

    clean, said = run()
    if clean != 0:
        return f"{guard}:1: fails before the probe, so nothing was proven: {said.strip()[-300:]}"
    body = before.rstrip("\n")
    target.write_text((body + "\n" if body else "") + stale + "\n", encoding="utf-8")
    code, _ = run()
    target.write_text(before, encoding="utf-8")
    if code == 1:
        return None
    return f"{guard}:1: passed (exit {code}) with a line in {path} that matches nothing: «{stale}»"


def copy_tree(files: list[str], to: Path) -> None:
    for f in files:
        (to / f).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(ROOT / f, to / f)
    git = [
        "git",
        "-c",
        "user.name=probe",
        "-c",
        "user.email=probe@localhost",
        "-c",
        "commit.gpgsign=false",
        # A commit this big starts git's clean-up in the background, which then
        # writes into the folder while it is being deleted.
        "-c",
        "gc.auto=0",
        "-c",
        "maintenance.auto=false",
    ]
    for args in (["init", "-q"], ["add", "-A", "-f"], ["commit", "-qm", "probe"]):
        subprocess.run([*git, *args], cwd=to, check=True, capture_output=True)


def probe_all(files: list[str], table: list[list[str]]) -> list[str]:
    with tempfile.TemporaryDirectory() as d:
        copy_tree(files, Path(d))
        # One guard can own two lists; its rows run one after the other.
        groups: dict[str, list[list[str]]] = {}
        for r in table:
            groups.setdefault(r[2], []).append(r)
        with cf.ThreadPoolExecutor(4) as pool:
            done = pool.map(lambda g: [probe(Path(d), r) for r in g], groups.values())
            return [x for part in done for x in part if x]


def prune(table: list[list[str]]) -> int:
    by_hand = []
    for path, how, guard, _, command in table:
        if how != "probe":
            continue
        if command in ("", "-"):
            by_hand.append(f"  {path}: {guard}")
            continue
        p = subprocess.run(command.split(), cwd=ROOT, capture_output=True, text=True)
        print(("ok    " if p.returncode == 0 else "FAILED ") + command)
        if p.returncode:
            print((p.stdout + p.stderr).strip()[-600:])
    print(
        "Lists with no command; their guard names the lines to delete:\n"
        + "\n".join(by_hand)
    )
    print(
        subprocess.run(
            ["git", "diff", "--stat", "--", "scripts/checks"],
            cwd=ROOT,
            capture_output=True,
            text=True,
        ).stdout
    )
    print("Read the diff: a line that was ADDED is new debt, not a stale line.")
    return 0


def self_test() -> int:
    listing = "scripts/checks/a-baseline.txt"
    ok_row = [listing, "note", "why", "", ""]
    cases = {
        "a registered list passes": ([listing], [ok_row], 0),
        "an unregistered list fails": ([listing, "tests/b_exempt.txt"], [ok_row], 1),
        "a row for a list that is gone fails": ([], [ok_row], 1),
        "a row with no reason fails": ([listing], [[listing, "note", "", "", ""]], 1),
        "a probe with no stale line fails": (
            [listing],
            [[listing, "probe", "g.sh", "", ""]],
            1,
        ),
        "a test without a stale check fails": (
            [listing, "t.py"],
            [[listing, "test", "t.py", "", ""]],
            1,
        ),
        "a fixture is not a list": (
            [listing, "qa-artifacts/x-baseline.txt"],
            [ok_row],
            0,
        ),
    }
    bad = [
        n
        for n, (f, t, want) in cases.items()
        if len(register_problems(f, t, lambda _: "")) != want
    ]
    src = {  # lists typed inside check code
        "tests/t.py": 'EXEMPT = {\n    "backend/app/a.py": "why",\n}\nUNKNOWN = {"x"}\nALLOWED_RE = re.compile("x")\n',
        "frontend/__tests__/G.test.js": 'const ALLOWED = {};\nexport const ELSEWHERE = new Set(["a.spec.ts"]);\n',
        "scripts/checks/g.sh": 'ALLOW=(\n  frontend/x.jsx\n)\nSKIP_DIRS=(node_modules .next)\n',
        "scripts/x.py": 'KNOWN_SKIP_DIRS = {"node_modules", ".next"}\n',
    }
    reg = [
        ["tests/t.py::EXEMPT", "note", "why", "", ""],
        ["frontend/__tests__/G.test.js::ELSEWHERE", "note", "why", "", ""],
        ["scripts/checks/g.sh::ALLOW", "note", "why", "", ""],
    ]
    inline = {
        "registered inline lists pass, empty and build-folder ones need no line": (reg, 0),
        "an unregistered inline list fails": (reg[1:], 1),
        "a row whose NAME is gone fails": ([*reg, ["tests/t.py::GONE", "note", "w", "", ""]], 1),
        "an inline row cannot be probed": ([["tests/t.py::EXEMPT", "probe", "g.sh", "x", ""], *reg[1:]], 1),
    }
    for n, (t, want) in inline.items():
        if len(register_problems(list(src), t, src.__getitem__)) != want:
            bad.append(n)
    one = inline_lists('const KNOWN: readonly Known[] = [\n  { route: "/a" },\n];\n')
    if one != {"KNOWN": (1, True)}:
        bad.append(f"a typed array over lines is read as one list: {one}")
    if not owns("scripts/checks/g.sh", "python3 lib/x.py", {"scripts/checks/lib/x.py"}):
        bad.append("a changed module of a guard selects it")
    if owns("scripts/checks/g.sh", "python3 lib/x.py", {"frontend/lib/x.py"}):
        bad.append("a product file does not select a guard")
    guards = {  # the probe itself: one guard that notices, one that does not, one already red
        "sees.sh": ("grep -q gone sees-baseline.txt && exit 1; exit 0", False),
        "blind.sh": ("exit 0", True),
        "red.sh": ("exit 1", True),
        "asks-for-a-pr.sh": (
            'grep -q gone asks-for-a-pr-baseline.txt || [ -n "${GITHUB_BASE_REF:-}" ] && exit 1; exit 0',
            False,
        ),
    }
    pr_before = os.environ.get("GITHUB_BASE_REF")
    os.environ["GITHUB_BASE_REF"] = "staging"
    with tempfile.TemporaryDirectory() as d:
        for name, (body, wants_problem) in guards.items():
            path = name.replace(".sh", "-baseline.txt")
            (Path(d) / name).write_text(body + "\n")
            (Path(d) / path).write_text("kept\n")
            if bool(probe(Path(d), [path, "probe", name, "gone", ""])) != wants_problem:
                bad.append(f"probe of {name}")
            if (Path(d) / path).read_text() != "kept\n":
                bad.append(f"{path} was not put back")
    for n in bad:
        print(f"self-test FAIL: {n}")
    if pr_before is None:
        del os.environ["GITHUB_BASE_REF"]
    else:
        os.environ["GITHUB_BASE_REF"] = pr_before
    print(f"exception_lists self-test: {'ok' if not bad else 'FAILED'}")
    return 1 if bad else 0


def main(argv: list[str]) -> int:
    if "--self-test" in argv:
        return self_test()
    table = rows((ROOT / REGISTRY).read_text(encoding="utf-8"))
    if "--prune" in argv:
        return prune(table)
    files = tracked(ROOT)
    read = lambda f: (ROOT / f).read_text(encoding="utf-8")  # noqa: E731
    problems = register_problems(files, table, read)
    probes = [r for r in table if r[1] == "probe" and r[0] in files]
    if "--probe" not in argv:
        changed = set(argv)
        probes = [
            r for r in probes if r[0] in changed or owns(r[2], read(r[2]), changed)
        ]
    if probes and not problems:
        problems = probe_all(files, probes)
    print("\n".join(problems) if problems else "", end="\n" if problems else "")
    print(
        f"exception-lists: {len(table)} lists registered, {len(probes)} guards probed with a stale line, {len(problems)} problems"
    )
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
