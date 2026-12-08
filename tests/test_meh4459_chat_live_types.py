"""MEH-4459: the site chat names the live top categories, not a fixed list.

The prompt used to say «בשר במרעה, לחם מחמצת, גבינות, ירקות אורגניים» whatever
the catalog held. Runs the real prompt builder against the test database.
"""

from app.routers import chat
from app.services import top_categories
from app.services.top_categories import rank_category_names
from tests.conftest import make_category, make_producer


def test_rank_orders_by_count_then_slug_and_drops_empty():
    rows = [("b", "בי", 2), ("a", "איי", 2), ("c", "סי", 5), ("d", "די", 0), ("e", "אי", 1)]
    assert rank_category_names(rows, 3) == ["סי", "איי", "בי"]


def test_prompt_names_the_live_categories(db):
    top_categories.clear_cache()
    honey = make_category(db, name="דבש בדיקה")
    cakes = make_category(db, name="עוגות בדיקה")
    for i in range(6):
        make_producer(db, name=f"כוורת {i}", category=honey)
    for i in range(5):
        make_producer(db, name=f"קונדיטוריה {i}", category=cakes)
    make_producer(db, name="ממתין", category=cakes, status="pending")
    db.flush()

    prompt = chat._base_system_prompt(db)
    assert "— דבש בדיקה, עוגות בדיקה" in prompt
    assert chat.TYPES_FALLBACK not in prompt
    top_categories.clear_cache()


def test_no_db_or_nothing_live_keeps_the_hand_list(db):
    top_categories.clear_cache()
    assert chat.TYPES_FALLBACK in chat._base_system_prompt()
    top_categories.clear_cache()
