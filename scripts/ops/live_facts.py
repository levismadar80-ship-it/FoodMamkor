#!/usr/bin/env python3
"""live_facts.py: does the live site say the same thing about a business everywhere?

    python3 scripts/ops/live_facts.py [--only SLUG]
    python3 scripts/ops/live_facts.py --self-test

Module:   live_facts
Purpose:  The same facts about every live business, asked in four places a
          person or a machine reads them: the AI apps' answer (/api/mcp
          get_business and get_order_menu), the text page (<slug>.md) and the
          data for Google inside the page (JSON-LD). Compared with each other:
          each product's lowest price now, what ran out, the towns, the delivery
          minimum, the order hours, and whether the business is closed.
Why:      (MEH-4821, Sapir 01/01/2027) the tests ask every place about made-up
          businesses. Only the live site has real rows, a real clock and a real
          cache, and nobody compared it after a release.
Touches:  the live site, plain reads only, one at a time with a wait between.
Does NOT: read the words on the drawn page (the e2e specs do), say which of two
          places is right, sign in, send an order, or write anything.
Related:  tests/test_one_answer_everywhere.py (the same question on made-up
          data); docs/ops/recurring-checks.md; .github/workflows/recurring-checks.yml.

A business that saves between two reads looks different for a second, so a
business with a difference is read again after a minute, and only what stays
is reported.

Exit: 0 all the same, 1 a difference, 2 no verdict (the site did not answer, or
too little was compared for a clean answer to mean anything).
"""

from __future__ import annotations

import argparse
import html
import json
import re
import sys
import time
import urllib.error
import urllib.request
from typing import Any

SITE = "https://mehamakor.co.il"
WAIT_SECONDS = 1.5
READ_AGAIN_AFTER = 60
# The text page says a price as the product row does: one price, "from" a
# price, or a lowest and a highest with a dash between them (the first counts).
_SUM = r"(\d[\d,]*(?:\.\d+)?)"
SHEKEL = re.compile(
    rf"{_SUM}(?:\s*\u2013\s*{_SUM})?\s*\u20aa|\u20aa\s*(?P<after>\d[\d,]*(?:\.\d+)?)"
)
SOLD_OUT = "אזל כרגע"
CLOSED = ("בחופשה", "סגור זמנית", "נפתח ב")
MINIMUM = re.compile(r"מינימום\s+(?:\u20aa\s*)?(\d[\d,]*(?:\.\d+)?)")

Facts = dict[str, Any]


def _get(url: str, body: dict[str, Any] | None = None) -> str:
    headers = {
        "user-agent": "mehamakor-live-facts",
        "accept": "application/json, text/event-stream" if body else "*/*",
        "content-type": "application/json",
    }
    data = json.dumps(body).encode() if body else None
    with urllib.request.urlopen(  # noqa: S310 (a fixed https address)
        urllib.request.Request(url, data, headers),  # noqa: S310
        timeout=40,
    ) as answer:
        text = answer.read().decode()
    time.sleep(WAIT_SECONDS)
    return text


