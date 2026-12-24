#!/usr/bin/env python3
"""variant-hunt.py: where else does the bug this branch fixes still live?

Usage:
    python scripts/pr/variant-hunt.py '<regex>' [--without '<regex>'] [--in <path>]... [--multiline]
    python scripts/pr/variant-hunt.py '<regex>' --commit <sha>  # a merged fix, searched on this checkout
    python scripts/pr/variant-hunt.py --self-test

Why (Sapir 24/12/2026): a bug fixed in one place was often alive in others and
came back weeks later as a new bug. Microsoft's security team and GitHub search
the whole codebase for the same shape after every fix ("variant analysis").
This is that search. It prints the `Siblings:` line for the PR body, and
scripts/checks/fix-proof-guard.sh asks for it (.claude/rules/code-change.md, rule 50).

How: <regex> (Python syntax) describes the WRONG code. It is run twice, on the
product code before the fix and on the code now. The first run is the control:
a search that cannot see the bug you just fixed cannot find its siblings, so
one that hits no line the fix removed prints NOT A CONTROL and exits 1.
A bug that is something missing (a dialog with no Back handler) is the line it
is missing from plus --without the thing: only files that lack it are searched.

What it cannot say: that the shape was described widely enough. The rule-5a
reviewer reads the regex. Exit: 0 printed a line, 1 not a control, 3 usage.
"""

import argparse
import re
import subprocess
import sys

DEFAULT = ["frontend/app", "frontend/components", "frontend/lib", "frontend/hooks", "frontend/messages", "frontend/middleware.js", "backend/app"]
SKIP = re.compile(r"(__tests__|/tests/|\.spec\.|\.test\.|/e2e/|frontend/lib/generated/|\.(png|jpe?g|webp|woff2?|ico|svg)$)")


def git(*args):
    r = subprocess.run(["git", *args], capture_output=True, text=True, errors="replace")
    if r.returncode:
        print(r.stderr.strip()[:400], file=sys.stderr)
        raise SystemExit(3)
    return r.stdout


def tree(rev, paths):
    """{path: text} of the product files at one commit, read in a single git call."""
    rows = git("-c", "core.quotepath=false", "ls-tree", "-r", rev, "--", *paths).splitlines()
    files = [(r.split()[2], r.split("\t", 1)[1]) for r in rows]
    files = [(blob, path) for blob, path in files if not SKIP.search(path)]
    raw = subprocess.run(["git", "cat-file", "--batch"], input="\n".join(b for b, _ in files).encode(), capture_output=True).stdout
    out, at = {}, 0
    for _, path in files:
        end = raw.index(b"\n", at)
        size = int(raw[at:end].split()[2])
        out[path] = raw[end + 1 : end + 1 + size].decode("utf-8", "replace")
        at = end + size + 2
    return out


def hits(pattern, files, without=None):
    """[(path, line number, line)], one entry per line a match starts on, in files that lack `without`."""
    found = []
    for path, text in sorted(files.items()):
        if without and without.search(text):
            continue
        lines = {text.count("\n", 0, m.start()) for m in pattern.finditer(text)}
        rows = text.split("\n")
        found += [(path, n + 1, rows[n].strip()) for n in sorted(lines)]
    return found


def compare(before, after, touched):
    """(places the fix removed, places left). Counted per file: line numbers move."""
    def per_file(found):
        count = {}
        for path, _, _ in found:
            count[path] = count.get(path, 0) + 1
        return count

    was, now = per_file(before), per_file(after)
    fixed = {p: n - now.get(p, 0) for p, n in was.items() if p in touched and n > now.get(p, 0)}
    return fixed, after


def report(regex, fixed, left, without=""):
    if not fixed:
        return 1, "Siblings: NOT A CONTROL - the search hits nothing this fix removed, so it cannot find the same bug elsewhere"
    done, first = sum(fixed.values()), sorted(fixed)[0]
    lacking = f" without `{without}`" if without else ""
    line = f"Siblings: `{regex}`{lacking} hit the old bug in {first}; found {done + len(left)}, fixed {done}, left {len(left)}"
    return 0, line + (": <why each one left is right, or its card>" if left else "")


def self_test():
    rx = re.compile(r"scrollTo\(\{ behavior")
    old = {"a.js": "x\nscrollTo({ behavior: 1 })\n", "b.js": "scrollTo({ behavior: 1 })"}
    new = {"a.js": "x\n", "b.js": "scrollTo({ behavior: 1 })"}
    fixed, left = compare(hits(rx, old), hits(rx, new), {"a.js"})
    blind, _ = compare(hits(re.compile("nothing"), old), hits(re.compile("nothing"), new), {"a.js"})
    other, _ = compare(hits(rx, old), hits(rx, {"a.js": old["a.js"]}), {"a.js"})
    multi = hits(re.compile(r"catch \{\s*return null", re.S), {"c.js": "try {\n} catch {\n  return null\n}"})
    cases = [
        ("the fixed place is counted", fixed, {"a.js": 1}),
        ("the sibling is listed", left, [("b.js", 1, "scrollTo({ behavior: 1 })")]),
        ("a sibling left prints a line that asks why", report("x", fixed, left)[1].endswith("left 1: <why each one left is right, or its card>"), True),
        ("nothing left needs no reason", report("x", fixed, [])[1].endswith("found 1, fixed 1, left 0"), True),
        ("a search that misses the old bug fails", report("x", blind, [])[0], 1),
        ("a file the fix did not touch is not a control", other, {}),
        ("a file that has the missing part is not a hit", hits(rx, old, re.compile("^x")), [("b.js", 1, "scrollTo({ behavior: 1 })")]),
        ("a match over two lines, at its first line", multi, [("c.js", 2, "} catch {")]),
    ]
    for name, got, want in cases:
        print(f"  [{'ok' if got == want else 'XX'}] {name}" + ("" if got == want else f": {got}, expected {want}"))
    return int(any(got != want for _, got, want in cases))


def main(argv):
    if argv == ["--self-test"]:
        return self_test()
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("regex")
    ap.add_argument("--without", metavar="REGEX", help="skip files where this matches")
    ap.add_argument("--in", dest="paths", action="append", metavar="PATH")
    ap.add_argument("--multiline", action="store_true", help="let . match a line break")
    ap.add_argument("--commit", metavar="SHA")
    args = ap.parse_args(argv)
    try:
        flags = re.M | (re.S if args.multiline else 0)
        pattern = re.compile(args.regex, flags)
        without = re.compile(args.without, flags) if args.without else None
    except re.error as e:
        print(f"not a regex: {e}", file=sys.stderr)
        return 3
    head = git("rev-parse", "HEAD").strip()
    end = git("rev-parse", "--verify", f"{args.commit}^{{commit}}").strip() if args.commit else head
    base = git("rev-parse", "--verify", f"{end}^").strip() if args.commit else git("merge-base", "origin/staging", head).strip()
    if git("status", "--porcelain", "--untracked-files=no").strip():
        print("note: uncommitted changes are not searched, commit first", file=sys.stderr)
    paths = args.paths or DEFAULT
    touched = set(git("-c", "core.quotepath=false", "diff", "--no-renames", "--name-only", base, end).splitlines())
    before, after = hits(pattern, tree(base, paths), without), hits(pattern, tree(end, paths), without)
    fixed, left = compare(before, after, touched)
    if end != head:
        left = hits(pattern, tree(head, paths), without)
    for path, n, text in left:
        print(f"  {path}:{n}: {text[:140]}")
    code, line = report(args.regex, fixed, left, args.without)
    print(line)
    return code


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
