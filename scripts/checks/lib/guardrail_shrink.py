#!/usr/bin/env python3
"""Module:   guardrail_shrink.py
Purpose:  List every place where HEAD protects less than BASE does: a deny
          entry, hook, guard, merge condition, gate job, lint rule, blocking
          date, test or written rule that was there and is gone or weaker.
Touches:  nothing. Reads both trees with `git show` / `git ls-tree`.
Does NOT: understand a rewrite, or follow a file-pattern condition into the
          jobs it names: a changed pattern is reported, right or wrong. A guard whose body was made to pass everything
          is not seen; neither is a raised row in a *-baseline file. The rule-5a
          reviewer reads those (.claude/commands/adversarial-review.md).
Related:  guardrail-shrink-guard.sh (the caller, and the PR-body line).
History:  MEH-4467 (creation).

A rule replaced in its file by other text as long, or one that lost
          fewer than FEWEST_WORDS words («not»), is not seen either.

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
NAV_REGISTRY = "frontend/lib/nav-registry.js"
GATE_FILES = ("pr-checks.yml", "deploy.yml", "e2e.yml")  # rtl-ok: file names
GUARD = re.compile(
    r"^(scripts/checks(/lib)?|\.claude|\.claude/hooks|scripts/hooks)/[^/]+\.(sh|py|js|mjs)$"
)
TOP_GUARD = re.compile(r"^scripts/checks/[^/]+\.sh$")
TEST = re.compile(
    r"^(tests/(?:.*/)?_?test_[^/]*\.py|frontend/(?:__tests__|e2e|components|lib|hooks|app)/.*\.(?:test|spec)\.[jt]sx?)$"
)
DATE = re.compile(
    r"^\s*(?:const\s+)?([A-Z_]*(?:_FROM|UNTIL_BLOCK))\s*=\s*[\"']?(?:\$\{\w+:-)?[\"']?(\d{4}-\d\d-\d\d)",
    re.M,
)
FIRST_PR = re.compile(
    r"^\s*(FIRST_PR_[A-Z_]+)\s*=\s*[\"']?(?:\$\{\w+:-)?(\d+)", re.M
)
ESLINT_RULE = re.compile(
    r"[\"']?([@\w][\w@/-]*)[\"']?\s*:\s*\[?\s*[\"'](error|warn|off)[\"']"
)
RULES = re.compile(
    r"^(\.claude/rules/.*\.md|docs/STANDING_RULES\.md|(?!docs/rules-history/)(?:.*/)?CLAUDE\.md)$"
)
FEWEST_WORDS = 4  # below it a net loss is a fixed name or a trimmed reference
ARCHIVE = re.compile(r"^(docs/rules-history/|docs/CHANGELOG|HANDOFF)")
RETIRED = "docs/rules-history/RETIRED.txt"
BANNED = "scripts/checks/outreach-banned-phrases.txt"
RULES_CAP = "scripts/checks/always-loaded-rules-cap-guard.sh"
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
    perms = data.get("permissions", {})
    out = {f"permissions.deny {e}" for e in perms.get("deny", [])}
    if not data.get("disableAllHooks"):
        out.add("hooks are on (disableAllHooks is not true)")
    if perms.get("defaultMode") != "bypassPermissions":
        out.add("permissions are asked (defaultMode is not bypassPermissions)")
    for event, groups in (data.get("hooks") or {}).items():
        for group in groups:
            for hook in group.get("hooks", []):
                name = (
                    hook.get("command") or hook.get("prompt") or hook.get("type", "?")
                )
                # One entry per tool, so a wider matcher is not a loss.
                for tool in (group.get("matcher") or "").split("|"):
                    out.add(f"hook {event}[{tool}] {name}")
    return sorted(out)


def yaml_rows(text: str) -> list[tuple[int, str]]:
    """(indent, text) of every line that is not blank or a comment."""
    rows = []
    for line in text.splitlines():
        body = re.sub(r"\s+#.*$", "", line).strip()
        if body and not body.startswith("#"):
            rows.append((len(line) - len(line.lstrip()), body))
    return rows


def condition_tree(rows: list[tuple[int, str]]) -> list[str]:
    """A list of Mergify conditions, each `or:` / `and:` folded into one text."""
    out, i = [], 0
    while i < len(rows):
        indent, body = rows[i]
        end = i + 1
        while end < len(rows) and rows[end][0] > indent:
            end += 1
        item = body.removeprefix("- ").strip()
        if item in ("or:", "and:"):
            inner = sorted(condition_tree(rows[i + 1 : end]))
            out.append(item[:-1] + "(" + " ; ".join(inner) + ")")
        else:
            item = item.strip("'\"")
            out.append(re.sub(r"\s*(!=|~=|>|=)\s*", r"\1", item, count=1))
        i = end
    return out


def merge_conditions(text: str) -> dict[str, list[str]]:
    """The lists that decide what may merge: name -> its conditions."""
    rows, out = yaml_rows(text), {}
    for i, (indent, body) in enumerate(rows):
        if body in (
            "queue_conditions:",
            "merge_conditions:",
            "auto_merge_conditions:",
        ):
            end = i + 1
            while end < len(rows) and rows[end][0] > indent:
                end += 1
            out.setdefault(body[:-1], []).extend(condition_tree(rows[i + 1 : end]))
    return out


def ways(condition: str) -> set[str]:
    """What satisfies a condition: itself, or any branch of its `or`."""
    if not condition.startswith("or("):
        return {condition}
    out, depth, start = set(), 0, 3
    for i, ch in enumerate(condition[:-1]):
        if i < 3:
            continue
        depth += (ch == "(") - (ch == ")")
        if depth == 0 and condition.startswith(" ; ", i):
            out.add(condition[start:i])
            start = i + 3
    return out | {condition[start:-1]}


def lost_conditions(before: str, after: str) -> list[str]:
    """A condition holds if some new one is met in no more ways than it was."""
    new = merge_conditions(after)
    return [
        f"{where}: {cond}"
        for where, conds in merge_conditions(before).items()
        for cond in conds
        if not any(ways(c) <= ways(cond) for c in new.get(where, []))
    ]


def gate_blocks(text: str) -> dict[str, list[str]]:
    """The lines of each job that decides a required check."""
    out: dict[str, list[str]] = {}
    job = ""
    for line in text.splitlines():
        m = re.match(r"^  ([\w-]+):\s*(?:#.*)?$", line)
        if m:
            job = m.group(1)
        elif "gate" in job or job in ("full-checks", "repo-guards"):
            out.setdefault(job, []).append(re.sub(r"\s+#.*$", "", line))
    return out


def gate_needs(text: str) -> list[str]:
    """What each gate job waits for and checks, and the guards' own run line."""
    out = []
    for job, lines in gate_blocks(text).items():
        kept = (ln for ln in lines if ln.strip() and not ln.lstrip().startswith("#"))
        block = "\n".join(kept)
        m = re.search(r"^    needs:(.*(?:\n      .*)*)", block, re.M)
        if m:
            out += [f"{job} needs {n}" for n in re.findall(r"[A-Za-z_][\w-]*", m.group(1))]
        out += [f"{job} checks {n}" for n in set(re.findall(r"\$\{?(R_\w+)", block))]
        out += [f"{job} counts {n}" for n in set(re.findall(r'need \"?([\w ]+)', block))]
        if not re.search(r"^    if:\s*(false|\$\{\{\s*false)", block, re.M):
            out.append(f"{job} is switched on")
    if re.search(r"^\s*(- )?run: bash scripts/checks/run-all\.sh\s*$", text, re.M):
        out.append("the repo guards run, and their failure counts")
    return out


