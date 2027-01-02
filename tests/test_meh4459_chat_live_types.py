"""MEH-4459: the site chat names the live top categories, not a fixed list.

The prompt used to say «בשר במרעה, לחם מחמצת, גבינות, ירקות אורגניים» whatever
the catalog held. Runs the real prompt builder against the test database.
"""

import pytest
from sqlalchemy import text

from app.models import Producer
from app.routers import chat
from app.services import chat_shared
from app.services import top_categories
from app.services.top_categories import rank_category_names
from tests.conftest import make_category, make_producer


@pytest.fixture(autouse=True)
def _fresh_cache():
    top_categories.clear_cache()
    yield
    top_categories.clear_cache()


def test_rank_orders_by_count_then_slug_and_drops_empty():
    rows = [("b", "בי", 2), ("a", "איי", 2), ("c", "סי", 5), ("d", "די", 0), ("e", "אי", 1)]
    assert rank_category_names(rows, 3) == ["סי", "איי", "בי"]


def test_the_anchor_is_in_the_prompt():
    # If someone edits the intro sentence, the swap would silently stop.
    assert f": {chat_shared.TYPES_FALLBACK} ועוד." in chat_shared.SYSTEM_PROMPT


def test_prompt_names_the_live_categories(db):
    honey = make_category(db, name="דבש בדיקה")
    cakes = make_category(db, name="עוגות בדיקה")
    hidden = make_category(db, name="מוסתר בדיקה")
    for i in range(6):
        make_producer(db, name=f"כוורת {i}", category=honey)
    for i in range(5):
        make_producer(db, name=f"קונדיטוריה {i}", category=cakes)
    # Not live: pending, an organizer, a seeded test row. 9 of them would
    # outrank both categories if the filter let them through.
    for i in range(3):
        make_producer(db, name=f"ממתין {i}", category=hidden, status="pending")
        org = make_producer(db, name=f"מארגן {i}", category=hidden)
        org.kind = "organizer"
        test_row = make_producer(db, name=f"בדיקה {i}", category=hidden)
        test_row.is_test = True
    db.flush()

    prompt = chat_shared._base_system_prompt(db)
    assert ": דבש בדיקה, עוגות בדיקה" in prompt
    assert "מוסתר בדיקה" not in prompt
    assert chat_shared.TYPES_FALLBACK not in prompt


def test_nothing_live_keeps_the_hand_list(db):
    db.query(Producer).update({Producer.status: "pending"})
    db.flush()
    assert chat_shared.TYPES_FALLBACK in chat_shared._base_system_prompt(db)
    assert chat_shared.TYPES_FALLBACK in chat_shared._base_system_prompt()


def test_a_failed_count_keeps_the_hand_list_and_the_session(db, monkeypatch):
    def boom(_db):
        _db.execute(text("SELECT 1/0"))  # a real DB error inside the savepoint

    monkeypatch.setattr(chat_shared, "top_category_names", boom)
    assert chat_shared.TYPES_FALLBACK in chat_shared._base_system_prompt(db)
    db.query(Producer).count()  # raises if the transaction was left broken
