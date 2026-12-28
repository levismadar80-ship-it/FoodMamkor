"""
Module:   help_length
Purpose:  Keep the screens from filling up with explanations again. A string in
          he.json longer than MAX_WORDS sits behind a «?» or ⓘ, or is written
          shorter. On an owner, admin or form screen (SCREENS) only the
          help-like keys count. Everywhere else, customer screens, toasts and
          errors included, every key counts, unless it belongs to a page people
          come to read or to consent text (READ_PAGES, NOT_ON_SCREEN). A new
          namespace is covered from its first day. A ratchet: the long ones of
          23/12/2026 are frozen with their length, a NEW or LONGER one is red.
Touches:  nothing on a normal run. Writes the baseline under --update-baseline.
Does NOT: see a page. How many words a screen really shows is measured by
          scripts/qa/text-sweep.mjs (monthly, docs/ops/recurring-checks.md);
          the same sentence on every row is e2e spec 68-repeated-copy.
Related:  docs/COPY_STYLE.md §9 (the rule) · components/FieldHelpLabel.jsx.
History:  MEH-4237 follow-up (Sapir 23/12/2026: «איך תמנע מזה לקרות שוב»).

WHAT COUNTS AS BEHIND A MARK
  A key passed as `help={…}` to FieldHelpLabel or `<WhatsThis content={…}` in
  the frontend, read with the namespace of the translator that reads it
  (`const t = useTranslations("dashboard.producer.delivery")`), so
  one hidden `zones_hint` does not hide another card's. And every key of a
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
    "experiences.new.", "contact_channels.", "contact_fields.", "forms.", "producer.offer.",
    "sweep_tail.followers.", "sweep_tail.alert_prefs.", "guides.pricing_calculator.",
)
HELP_KEY = re.compile(
    r"(^|_)(subtitle|intro|desc|description|lead|hint|help|helper|body|blurb|caption|where|note|paragraph)(_nationwide|_many)?$"
)
# Pages people come to read, consent and legal text, and conversations. The cold
# read (testing.md «Rule 5a») asks the four questions of COPY_STYLE.md §9 there.
READ_PAGES = (
    "about.", "about_badges.", "about_business.", "about_why_local.", "accessibility.", "business_features.",
    "chat.", "directory.disclaimer.", "group_buys_guide.", "guides.", "join.", "join_types.", "mcp_docs.",
    "oauth_authorize.", "orders_guide.", "owner_assistant.", "presence_check.", "pricing.", "privacy.",
    "process.", "rescue_guide.", "seo.", "shopper_faq.", "social_consent.", "stories.", "terms.", "terms_business.",
)
# For a search engine or a screen reader, an example inside a field, a FAQ
# answer someone opened, the consent line of a sign-in button, or the note a
# filter option opens from its ⓘ (FilterSheet.jsx chipSubtext).
NOT_ON_SCREEN = re.compile(
    r"(^|[._])(meta|og|aria|alt)(_|\.|$)|_aria$|_alt$|placeholder|\.faq\.|\.oauth_terms|collection_notice|consent"
    r"|^filter_axes\.\w+\.subtext$"
)
HELP_PROP = re.compile(r"(?:\bhelp=\{|<WhatsThis\s+content=\{)([^\n]*)")
CALL = re.compile(r"\b(\w+)\(([^()]*)\)")
TRANSLATOR = re.compile(r"\b(\w+)\s*=\s*(?:await\s+)?(?:useTranslations|getTranslations)\(\s*[\"']([\w.]+)[\"']")
QUOTED = re.compile(r"[\"'`]([a-z][\w.]*)[\"'`]")


def behind_mark(sources: list[str]) -> set[str]:
    """Full keys the code hands to a «?». A translator that arrives as a prop
    has no namespace in its file: its key is not counted as hidden."""
    keys = set()
    for src in sources:
        spaces: dict[str, set[str]] = {}
        for name, space in TRANSLATOR.findall(src):
            spaces.setdefault(name, set()).add(space)
        for prop in HELP_PROP.findall(src):
            for name, args in CALL.findall(prop):
                keys |= {f"{space}.{key}" for space in spaces.get(name, ()) for key in QUOTED.findall(args)}
    return keys


def shown(value: str) -> str:
    """What one reader sees: of a plural or a select, one branch, the longest."""
    while m := re.search(r"\{\s*\w+\s*,\s*(?:plural|select|selectordinal)\s*,", value):
        depth, i, branch, longest = 1, m.end(), m.end(), ""
        while i < len(value) and depth:
            if value[i] == "{":
                if depth == 1:
                    branch = i + 1
                depth += 1
            elif value[i] == "}":
                depth -= 1
                if depth == 1:
                    longest = max(longest, value[branch:i], key=words)
            i += 1
        value = value[:m.start()] + longest + value[i:]
    return value


def words(value: str) -> int:
    # A dash or a bullet standing alone is not a word.
    return sum(any(c.isalnum() for c in w) for w in re.sub(r"<[^>]*>", " ", shown(value)).split())


def counts(key: str) -> bool:
    if key.startswith(SCREENS):
        return bool(HELP_KEY.search(key.rpartition(".")[2]))
    return not key.startswith(READ_PAGES) and not NOT_ON_SCREEN.search(key)


def scan(flat: dict[str, str], hidden: set[str]) -> dict[str, int]:
    hits = {}
    for key, value in flat.items():
        if not counts(key) or ".help." in key or key in hidden:
            continue
        n = words(value)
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
    print(f"help-length: {len(current)} lines over {MAX_WORDS} words on screen · baseline {len(frozen)}")
    if gone:
        # A failure since MEH-4467: as a notice, five fixed lines stayed listed.
        print(f"::error::help-length: {len(gone)} baseline lines are fixed or gone. Shrink it: "
              "bash scripts/checks/help-length-guard.sh --update-baseline\n  " + "\n  ".join(gone), file=sys.stderr)
    if new:
        print(f"::error::help-length: a line over {MAX_WORDS} words printed on a screen "
              "(docs/COPY_STYLE.md §9):", file=sys.stderr)
        for k in new:
            print(f"  {k} ({current[k]} words) = {flat[k]}", file=sys.stderr)
        print("  Write it shorter, or put it behind the label's «?»: <FieldHelpLabel help={t(…)} />.\n"
              "  Money, privacy, consent, licence or a limit that blocks saving stays visible:\n"
              "  --update-baseline --accept-new, and say why in the PR.", file=sys.stderr)
    return 1 if new or gone else 0


def write_baseline(accept_new: bool) -> int:
    hits = scan(load(HE), behind_mark(frontend_sources()))
    frozen = {k: int(n) for k, n in (ln.split("\t") for ln in read_baseline(BASELINE))} if BASELINE.exists() else {}
    new = verdict(hits, frozen)
    if new and not accept_new:
        print("::error::help-length: --update-baseline only shrinks. New or longer:\n  " + "\n  ".join(new)
              + "\n  Shorten them, or put them behind a «?». One that must stay visible (COPY_STYLE.md §9)\n"
              "  is added with --update-baseline --accept-new, and the PR says why.", file=sys.stderr)
        return 1
    BASELINE.write_text(
        "# Written by scripts/checks/help-length-guard.sh --update-baseline (MEH-4237 follow-up)\n"
        "# Long lines that are printed on a screen, with their word count.\n"
        "# Only shrinks, except for a line that must stay visible (COPY_STYLE.md §9).\n"
        + "".join(f"{k}\t{n}\n" for k, n in sorted(hits.items())),
        encoding="utf-8",
    )
    print(f"help-length: wrote {len(hits)} lines")
    return 0


def self_test() -> int:
    long, short = " ".join(["מילה"] * 15), " ".join(["מילה"] * 14)
    hidden = behind_mark([
        'const t = useTranslations("dashboard.a"); <FieldHelpLabel label={t("a")} help={t("days_hint")} />',
        'const t = useTranslations("dashboard.a"); <Field help={t(x ? "one_hint" : "two_hint")} />',
        'const tw = useTranslations("dashboard.w"); <WhatsThis content={tw("open_hint")} />',
    ])
    cases = {
        "new long line red": ({"dashboard.a.hint": long}, {}, 1),
        "at the limit green": ({"dashboard.a.hint": short}, {}, 0),
        "a lone dash is not a word": ({"dashboard.a.hint": short + " —"}, {}, 0),
        "behind «?» green": ({"dashboard.a.days_hint": long, "dashboard.a.one_hint": long, "dashboard.a.two_hint": long}, {}, 0),
        "behind «what is this» green": ({"dashboard.w.open_hint": long}, {}, 0),
        "same ending on another card red": ({"dashboard.b.days_hint": long}, {}, 1),
        "nationwide variant red": ({"dashboard.b.zones_hint_nationwide": long}, {}, 1),
        "help group green": ({"events.form.help.title_body": long}, {}, 0),
        "page people read not counted": ({"about.a.body": long, "join.a.body": long}, {}, 0),
        "customer screen red, any key": ({"favorites.guest.kept_here": long}, {}, 1),
        "toast red": ({"reviews.contact_first_toast": long}, {}, 1),
        "error red": ({"error.api.some_limit": long}, {}, 1),
        "a namespace nobody listed red": ({"brand_new.screen.line": long}, {}, 1),
        "owner screen, not a help key green": ({"dashboard.a.confirm": long}, {}, 0),
        "search text, reader label, example green": (
            {"cakes.meta_description": long, "nav.cart_aria": long, "x.name_placeholder": long}, {}, 0),
        "consent line green": ({"producer.a.consent_line": long}, {}, 0),
        "plural counts one branch": (
            {"map.count": "{n, plural, one {" + short[5:] + "} other {{x} " + "מילה " * 12 + "}} סוף"}, {}, 0),
        "long empty state of a plural red": ({"map.count": "{n, plural, =0 {" + long + "} other {# עסקים}}"}, {}, 1),
        "note behind a filter's ⓘ green": ({"filter_axes.site_orders.subtext": long}, {}, 0),
        "form inside a guide red": ({"guides.pricing_calculator.intro": long}, {}, 1),
        "plural with a long branch red": ({"map.count": "{n, plural, one {עסק} other {" + long + "}}"}, {}, 1),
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
    sys.exit(write_baseline("--accept-new" in sys.argv) if "--update-baseline" in sys.argv else run())