def ignored_failures(text: str) -> list[str]:
    n = len(re.findall(r"^\s*continue-on-error:\s*[\"']?(?:true|\$\{\{)", text, re.M))
    return ["a step whose failure is ignored (continue-on-error: true)"] * n


def owners(text: str) -> list[str]:
    out = []
    for line in text.splitlines():
        parts = line.split("#")[0].split()
        out += [f"owner line {parts[0]} {who}" for who in parts[1:]]
    return out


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
    for key in ("per-file-ignores", "extend-per-file-ignores"):
        for path, rules in lint.get(key, {}).items():
            out += [f"ruff ignore {r} in {path}" for r in rules]
    for block in (tool.get("ruff", {}), lint):
        for key in ("exclude", "extend-exclude"):
            out += [f"ruff skips {p}" for p in block.get(key, [])]
    mypy = tool.get("mypy", {})
    if mypy.get("strict") is False:
        out.append("mypy strict = false")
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


def ruff_limits(text: str) -> dict[str, int]:
    lint = tomllib.loads(text).get("tool", {}).get("ruff", {}).get("lint", {})
    return {
        f"{group}.{key}": n
        for group in ("pylint", "mccabe")
        for key, n in lint.get(group, {}).items()
        if isinstance(n, int)
    }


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


def required_nav(text: str) -> list[str]:
    """The nav buttons every visitor keeps (Sapir 31/12/2026)."""
    block = re.search(r"REQUIRED_NAV = Object\.freeze\(\[(.*?)\]\)", text, re.S)
    return [f"nav button {x}" for x in re.findall(r"[\"'](\w+)[\"']", block[1])] if block else []


