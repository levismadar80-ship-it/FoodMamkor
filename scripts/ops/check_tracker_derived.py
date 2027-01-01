"""
Module:   check_tracker_derived.py
Purpose:  The part of docs/checks that nobody writes by hand: every email,
          WhatsApp, AI tool and text page that states a fact (a price, a sum,
          an hour, what is left), read from the code, with the test that
          compares it to the other places. And the six journeys that matter
          most, with the tests that walk them.
Touches:  reads docs/checks/derived.tsv and journeys.tsv, the code that lists
          the places and the tests they name; used by check_tracker.py
          (validate blocks a merge, report prints).
Does NOT: run a test or say that it passed: a PR cannot merge while a test is
          red, so a test that exists is one that passes. It does not read what
          a test asserts; that is checked by mistakes planted on purpose.
Related:  tests/test_checks_tracker_derived.py, docs/checks/README.md
History:  MEH-4821 (creation, Sapir 01/01/2027: a list of what is checked whose
          results nobody types)
"""

from __future__ import annotations

import ast
import csv
import json
import re
from collections.abc import Callable
from pathlib import Path

PLACES = "docs/checks/derived.tsv"
JOURNEYS = "docs/checks/journeys.tsv"
SERVICES = "backend/app/services"
# Answers that are not a test. «gap» is work that is still open.
NO, GAP = "no: ", "gap: "
# A tool that returns what another tool returns: the other one is compared.
LIKE = "as: "
SHORTEST_REASON = 15


def _tree(path: Path) -> ast.Module:
    return ast.parse(path.read_text(encoding="utf-8"))


def _keys(path: Path, name: str) -> set[str]:
    """The keys of a dict written at the top of a module."""
    for node in _tree(path).body:
        target = node.target if isinstance(node, ast.AnnAssign) else None
        if isinstance(node, ast.Assign):
            target = node.targets[0]
        if isinstance(target, ast.Name) and target.id == name:
            value = node.value  # type: ignore[attr-defined]
            if isinstance(value, ast.Dict):
                return {str(ast.literal_eval(key)) for key in value.keys if key}
    raise LookupError(f"{path}: no dict named {name}")


def emails(base: Path) -> set[str]:
    return _keys(base / SERVICES / "email_log.py", "EMAIL_KINDS")


def whatsapps(base: Path) -> set[str]:
    """An order's messages by kind, and every other template by its name."""
    kinds = _keys(base / SERVICES / "product_order_outbox.py", "KINDS")
    text = (base / SERVICES / "whatsapp_templates.py").read_text(encoding="utf-8")
    names = re.findall(r'^    name: ClassVar\[str\] = "(\w+)"', text, re.M)
    return {f"order:{kind}" for kind in kinds} | {
        name for name in names if not name.startswith("product_order_")
    }


def ai_tools(base: Path) -> set[str]:
    path = base / "docs/mcp-tool-fingerprints.json"
    return set(json.loads(path.read_text(encoding="utf-8")))


def text_pages(base: Path) -> set[str]:
    """What a search engine, an AI or a link preview reads instead of a page."""
    app = base / "frontend/app"
    return {
        path.parent.relative_to(app).as_posix()
        for path in app.rglob("route.js")
        if "api" not in path.relative_to(app).parts
    }


SOURCES: dict[str, Callable[[Path], set[str]]] = {
    "email": emails,
    "whatsapp": whatsapps,
    "ai": ai_tools,
    "text": text_pages,
}
# A test of every message of an order loops over this list, and names none.
ORDER_LOOP = "outbox.KINDS"


