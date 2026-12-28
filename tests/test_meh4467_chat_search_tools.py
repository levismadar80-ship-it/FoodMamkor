"""MEH-4467 (Sapir 26/12): the site chat looks up what a visitor asks for —
businesses by product, delivery, diet and kashrut, open group buys,
experiences — and answers from the help page's own questions."""

import json
from datetime import timedelta
from types import SimpleNamespace

import pytest

from app.models.catalog import Product
from app.models.events import GroupBuy
from app.models import SearchQuery
from app.routers import chat
from app.services import chat_intent_router as router
from app.services import chat_search_tools as tools
from app.services import chat_site_knowledge as knowledge
from app.services import search_service
from app.services.chat_db_tools import ChatDbToolError
from app.utils.clock import utc_now
from tests._test_experiences__common import _make_experience
from tests.conftest import make_producer, make_user


def _asked(tool, **params):
    base = {
        "route": "db_query", "tool": tool, "city": None, "category_slug": None,
        "limit": None, "query": None, "need": "none", "delivery": False,
        "others": False,
    }  # fmt: skip
    return router.decision_from_parsed({**base, **params}, set())


def _seller(db, name, product, **fields):
    producer = make_producer(db, name=name, city=fields.pop("city", "חיפה"))
    for key, value in fields.pop("producer", {}).items():
        setattr(producer, key, value)
    db.add(Product(producer_id=producer.id, name=product, price_min=20, **fields))
    db.commit()
    return producer


# ---------- what the classifier may ask ----------


@pytest.mark.parametrize(
    ("asked", "params"),
    [
        ({"query": " חלה ", "city": "חיפה"}, {"query": "חלה", "city": "חיפה"}),
        ({"need": "gluten_free"}, {"need": "gluten_free"}),
        ({"city": "חיפה", "delivery": True}, {"city": "חיפה", "delivery": True}),
        ({"query": "חלה", "need": "x"}, {"query": "חלה"}),
    ],
)
def test_business_search_keeps_only_what_was_asked(asked, params):
    decision = _asked("find_businesses", **asked)
    assert (decision.route, decision.params) == ("db_query", params)


def test_business_search_with_nothing_asked_is_freeform():
    assert _asked("find_businesses") is router.FREEFORM


def test_open_group_buys_need_no_words():
    assert _asked("list_open_group_buys").params == {}
    assert _asked("list_experiences", city="חיפה").params == {"city": "חיפה"}


# ---------- the lookups ----------


def test_a_product_finds_its_seller_and_no_one_else(db):
    seller = _seller(db, "מאפיית הבדיקה", "חלה קלועה")
    _seller(db, "משק הבדיקה", "גבינת עיזים")
    found = tools.run_search_tool("find_businesses", {"query": "חלה"})
    assert [r["name"] for r in found["results"]] == ["מאפיית הבדיקה"]
    assert found["results"][0]["path"] in (f"/{seller.slug}", f"/producer/{seller.id}")
    assert found["notes"] == []


def test_a_hidden_test_or_away_business_is_not_found(db):
    _seller(db, "בטיוטה", "חלה קלועה", producer={"status": "pending"})
    _seller(db, "של בדיקה", "חלה קלועה", producer={"is_test": True})
    away = {"availability_state": "on_vacation"}
    _seller(db, "בהפסקה", "חלה קלועה", producer=away)
    assert tools.run_search_tool("find_businesses", {"query": "חלה"})["results"] == []


def test_a_diet_answer_carries_the_note_that_the_business_declared_it(db):
    _seller(db, "ללא גלוטן", "חלה קלועה", is_gluten_free=True)
    _seller(db, "רגילה", "חלה קלועה")
    found = tools.run_search_tool(
        "find_businesses", {"query": "חלה", "need": "gluten_free"}
    )
    assert [r["name"] for r in found["results"]] == ["ללא גלוטן"]
    assert tools.NOTE_DECLARED in found["notes"]


def test_the_visitors_words_are_not_kept(db):
    tools.run_search_tool("find_businesses", {"query": "משהו שאין"})
    assert db.query(SearchQuery).count() == 0