def _tool(name: str, slug: str) -> Facts:
    call = {"name": name, "arguments": {"slug": slug}}
    body = {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": call}
    result = json.loads(_get(f"{SITE}/api/mcp", body))["result"]
    return result.get("structuredContent") or json.loads(result["content"][0]["text"])


def _number(text: str) -> float:
    return float(text.replace(",", ""))


def _clean(name: str) -> str:
    return " ".join(name.split())


def _lowest(rows: list[tuple[float | None, bool]]) -> float | None:
    """Sizes that ran out count only when all of them did, as on the page."""
    open_rows = [p for p, there in rows if there and p is not None]
    return min(open_rows or [p for p, _ in rows if p is not None], default=None)


# --- one reader for each place -------------------------------------------------


def from_ai_app(card: Facts) -> Facts:
    prices: dict[str, float | None] = {}
    for p in card["products"]:
        own = (p.get("price") or {}).get("min")
        # A size with no price of its own costs what the product does.
        sizes = [
            (v.get("price_ils", own), v.get("in_stock", True))
            for v in p.get("variants") or []
        ]
        if p.get("sale") and not sizes:
            own = p["sale"]["price_ils"]
        known = any(price is not None for price, _ in sizes)
        prices[_clean(p["name"])] = _lowest(sizes) if known else own
    delivery = card["delivery"]
    return {
        "prices": prices,
        "sold_out": {_clean(p["name"]) for p in card["products"] if p.get("sold_out")},
        "towns": set() if delivery.get("nationwide") else set(delivery["areas"]),
        "minimum": delivery.get("min_order"),
        "order_hours": {
            (w["open"], w["close"])
            for day in (card.get("order_hours") or {}).values()
            for w in day or []
        },
        "closed": bool(
            card.get("on_break_until")
            or card.get("temporarily_closed")
            or card.get("opens_on")
        ),
    }


def from_order_menu(menu: Facts) -> Facts:
    return {
        "prices": {
            _clean(p["name"]): _lowest(
                [(v.get("price_ils"), v["in_stock"]) for v in p.get("variants") or []]
            )
            or p.get("price_ils")
            for p in menu["products"]
        }
    }


def from_text_page(text: str, names: list[str]) -> Facts:
    """`names`: a name may hold «: », so a line is matched by its known name."""
    lines = [
        " ".join(line[2:].split()) for line in text.splitlines() if line[:2] == "- "
    ]
    prices: dict[str, float | None] = {}
    sold_out = set()
    for name in names:
        line = next((x for x in lines if x.startswith(f"{name}: ")), None)
        if line is None:
            continue
        terms = line[len(name) + 2 :].split(" · ")
        found = SHEKEL.search(terms[0])
        prices[name] = _number(found[1] or found["after"]) if found else None
        if SOLD_OUT in terms:
            sold_out.add(name)
    least = MINIMUM.search(text)
    return {
        "prices": prices,
        "sold_out": sold_out,
        "text": text,
        "minimum": _number(least[1]) if least else None,
        "closed": any(word in line for line in lines for word in CLOSED),
    }


def _graph(page: str) -> list[Facts]:
    blocks = re.findall(
        r'<script type="application/ld\+json"[^>]*>(.*?)</script>', page, re.S
    )
    nodes: list[Facts] = []
    for block in blocks:
        data = json.loads(html.unescape(block) if "&quot;" in block else block)
        nodes += data.get("@graph", [data]) if isinstance(data, dict) else data
    return nodes


def from_google_data(page: str, names: list[str]) -> Facts:
    shop = next((n for n in _graph(page) if "#business" in str(n.get("@id"))), None)
    if shop is None:
        raise ValueError("the page has no data about the business")
    rows: dict[str, list[tuple[float | None, bool]]] = {}
    for offer in shop.get("hasOfferCatalog", {}).get("itemListElement", []):
        name = _clean(offer.get("itemOffered", offer)["name"])
        if name not in names:  # a size: «product · size»
            name = next((n for n in names if name.startswith(f"{n} · ")), name)
        price = offer.get("priceSpecification", {}).get("minPrice")
        there = not str(offer.get("availability", "")).endswith("OutOfStock")
        rows.setdefault(name, []).append(
            (None if price is None else float(price), there)
        )
    area = shop.get("areaServed") or []
    week = shop.get("openingHoursSpecification") or []
    return {
        "prices": {name: _lowest(sizes) for name, sizes in rows.items()},
        "sold_out": {n for n, sizes in rows.items() if not any(t for _, t in sizes)},
        "towns": {area} if isinstance(area, str) else set(area),
        # Days with a date are closures; the rest is the ordinary week.
        "says_open": bool(week) and not any("validFrom" in d for d in week),
    }


# --- the comparison ------------------------------------------------------------


def _products(app: Facts, others: list[tuple[str, Facts]]) -> list[str]:
    out = []
    for where, other in others:
        for name, price in other["prices"].items():
            ours = app["prices"].get(name, price)
            if price != ours:
                out.append(f"price of {name}: AI app {ours}, {where} {price}")
        if "sold_out" not in other:
            continue
        seen = app["sold_out"] & set(other["prices"])
        theirs = other["sold_out"] & set(app["prices"])
        if seen != theirs:
            out.append(f"sold out: AI app {sorted(seen)}, {where} {sorted(theirs)}")
    return out


def _delivery(app: Facts, text: Facts, google: Facts) -> list[str]:
    out = []
    if missing := sorted(t for t in app["towns"] if t not in text["text"]):
        out.append(f"towns not on the text page: {missing}")
    if google["towns"] and (missing := sorted(app["towns"] - google["towns"])):
        out.append(f"towns Google is not told: {missing}")
    if app["minimum"] not in (None, text["minimum"]):
        ours, theirs = app["minimum"], text["minimum"]
        out.append(f"delivery minimum: AI app {ours}, text page {theirs}")
    return out


def _hours(app: Facts, text: Facts, google: Facts) -> list[str]:
    out = [
        f"order hours {start} to {end} are not on the text page"
        for start, end in sorted(app["order_hours"])
        if not re.search(rf"{start}\D{{1,5}}{end}", text["text"])
    ]
    if app["closed"] != text["closed"]:
        out.append(f"closed now: AI app {app['closed']}, text page {text['closed']}")
    if app["closed"] and google["says_open"]:
        out.append("closed now, and Google gets the ordinary week")
    return out


def differences(
    app: Facts, text: Facts, google: Facts, menu: Facts | None
) -> list[str]:
    others = [("text page", text), ("Google", google)]
    others += [("order menu", menu)] if menu else []
    return [
        *_products(app, others),
        *_delivery(app, text, google),
        *_hours(app, text, google),
    ]


def read(slug: str) -> tuple[list[str], int]:
    """(what differs, how many prices were compared)."""
    card = _tool("get_business", slug)
    app = from_ai_app(card)
    names = sorted(app["prices"], key=len, reverse=True)
    text = from_text_page(_get(f"{SITE}/{slug}.md"), names)
    google = from_google_data(_get(f"{SITE}/{slug}"), names)
    menu = (
        from_order_menu(_tool("get_order_menu", slug)) if card["takes_orders"] else None
    )
    return differences(app, text, google, menu), len(
        set(names) & (set(text["prices"]) | set(google["prices"]))
    )


def run(only: str | None) -> int:
    try:
        slugs = [p["slug"] for p in json.loads(_get(f"{SITE}/api/producers?limit=100"))]
    except (OSError, ValueError, KeyError) as error:
        print(f"no verdict: the list of businesses did not load ({error})")
        return 2
    slugs = [s for s in slugs if only in (None, s)]
    found: dict[str, list[str]] = {}
    silent, prices = [], 0
    for slug in slugs:
        try:
            out, compared = read(slug)
            if out:
                time.sleep(READ_AGAIN_AFTER)
                again, _ = read(slug)
                out = [line for line in out if line in again]
        except (OSError, ValueError, KeyError) as error:
            silent.append(f"{slug}: {type(error).__name__} {error}")
            continue
        prices += compared
        if out:
            found[slug] = out
    print(
        f"{len(slugs)} businesses, {prices} prices compared, {len(found)} with a difference"
    )
    for slug, lines in found.items():
        print("\n".join([f"\n{slug}", *(f"- {line}" for line in lines)]))
    if silent:
        print("\n".join(["\nnot read:", *silent]))
    if found:
        return 1
    return 2 if silent or not slugs or not prices else 0


def self_test() -> int:
    """One made-up business: the same everywhere, then one fact wrong at a time."""
    card: Facts = {
        "takes_orders": True,
        "products": [
            {
                "name": "לחם: כוסמין",
                "price": {"min": 30.0},
                "sale": {"price_ils": 25.0},
            },
            {
                "name": "עוגה",
                "price": {"min": 60.0},
                "variants": [
                    {"price_ils": 60.0, "in_stock": False},
                    {"price_ils": 90.0, "in_stock": True},
                ],
            },
            {"name": "חלה", "price": {"min": 20.0}, "sold_out": True},
            {"name": "מגש", "price": None},
            {
                "name": "שמן",
                "price": {"min": 60.0},
                "variants": [{}, {"price_ils": 1750.0}],
            },
        ],
        "delivery": {"areas": ["חיפה", "עכו"], "min_order": 120.0},
        "order_hours": {
            "sunday": [{"open": "09:00", "close": "18:00"}],
            "friday": None,
        },
    }
    text = """# מאפייה
- ימי הזמנות: א׳ 09:00–18:00
- משלוח: 20 ₪ · מינימום 120 ₪
- חיפה, עכו
- לחם: כוסמין: 25 ₪ (עד 5.1) · עם 3 סוגי קמח
- עוגה: מ-90 ₪ · קטנה 60 ₪ (אזל כרגע), גדולה 90 ₪
- חלה: 20 ₪ · אזל כרגע
- מגש: מחיר בפנייה
- שמן: 60\u20131,750 ₪ · ליטר 60 ₪
"""

    def offer(name: str, price: str | None, there: bool = True) -> Facts:
        out: Facts = {"itemOffered": {"name": name}}
        if price:
            out["priceSpecification"] = {"minPrice": price}
        return (
            out if there else {**out, "availability": "https://schema.org/OutOfStock"}
        )

    week = [{"dayOfWeek": "Sunday", "opens": "09:00", "closes": "18:00"}]
    shop: Facts = {
        "@id": "x#business",
        "areaServed": ["חיפה", "עכו"],
        "openingHoursSpecification": week,
        "hasOfferCatalog": {
            "itemListElement": [
                offer("לחם: כוסמין", "25"),
                offer("עוגה · קטנה", "60", there=False),
                offer("עוגה · גדולה", "90"),
                offer("חלה", "20", there=False),
                {"name": "מגש"},
            ]
        },
    }
    menu = {"products": [{"name": "לחם: כוסמין", "price_ils": 25.0}]}

    def ask(
        card: Facts = card, text: str = text, shop: Facts = shop, menu: Facts = menu
    ) -> list[str]:
        app = from_ai_app(card)
        names = sorted(app["prices"], key=len, reverse=True)
        page = f'<script type="application/ld+json">{json.dumps({"@graph": [shop]})}</script>'
        return differences(
            app,
            from_text_page(text, names),
            from_google_data(page, names),
            from_order_menu(menu),
        )

    closed = {**card, "temporarily_closed": True}
    shut = text + "- סגור זמנית\n"
    cases: list[tuple[str, list[str], str | None]] = [
        ("all the same", ask(), None),
        (
            "old price on the text page",
            ask(text=text.replace("25 ₪", "30 ₪")),
            "price of",
        ),
        (
            "old price in the order menu",
            ask(menu={"products": [{"name": "עוגה", "price_ils": 60.0}]}),
            "order menu",
        ),
        (
            "a sale Google missed",
            ask(shop=json.loads(json.dumps(shop).replace('"25"', '"30"'))),
            "Google",
        ),
        (
            "sold out not said",
            ask(text=text.replace("20 ₪ · אזל כרגע", "20 ₪")),
            "sold out",
        ),
        ("a town left out", ask(text=text.replace(", עכו", "")), "towns not"),
        (
            "a town Google lacks",
            ask(shop={**shop, "areaServed": ["חיפה"]}),
            "towns Google",
        ),
        (
            "another minimum",
            ask(text=text.replace("מינימום 120", "מינימום 100")),
            "minimum",
        ),
        ("other hours", ask(text=text.replace("18:00", "17:00")), "order hours"),
        (
            "closed, and the text page does not say",
            ask(card=closed, shop={**shop, "openingHoursSpecification": []}),
            "closed now: AI",
        ),
        (
            "closed, and Google gets the week",
            ask(card=closed, text=shut),
            "ordinary week",
        ),
        (
            "closed everywhere",
            ask(card=closed, text=shut, shop={**shop, "openingHoursSpecification": []}),
            None,
        ),
    ]
    bad = [
        f"{name}: wanted {want or 'nothing'}, got {got}"
        for name, got, want in cases
        if (bool(got) if want is None else len(got) != 1 or want not in got[0])
    ]
    print("\n".join(bad) or f"live_facts self-test: {len(cases)} cases passed")
    return 1 if bad else 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Compare the live site with itself.")
    parser.add_argument("--only", help="one business, by its slug")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    sys.exit(self_test() if args.self_test else run(args.only))
