"""MEH-4467: «הסתרה» on the suggestion rows of «מה ממתין לטיפול» (menu, allergens)."""

from types import SimpleNamespace as NS

import pytest

from app.services.dismissed_hints import ALLOWED_HINTS, MAX_DISMISSED, is_allowed_hint, set_dismissed


def test_menu_and_allergens_with_count_are_allowed():
    assert is_allowed_hint("attention:menu")
    assert is_allowed_hint("attention:allergens:3")
    assert is_allowed_hint("attention:allergens:12345")


@pytest.mark.parametrize(
    "bad",
    [
        "attention:orders",
        "attention:reviews",
        "attention:rescue",
        "attention:signups",
        "attention:group_buys",
        "attention:allergens",
        "attention:allergens:",
        "attention:allergens:0",
        "attention:allergens:-1",
        "attention:allergens:03",
        "attention:allergens:123456",
        "attention:allergens:3x",
    ],
)
def test_rows_someone_waits_on_and_bad_counts_are_refused(bad):
    assert not is_allowed_hint(bad)
    with pytest.raises(ValueError):
        set_dismissed(NS(dismissed_hints=[]), bad, True)


def test_the_updates_group_row_can_be_hidden_and_brought_back():
    b = NS(dismissed_hints=["checklist:hours"])
    assert set_dismissed(b, "community:joined", True) == ["checklist:hours", "community:joined"]
    assert set_dismissed(b, "community:joined", False) == ["checklist:hours"]


def test_a_new_allergens_hide_replaces_the_old_count():
    b = NS(dismissed_hints=["checklist:hours"])
    assert set_dismissed(b, "attention:allergens:2", True) == ["attention:allergens:2", "checklist:hours"]
    assert set_dismissed(b, "attention:allergens:5", True) == ["attention:allergens:5", "checklist:hours"]
    assert set_dismissed(b, "attention:allergens:5", False) == ["checklist:hours"]


@pytest.mark.parametrize("name", ["no_contacts", "search_few_clicks", "ai_not_opened", "share_link", "ask_reviews"])
def test_an_insight_suggestion_hides_with_its_number_and_keeps_one_key(name):
    # MEH-4821: «הצעות בשבילכם»; the page brings it back once the number doubled.
    b = NS(dismissed_hints=["insight:no_such:1", "checklist:hours"])
    set_dismissed(b, f"insight:{name}:40", True)
    assert sorted(set_dismissed(b, f"insight:{name}:80", True)) == ["checklist:hours", f"insight:{name}:80"]


@pytest.mark.parametrize("bad", ["insight:no_contacts", "insight:no_contacts:0", "insight:else:4", "insight:no_contacts:12345678"])
def test_an_unknown_suggestion_or_count_is_refused(bad):
    assert not is_allowed_hint(bad)


def test_hidden_insights_give_way_when_the_list_is_full():
    names = ["no_contacts", "search_few_clicks", "ai_not_opened", "share_link", "ask_reviews"]
    b = NS(dismissed_hints=[*ALLOWED_HINTS, "attention:allergens:2", "attention:photos:3"])
    for name in names:
        kept = set_dismissed(b, f"insight:{name}:40", True)
        assert f"insight:{name}:40" in kept
        assert len(kept) <= MAX_DISMISSED
        assert ALLOWED_HINTS <= set(kept)


def test_the_cap_holds_every_allowed_key_plus_one_of_each_counted_row():
    assert len(ALLOWED_HINTS) + 2 <= MAX_DISMISSED


def test_endpoint_round_trip_for_the_allergens_row(client, db):
    from tests.conftest import auth_header, make_submit_ready_producer

    producer, user = make_submit_ready_producer(db)
    h = auth_header(user)
    res = client.put("/producers/me/dismissed-hints", json={"key": "attention:allergens:4", "dismissed": True}, headers=h)
    assert res.status_code == 200, res.text
    assert res.json()["dismissed_hints"] == ["attention:allergens:4"]
    assert client.get("/producers/me", headers=h).json()["dismissed_hints"] == ["attention:allergens:4"]
    res = client.put("/producers/me/dismissed-hints", json={"key": "attention:orders", "dismissed": True}, headers=h)
    assert res.status_code == 422
    db.refresh(producer)
    assert producer.dismissed_hints == ["attention:allergens:4"]


def test_the_photos_row_is_counted_like_allergens_and_keeps_its_own_count():
    # MEH-4823: hiding one counted row must not drop the other's count.
    assert is_allowed_hint("attention:photos:7")
    assert not is_allowed_hint("attention:photos:0")
    b = NS(dismissed_hints=["attention:allergens:2", "attention:photos:3"])
    assert set_dismissed(b, "attention:photos:5", True) == ["attention:allergens:2", "attention:photos:5"]
