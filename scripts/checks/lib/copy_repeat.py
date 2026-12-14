"""
Module:   copy_repeat
Purpose:  Keep frontend/messages/he.json from growing copy that says the same
          thing twice: a word pair repeated inside one string, or a hint /
          intro / subtitle that repeats most of the words of its own title.
          A ratchet: today's hits are frozen in the baseline, a NEW one is red,
          and a baseline line that matches nothing any more is red too.
Touches:  nothing on a normal run. Writes the baseline only under
          --update-baseline.
Does NOT: see a page. The same sentence rendered once per row of a list is
          caught by frontend/e2e/flows/68-repeated-copy.spec.ts, not here.
          Copied VALUES across keys are messages_hygiene.py's; wording rules
          are brand-lexicon-guard.sh's. One owner per fact.
Related:  docs/COPY_STYLE.md §0 (rule map) and §7 (the rule this enforces).
History:  MEH-4451 (creation, after «מה הוא יכול לעשות» repeated on every row
          of the AI-assistants card and a site-wide sweep found 17 more).

HOW A WORD IS COMPARED
  Hebrew glues prepositions and the article to the word («בבית», «לעסק»,
  «העסק»), so a word of four letters or more loses one leading letter from
  ה/ו/ב/ל/מ/ש/כ before comparing. Placeholders ({name}) and tags are dropped.
  Short words and a few function words never count. ICU plural / select
  strings are skipped: their branches repeat each other on purpose.
"""

from __future__ import annotations

import json
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
HE = ROOT / "frontend/messages/he.json"
BASELINE = ROOT / "scripts/checks/copy-repeat-baseline.txt"

# SEO titles and descriptions repeat their keywords on purpose (search engines
# match on them); they are not read as a heading and its intro.
SKIP_NAMESPACES = ("seo.",)
STOP = set(
    "את של על עם או גם כל לא זה זו הוא היא הם הן אם כי מה מי יש אין רק עוד כבר "
    "אחרי לפני כדי בין אצל אפשר שלכם לכם אתכם אנחנו שלנו כאן פה איך יותר הזה הזאת "
    "אותו אותה אחד אחת".split()
)
PREFIX = "הובלמשכ"
TITLE_KEY = re.compile(r"(^|_)(title|heading|label|h1|h2|header)$")
DESC_KEY = re.compile(r"(^|_)(subtitle|intro|desc|description|lead|hint|help|helper|body|blurb|caption)$")
SIBLING_SHARE = 0.6
MIN_TITLE_WORDS = 2


def words(text: str) -> list[str]:
    text = re.sub(r"\{[^}]*\}|<[^>]*>", " ", text)
    out = []
    for raw in text.split():
        w = re.sub(r"[^א-תA-Za-z0-9]", "", raw)
        if len(w) > 3 and w[0] in PREFIX:
            w = w[1:]
        if len(w) >= 3 and w not in STOP:
            out.append(w)
    return out


def flatten(node: dict, prefix: str = ""):
    for k, v in node.items():
        key = f"{prefix}.{k}" if prefix else k
        if isinstance(v, dict):
            yield from flatten(v, key)
        elif isinstance(v, str):
            yield key, v


def in_string_hits(flat: dict[str, str]) -> list[str]:
    hits = []
    for key, value in flat.items():
        if key.startswith(SKIP_NAMESPACES) or re.search(r",\s*(plural|select)\s*,", value):
            continue
        ws = words(value)
        pairs = Counter(zip(ws, ws[1:]))
        if any(n >= 2 for n in pairs.values()):
            hits.append(f"pair\t{key}")
    return hits


def sibling_hits(flat: dict[str, str]) -> list[str]:
    groups: dict[str, dict[str, str]] = {}
    for key, value in flat.items():
        if key.startswith(SKIP_NAMESPACES):
            continue
        parent, _, leaf = key.rpartition(".")
        groups.setdefault(parent, {})[leaf] = value
    hits = []
    for parent, leaves in groups.items():
        for t_leaf, t_val in leaves.items():
            if not TITLE_KEY.search(t_leaf):
                continue
            title = set(words(t_val))
            if len(title) < MIN_TITLE_WORDS:
                continue
            for d_leaf, d_val in leaves.items():
                if d_leaf == t_leaf or not DESC_KEY.search(d_leaf):
                    continue
                shared = title & set(words(d_val))
                if len(shared) / len(title) >= SIBLING_SHARE:
                    hits.append(f"sibling\t{parent}.{t_leaf}\t{parent}.{d_leaf}")
    return hits


