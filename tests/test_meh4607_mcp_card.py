"""11/12/2026 (MEH-4607): what the business card in an AI chat shows.

Topaz saw the card for a farm in Claude: the price had no unit («229.9» for a
kilo of meat read as the price of one cut), the description stopped in the
middle of a word, and the button's text was dark on green in dark mode. These
tests read what the tools return through the real /mcp route, and what the
view page holds.
"""

import pytest

from app.models import Product
from app.services import mcp_apps
from app.services.mcp_business_out import price_range_text
from app.services.mcp_directory import _clip
from tests.conftest import make_producer


def _call(client, name, arguments):
    body = {
        "jsonrpc": "2.0",
        "id": 7,
        "method": "tools/call",
        "params": {"name": name, "arguments": arguments},
    }
    resp = client.post("/mcp", json=body)
    assert resp.status_code == 200, resp.text
    result = resp.json()["result"]
    assert result["isError"] is False, result
    return result["structuredContent"]


def _farm(db, slug="havat-test"):
    producer = make_producer(db, name="חוות הניסוי")
    producer.slug = slug
    db.commit()
    return producer


def test_get_business_gives_the_short_description_for_the_card(client, db):
    producer = _farm(db)
    producer.short_description = "בקר שגדל במרעה פתוח בגליל"
    producer.description = "אבגדהו " * 300
    db.commit()
    data = _call(client, "get_business", {"slug": producer.slug})
    assert data["short_description"] == "בקר שגדל במרעה פתוח בגליל"
    # The long text is still there, cut between words.
    assert data["description"].endswith(" אבגדהו…")


def test_get_business_short_description_is_null_when_the_business_wrote_none(
    client, db
):
    producer = _farm(db)
    producer.short_description = None
    db.commit()
    data = _call(client, "get_business", {"slug": producer.slug})
    assert data["short_description"] is None


def test_get_business_counts_every_product_beside_the_ones_it_lists(client, db):
    producer = _farm(db)
    for i in range(4):
        db.add(
            Product(
                producer_id=producer.id,
                name=f"נתח {i}",
                description="יחידה של כ-700 גרם",
                price_min=229.9,
                price_max=229.9,
                price_unit="kg",
            )
        )
    db.commit()
    data = _call(client, "get_business", {"slug": producer.slug})
    assert data["products_total"] == 4
    first = data["products"][0]
    assert first["description"] == "יחידה של כ-700 גרם"
    assert first["price"]["unit"] == "kg"


@pytest.mark.parametrize(
    ("text", "limit", "expected"),
    [
        (None, 10, None),
        ("קצר", 10, "קצר"),
        # Cut at the last space, never inside a word.
        ("אחת שתיים שלוש ארבע", 12, "אחת שתיים…"),
        # One long word has no space to cut at: cut it.
        ("א" * 20, 10, "א" * 9 + "…"),
        # A line break is a place between words too.
        ("אחת שתיים\nשלוש ארבע", 13, "אחת שתיים…"),
    ],
)
def test_clip_cuts_between_words(text, limit, expected):
    assert _clip(text, limit) == expected


@pytest.mark.parametrize(
    ("stored", "shown"),
    [
        # A bare number or range gets the shekel sign, as the site shows it.
        ("28", "28₪"),
        ("12.5", "12.50₪"),
        ("35-60", "35₪–60₪"),
        ("35 – 60", "35₪–60₪"),
        ("40-40", "40₪"),
        ("1234.5", "1,234.50₪"),
        ("1.005", "1.01₪"),
        # Not a plain ASCII number: left as written, never an error.
        ("28.", "28."),
        ("²", "²"),
        ("٣٥", "٣٥"),
        ("9" * 40, "9" * 40),
        # Words stay as the business wrote them.
        ("מ-₪28 לתריסר", "מ-₪28 לתריסר"),
        ("45₪/ק״ג", "45₪/ק״ג"),
        # Empty is no price, as the docs say.
        ("", None),
        ("   ", None),
        (None, None),
    ],
)
def test_price_range_reads_like_the_site(stored, shown):
    assert price_range_text(stored) == shown


def test_search_gives_a_bare_number_price_range_its_shekel_sign(client, db):
    producer = _farm(db)
    producer.price_range = "28"
    db.commit()
    data = _call(client, "search_businesses", {"query": "חוות הניסוי"})
    assert data["results"][0]["price_range"] == "28₪"


def test_the_view_carries_the_unit_words_and_the_more_count():
    # Every unit the site prices by has its word in the view.
    assert set(mcp_apps.LABELS["units"]) >= {"kg", "100g", "bottle", "unit"}
    assert mcp_apps.LABELS["more_count"] == "ועוד {count}"
    html = mcp_apps.RESULTS_HTML
    assert '"לק״ג"' in html
    assert "products_total" in html
    assert "short_description" in html


def test_the_button_text_stays_white_in_dark_mode():
    html = mcp_apps.RESULTS_HTML
    assert "-webkit-text-fill-color:#fff" in html