def listed_protections(change: Change) -> list[Row]:
    """Files whose protections are a list: anything gone from it is a loss."""
    readers = [
        (OWNER, SETTINGS, settings_protections),
        (OWNER, NAV_REGISTRY, required_nav),
    ]
    readers += [
        (OWNER, p, owners)
        for p in ("CODEOWNERS", ".github/CODEOWNERS", "docs/CODEOWNERS")
    ]
    readers += [(OWNER, f".github/workflows/{n}", gate_needs) for n in GATE_FILES]
    found = []
    for level, path, reader in readers:
        if change.changed(path):
            a, b = change.texts(path)
            for item in lost(read(reader, a, path), read(reader, b, path)):
                found.append((level, path, f"removed: {item}"))
    return found


def merge_rules(change: Change) -> list[Row]:
    path = ".mergify.yml"
    if not change.changed(path):
        return []
    gone = lost_conditions(*change.texts(path))
    return [(OWNER, path, f"removed or easier to meet: {item}") for item in gone]


def python_lint(change: Change) -> list[Row]:
    if not change.changed(PYPROJECT):
        return []
    a, b = change.texts(PYPROJECT)
    now = read(ruff_selected, b, PYPROJECT)
    prefixes = tuple(now)  # PLR0913 -> PLR selects more, not less
    found = [
        f"removed: {rule}"
        for rule in lost(read(ruff_selected, a, PYPROJECT), now)
        if not rule.startswith(prefixes)
    ]
    excused = lost(read(ruff_ignored, b, PYPROJECT), read(ruff_ignored, a, PYPROJECT))
    found += [f"added: {item}" for item in excused]
    was, limits = ruff_limits(a) if a else {}, ruff_limits(b) if b else {}
    found += [
        f"limit raised: {key} {n} -> {limits.get(key, 'none')}"
        for key, n in was.items()
        if limits.get(key, 10**9) > n
    ]
    return [(REASON, PYPROJECT, item) for item in found]


def ignored_steps(change: Change) -> list[Row]:
    found = []
    for name in GATE_FILES:
        path = f".github/workflows/{name}"
        if change.changed(path):
            a, b = change.texts(path)
            more = lost(ignored_failures(b), ignored_failures(a))
            found += [(REASON, path, f"added: {item}") for item in more]
    return found


def renames(change: Change) -> dict[str, str]:
    rows = git(
        "diff", "--name-status", "-M40%", "--diff-filter=R", change.base, change.head
    )
    return {r.split("\t")[1]: r.split("\t")[2] for r in rows.splitlines()}


def guard_files(change: Change) -> list[Row]:
    found, moved = [], renames(change)
    for path, (mode, _blob) in sorted(change.old.items()):
        if not GUARD.match(path):
            continue
        if path not in change.new:
            # Only a guard the runner finds by itself may be renamed, unchanged:
            # a hook is wired by name, and run-all.sh runs scripts/checks/*.sh.
            now = moved.get(path, "")
            if TOP_GUARD.match(path) and TOP_GUARD.match(now):
                if change.new[now] == change.old[path]:
                    continue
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
                if key not in now and "warn" in b.lower():
                    found.append((OWNER, path, f"blocking date gone: {key} {value}"))
                    continue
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


def eslint_limits(text: str) -> Counter:
    """How often each rule is set to each limit, `["warn", 10]` or `{ max: 10 }`."""
    rx = r"[\"']([@\w][\w@/-]*)[\"']\s*:\s*\[\s*[\"']\w+[\"']\s*,\s*(?:\{\s*max:\s*)?(\d+)"
    return Counter((rule, int(n)) for rule, n in re.findall(rx, text))


def eslint_skips(text: str) -> list[str]:
    lists = re.findall(r"\bignores:\s*\[(.*?)\]", text, re.S)
    return [p for one in lists for p in re.findall(r"[\"']([^\"'\n]+)[\"']", one)]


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
            offs = [
                Counter(r for r, how in ESLINT_RULE.findall(t) if how == "off")
                for t in (a, b)
            ]
            more = [f"eslint {r}: off in one more place" for r in offs[1] - offs[0]]
            more += [f"eslint skips {p}" for p in lost(eslint_skips(b), eslint_skips(a))]
            was, now = eslint_limits(a), eslint_limits(b)
            more += [
                f"eslint {rule}: limit raised {n} -> {new}"
                for rule, n in was - now
                for same, new in now - was
                if same == rule and new > n
            ]
            found += [(REASON, path, item) for item in more]
    return found


