#!/usr/bin/env python3
"""Module:   guardrail_shrink.py
Purpose:  List every place where HEAD protects less than BASE does: a deny
          entry, hook, guard, merge condition, gate job, lint rule, blocking
          date or test that was there and is gone or weaker.
Touches:  nothing. Reads both trees with `git show` / `git ls-tree`.
Does NOT: understand a rewrite. A guard whose body was made to pass everything
          is not seen; neither is a raised row in a *-baseline file. The rule-5a
          reviewer reads those (.claude/commands/adversarial-review.md).
Related:  guardrail-shrink-guard.sh (the caller, and the PR-body line).
History:  MEH-4467 (creation).

Usage:  guardrail_shrink.py <base> <head>
Output: one line per finding, `<level>\\t<path>\\t<what>`. Level `owner` needs
        Sapir's OK named in the PR body, level `reason` needs a reason.
        guardrail_shrink.py --count-real   (the self-test: what it reads today)
Exit:   0 = compared (findings or none), 2 = could not compare.
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
import tomllib
from collections import Counter

OWNER, REASON = "owner", "reason"
SETTINGS = ".claude/settings.json"
PYPROJECT = "backend/pyproject.toml"
GATE_FILES = ("pr-checks.yml", "deploy.yml", "e2e.yml")  # rtl-ok: file names
TOP_GUARD = re.compile(r"^scripts/checks/[^/]+\.sh$")
HOOK = re.compile(r"^(\.claude/hooks|scripts/hooks)/[^/]+\.(sh|py|js|mjs)$")
TEST = re.compile(
    r"^(tests/(?:.*/)?_?test_[^/]*\.py|frontend/(?:__tests__|e2e|components|lib|hooks|app)/.*\.(?:test|spec)\.[jt]sx?)$"
)
DATE = re.compile(
    r"^\s*(?:const\s+)?([A-Z_]*(?:_FROM|UNTIL_BLOCK))\s*=\s*[\"'](\d{4}-\d\d-\d\d)",
    re.M,
)
FIRST_PR = re.compile(r"^\s*(FIRST_PR_UNDER_RULE)\s*=\s*[\"']?(\d+)", re.M)
ESLINT_RULE = re.compile(
    r"[\"']?([@\w][\w@/-]*)[\"']?\s*:\s*\[?\s*[\"'](error|warn|off)[\"']"
)
SEVERITY = {"off": 0, "warn": 1, "error": 2}


class Unreadable(Exception):
    pass


def git(*args: str) -> str:
    res = subprocess.run(["git", *args], capture_output=True, text=True)
    if res.returncode:
        raise Unreadable(f"git {' '.join(args)}: {res.stderr.strip()}")
    return res.stdout


def tree(ref: str) -> dict[str, tuple[str, str]]:
    """path -> (mode, blob id), for every blob in the tree."""
    out = {}
    for row in git("ls-tree", "-r", "-z", ref).split("\0"):
        if row:
            meta, path = row.split("\t", 1)
            mode, _kind, blob = meta.split()
            out[path] = (mode, blob)
    return out


def lost(before: list[str], after: list[str]) -> list[str]:
    return sorted((Counter(before) - Counter(after)).elements())


# --- one reader per file kind: text -> the list of protections in it ---------


def settings_protections(text: str) -> list[str]:
    data = json.loads(text)
    out = [f"permissions.deny {e}" for e in data.get("permissions", {}).get("deny", [])]
    for event, groups in (data.get("hooks") or {}).items():
        for group in groups:
            for hook in group.get("hooks", []):
                name = (
                    hook.get("command") or hook.get("prompt") or hook.get("type", "?")
                )
                out.append(f"hook {event}[{group.get('matcher', '')}] {name}")
    return out


def yaml_items(text: str) -> list[str]:
    """`- check-success=x` list items, comments and quotes stripped."""
    out = []
    for line in text.splitlines():
        m = re.match(r"^\s*-\s+(.+?)\s*(?:\s#.*)?$", line)
        if m:
            item = m.group(1).strip().strip("'\"")
            if re.match(r"(check-success|label\s*!=|-draft|base\s*=)", item):
                out.append("condition " + re.sub(r"\s*(!?=)\s*", r"\1", item))
    return out


def gate_needs(text: str) -> list[str]:
    """`<gate job> needs <job>` for every job whose id contains "gate"."""
    out, job = [], ""
    in_list = False
    for line in text.splitlines():
        m = re.match(r"^  ([\w-]+):\s*(?:#.*)?$", line)
        if m:
            job, in_list = m.group(1), False
            continue
        if "gate" not in job:
            continue
        m = re.match(r"^    needs:\s*(.*?)\s*(?:#.*)?$", line)
        if m:
            in_list = not m.group(1)
            out += [f"{job} needs {n}" for n in re.findall(r"[\w-]+", m.group(1))]
            continue
        m = re.match(r"^\s+-\s+([\w-]+)\s*(?:#.*)?$", line)
        if in_list and m:
            out.append(f"{job} needs {m.group(1)}")
        elif in_list and line.strip() and not line.lstrip().startswith("#"):
            in_list = False
    return out


def owners(text: str) -> list[str]:
    return [
        "owner line " + " ".join(ln.split())
        for ln in text.splitlines()
        if ln.strip() and not ln.lstrip().startswith("#")
    ]


def ruff_selected(text: str) -> list[str]:
    lint = tomllib.loads(text).get("tool", {}).get("ruff", {}).get("lint", {})
    return [
        f"ruff rule {r}" for k in ("select", "extend-select") for r in lint.get(k, [])
    ]


def ruff_ignored(text: str) -> list[str]:
    tool = tomllib.loads(text).get("tool", {})
    lint = tool.get("ruff", {}).get("lint", {})
    out = [
        f"ruff ignore {r}" for k in ("ignore", "extend-ignore") for r in lint.get(k, [])
    ]
    for path, rules in lint.get("per-file-ignores", {}).items():
        out += [f"ruff ignore {r} in {path}" for r in rules]
    mypy = tool.get("mypy", {})
    for block in (mypy, *mypy.get("overrides", [])):
        mods = block.get("module", "all files")
        for mod in mods if isinstance(mods, list) else [mods]:
            if block.get("ignore_errors"):
                out.append(f"mypy ignore_errors for {mod}")
            out += [
                f"mypy ignores {c} for {mod}"
                for c in block.get("disable_error_code", [])
            ]
    return out


# --- comparisons -------------------------------------------------------------

Row = tuple[str, str, str]


class Change:
    """BASE and HEAD, and the text of a file in either."""

    def __init__(self, base: str, head: str) -> None:
        self.base, self.head = base, head
        self.old, self.new = tree(base), tree(head)

    def changed(self, path: str) -> bool:
        return self.old.get(path) != self.new.get(path)

    def texts(self, path: str) -> tuple[str, str]:
        return (
            git("show", f"{self.base}:{path}") if path in self.old else "",
            git("show", f"{self.head}:{path}") if path in self.new else "",
        )


def read(reader, src: str, path: str) -> list[str]:
    if not src:
        return []
    try:
        return reader(src)
    except (ValueError, AttributeError, TypeError) as exc:
        raise Unreadable(f"{path}: cannot parse ({exc})") from exc


def listed_protections(change: Change) -> list[Row]:
    """Files whose protections are a list: anything gone from it is a loss."""
    readers = [
        (OWNER, SETTINGS, settings_protections),
        (OWNER, ".mergify.yml", yaml_items),
    ]
    readers += [
        (OWNER, p, owners)
        for p in ("CODEOWNERS", ".github/CODEOWNERS", "docs/CODEOWNERS")
    ]
    readers += [(OWNER, f".github/workflows/{n}", gate_needs) for n in GATE_FILES]
    readers.append((REASON, PYPROJECT, ruff_selected))
    found = []
    for level, path, reader in readers:
        if change.changed(path):
            a, b = change.texts(path)
            for item in lost(read(reader, a, path), read(reader, b, path)):
                found.append((level, path, f"removed: {item}"))
    return found


def new_excuses(change: Change) -> list[Row]:
    if not change.changed(PYPROJECT):
        return []
    a, b = change.texts(PYPROJECT)
    added = lost(read(ruff_ignored, b, PYPROJECT), read(ruff_ignored, a, PYPROJECT))
    return [(REASON, PYPROJECT, f"added: {item}") for item in added]


def guard_files(change: Change) -> list[Row]:
    found = []
    for path, (mode, _blob) in sorted(change.old.items()):
        if not (TOP_GUARD.match(path) or HOOK.match(path)):
            continue
        if path not in change.new:
            found.append((OWNER, path, "removed: the whole file"))
        elif mode == "100755" and change.new[path][0] != mode:
            found.append((OWNER, path, "no longer executable"))
    return found


def later_dates(change: Change) -> list[Row]:
    found = []
    for path in sorted(change.old):
        if not path.startswith("scripts/checks/") or not path.endswith(
            (".sh", ".py", ".mjs")
        ):
            continue
        if path not in change.new or not change.changed(path):
            continue
        a, b = change.texts(path)
        for rx, key_of in ((DATE, str), (FIRST_PR, int)):
            was, now = dict(rx.findall(a)), dict(rx.findall(b))
            for key, value in was.items():
                new = now.get(key, value)
                if key_of(new) > key_of(value):
                    found.append((OWNER, path, f"blocks later: {key} {value} -> {new}"))
    return found


def eslint_strength(text: str) -> Counter:
    tally: Counter = Counter()
    for rule, severity in ESLINT_RULE.findall(text):
        for step in ("warn", "error")[: SEVERITY[severity]]:
            tally[(rule, step)] += 1
    return tally


def weaker_eslint(change: Change) -> list[Row]:
    found = []
    for path in sorted(
        p for p in change.old if p.startswith("frontend/eslint.config.")
    ):
        if change.changed(path):
            a, b = change.texts(path)
            for (rule, step), n in sorted(
                (eslint_strength(a) - eslint_strength(b)).items()
            ):
                found.append((REASON, path, f"eslint {rule}: {n} fewer at {step}"))
    return found


def deleted_tests(change: Change) -> list[Row]:
    # A moved test is a rename, not a loss: git's own rename detection decides.
    rows = git(
        "diff", "--name-status", "-M40%", "--diff-filter=D", change.base, change.head
    )
    paths = [row.split("\t", 1)[1] for row in rows.splitlines()]
    return [(REASON, p, "removed: a test file") for p in paths if TEST.match(p)]


def compare(base: str, head: str) -> list[Row]:
    change = Change(base, head)
    parts = (
        listed_protections,
        new_excuses,
        guard_files,
        later_dates,
        weaker_eslint,
        deleted_tests,
    )
    return [row for part in parts for row in part(change)]


def count_real() -> int:
    """Read the real files: a reader that finds nothing there guards nothing."""

    def read(path: str) -> str:
        with open(path, encoding="utf-8") as fh:
            return fh.read()

    settings = settings_protections(read(SETTINGS))
    counts = {
        "deny entries": sum(x.startswith("permissions.deny") for x in settings),
        "hooks": sum(x.startswith("hook ") for x in settings),
        "merge conditions": len(yaml_items(read(".mergify.yml"))),
        "ruff rules": len(ruff_selected(read("backend/pyproject.toml"))),
        "ESLint rules": len(ESLINT_RULE.findall(read("frontend/eslint.config.mjs"))),
    }
    for name in GATE_FILES:
        counts[f"gate jobs in {name}"] = len(
            gate_needs(read(f".github/workflows/{name}"))
        )
    print("  in the real files: " + ", ".join(f"{n} {k}" for k, n in counts.items()))
    return 0 if all(counts.values()) else 1


def main() -> int:
    if sys.argv[1:] == ["--count-real"]:
        return count_real()
    if len(sys.argv) != 3:
        print(__doc__, file=sys.stderr)
        return 2
    try:
        rows = compare(sys.argv[1], sys.argv[2])
    except Unreadable as exc:
        print(exc, file=sys.stderr)
        return 2
    for row in rows:
        print("\t".join(row))
    return 0


if __name__ == "__main__":
    sys.exit(main())