def rows(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8", newline="") as fh:
        return list(csv.DictReader(fh, delimiter="\t", quoting=csv.QUOTE_NONE))


def answers(base: Path) -> dict[tuple[str, str], list[str]]:
    """(kind, place) -> what was written for it; twice is a fault."""
    out: dict[tuple[str, str], list[str]] = {}
    for row in rows(base / PLACES):
        for place in row["places"].split():
            out.setdefault((row["kind"], place), []).append(row["check"])
    return out


def test_fault(base: Path, test: str, place: str) -> str | None:
    """Why this test does not answer for this place, or None."""
    file, _, name = test.partition("::")
    path = base / file
    if not path.exists():
        return f"{file} does not exist"
    own = path.read_text(encoding="utf-8")
    if not name or not re.search(
        rf"^def {re.escape(name)}\(" if file.endswith(".py") else re.escape(name),
        own,
        re.M,
    ):
        return f"{file} has no test «{name}»"
    short = re.sub(r"^(order[:_]|mehamakor[\w-]*:)", "", place)
    looped = place.startswith("order") and ORDER_LOOP in own
    if short not in own and not looped:
        return f"{file} never names «{short}», so it cannot be what checks it"
    return None


def _unlisted(base: Path, got: dict[tuple[str, str], list[str]]) -> list[str]:
    """Places the code has and the file does not, and the other way round."""
    out = []
    for kind, there in SOURCES.items():
        now = there(base)
        listed = {place for k, place in got if k == kind}
        out += [
            f"{PLACES}: {kind} «{place}» is new and nothing says what compares its facts"
            " to the other places. Add it to the line of the test that does, or write"
            f" «{NO}why» when it states no price, sum, hour or stock"
            for place in sorted(now - listed)
        ]
        out += [
            f"{PLACES}: {kind} «{place}» is not in the code any more: remove it"
            for place in sorted(listed - now)
        ]
    unknown = {k for k, _ in got} - set(SOURCES)
    return out + [f"{PLACES}: unknown kind «{kind}»" for kind in sorted(unknown)]


def _answer_fault(
    base: Path, got: dict[tuple[str, str], list[str]], kind: str, place: str
) -> str | None:
    """Why what is written for this place is not an answer, or None."""
    check, *more = got[kind, place]
    if more:
        return "is listed twice"
    if check.startswith((NO, GAP)):
        return None if len(check) >= SHORTEST_REASON else "needs a reason"
    if check.startswith(LIKE):
        other = got.get((kind, check.removeprefix(LIKE)), [NO])[0]
        tested = not other.startswith((NO, GAP, LIKE))
        return None if tested else f"{check} has no test"
    return test_fault(base, check, place)


def faults(base: Path) -> list[str]:
    """Empty when every place has one answer and every named test is there."""
    if not (base / PLACES).exists():
        return []  # the small trees of the self-test; the pytest asks for the file
    got = answers(base)
    out = _unlisted(base, got)
    out += [
        f"{PLACES}: {kind} «{place}» {why}"
        for kind, place in got
        if (why := _answer_fault(base, got, kind, place))
    ]
    for row in rows(base / JOURNEYS):
        out += [
            f"{JOURNEYS}: «{row['journey']}»: {row[side]} does not exist"
            for side in ("browser", "server")
            if not row[side] or not (base / row[side]).is_file()
        ]
    return out


NAMES = {
    "email": "מיילים",
    "whatsapp": "הודעות וואטסאפ",
    "ai": "כלים לסוכני AI",
    "text": "עמודי טקסט",
}


def report(base: Path) -> list[str]:
    """The journeys first, then how many places have a test, and what is open."""
    if not (base / PLACES).exists():
        return []
    journeys = rows(base / JOURNEYS)
    short = [j for j in journeys if j["gap"]]
    out = [
        f"מסלולים חשובים שמכוסים בבדיקה: {len(journeys) - len(short)} מתוך {len(journeys)}.",
        *(f"- חסר: {j['journey']} ({j['gap']})" for j in short),
        "",
        "## אותו נתון בכל מקום",
        "",
        "| סוג | יש בדיקה | פתוח | לא אומר מחיר, שעה או מלאי |",
        "|---|---|---|---|",
    ]
    got = answers(base)
    for kind, name in NAMES.items():
        said = [check[0] for (k, _), check in got.items() if k == kind]
        no = sum(c.startswith(NO) for c in said)
        gap = sum(c.startswith(GAP) for c in said)
        out.append(f"| {name} | {len(said) - no - gap} | {gap} | {no} |")
    gaps: dict[str, list[str]] = {}
    for (_, place), check in got.items():
        if check[0].startswith(GAP):
            gaps.setdefault(check[0].removeprefix(GAP), []).append(place)
    out += ["", *(f"- {why}: {', '.join(at)}" for why, at in gaps.items())]
    return [*out, ""]
