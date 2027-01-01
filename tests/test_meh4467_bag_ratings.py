"""MEH-4467 — the business sees how its bags were rated: sums only, and only
ratings whose buyer was told that the business sees them."""

# ruff: noqa: F811 — fixtures reused from test_rescue.py are injected by name.
from conftest import auth_header, make_producer, make_user

from app.models.models import RescueReview
from test_meh4242_one_review import _handed_order, _rate
from test_rescue import rescue_on, shop  # noqa: F401

URL = "/producers/me/rescue/ratings"


def _get(client, owner):
    return client.get(URL, headers=auth_header(owner))


def test_no_ratings_is_a_zero_and_no_average(client, db, shop, rescue_on):
    assert _get(client, shop["owner"]).json() == {
        "count": 0,
        "average": None,
        "counts": {"5": 0, "4": 0, "3": 0, "2": 0, "1": 0},
        "contents": {},
        "written": [],
    }


def test_sums_the_stars_and_the_known_tags(client, db, shop, rescue_on):
    for n, (stars, tags) in enumerate(
        [(5, ["bread", "pastry"]), (4, ["bread", "bread"]), (1, ["טקסט חופשי"])]
    ):
        buyer, order = _handed_order(client, db, shop, f"rate{n}@example.com")
        r = _rate(
            client, buyer, order, rating=stars, contents_tags=tags, owner_sees=True
        )
        assert r.status_code == 201, r.text
    res = _get(client, shop["owner"])
    assert res.json() == {
        "count": 3,
        "average": 3.3,
        "counts": {"5": 1, "4": 1, "3": 0, "2": 0, "1": 1},
        "contents": {"bread": 2, "pastry": 1},
        "written": [],
    }
    assert "rate0" not in res.text and "חופשי" not in res.text


def test_a_rating_promised_to_stay_with_us_is_not_counted(client, db, shop, rescue_on):
    buyer, order = _handed_order(client, db, shop, "told-before@example.com")
    assert _rate(client, buyer, order, rating=1).status_code == 201
    assert db.query(RescueReview).one().owner_sees is False
    assert _get(client, shop["owner"]).json()["count"] == 0


def test_a_private_second_rating_reaches_the_business(client, db, shop, rescue_on):
    """She already reviewed the business, so the rating is not on its page."""
    buyer, order = _handed_order(client, db, shop, "twice@example.com")
    r = _rate(client, buyer, order, rating=1, public=False, owner_sees=True)
    assert r.status_code == 201, r.text
    assert _get(client, shop["owner"]).json()["counts"]["1"] == 1


def test_only_its_own_bags_and_only_for_the_owner(client, db, shop, rescue_on):
    buyer, order = _handed_order(client, db, shop, "own@example.com")
    assert _rate(client, buyer, order, owner_sees=True).status_code == 201
    other = make_producer(db, name="עסק אחר")
    stranger = make_user(db, email="other-owner@example.com", role="producer")
    stranger.producer_id = other.id
    db.commit()
    assert _get(client, stranger).json()["count"] == 0
    assert _get(client, buyer).status_code == 403
    assert client.get(URL).status_code == 401


def test_what_she_wrote_was_in_the_bag_reaches_only_the_business(
    client, db, shop, rescue_on
):
    for n, text in enumerate([" <b>לחם שאור</b> וזיתים ", "   ", "שתי חלות"]):
        buyer, order = _handed_order(client, db, shop, f"wrote{n}@example.com")
        r = _rate(client, buyer, order, contents_text=text, owner_sees=True)
        assert r.status_code == 201, r.text
    assert _get(client, shop["owner"]).json()["written"] == [
        "שתי חלות",
        "לחם שאור וזיתים",
    ]
    public = client.get(f"/producers/{shop['producer'].id}/reviews")
    assert public.status_code == 200 and "חלות" not in public.text


def test_a_text_longer_than_the_column_is_refused(client, db, shop, rescue_on):
    buyer, order = _handed_order(client, db, shop, "long@example.com")
    assert _rate(client, buyer, order, contents_text="א" * 121).status_code == 422


def test_a_text_from_a_form_that_did_not_say_so_is_not_shown(
    client, db, shop, rescue_on
):
    buyer, order = _handed_order(client, db, shop, "untold@example.com")
    assert _rate(client, buyer, order, contents_text="חלה").status_code == 201
    assert _get(client, shop["owner"]).json()["written"] == []


def test_her_words_do_not_reach_the_owners_ai_app(client, db, shop, rescue_on):
    from types import SimpleNamespace

    from app.services import mcp_owner_rescue

    buyer, order = _handed_order(client, db, shop, "ai-app@example.com")
    r = _rate(client, buyer, order, contents_text="לחם שאור", owner_sees=True)
    assert r.status_code == 201, r.text
    session = SimpleNamespace(producer=shop["producer"], has_scope=lambda _: True)
    ctx = SimpleNamespace(db=db, session=session)
    answer = mcp_owner_rescue.tool_list_my_rescue_bags(ctx, {})
    assert answer["bag_ratings"]["count"] == 1
    assert "שאור" not in str(answer)