def test_a_business_row_has_no_contact_details(db):
    _seller(db, "מאפיית הבדיקה", "חלה קלועה", producer={"phone": "0521234567"})
    found = tools.run_search_tool("find_businesses", {"query": "חלה"})
    assert "0521234567" not in json.dumps(found, ensure_ascii=False, default=str)


def test_no_open_group_buys_and_no_experiences_is_an_empty_answer(db):
    for name in ("list_open_group_buys", "list_experiences"):
        assert tools.run_search_tool(name, {}) == {
            "count": 0, "notes": [], "results": [],
        }  # fmt: skip


def test_an_experience_comes_with_its_own_page(db):
    host = make_producer(db, name="מאפיית הבדיקה")
    owner = make_user(db, email="host@example.com")
    owner.producer_id = host.id
    row = _make_experience(db, owner, title="סדנת לחם", status="approved")
    (found,) = tools.run_search_tool("list_experiences", {"query": "לחם"})["results"]
    assert (found["title"], found["path"]) == ("סדנת לחם", f"/experiences/{row.id}")
    assert found["business"] == "מאפיית הבדיקה"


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
    (found,) = tools.run_search_tool("list_open_group_buys", {})["results"]
    assert (found["title"], found["path"]) == (
        "שמן מהכפר", f"/group-buys/{open_buy.id}",
    )  # fmt: skip


def test_words_that_match_nothing_bring_what_is_open_and_say_so(db):
    _buy(db, make_producer(db), "שמן מהכפר")
    # Not «קבוצה»: a word that names the kind is no filter at all (mcp-filters,
    # offer_search._content_words), so it finds every buy without a note.
    found = tools.run_search_tool("list_open_group_buys", {"query": "דבש"})
    assert len(found["results"]) == 1 and found["notes"] == [tools.NOTE_ALL]


def test_a_buy_no_one_can_join_is_not_offered():
    rows = [
        {**dict.fromkeys(tools._GROUP_BUY_FIELDS), "title": title, "url": None,
         "business": {"name": "x"}, "units_left": left, "joins_closed": closed}
        for title, left, closed in (("מלאה", 0, False), ("סגורה", 5, True), ("פתוחה", None, False))
    ]  # fmt: skip
    found = tools._activity(
        None, lambda *_: {"total": 3, "results": rows}, {}, tools._GROUP_BUY_FIELDS
    )
    assert (found["count"], [r["title"] for r in found["results"]]) == (1, ["פתוחה"])


def test_the_chat_never_sends_the_words_to_another_ai(db, monkeypatch):
    for step in ("_semantic_fallback", "_llm_fallback"):
        monkeypatch.setattr(search_service, step, lambda *a: pytest.fail("sent out"))
    assert (
        tools.run_search_tool("find_businesses", {"query": "קסקסקס"})["results"] == []
    )


def test_a_diet_written_in_the_words_gets_the_note_too(db):
    _seller(db, "מאפיית הבדיקה", "חלה קלועה", is_gluten_free=True)
    found = tools.run_search_tool("find_businesses", {"query": "חלה ללא גלוטן"})
    assert tools.NOTE_DECLARED in found["notes"] and len(found["results"]) == 1


def test_a_failure_or_an_unknown_tool_is_a_tool_error(monkeypatch):
    with pytest.raises(ChatDbToolError):
        tools.run_search_tool("get_site_stats", {})
    monkeypatch.setattr(tools, "SessionLocal", lambda: 1 / 0)
    with pytest.raises(ChatDbToolError):
        tools.run_search_tool("find_businesses", {"query": "חלה"})


# ---------- the links ----------


