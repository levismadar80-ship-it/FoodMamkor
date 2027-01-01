#!/usr/bin/env python3
"""bug-history.py: add the fixes that merged since the last row to docs/bug-history.tsv.

Usage:
    python scripts/pr/bug-history.py            # add the new rows and print them
    python scripts/pr/bug-history.py --dry-run  # print them only
    python scripts/pr/bug-history.py --count [--since 2026-11]  # fixes per pattern
    python scripts/pr/bug-history.py --returned [--month 2026-12]  # Markdown, last month by default
    python scripts/pr/bug-history.py --held failed-read  # the check that type has, or nothing; no network
    python scripts/pr/bug-history.py --self-test

--returned (Sapir 30/12/2026): the types of bug that were fixed again although a check
holds them, so that a check that does not work is seen. It adds the newest fixes in
memory and writes no file. The checks are read from the «Held by» lines of the skill.
For access and privacy it prints a number only: the repo is public, and a list of
security fixes in one place helps whoever looks for a way in.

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
Exit: 0 done, 1 self-test failed, 2 unknown argument, 3 gh or file error.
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
SKILL = ROOT / ".agents" / "skills" / "mehamakor-past-bugs" / "SKILL.md"
REPO = "levismadar80-ship-it/FoodMamkor"
FIX = re.compile(r"^(hot)?fix\b", re.I)
TRAIN = re.compile(r"\btrains?\b|\b\d+ PRs\b", re.I)
PATTERN = re.compile(r"^[ \t>*`-]*(?:\[[ x]\][ \t]*)?[*`]*pattern:[*` \t]*(.+)$", re.I | re.M)
KEY = re.compile(r"[a-z0-9][a-z0-9-]*", re.I)
BACK = 1500
FLAGS = {"--dry-run", "--count", "--since", "--held", "--returned", "--month", "--self-test"}
# Pattern key: (its section number or its table row in the skill, its name for Sapir).
TYPES = {
    "same-rule-twice": ("1", "כלל אחד שכתוב בכמה מקומות"),
    "failed-read": ("2", "טעינה שנכשלה נחשבה לתשובה"),
    "state-gap": ("3", "מצב או תאריך שלא חשבו עליו"),
    "access": ("4", "מי רשאי לראות או לעשות"),
    "field-drift": ("5", "שדה שהלך לאיבוד בדרך"),
    "overwrite": ("6", "שניים בבת אחת, או פעמיים"),
    "false-success": ("7", "נכתב שהצליח ולא הצליח"),
    "promise": ("8", "הטקסט מבטיח מה שהאתר לא עושה"),
    "notify": ("9", "הודעה שלא הגיעה, או הגיעה לאדם הלא נכון"),
    "data-loss": ("10", "מידע שנמחק או נותר יתום"),
    "privacy": ("10", "פרטיות"),
    "money": ("11", "כסף"),
    "client-state": ("12", "המסך זוכר מצב ישן"),
    "first-frame": ("12", "המסך משתנה מיד אחרי שנפתח"),
    "lost-typing": ("12", "מה שהוקלד נמחק"),
    "time": ("13", "השעה בישראל"),
    "phone-fit": ("Narrow phone, iPhone", "מסך טלפון צר"),
    "ios": ("Narrow phone, iPhone", "אייפון"),
    "layers": ("Layers", "דבר אחד מכסה דבר אחר"),
    "a11y": ("Accessibility", "נגישות"),
    "english": ("English and direction", "האתר באנגלית"),
    "rtl": ("English and direction", "ימין ושמאל"),
    "input": ("What people type", "מה שאנשים מקלידים"),
    "seo": ("Search engines", "מנועי חיפוש"),
    "perf": ("Speed", "מהירות"),
}
NUMBER_ONLY = {"access", "privacy"}
SHOWN = 8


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


def held_by(skill):
    """{pattern key: the checks the skill says hold it}, only for keys that have one."""
    checks = {}
    for number, body in re.findall(r"^### (\d+)\. .*\n((?:(?!^##).*\n?)*)", skill, re.M):
        line = re.search(r"^- Held by: (.+(?:\n  .+)*)", body, re.M)
        if line:
            checks[number] = re.sub(r"\s+", " ", line.group(1))
        for row in re.findall(r"^\| ([^|]+) \| [\d,]+ \| ([^|]+) \|", body, re.M):
            checks[row[0]] = row[1]
    return {key: checks[place] for key, (place, _) in TYPES.items() if place in checks}


def month_before(month):
    first = datetime.date.fromisoformat(f"{month}-01")
    return (first - datetime.timedelta(days=1)).strftime("%Y-%m")


def returned(rows, checks, month):
    """The Markdown list for one month, the type with the most fixes first."""
    before = month_before(month)
    fixes = {m: [r for r in rows if r[1] == m and r[2] != "not-a-bug"] for m in (month, before)}
    now, then = (collections.Counter(r[2] for r in fixes[m]) for m in (month, before))
    total = len(fixes[month])
    if not total:
        return f"אין תיקונים רשומים ב-{month}."
    back = [(key, n) for key, n in now.most_common() if key in checks]
    out = [
        f"ב-{month} נרשמו {total} תיקונים, וב-{before} {len(fixes[before])}. "
        "מספר גבוה הוא סימן לבדוק את הבדיקה, לא הוכחה שהיא שבורה.",
        "",
    ]
    if back:
        out += [f"| סוג התקלה | {month} | {before} | הבדיקה שיש | דוגמאות |", "|---|---|---|---|---|"]
    else:
        out.append("אף סוג שיש לו בדיקה לא חזר החודש.")
    for key, n in back[:SHOWN]:
        numbers = [r[0] for r in fixes[month] if r[2] == key][-3:]
        examples = "בלי פירוט" if key in NUMBER_ONLY else ", ".join(f"#{x}" for x in numbers)
        out.append(f"| {TYPES[key][1]} (`{key}`) | {n} | {then[key]} | {checks[key]} | {examples} |")
    if len(back) > SHOWN:
        out.append(f"\nעוד {len(back) - SHOWN} סוגים עם פחות תיקונים לא מופיעים כאן.")
    if now["?"]:
        out.append(f"\n{now['?']} תיקונים בלי שורת `Pattern:`, ולכן לא נספרו באף סוג.")
    return "\n".join(out)


def self_test():
    rows = [["10", "2026-12", "failed-read", "fix: a"], ["9", "2026-12", "?", "fix: z"]]
    pr = {"number": 11, "merged_at": "2026-12-27T01:00:00Z", "title": "fix(x):  b", "body": "- **Pattern:** failed-read\n"}
    train = {"number": 20, "merged_at": "2027-01-02T01:00:00Z", "title": "Merge train 50", "body": "Members: #11, #12"}

    def got(*prs):
        return new_rows(list(prs), rows)[0]

    def key(body):
        return pattern_of(body, {"failed-read"})

    closed = dict(pr, merged_at=None)
    held = {"failed-read": "a guard", "access": "a test"}
    listed = returned([["1", "2026-12", "failed-read", "x"], ["2", "2027-01", "failed-read", "x"],
                       ["3", "2027-01", "failed-read", "x"], ["4", "2027-01", "money", "x"],
                       ["5", "2027-01", "access", "x"], ["6", "2027-01", "?", "x"]], held, "2027-01")
    skill = SKILL.read_text(encoding="utf-8")
    real = held_by(skill)
    places = {place for place, _ in TYPES.values()}
    known_places = set(re.findall(r"^### (\d+)\.", skill, re.M)) | set(re.findall(r"^\| ([^|]+) \| [\d,]+ \|", skill, re.M))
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
        ("--returned: a type with a check, both months", "(`failed-read`) | 2 | 1 | a guard | #2, #3 |" in listed),
        ("--returned: a type with no check is left out", "money" not in listed),
        ("--returned: access gives a number and no PR", "(`access`) | 1 | 0 | a test | בלי פירוט |" in listed and "#5" not in listed),
        ("--returned: says how many had no line", "1 תיקונים בלי שורת" in listed),
        ("--returned: a month with no fixes", returned([], held, "2027-01").startswith("אין")),
        ("--returned: only types with no check", "|" not in returned([["4", "2027-01", "money", "x"]], held, "2027-01")),
        ("every section and table row of TYPES is in the skill", places <= known_places),
        ("the skill still names checks", {"failed-read", "access", "layers"} <= set(real)),
        ("a type the skill gives no check has none", "money" not in real),
        ("already in the file, or read twice", got(dict(pr, number=10)) == [] and len(got(pr, pr)) == 1),
    ]
    for name, good in cases:
        print(("ok   " if good else "FAIL ") + name)
    return 0 if all(good for _, good in cases) else 1


def main(argv):
    unknown = [a for a in argv if a.startswith("-") and a not in FLAGS]
    if unknown:
        help_asked = bool({"-h", "--help"} & set(unknown))
        print(__doc__ if help_asked else f"unknown argument: {' '.join(unknown)}", file=sys.stdout if help_asked else sys.stderr)
        return 0 if help_asked else 2
    if "--self-test" in argv:
        return self_test()
    if "--held" in argv:
        key = argv[argv.index("--held") + 1] if "--held" in argv[:-1] else ""
        print(held_by(SKILL.read_text(encoding="utf-8")).get(key, ""))
        return 0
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
    month = month_before(datetime.date.today().strftime("%Y-%m"))
    if "--month" in argv:
        month = argv[argv.index("--month") + 1] if "--month" in argv[:-1] else ""
        if not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", month):
            sys.stderr.write("--month takes a month, such as 2026-12\n")
            return 2
    added, notes = new_rows(fetch(max(int(r[0]) for r in rows) - BACK), rows)
    if "--returned" in argv:
        print(returned(rows + added, held_by(SKILL.read_text(encoding="utf-8")), month))
        return 0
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
