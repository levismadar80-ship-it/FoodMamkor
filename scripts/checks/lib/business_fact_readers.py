"""
Module:   business_fact_readers
Purpose:  Stop a new place from working out a fact about a business by itself.
          A raw field (the regular price, the weekly hours) is not the answer:
          a sale, a date marked closed or a vacation changes it. Each fact has
          an owner that knows all its rules; a file that starts to read the raw
          field fails, and is told what to call instead (MEH-4821: four places
          kept an old answer because a rule was added and they were not told).
Touches:  reads tracked source under backend/app and frontend/{app,components,
          lib,hooks}; writes only its baseline, on --update-baseline.
Does NOT: prove that an answer is right (OneAnswerEverywhere.test.jsx and
          tests/test_one_answer_everywhere.py ask every place the same
          question), look at the screens where a business edits its own fields,
          or see a field read under another name, through a whole-object copy
          ({...product}) or by a computed key.
Related:  scripts/checks/business-facts.json (the facts, owners and what to
          call), scripts/checks/business-facts-baseline.tsv (places that stood
          before the check; the list only shrinks).
History:  MEH-4821 (Sapir 01/01/2027).
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
FACTS = ROOT / "scripts/checks/business-facts.json"
BASELINE = ROOT / "scripts/checks/business-facts-baseline.tsv"
SCANNED = ("backend/app", *(f"frontend/{d}" for d in ("app", "components", "lib", "hooks")))
# Tests and generated code state no fact. In the rest a business, or Sapir,
# edits the raw field itself: there the stored value is the right one to show.
SKIPPED = re.compile(
    r"__tests__|\.test\.|/generated/|/dashboard/|/admin/"
    r"|^backend/app/(models|schemas)/"
)
COMMENT = {
    True: re.compile(r'"""[\s\S]*?"""|#[^\n]*'),
    False: re.compile(r"/\*[\s\S]*?\*/|(?<![:\"'`])//[^\n]*"),
}
ESCAPE = re.compile(r"guard-ok:\s*\S")
# The name of a text or of an answer's field («producer.detail.order_window»).
DOTTED_NAME = re.compile(r"([\"'`])[\w\[\]]+(?:\.[\w\[\]]+)+\1")


def reader(fields: list[str]) -> re.Pattern[str]:
    """`x.field`, `x?.field`, `getattr(x, "field")` and `const { field } = x`."""
    names = "|".join(map(re.escape, fields))
    return re.compile(
        rf"\.(?:{names})\b|getattr\([^()]*[\"'](?:{names})[\"']"
        rf"|\{{[^{{}}=]*\b(?:{names})\b[^{{}}]*\}}\s*="
    )


def count(text: str, pattern: re.Pattern[str], *, python: bool) -> int:
    """Lines that read the field, comments and lines marked guard-ok aside."""
    kept = {
        number
        for number, line in enumerate(text.splitlines())
        if not ESCAPE.search(line)
    }
    bare = COMMENT[python].sub(lambda m: "\n" * m[0].count("\n"), text)
    bare = DOTTED_NAME.sub("0", bare)
    return len({bare.count("\n", 0, m.start()) for m in pattern.finditer(bare)} & kept)


def scan(facts: list[dict], sources: dict[str, str]) -> Counter[tuple[str, str]]:
    found: Counter[tuple[str, str]] = Counter()
    for fact in facts:
        pattern = reader(fact["fields"])
        for path, text in sources.items():
            if path in fact["owners"]:
                continue
            times = count(text, pattern, python=path.endswith(".py"))
            if times:
                found[path, fact["id"]] = times
    return found


def tracked() -> dict[str, str]:
    listed = subprocess.run(
        ["git", "ls-files", "-co", "--exclude-standard", "--", *SCANNED],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
    ).stdout.split("\n")
    return {
        path: (ROOT / path).read_text(encoding="utf-8")
        for path in listed
        if path.endswith((".py", ".js", ".jsx"))
        and not SKIPPED.search(path)
        and (ROOT / path).is_file()
    }


def read_baseline() -> Counter[tuple[str, str]]:
    rows = Counter()
    for line in BASELINE.read_text(encoding="utf-8").splitlines():
        if line and not line.startswith("#"):
            path, fact, times = line.split("\t")
            rows[path, fact] = int(times)
    return rows


def write_baseline(rows: Counter[tuple[str, str]]) -> None:
    head = (
        "# Places that read a raw field of a business before the check (MEH-4821).\n"
        "# file, fact, lines. Only shrinks: call the owner named in business-facts.json,\n"
        "# then: bash scripts/checks/business-facts-guard.sh --update-baseline\n"
    )
    body = "".join(f"{p}\t{f}\t{n}\n" for (p, f), n in sorted(rows.items()))
    BASELINE.write_text(head + body, encoding="utf-8")


def problems(
    facts: list[dict],
    found: Counter[tuple[str, str]],
    allowed: Counter[tuple[str, str]],
    exists,
) -> list[str]:
    by_id = {fact["id"]: fact for fact in facts}
    out = []
    for (path, fact_id), times in sorted(found.items()):
        before = allowed[path, fact_id]
        if times <= before:
            continue
        fact = by_id[fact_id]
        side = "server" if path.startswith("backend/") else "site"
        now = f"{times} lines, {before} allowed" if before else "new here"
        out.append(
            f"{path}: reads {'/'.join(fact['fields'])} itself ({now}).\n"
            f"    Why it fails: {fact['why']}\n"
            f"    Do this: {fact[side]}\n"
            "    The raw value really is what you need (saving it, copying it): "
            "`guard-ok: <why>` in a comment on that line."
        )
    for path, fact_id in sorted(allowed):
        if fact_id not in by_id or not exists(path):
            out.append(
                f"business-facts-baseline.tsv: {path} / {fact_id} no longer exists. "
                "Run: bash scripts/checks/business-facts-guard.sh --update-baseline"
            )
    for fact in facts:
        out += [
            f"business-facts.json: the owner {owner} of {fact['id']} is gone."
            for owner in fact["owners"]
            if not exists(owner)
        ]
    return out


def self_test() -> None:
    fact = {
        "id": "price",
        "fields": ["price_min"],
        "owners": ["frontend/lib/owner.js"],
        "why": "w",
        "site": "s",
        "server": "v",
    }
    sources = {
        "frontend/lib/owner.js": "p.price_min",
        "frontend/lib/old.js": "p.price_min\np?.price_min",
        "frontend/lib/new.js": "const { name, price_min } = p;",
        "frontend/lib/words.js": "// p.price_min\n/* p.price_min */\nx.price_minimum",
        "frontend/lib/saved.js": "send(p.price_min); // guard-ok: saves it",
        "frontend/lib/text.js": 't("seo.price_min")',
        "backend/app/new.py": 'x = getattr(p, "price_min", None)\n# p.price_min',
    }
    found = scan([fact], sources)
    want = {
        ("frontend/lib/old.js", "price"): 2,
        ("frontend/lib/new.js", "price"): 1,
        ("backend/app/new.py", "price"): 1,
    }
    assert found == want, f"self-test: {dict(found)}"
    allowed = Counter({("frontend/lib/old.js", "price"): 1})
    told = problems([fact], found, allowed, lambda _path: True)
    assert len(told) == 3, f"self-test: {told}"
    assert not problems([fact], Counter(), Counter(), lambda _path: True)


def main(args: list[str]) -> int:
    self_test()
    if "--self-test" in args:
        return 0
    facts = json.loads(FACTS.read_text(encoding="utf-8"))["facts"]
    found = scan(facts, tracked())
    if "--update-baseline" in args:
        allowed = read_baseline() if BASELINE.exists() else found
        kept = {key: min(n, found[key]) for key, n in allowed.items() if found[key]}
        write_baseline(Counter(kept))
        print(f"business-facts: {len(kept)} places left in the baseline.")
        return 0
    allowed = read_baseline()
    wrong = problems(facts, found, allowed, lambda p: (ROOT / p).exists())
    if wrong:
        print("business-facts-guard: FAIL\n" + "\n".join(wrong))
        return 1
    shrunk = sum(found[key] < n for key, n in allowed.items())
    note = f" {shrunk} can shrink: --update-baseline." if shrunk else ""
    print(f"business-facts-guard: PASS, {len(facts)} facts, {len(allowed)} old places.{note}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