def scan(flat: dict[str, str]) -> list[str]:
    return sorted(set(in_string_hits(flat) + sibling_hits(flat)))


def load(path: Path) -> dict[str, str]:
    return dict(flatten(json.loads(path.read_text(encoding="utf-8"))))


def read_baseline(path: Path) -> list[str]:
    if not path.exists():
        return []
    return [ln for ln in path.read_text(encoding="utf-8").splitlines() if ln and not ln.startswith("#")]


def run(he: Path, baseline: Path) -> int:
    flat = load(he)
    if len(flat) < 100:
        print(f"::error::copy-repeat: parsed {len(flat)} strings from {he} — every result is void, NOT passing.",
              file=sys.stderr)
        return 1
    current = scan(flat)
    frozen = read_baseline(baseline)
    new = [h for h in current if h not in frozen]
    stale = [h for h in frozen if h not in current]
    print(f"copy-repeat: {len(flat)} strings scanned · {len(current)} hits · baseline {len(frozen)} lines")
    if new:
        print("::error::copy-repeat: new copy that says the same thing twice (docs/COPY_STYLE.md §7):", file=sys.stderr)
        for h in new:
            parts = h.split("\t")
            print(f"  {h}", file=sys.stderr)
            for k in parts[1:]:
                print(f"      {k} = {flat[k]}", file=sys.stderr)
        print("  Say it once: drop the repeated words, or move what every row shares above the list.",
              file=sys.stderr)
    if stale:
        print("::error::copy-repeat: baseline lines that match nothing any more — the baseline must shrink:",
              file=sys.stderr)
        for h in stale:
            print(f"  {h}", file=sys.stderr)
        print("  Run: bash scripts/checks/copy-repeat-guard.sh --update-baseline", file=sys.stderr)
    return 1 if new or stale else 0


def write_baseline(he: Path, path: Path) -> None:
    hits = scan(load(he))
    path.write_text(
        "# GENERATED by scripts/checks/copy-repeat-guard.sh --update-baseline (MEH-4451)\n"
        "# Copy that repeated itself on the day the guard landed. Only shrinks.\n"
        + "\n".join(hits) + "\n",
        encoding="utf-8",
    )
    print(f"copy-repeat: wrote {len(hits)} lines to {path}")


def self_test() -> int:
    cases = {
        # (title + intro that repeats it) — the shape of events.list before MEH-4451
        "sibling red": ({"a": {"title": "מה קורה קרוב לבית", "subtitle": "כל מה שקורה קרוב לבית"}}, 1),
        "sibling green": ({"a": {"title": "מה קורה קרוב לבית", "subtitle": "סוף שבוע אחרי סוף"}}, 0),
        "pair red": ({"a": {"x": "לפי הצהרת בית העסק. כדאי לוודא מול בית העסק."}}, 1),
        "pair green": ({"a": {"x": "לפי הצהרת בית העסק. כדאי לשאול אותם ישירות."}}, 0),
        "plural skipped": ({"a": {"x": "{n, plural, one {בית עסק אחד} other {# בתי עסק בתי עסק}}"}}, 0),
        "seo skipped": ({"seo": {"m": {"title": "מפת בתי עסק", "description": "מפת בתי עסק מקומיים"}}}, 0),
    }
    failed = 0
    for name, (tree, want) in cases.items():
        got = len(scan(dict(flatten(tree))))
        ok = got == want
        failed += not ok
        print(f"  {'ok ' if ok else 'BAD'} {name}: {got} hit(s), want {want}")
    # Anchored to the real file: a hit that is in he.json today must be found.
    real = load(HE)
    anchor = "sibling\tadmin.business_events.title\tadmin.business_events.intro"
    found = anchor in scan(real)
    failed += not found
    print(f"  {'ok ' if found else 'BAD'} real he.json anchor «{anchor}» found")
    return 1 if failed else 0


def main(argv: list[str]) -> int:
    if "--self-test" in argv:
        return self_test()
    if "--update-baseline" in argv:
        write_baseline(HE, BASELINE)
        return 0
    return run(HE, BASELINE)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
