#!/usr/bin/env python3
"""bug-history.py: add the fixes that merged since the last row to docs/bug-history.tsv.

Usage:
    python scripts/pr/bug-history.py            # add the new rows and print them
    python scripts/pr/bug-history.py --dry-run  # print them only
    python scripts/pr/bug-history.py --count [--since 2026-11]  # fixes per pattern
    python scripts/pr/bug-history.py --self-test

Why (Sapir 27/12/2026): the skill mehamakor-past-bugs is a review checklist made
from the bugs this site really had. It goes stale unless each new fix gets a row.

How: reads the closed pull requests with `gh api` (REST), back to 1,500 numbers
before the newest row, because a PR can stay open while many later ones merge. It
takes a PR that says it is a fix: the title starts with fix or hotfix, or the body
has a `Pattern:` line. A PR closed without merging counts when a merged train lists
it in its body, with the train's month. The pattern is the first `Pattern:` line that
holds a key already in the file. Without one the row gets `?`: read the PR and write
the key by hand.

`not-a-bug` marks a PR that was read and is no bug, or repeats another row. Keep such
a row, or the next run adds it again.

Prints to stderr, for a person to look at: `Pattern: new, ...` lines, and fixes closed
without merging that no train lists (dropped, or landed in a train that does not say).

Does NOT: find a fix that neither its title nor its body calls one, decide the
pattern, or commit. Run it in a docs-only PR. Titles go into a public file: read
them first.
Exit: 0 done, 1 self-test failed, 3 gh or file error.
"""
import collections
import datetime
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FILE = ROOT / "docs" / "bug-history.tsv"
REPO = "levismadar80-ship-it/FoodMamkor"
FIX = re.compile(r"^(hot)?fix\b", re.I)
TRAIN = re.compile(r"\btrains?\b|\b\d+ PRs\b", re.I)
PATTERN = re.compile(r"^[ \t>*`-]*(?:\[[ x]\][ \t]*)?[*`]*pattern:[*` \t]*(.+)$", re.I | re.M)
KEY = re.compile(r"[a-z0-9][a-z0-9-]*", re.I)
BACK = 1500


def read_rows(text):
    return [line.split("\t") for line in text.splitlines()[1:] if line.strip()]


def pattern_values(body):
    return [m.group(1).strip() for m in PATTERN.finditer((body or "").replace("\r", ""))]


def pattern_of(body, known):
    for value in pattern_values(body):
        key = KEY.match(value)
        if key and key.group(0).lower() in known:
            return key.group(0).lower()
    return "?"


def train_months(prs):
    """{PR number: month} for every PR that a merged train lists in its body."""
    months = {}
    for pr in prs:
        if pr.get("merged_at") and TRAIN.search(pr["title"]):
            for number in re.findall(r"#(\d+)\b", pr.get("body") or ""):
                months.setdefault(int(number), pr["merged_at"][:7])
    return months


def new_rows(prs, rows):
    """(rows to add, notes for a person)."""
    have, known = {r[0] for r in rows}, {r[2] for r in rows} - {"?"}
    months, out, notes = train_months(prs), [], []
    for pr in prs:
        number, values = str(pr["number"]), pattern_values(pr.get("body"))
        if number in have or not (FIX.match(pr["title"]) or pattern_of(pr.get("body"), known) != "?"):
            continue
        have.add(number)
        month = pr["merged_at"][:7] if pr.get("merged_at") else months.get(pr["number"])
        title = re.sub(r"\s+", " ", pr["title"]).strip()
        if not month:
            notes.append(f"closed without merging, in no train: #{number} {title}")
            continue
        notes += [f"#{number} names a new pattern: {v}" for v in values if v.lower().startswith("new")]
        out.append([number, month, pattern_of(pr.get("body"), known), title])
    return sorted(out, key=lambda r: int(r[0])), notes


