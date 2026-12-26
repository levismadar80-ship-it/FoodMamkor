"""MEH-4467 — `GET /users/me/favorites` must not issue a query per saved business.

`ProducerListOut.active_offer` reads the `offers` collection, and the
favorites query did not preload it: one SELECT on producer_offers per card
(Sentry MEHAMAKOR-BACKEND-39 on staging). Shape-free, like
test_meh2541_admin_producers_query_count.py: the SELECT count for one saved
business must equal the count for four.
"""

from conftest import auth_header, make_user
from test_meh2541_admin_producers_query_count import (
    _count_selects,
    _producer_with_offer,
)

LIST = "/users/me/favorites"


def _save(client, user, producer):
    r = client.post(f"{LIST}/{producer.id}", headers=auth_header(user))
    assert r.status_code == 201, r.text


def _list_selects(client, user):
    # Warm-up: the first request after a commit re-reads the users row once.
    client.get(LIST, headers=auth_header(user))
    with _count_selects() as seen:
        r = client.get(LIST, headers=auth_header(user))
    assert r.status_code == 200, r.text
    return r.json(), seen


def test_select_count_does_not_grow_with_saved_businesses(client, db):
    user = make_user(db)
    _save(client, user, _producer_with_offer(db, "חוות אחת"))
    rows_one, one = _list_selects(client, user)
    assert len(rows_one) == 1

    for name in ("חוות שתיים", "חוות שלוש", "חוות ארבע"):
        _save(client, user, _producer_with_offer(db, name))
    rows_four, four = _list_selects(client, user)
    assert len(rows_four) == 4
    assert all(row["producer"]["active_offer"] for row in rows_four)
    assert len(four) == len(one), [s for s in four if "producer_offers" in s]
