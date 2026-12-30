"""MEH-4467: a workshop says what the price covers and which allergens are in
the food, and names the business's rating beside the host.
"""

from _test_experiences__common import _make_experience, _make_host, _payload
from app.services.mcp_owner_workshops import _review_note
from conftest import auth_header


def _put(client, host, ex, **body):
    return client.put(f"/experiences/{ex.id}", json=body, headers=auth_header(host))


def test_a_visitor_reads_what_the_host_saved(client, db):
    host = _make_host(db)
    ex = _make_experience(db, host, status="approved")
    assert _put(client, host, ex, allergens=["eggs", "gluten"]).status_code == 200
    ex.included = "כל חומרי הגלם"
    db.commit()
    seen = client.get(f"/experiences/{ex.id}").json()
    assert seen["included"] == "כל חומרי הגלם"
    assert seen["allergens"] == ["gluten", "eggs"]  # one order everywhere


def test_nothing_marked_is_not_declared_and_never_none_of_them(client, db):
    host = _make_host(db)
    ex = _make_experience(db, host, status="approved")
    assert _put(client, host, ex, allergens=["milk"]).status_code == 200
    assert _put(client, host, ex, allergens=[]).status_code == 200
    db.refresh(ex)
    assert ex.allergens is None
    assert client.get(f"/experiences/{ex.id}").json()["allergens"] is None


def test_an_unknown_allergen_is_refused(client, db):
    host = _make_host(db, role="producer", email_verified=True)
    ex = _make_experience(db, host, status="approved")
    assert _put(client, host, ex, allergens=["sand"]).status_code == 422
    body = _payload(allergens=["sand"])
    created = client.post("/experiences", json=body, headers=auth_header(host))
    assert created.status_code == 422


def test_marking_allergens_keeps_the_page_up(client, db):
    """They are fixed codes, not text: a safety fix must not take the page down."""
    host = _make_host(db)
    ex = _make_experience(db, host, status="approved")
    assert _put(client, host, ex, allergens=["sesame"]).json()["status"] == "approved"


def test_the_host_carries_the_business_rating(client, db):
    host = _make_host(db)
    ex = _make_experience(db, host, status="approved")
    shown = client.get(f"/experiences/{ex.id}").json()["host"]
    assert (shown["avg_rating"], shown["reviews_count"]) == (None, 0)
    host.producer.avg_rating, host.producer.reviews_count = 4.5, 6
    db.commit()
    shown = client.get(f"/experiences/{ex.id}").json()["host"]
    assert (shown["avg_rating"], shown["reviews_count"]) == (4.5, 6)


def test_the_ai_app_warns_of_a_check_only_when_the_save_makes_one(db):
    ex = _make_experience(db, _make_host(db), status="approved")
    assert _review_note(ex, {"allergens": ["milk"]}) is None
    assert "checks" in (_review_note(ex, {"included": "קפה"}) or "")
