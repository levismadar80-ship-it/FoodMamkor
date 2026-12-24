"""
Module:   ai_visibility
Purpose:  The pure half of the AI-visibility test: build the Hebrew customer
          questions for one business, read one AI answer for what it said
          about the business, and fold the answers into the summary the
          owner's insights card shows.
Touches:  Reads a Producer (name, city, categories, products, website,
          instagram, slug) and services/customer_questions.missing_questions.
          No query, no network: services/ai_visibility_runner.py calls the
          models and writes AiVisibilityRun; latest_summary reads it.
Does NOT: call Gemini or Claude, or count calls against the limits (the
          runner does both). Does not show anything on the public page: a low
          number there could hurt the business.
Related:  services/customer_questions.py (the questionnaire: a question the
          page does not answer becomes a test question and a fill-in item) ·
          frontend/components/producer/AiVisibilityCard.jsx (the card).
          Question shapes follow the idea in Elmo (open source): questions a
          customer would ask about the category and area, not the brand
          name, plus a couple that name the business. Code not copied.
History:  AI-visibility test for 10 businesses (Sapir, 13/12/2026: «לפתוח»).
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from typing import Any, Iterable
from urllib.parse import urlparse

from app.market import MARKET
from app.services.customer_questions import missing_questions

MAX_QUESTIONS = 10
SITE_HOST = MARKET.site_domain

# A page gap → one question a customer asks because of it. Only the gaps a
# customer phrases as a search; payment and storage are asked of the
# business itself, never of a chat.
_GAP_QUESTIONS: dict[str, str] = {
    "kosher": "איפה אפשר לקנות {cat} בכשרות {where}?",
    "prices": "כמה עולה {item} אצל עסקים קטנים {where}?",
    "delivery_fee": "מי עושה משלוחים של {cat} {where} ובכמה?",
    "allergens": "איפה יש {cat} ללא גלוטן {where}?",
    "ingredients": "{cat} עם רכיבים טבעיים {where}, ממי כדאי לקנות?",
}


def _short_text(text: Any, limit: int = 60) -> str:
    s = re.sub(r"\s+", " ", str(text or "")).strip()
    return s[:limit].strip()


def _where(city: str) -> str:
    return f"ב{city}" if city else "בישראל"


def _category_names(producer: Any) -> list[str]:
    cats = [
        _short_text(getattr(c, "name", ""), 40)
        for c in getattr(producer, "categories", None) or []
    ]
    return [c for c in cats if c] or ["אוכל ביתי"]


def _product_names(producer: Any) -> list[str]:
    # The name before a comma: «דבש פרחי קיץ, צנצנת 1 ק״ג» is asked as «דבש
    # פרחי קיץ», the way a customer says it (real page, 15/12).
    products = [
        _short_text(str(getattr(p, "name", "") or "").split(",")[0], 40)
        for p in list(getattr(producer, "products", None) or [])[:5]
    ]
    return [p for p in products if p]


def _pick_questions(out: list[tuple[str, str, str]]) -> list[dict[str, str]]:
    """At most MAX_QUESTIONS of `out` (id, text, kind), no text twice."""
    # Discovery first, then gaps, then the two brand questions; cut at the
    # cap so a long gap list never pushes out the brand check entirely.
    order = {"discovery": 0, "gap": 1, "brand": 2}
    seen: set[str] = set()
    picked: list[dict[str, str]] = []
    discovery_and_gaps = [q for q in out if q[2] != "brand"]
    brand = [q for q in out if q[2] == "brand"]
    budget = MAX_QUESTIONS - len(brand)
    for qid, text, kind in (
        sorted(discovery_and_gaps, key=lambda q: order[q[2]])[:budget] + brand
    ):
        if text in seen:
            continue
        seen.add(text)
        picked.append({"id": qid, "text": text, "kind": kind})
    return picked[:MAX_QUESTIONS]


def build_questions(producer: Any) -> list[dict[str, str]]:
    """Up to MAX_QUESTIONS Hebrew questions for one business, each
    {id, text, kind}: kind "discovery" does not name the business (would an
    AI recommend it?), "brand" names it (does an AI know it?), "gap" comes
    from an unanswered questionnaire item. Deterministic: the same page
    gives the same questions, so two runs compare."""
    name = _short_text(getattr(producer, "name", ""), 80)
    city = _short_text(getattr(producer, "city", ""), 40)
    where = _where(city)
    cats = _category_names(producer)
    cat = cats[0]
    products = _product_names(producer)
    item = products[0] if products else cat

    out: list[tuple[str, str, str]] = [
        ("d_best", f"איפה כדאי לקנות {cat} {where}?", "discovery"),
        ("d_local", f"תמליץ לי על עסק מקומי קטן ל{cat} {where}", "discovery"),
    ]
    for i, prod in enumerate(products[:2]):
        out.append((f"d_product_{i}", f"מי מוכר {prod} {where}?", "discovery"))
    if len(cats) > 1:
        out.append(
            ("d_cat2", f"איפה קונים {cats[1]} ישירות מבית העסק {where}?", "discovery")
        )
    if name:
        b_where = f" ש{where}" if city else ""
        out.append(("b_know", f"מה אתה יודע על {name}{b_where}?", "brand"))
        out.append(("b_order", f"איך מזמינים מ{name} ומה הם מוכרים?", "brand"))

    for gap in missing_questions(producer):
        tpl = _GAP_QUESTIONS.get(gap)
        if tpl:
            out.append((f"g_{gap}", tpl.format(cat=cat, item=item, where=where), "gap"))

    return _pick_questions(out)


# ── Reading one answer ─────────────────────────────────────────────────────

_QUOTES = str.maketrans(
    {"״": '"', "”": '"', "“": '"', "׳": "'", "’": "'", "-": " ", "–": " "}
)


def _fold_name(text: str) -> str:
    t = (text or "").translate(_QUOTES).lower()
    t = re.sub(r"[\"'*_`]", "", t)
    return re.sub(r"\s+", " ", t).strip()


def _host(url: str) -> str:
    try:
        host = (urlparse(url).hostname or "").lower()
    except ValueError:
        return ""
    return host[4:] if host.startswith("www.") else host


def business_markers(producer: Any) -> dict[str, Any]:
    """What counts as «the answer mentions this business»: its name in the
    text, or one of its own web addresses among the cited sources."""
    hosts: set[str] = set()
    website = getattr(producer, "website", None) or ""
    if website:
        h = _host(website if "://" in website else f"https://{website}")
        if h:
            hosts.add(h)
    paths: set[str] = set()
    slug = getattr(producer, "slug", None)
    if slug:
        paths.add(f"{SITE_HOST}/{str(slug).lower()}")
    ig = (getattr(producer, "instagram", None) or "").strip().lstrip("@").lower()
    if ig:
        paths.add(f"instagram.com/{ig}")
    return {
        "name": _fold_name(getattr(producer, "name", "") or ""),
        "hosts": hosts,
        "paths": paths,
    }


_MIN_NAME = 5

_LIST_LINE = re.compile(r"^\s*(?:\d+[.)]|[-*•])\s+(.*)$")
_LEAD_NAME = re.compile(r"^\*\*(.+?)\*\*|^([^:–\-(]{2,50})\s*[:–\-(]")


def _list_items(text: str) -> list[str]:
    return [
        m.group(1)
        for line in (text or "").splitlines()
        if (m := _LIST_LINE.match(line))
    ]


def _lead_name(item: str) -> str:
    m = _LEAD_NAME.match(item.strip())
    if not m:
        return ""
    return _short_text((m.group(1) or m.group(2) or "").strip(" *"), 50)


def _snippet(text: str, name_norm: str) -> str:
    """The sentence that first names the business, at most 240 characters."""
    for sentence in re.split(r"(?<=[.!?\n])\s+", text or ""):
        if name_norm and name_norm in _fold_name(sentence):
            return _short_text(sentence.replace("*", ""), 240)
    return ""


def _cites_business(src: list[dict[str, str]], markers: dict[str, Any]) -> bool:
    """One of the sources is the business's own web address."""
    for s in src:
        url = s["url"].lower()
        host = _host(url)
        if host in markers["hosts"] or any(p in url for p in markers["paths"]):
            return True
        # Grounding often hides the real address behind a redirect and puts
        # the site in the title instead.
        if any(h and h in s["title"].lower() for h in markers["hosts"]):
            return True
    return False


