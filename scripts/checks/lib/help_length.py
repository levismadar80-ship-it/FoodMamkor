"""
Module:   help_length
Purpose:  Keep the working screens (owner dashboard, admin, forms) from filling
          up with explanations again: a help-like string in he.json longer than
          MAX_WORDS sits behind a «?» or ⓘ, or is written shorter. A ratchet:
          the long ones that were on screen on 23/12/2026 are frozen with their
          length, a NEW one or a LONGER one is red.
Touches:  nothing on a normal run. Writes the baseline under --update-baseline.
Does NOT: see a page. How many words a screen really shows is measured by
          scripts/qa/text-sweep.mjs (monthly, docs/ops/recurring-checks.md);
          the same sentence on every row is e2e spec 68-repeated-copy.
Related:  docs/COPY_STYLE.md §9 (the rule) · components/FieldHelpLabel.jsx.
History:  MEH-4237 follow-up (Sapir 23/12/2026: «איך תמנע מזה לקרות שוב»).

WHAT COUNTS AS BEHIND A MARK
  A key passed as `help={…}` / `help: …` in the frontend, and every key of a
  `help` group (events.form.help.*), which only ever feeds that prop.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from copy_repeat import HE, ROOT, load, read_baseline  # noqa: E402

BASELINE = ROOT / "scripts/checks/help-length-baseline.txt"
MAX_WORDS = 14
SCREENS = (
    "dashboard.", "admin.", "settings.", "auth.register.", "group_buys.dashboard.",
    "rescue.dashboard.", "rescue.schedule.", "recipes.form.", "events.form.",
    "experiences.new.", "contact_channels.", "forms.",
)
HELP_KEY = re.compile(
    r"(^|_)(subtitle|intro|desc|description|lead|hint|help|helper|body|blurb|caption|where|note|paragraph)$"
)
HELP_PROP = re.compile(r"\bhelp(?:=\{|:\s*)([^\n]*)")
QUOTED = re.compile(r"[\"'`]([a-z][\w.]*)[\"'`]")


def behind_mark(sources: list[str]) -> set[str]:
    """Key endings that the code hands to a `help` prop."""
    return {key for src in sources for m in HELP_PROP.finditer(src) for key in QUOTED.findall(m.group(1))}


def scan(flat: dict[str, str], hidden: set[str]) -> dict[str, int]:
    hits = {}
    for key, value in flat.items():
        if not key.startswith(SCREENS) or not HELP_KEY.search(key.rpartition(".")[2]):
            continue
        if ".help." in key or any(key.endswith("." + h) for h in hidden):
            continue
        # A dash or a bullet standing alone is not a word.
        n = sum(any(c.isalnum() for c in w) for w in re.sub(r"<[^>]*>", " ", value).split())
        if n > MAX_WORDS:
            hits[key] = n
    return hits


def frontend_sources() -> list[str]:
    files = [p for d in ("app", "components") for p in (ROOT / "frontend" / d).rglob("*.js*") if p.is_file()]
    return [p.read_text(encoding="utf-8") for p in files]


def verdict(current: dict[str, int], frozen: dict[str, int]) -> list[str]:
    return [k for k, n in sorted(current.items()) if n > frozen.get(k, 0)]


def run() -> int:
    flat, sources = load(HE), frontend_sources()
    hidden = behind_mark(sources)
    if len(flat) < 100 or not hidden:
        print(f"::error::help-length: read {len(flat)} strings and {len(hidden)} help props, the result is void.",
              file=sys.stderr)
        return 1
    current = scan(flat, hidden)
    frozen = {k: int(n) for k, n in (ln.split("\t") for ln in read_baseline(BASELINE))}
    new = verdict(current, frozen)
    gone = [k for k in frozen if k not in current]
    print(f"help-length: {len(current)} explanations over {MAX_WORDS} words on screen · baseline {len(frozen)}")
    if gone:
        # A notice, not a failure: another PR that shortens a line should not go red for it.
        print(f"  {len(gone)} baseline lines are fixed. Shrink it: bash scripts/checks/help-length-guard.sh --update-baseline")
    if new:
        print(f"::error::help-length: an explanation over {MAX_WORDS} words printed on a working screen "
              "(docs/COPY_STYLE.md §9):", file=sys.stderr)
        for k in new:
            print(f"  {k} ({current[k]} words) = {flat[k]}", file=sys.stderr)
        print("  Write it shorter, or put it behind the label's «?»: <FieldHelpLabel help={t(…)} />.\n"
              "  Money, privacy, consent, licence or a limit that blocks saving stays visible: add its line\n"
              "  to scripts/checks/help-length-baseline.txt and say why in the PR.", file=sys.stderr)
    return 1 if new else 0


def write_baseline() -> int:
    hits = scan(load(HE), behind_mark(frontend_sources()))
    BASELINE.write_text(
        "# Written by scripts/checks/help-length-guard.sh --update-baseline (MEH-4237 follow-up)\n"
        "# Long explanations that are printed on a working screen, with their word count.\n"
        "# Only shrinks, except for a line that must stay visible (COPY_STYLE.md §9).\n"
        + "".join(f"{k}\t{n}\n" for k, n in sorted(hits.items())),
        encoding="utf-8",
    )
    print(f"help-length: wrote {len(hits)} lines")
    return 0


def self_test() -> int:
    long, short = " ".join(["מילה"] * 15), " ".join(["מילה"] * 14)
    hidden = behind_mark(['<FieldHelpLabel label={t("a")} help={t("days_hint")} />', '<Field help={t(x ? "one_hint" : "two_hint")} />'])
    cases = {
        "new long line red": ({"dashboard.a.hint": long}, {}, 1),
        "at the limit green": ({"dashboard.a.hint": short}, {}, 0),
        "a lone dash is not a word": ({"dashboard.a.hint": short + " —"}, {}, 0),
        "behind «?» green": ({"dashboard.a.days_hint": long, "dashboard.a.one_hint": long, "dashboard.a.two_hint": long}, {}, 0),
        "help group green": ({"events.form.help.title_body": long}, {}, 0),
        "public page not read": ({"about.a.body": long}, {}, 0),
        "frozen green": ({"dashboard.a.hint": long}, {"dashboard.a.hint": 15}, 0),
        "frozen and longer red": ({"dashboard.a.hint": long + " עוד"}, {"dashboard.a.hint": 15}, 1),
    }
    failed = 0
    for name, (flat, frozen, want) in cases.items():
        got = len(verdict(scan(flat, hidden), frozen))
        failed += got != want
        print(f"  {'ok ' if got == want else 'BAD'} {name}: {got}, want {want}")
    return 1 if failed else 0


if __name__ == "__main__":
    if "--self-test" in sys.argv:
        sys.exit(self_test())
    sys.exit(write_baseline() if "--update-baseline" in sys.argv else run())
