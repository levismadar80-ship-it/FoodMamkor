"""MEH-4467 (Sapir 26/12): the site chat looks up what a visitor asks for —
businesses by product, delivery, diet and kashrut, open group buys,
experiences — and answers from the help page's own questions."""

from datetime import timedelta
from types import SimpleNamespace

import pytest

from app.models.catalog import Product
from app.models.events import GroupBuy
from app.routers import chat
from app.services import chat_shared
from app.services import chat_intent_router as router
from app.services import chat_public_tools as tools
from app.services import chat_site_knowledge as knowledge
from app.services import search_service
from app.services.mcp_directory import site_url
from app.utils.clock import utc_now
from tests._test_experiences__common import _make_experience
from tests.conftest import make_producer, make_user


def _look(tool, **arguments):
    return tools.run_chat_tool(tool, arguments)


def _seller(db, name, product, **fields):
    producer = make_producer(db, name=name, city=fields.pop("city", "חיפה"))
    for key, value in fields.pop("producer", {}).items():
        setattr(producer, key, value)
    db.add(Product(producer_id=producer.id, name=product, price_min=20, **fields))
    db.commit()
    return producer


# ---------- the lookups ----------


def test_a_product_finds_its_seller_and_no_one_else(db):
    seller = _seller(db, "מאפיית הבדיקה", "חלה קלועה")
    _seller(db, "משק הבדיקה", "גבינת עיזים")
    found = _look("search_businesses", query="חלה")
    assert [r["name"] for r in found.data["results"]] == ["מאפיית הבדיקה"]
    page = f"/{seller.slug}" if seller.slug else f"/producer/{seller.id}"
    assert found.pages == {"מאפיית הבדיקה": page}
    assert found.notes == []


def test_a_hidden_test_or_away_business_is_not_found(db):
    _seller(db, "בטיוטה", "חלה קלועה", producer={"status": "pending"})
    _seller(db, "של בדיקה", "חלה קלועה", producer={"is_test": True})
    away = {"availability_state": "on_vacation"}
    _seller(db, "בהפסקה", "חלה קלועה", producer=away)
    assert _look("search_businesses", query="חלה").data["results"] == []


@pytest.mark.parametrize(
    "asked",
    [
        {"query": "חלה", "diet": ["gluten_free"]},
        {"query": "חלה", "allergen_free": ["gluten"]},
        {"query": "חלה ללא גלוטן"},  # the search reads a diet in the words too
    ],
)
def test_a_diet_answer_carries_the_note_that_the_business_declared_it(db, asked):
    _seller(db, "ללא גלוטן", "חלה קלועה", is_gluten_free=True, no_allergens=True)
    _seller(db, "רגילה", "חלה קלועה")
    found = _look("search_businesses", **asked)
    assert [r["name"] for r in found.data["results"]] == ["ללא גלוטן"]
    assert found.notes == [tools.NOTE_DECLARED]


def test_a_corrected_word_is_said(db, monkeypatch):
    seller = _seller(db, "מאפיית הבדיקה", "חלה קלועה")
    monkeypatch.setattr(
        search_service,
        "_spelling_fallback",
        lambda *a: search_service.SearchResult([seller], 1, corrected_query="חלה"),
    )
    found = _look("search_businesses", query="קסקסקס")
    assert found.notes == [tools.NOTE_CORRECTED.format("חלה")]
    assert "corrected_query" not in found.data


def test_no_open_group_buys_and_no_experiences_is_an_empty_answer(db):
    for name in ("search_group_buys", "search_experiences"):
        found = _look(name, query="דבש")
        assert (found.data["total"], found.data["results"]) == (0, [])
        assert (found.notes, found.pages) == ([], {})


def test_an_experience_comes_with_its_own_page_and_its_business(db):
    host = make_producer(db, name="מאפיית הבדיקה")
    host.slug = "test-bakery"
    owner = make_user(db, email="host@example.com")
    owner.producer_id = host.id
    row = _make_experience(db, owner, title="סדנת לחם", status="approved")
    assert _look("search_experiences", query="לחם").pages == {
        "סדנת לחם": f"/experiences/{row.id}",
        "מאפיית הבדיקה": "/test-bakery",
    }


def _buy(db, producer, title, **fields):
    buy = GroupBuy(**{
        "producer_id": producer.id, "title": title, "product_name": "שמן זית",
        "price_per_unit_regular": 50,
        "price_per_unit_group": 40, "unit": "ליטר", "min_participants": 3, "status": "open",
        "deadline": utc_now() + timedelta(days=5), **fields,
    })  # fmt: skip
    db.add(buy)
    db.commit()
    return buy


def test_open_group_buys_come_with_their_page_and_closed_ones_do_not(db):
    host = make_producer(db, name="משק הבדיקה")
    open_buy = _buy(db, host, "שמן מהכפר")
    _buy(db, host, "נסגרה", status="cancelled")
    _buy(db, make_producer(db, status="pending"), "של עסק ממתין")
    found = _look("search_group_buys")
    assert [r["title"] for r in found.data["results"]] == ["שמן מהכפר"]
    assert found.pages["שמן מהכפר"] == f"/group-buys/{open_buy.id}"


def test_words_that_match_nothing_bring_what_is_open_and_say_so(db):
    _buy(db, make_producer(db), "שמן מהכפר")
    # Not «קבוצה»: a word that names the kind is no filter at all (mcp-filters,
    # offer_search._content_words), so it finds every buy without a note.
    found = _look("search_group_buys", query="דבש")
    assert len(found.data["results"]) == 1 and found.notes == [tools.NOTE_ALL]


