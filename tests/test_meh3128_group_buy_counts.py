"""MEH-3128 — GET /group-buys/counts: one number per public status tab, read
through the SAME query the list uses, so a tab's count and its list agree.

The page hides a status tab whose count is 0 (GroupBuysClient.jsx); a count
that disagreed with the list would hide a tab that has rows, or show one that
opens on the empty state.
"""
from datetime import timedelta

from app.utils.clock import utc_now

from test_group_buys_api import _make_group_buy, _producer_user


def _list_len(client, status, city=None):
    params = {"status": status}
    if city:
        params["city"] = city
    r = client.get("/group-buys", params=params)
    assert r.status_code == 200
    return len(r.json())


def test_counts_match_each_tab_list(client, db):
    producer, _ = _producer_user(db)
    _make_group_buy(db, producer, status="open")
    _make_group_buy(db, producer, status="open", city="חיפה")
    _make_group_buy(db, producer, status="funded")
    # past deadline: not in the «פתוחות» list (MEH-2540) — must not be counted
    _make_group_buy(db, producer, status="open", deadline=utc_now() - timedelta(days=1))

    r = client.get("/group-buys/counts")
    assert r.status_code == 200
    body = r.json()
    assert body == {"open": 2, "funded": 1, "fulfilled": 0}
    for status, n in body.items():
        assert n == _list_len(client, status), status


def test_a_group_closed_to_joins_leaves_the_open_lists_only(client, db):
    """MEH-4467: the business stopped joins, so «פתוחות להצטרפות» and its count
    drop the group, on the list, the business page, the map switch and the
    assistants' search. Its own page and the member's list still have it."""
    from app.services.mcp_activities import search_group_buys
    from app.services.offer_supply import attach_offer_flags
    from conftest import auth_header, make_user

    producer, _ = _producer_user(db)
    gb = _make_group_buy(db, producer, status="open")
    member = make_user(db, email="member-closed@example.com")
    joined = client.post(
        f"/group-buys/{gb.id}/commit", json={"quantity": 1}, headers=auth_header(member)
    )
    assert joined.status_code < 300, joined.text

    def seen():
        attach_offer_flags([producer], db)
        return {
            "list": _list_len(client, "open"),
            "count": client.get("/group-buys/counts").json()["open"],
            "business page": len(
                client.get("/group-buys", params={"producer_id": str(producer.id)}).json()
            ),
            "map switch": int(producer.has_open_group_buy),
            "assistants": len(search_group_buys(db, {})["results"]),
        }

    assert set(seen().values()) == {1}, seen()
    gb.joins_closed_at = utc_now()
    db.commit()
    assert set(seen().values()) == {0}, seen()

    page = client.get(f"/group-buys/{gb.id}")
    assert page.status_code == 200 and page.json()["joins_closed"] is True
    mine = client.get("/users/me/group-buys", headers=auth_header(member))
    assert mine.status_code == 200 and str(gb.id) in mine.text

    gb.joins_closed_at = None  # reopened: back in the lists
    db.commit()
    assert set(seen().values()) == {1}, seen()


def test_a_funded_group_closed_to_joins_stays_under_its_tab(client, db):
    producer, _ = _producer_user(db)
    _make_group_buy(db, producer, status="funded").joins_closed_at = utc_now()
    db.commit()
    assert client.get("/group-buys/counts").json()["funded"] == 1
    assert _list_len(client, "funded") == 1


def test_counts_follow_the_city(client, db):
    producer, _ = _producer_user(db)
    _make_group_buy(db, producer, status="open", city="חיפה")
    _make_group_buy(db, producer, status="funded", city="עכו")

    body = client.get("/group-buys/counts", params={"city": "חיפה"}).json()
    assert body == {"open": 1, "funded": 0, "fulfilled": 0}
    assert body["open"] == _list_len(client, "open", "חיפה")


def test_counts_skip_a_pending_business(client, db):
    producer, _ = _producer_user(db, email="pending-gb@example.com", status="pending")
    _make_group_buy(db, producer, status="open")
    assert client.get("/group-buys/counts").json() == {"open": 0, "funded": 0, "fulfilled": 0}


def test_counts_is_not_swallowed_by_the_id_route(client):
    # `/counts` declared after `/{group_buy_id}` would 422 on UUID parsing.
    assert client.get("/group-buys/counts").status_code == 200