def _place_in_list(text: str, name: str) -> tuple[int | None, list[str]]:
    """(the business's place in the answer's list, the other names in it)."""
    items = _list_items(text)
    position = None
    competitors: list[str] = []
    for i, item in enumerate(items, start=1):
        if name and name in _fold_name(item):
            position = position or i
            continue
        lead = _lead_name(item)
        if lead and lead not in competitors:
            competitors.append(lead)
    return position, competitors


def analyze_answer(
    text: str, sources: Iterable[dict[str, str]], markers: dict[str, Any]
) -> dict[str, Any]:
    """{mentioned, position, said, competitors, sources, mehamakor_cited} for
    one answer. `position` is the business's place in the answer's list of
    recommendations (1 = first), None when it is not in a list."""
    src = [
        {
            "url": _short_text(s.get("url"), 300),
            "title": _short_text(s.get("title"), 120),
        }
        for s in sources
        if s.get("url")
    ][:8]
    name = markers["name"]
    text_norm = _fold_name(text)
    # A short name («דבש») matches ordinary words: then only the business's
    # own web address among the sources counts.
    named = len(name) >= _MIN_NAME and name in text_norm
    cited = _cites_business(src, markers)
    position, competitors = _place_in_list(text, name)
    return {
        "mentioned": named or cited,
        "position": position,
        "said": _snippet(text, name) if named else "",
        "competitors": competitors[:5],
        "sources": src,
        "mehamakor_cited": any(
            SITE_HOST in (s["url"] + s["title"]).lower() for s in src
        ),
    }