def test_a_buy_no_one_can_join_is_not_offered():
    rows = [
        {"title": title, "units_left": left, "joins_closed": closed}
        for title, left, closed in (("מלאה", 0, False), ("סגורה", 5, True), ("פתוחה", None, False))
    ]  # fmt: skip
    kept = tools._joinable({"total": 9, "returned": 3, "results": rows})
    assert [r["title"] for r in kept["results"]] == ["פתוחה"]
    assert (kept["total"], kept["returned"]) == (7, 1)


# ---------- the links ----------


def test_a_name_two_pages_share_or_a_foreign_address_is_no_page():
    home = site_url()
    rows = [
        {"name": "משק א", "url": f"{home}a"},
        {"title": "לחם", "url": f"{home}experiences/1", "business": {"name": "משק א", "url": f"{home}a"}},
        {"title": "לחם", "url": f"{home}experiences/2", "business": {"name": "בלי דף", "url": None}},
        {"title": "זר", "url": "https://example.com/x"},
    ]  # fmt: skip
    assert tools._pages({"results": rows}) == {"משק א": "/a"}
    assert tools._pages({"categories": []}) == {}


def test_only_names_the_reply_uses_become_links():
    pages = {"משק א": "/a", "משק ב": "/b"}
    assert tools.links(pages, "יש את משק א.") == [{"text": "משק א", "href": "/a"}]


def _model(monkeypatch, tool, arguments, reply):
    """A stand-in for both model calls: the choice, then the answer."""
    sent = []

    def _create(**kwargs):
        sent.append(kwargs)
        block = (
            SimpleNamespace(type="tool_use", name=tool, input=arguments)
            if "tools" in kwargs
            else SimpleNamespace(type="text", text=reply)
        )
        return SimpleNamespace(stop_reason="end_turn", content=[block])

    fake = SimpleNamespace(messages=SimpleNamespace(create=_create))
    fake.with_options = lambda **_k: fake
    monkeypatch.setattr(chat_shared, "_get_client", lambda: fake)
    return sent


def test_the_chat_answers_with_the_link(client, monkeypatch, db):
    _seller(db, "מאפיית הבדיקה", "חלה קלועה")
    sent = _model(
        monkeypatch,
        "search_businesses",
        {"query": "חלה"},
        "מאפיית הבדיקה מוכרת חלה.",
    )
    out = client.post(
        "/chat", json={"messages": [{"role": "user", "content": "מי מוכר חלה?"}]}
    )
    assert out.status_code == 200, out.text
    (link,) = out.json()["links"]
    assert link["text"] == "מאפיית הבדיקה" and link["href"].startswith("/")
    live = sent[1]["system"][1]["text"]
    assert "מאפיית הבדיקה" in live
    assert link["href"] not in live  # the model never reads an address


@pytest.mark.parametrize("on_page", [False, True])
def test_on_a_business_page_the_choice_knows_it_is_about_one_business(
    client, monkeypatch, db, on_page
):
    seller = _seller(db, "משק הדף", "גבינת עיזים")
    sent = _model(monkeypatch, "get_site_stats", {}, "כן.")
    body = {"messages": [{"role": "user", "content": "יש חלה?"}]}
    if on_page:
        body["producer_id"] = str(seller.id)
    assert client.post("/chat", json=body).status_code == 200
    said = [block["text"] for block in sent[0]["system"]]
    assert (router.ONE_BUSINESS_PROMPT in said) is on_page
    # After the cached block, so it never empties the cache.
    assert router.ONE_BUSINESS_PROMPT not in said[0]


def test_the_sites_notes_stand_outside_the_fence(monkeypatch, db):
    monkeypatch.setattr(
        router, "choose_lookup", lambda *a, **k: router.Lookup("search_events", {})
    )
    monkeypatch.setattr(chat, "_db_query_allowed", lambda _r: True)
    monkeypatch.setattr(
        tools,
        "run_chat_tool",
        lambda *a: tools.ChatAnswer({"results": []}, [tools.NOTE_ALL], {}),
    )
    ask = [{"role": "user", "content": "מי מוכר חלה?"}]
    text = chat._live_data_context(object(), None, ask, db).prompt
    before, inside = text.split("<live_data>\n")
    assert tools.NOTE_ALL in before and tools.NOTE_ALL not in inside


# ---------- the help page's answers ----------


def test_the_help_answers_are_in_the_prompt_and_the_pilot_ones_only_with_it():
    off, on = (knowledge.faq_section(lambda _f, v=v: v) for v in (False, True))
    assert "שתי אי-הגעות" in off and "לבטל את ההזמנה" in off
    assert "הפתעה" not in off and "השריון" not in off
    assert "לבטל את השריון" in on
    assert "(/recommend)" in off
    assert off in chat_shared._base_system_prompt()


def test_a_search_answers_when_an_old_column_differs_from_the_page(db):
    # 29/12: on staging every «who sells…» crashed. The listing shows
    # `pickup_points` from the locations, over the old column's value, and the
    # chat's read-only session tried to save the difference.
    producer = make_producer(db, name="מאפיית הבוקר")
    producer.pickup_points = True
    db.commit()
    # No pickup location, so the page says False.

    found = tools.run_chat_tool("search_businesses", {})

    assert "מאפיית הבוקר" in [row["name"] for row in found.data["results"]]
    db.refresh(producer)
    assert producer.pickup_points is True  # and nothing was written