def fetch(floor):
    prs, page = [], 1
    while True:
        cmd = ["gh", "api", f"repos/{REPO}/pulls?state=closed&sort=created&direction=desc&per_page=100&page={page}"]
        try:
            run = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
        except (OSError, subprocess.TimeoutExpired) as err:
            sys.stderr.write(f"gh: {err}\n")
            sys.exit(3)
        if run.returncode:
            sys.stderr.write(run.stderr)
            sys.exit(3)
        batch = json.loads(run.stdout)
        prs += [p for p in batch if p["number"] >= floor]
        if len(batch) < 100 or batch[-1]["number"] < floor:
            return prs
        page += 1


def count(rows, since):
    total = collections.Counter(r[2] for r in rows)
    late = collections.Counter(r[2] for r in rows if r[1] >= since)
    head = f"  all  since {since}  pattern"
    return [head] + [f"{n:5}  {late[k]:13}  {k}" for k, n in total.most_common()]


def self_test():
    rows = [["10", "2026-12", "failed-read", "fix: a"], ["9", "2026-12", "?", "fix: z"]]
    pr = {"number": 11, "merged_at": "2026-12-27T01:00:00Z", "title": "fix(x):  b", "body": "- **Pattern:** failed-read\n"}
    train = {"number": 20, "merged_at": "2027-01-02T01:00:00Z", "title": "Merge train 50", "body": "Members: #11, #12"}

    def got(*prs):
        return new_rows(list(prs), rows)[0]

    def key(body):
        return pattern_of(body, {"failed-read"})

    closed = dict(pr, merged_at=None)
    cases = [
        ("a merged fix gets a row", got(pr) == [["11", "2026-12", "failed-read", "fix(x): b"]]),
        ("no line gives ?", got(dict(pr, body=""))[0][2] == "?"),
        ("? is not a pattern", got(dict(pr, body="Pattern: ?"))[0][2] == "?"),
        ("line in backticks", key("`Pattern: failed-read`") == "failed-read"),
        ("key in backticks or bold, ticked box, CRLF", key("- [x] Pattern: **failed-read**\r\n") == "failed-read"),
        ("a sentence before it does not hide it", key("Pattern: the old query\nPattern: failed-read") == "failed-read"),
        ("a title without a colon", len(got(dict(pr, title="Hotfix v1.5.20"))) == 1),
        ("a feature with the line counts", len(got(dict(pr, title="feat: c"))) == 1),
        ("a feature without it does not", got(dict(pr, title="feat: fix it", body="")) == []),
        ("closed, listed in a train: the train's month", got(closed, train)[0][1] == "2027-01"),
        ("closed, in no train: a note, no row", new_rows([closed], rows)[0] == [] and len(new_rows([closed], rows)[1]) == 1),
        ("a new pattern is a note", "surprise" in new_rows([dict(pr, body="Pattern: new, surprise")], rows)[1][0]),
        ("already in the file, or read twice", got(dict(pr, number=10)) == [] and len(got(pr, pr)) == 1),
    ]
    for name, good in cases:
        print(("ok   " if good else "FAIL ") + name)
    return 0 if all(good for _, good in cases) else 1


def main(argv):
    if "--self-test" in argv:
        return self_test()
    try:
        text = FILE.read_text(encoding="utf-8")
    except OSError as err:
        sys.stderr.write(f"{err}\n")
        return 3
    rows = read_rows(text)
    if "--count" in argv:
        default = (datetime.date.today() - datetime.timedelta(days=60)).strftime("%Y-%m")
        since = argv[argv.index("--since") + 1] if "--since" in argv[:-1] else default
        print("\n".join(count(rows, since)))
        return 0
    added, notes = new_rows(fetch(max(int(r[0]) for r in rows) - BACK), rows)
    for r in added:
        print("\t".join(r))
    print("\n".join(notes), file=sys.stderr)
    print(f"{len(added)} new, {sum(r[2] == '?' for r in added)} without a pattern", file=sys.stderr)
    if added and "--dry-run" not in argv:
        merged = sorted(rows + added, key=lambda r: int(r[0]))
        FILE.write_text(text.splitlines()[0] + "\n" + "\n".join("\t".join(r) for r in merged) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