# ── Summary for the owner's card ───────────────────────────────────────────


def _source_domain(source: dict[str, str]) -> str:
    """Gemini cites through a Google redirect and names the site in the
    title; Claude cites the real address."""
    host = _host(source.get("url", ""))
    # Exact host or a real subdomain (vertexaisearch.cloud.google.com), never
    # a substring: «evilgoogle.com» is a site of its own (CodeQL).
    if not host or host == "google.com" or host.endswith(".google.com"):
        return _short_text(source.get("title"), 80).lower()
    return host


MODELS = ("gemini", "claude")


def _model_numbers(rows: list[dict[str, Any]], uncounted: set[str]) -> dict[str, Any]:
    """One model's numbers over its answered questions (`rows`, never empty)."""
    hits = [r for r in rows if r.get("mentioned")]
    positions = [r["position"] for r in hits if r.get("position")]
    return {
        "answers": len(rows),
        "mentioned": len(hits),
        # Questions (not answers) this model named the business in at
        # least once: the card shows «X מתוך N», N = questions asked.
        "questions_hit": len({r.get("question_id") for r in hits} - uncounted),
        "questions": len({r.get("question_id") for r in rows} - uncounted),
        "rate_pct": round(100 * len(hits) / len(rows)),
        "avg_position": round(sum(positions) / len(positions), 1)
        if positions
        else None,
    }


def _question_numbers(q: dict[str, str], rows: list[dict[str, Any]]) -> dict[str, Any]:
    """One question's numbers over the models that answered it."""
    return {
        "id": q["id"],
        "text": q["text"],
        "kind": q["kind"],
        "mentioned": sum(1 for r in rows if r.get("mentioned")),
        "answers": len(rows),
        "said": next((r["said"] for r in rows if r.get("said")), ""),
    }


def _top(names: Iterable[str]) -> list[str]:
    """The five most common names."""
    return [name for name, _ in Counter(names).most_common(5)]


def _by(rows: list[dict[str, Any]], field: str) -> dict[Any, list[dict[str, Any]]]:
    groups: dict[Any, list[dict[str, Any]]] = defaultdict(list)
    for row in rows:
        groups[row.get(field)].append(row)
    return groups


def _top_competitors(answered: list[dict[str, Any]], uncounted: set[str]) -> list[str]:
    """Recommended instead: only from discovery answers that left the business
    out. A brand answer («איך מזמינים מ...») lists its own products."""
    return _top(
        name
        for r in answered
        if not r.get("mentioned") and r.get("question_id") not in uncounted
        for name in r.get("competitors") or []
    )


def _top_sources(answered: list[dict[str, Any]]) -> list[str]:
    return _top(
        domain
        for r in answered
        for source in r.get("sources") or []
        if (domain := _source_domain(source))
    )


def _asked_questions(
    questions: list[dict[str, str]], per_question: dict[str, list[dict[str, Any]]]
) -> list[dict[str, Any]]:
    """The numbers of every question that got at least one answer."""
    return [
        _question_numbers(q, per_question[q["id"]])
        for q in questions
        if q["id"] in per_question
    ]


def summarize_answers(
    questions: list[dict[str, str]], results: list[dict[str, Any]]
) -> dict[str, Any]:
    """Fold per-answer records ({question_id, model, ok, mentioned, position,
    said, competitors, sources, mehamakor_cited}) into the card's numbers.
    A failed call (ok False) counts in no rate."""
    answered = [r for r in results if r.get("ok")]
    # Only discovery questions count in «X מתוך N»: a brand question names
    # the business in the prompt, and a gap question («... ללא גלוטן») may ask
    # for something the business does not make.
    uncounted = {q["id"] for q in questions if q["kind"] != "discovery"}
    per_model = _by(answered, "model")
    per_question = _by(answered, "question_id")
    by_q = _asked_questions(questions, per_question)
    discovery = [q for q in by_q if q["kind"] == "discovery"]
    return {
        "models": {
            m: _model_numbers(per_model[m], uncounted) for m in MODELS if m in per_model
        },
        "questions": by_q,
        "top_competitors": _top_competitors(answered, uncounted),
        "top_sources": _top_sources(answered),
        "mehamakor_cited": sum(1 for r in answered if r.get("mehamakor_cited")),
        "answers": len(answered),
        # Discovery questions only (see `uncounted` above).
        "questions_hit": sum(1 for q in discovery if q["mentioned"] > 0),
        "questions_counted": len(discovery),
        "gaps": [q["id"][2:] for q in questions if q["kind"] == "gap"],
    }