def test_only_names_the_reply_uses_become_links():
    result = {"results": [
        {"name": "משק א", "path": "/a"}, {"name": "משק ב", "path": "/b"},
        {"title": "סדנת לחם", "path": "/experiences/1"},
        {"name": "ישן", "slug": "old"}, {"name": "בלי דף", "path": None},
    ]}  # fmt: skip
    reply = "יש את משק א, סדנת לחם, ישן ובלי דף."
    assert tools.links(result, reply) == [
        {"text": "משק א", "href": "/a"},
        {"text": "סדנת לחם", "href": "/experiences/1"},
        {"text": "ישן", "href": "/old"},
    ]
    assert tools.links({}, reply) == []
    twins = [{"title": "לחם", "path": "/experiences/1"}, {"title": "לחם", "path": "/experiences/2"}]  # fmt: skip
    assert tools.links({"results": twins}, "יש לחם") == []


def test_the_chat_answers_with_the_link(client, monkeypatch, db):
    _seller(db, "מאפיית הבדיקה", "חלה קלועה")
    sent = {}

    def _create(**kwargs):
        sent.update(kwargs)
        return SimpleNamespace(
            stop_reason="end_turn",
            content=[SimpleNamespace(type="text", text="מאפיית הבדיקה מוכרת חלה.")],
        )

    fake = SimpleNamespace(messages=SimpleNamespace(create=_create))
    monkeypatch.setattr(chat, "_get_client", lambda: fake)
    monkeypatch.setattr(
        chat.chat_intent_router, "classify",
        lambda *a: _asked("find_businesses", query="חלה"),
    )  # fmt: skip
    out = client.post(
        "/chat", json={"messages": [{"role": "user", "content": "מי מוכר חלה?"}]}
    )
    assert out.status_code == 200, out.text
    (link,) = out.json()["links"]
    assert link["text"] == "מאפיית הבדיקה" and link["href"].startswith("/")
    assert "מאפיית הבדיקה" in sent["system"][1]["text"]


@pytest.mark.parametrize("others", [False, True])
def test_on_a_business_page_only_a_question_about_others_is_a_search(
    client, monkeypatch, db, others
):
    seller = _seller(db, "משק הדף", "גבינת עיזים")
    monkeypatch.setattr(
        chat.chat_intent_router, "classify",
        lambda *a: _asked("find_businesses", query="חלה", others=others),
    )  # fmt: skip
    ran = []
    monkeypatch.setattr(
        tools, "run_search_tool", lambda *a: ran.append(a) or {"results": []}
    )
    reply = SimpleNamespace(
        stop_reason="end_turn", content=[SimpleNamespace(type="text", text="כן.")]
    )
    fake = SimpleNamespace(messages=SimpleNamespace(create=lambda **k: reply))
    monkeypatch.setattr(chat, "_get_client", lambda: fake)
    out = client.post("/chat", json={
        "messages": [{"role": "user", "content": "יש חלה?"}],
        "producer_id": str(seller.id),
    })  # fmt: skip
    assert out.status_code == 200, out.text
    assert bool(ran) is others


def test_the_sites_notes_stand_outside_the_fence(monkeypatch):
    monkeypatch.setattr(
        chat.chat_intent_router, "classify",
        lambda *a: _asked("find_businesses", query="חלה"),
    )  # fmt: skip
    monkeypatch.setattr(chat, "_db_query_allowed", lambda _r: True)
    monkeypatch.setattr(chat.chat_db_tools, "list_category_slugs", lambda: [])
    monkeypatch.setattr(
        tools, "run_search_tool", lambda *a: {"results": [], "notes": [tools.NOTE_ALL]}
    )
    ask = [{"role": "user", "content": "מי מוכר חלה?"}]
    text = chat._live_data_context(object(), None, ask)
    before, inside = text.split("<live_data>\n")
    assert tools.NOTE_ALL in before and "notes" not in inside


# ---------- the help page's answers ----------


def test_the_help_answers_are_in_the_prompt_and_the_pilot_ones_only_with_it():
    off, on = (knowledge.faq_section(lambda _f, v=v: v) for v in (False, True))
    assert "שתי אי-הגעות" in off and "לבטל את ההזמנה" in off
    assert "הפתעה" not in off and "השריון" not in off
    assert "לבטל את השריון" in on
    assert "(/recommend)" in off
    assert off in chat._base_system_prompt()