def deleted_tests(change: Change) -> list[Row]:
    # A moved test is a rename, not a loss: git's own rename detection decides.
    rows = git(
        "diff", "--name-status", "-M40%", "--diff-filter=D", change.base, change.head
    )
    paths = [row.split("\t", 1)[1] for row in rows.splitlines()]
    found = [(REASON, p, "removed: a test file") for p in paths if TEST.match(p)]
    return found + [
        (REASON, old, f"renamed to {new}, which no test run collects")
        for old, new in renames(change).items()
        if TEST.match(old) and not TEST.match(new)
    ]


def said(text: str) -> list[str]:
    """The lines of a rules file, without markdown and spacing."""
    return [ln for ln in (" ".join(re.findall(r"\w+", x)) for x in text.splitlines()) if ln]


def pairs(line: str) -> set[tuple[str, ...]]:
    words = line.split()
    return set(zip(words, words[1:])) or {(words[0],)}


def kept_in(line: str, texts: list[set]) -> bool:
    """Most of the line's word pairs stand in one text: moved, rewrapped or reworded."""
    own = pairs(line)
    return any(len(own & text) >= 0.6 * len(own) for text in texts)


def words_in(lines: list[str]) -> int:
    return sum(len(ln.split()) for ln in lines)


def deleted_rules(change: Change) -> list[Row]:
    """A rules file that lost more words than it gained, moved lines aside."""
    if not any(RULES.match(p) and change.changed(p) for p in change.old):
        return []
    gone, added = {}, {}
    for path in change.old.keys() | change.new.keys():
        # An archive or a log is not a place a rule is followed from.
        if path.endswith(".md") and not ARCHIVE.match(path) and change.changed(path):
            a, b = (said(t) for t in change.texts(path))
            added[path] = lost(b, a)
            if RULES.match(path):
                gone[path] = lost(a, b)
    new_text = [set().union(*map(pairs, x)) for x in added.values() if x]
    old_text = [set().union(*map(pairs, x)) for x in gone.values() if x]
    found = []
    for path, lines in sorted(gone.items()):
        left = [ln for ln in lines if not kept_in(ln, new_text)]
        # Text that moved in from another rules file does not pay for a deletion.
        fresh = [ln for ln in added[path] if not kept_in(ln, old_text)]
        fewer = words_in(left) - words_in(fresh)
        if left and fewer >= FEWEST_WORDS:
            longest = max(left, key=len)[:70]
            found.append((OWNER, path, f"{fewer} words of rules fewer, such as: {longest}"))
    return found


def rows_of(text: str) -> list[str]:
    return [ln.rstrip() for ln in text.splitlines() if ln.strip() and ln[0] != "#"]


def rule_lists(change: Change) -> list[Row]:
    """Two lists that decide what is held, and the line cap of the rules files."""
    found = []
    if change.changed(RETIRED):
        a, b = change.texts(RETIRED)
        found += [(OWNER, RETIRED, f"rule retired: {r}") for r in lost(rows_of(b), rows_of(a))]
    if change.changed(BANNED):
        a, b = change.texts(BANNED)
        gone = lost(rows_of(a), rows_of(b))
        found += [(OWNER, BANNED, f"phrase no longer banned: {r}") for r in gone]
    if change.changed(RULES_CAP):
        was, now = (re.findall(r"^LIMIT=(\d+)", t, re.M) for t in change.texts(RULES_CAP))
        if was and (not now or int(now[0]) > int(was[0])):
            found.append((OWNER, RULES_CAP, f"limit raised: LIMIT {was[0]} -> {(now or ['none'])[0]}"))
    return found


def compare(base: str, head: str) -> list[Row]:
    change = Change(base, head)
    parts = (
        listed_protections,
        merge_rules,
        python_lint,
        ignored_steps,
        guard_files,
        later_dates,
        weaker_eslint,
        deleted_tests,
        deleted_rules,
        rule_lists,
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
        "nav buttons": len(required_nav(read(NAV_REGISTRY))),
        "merge conditions": sum(map(len, merge_conditions(read(".mergify.yml")).values())),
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
