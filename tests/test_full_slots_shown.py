"""A full slot is shown to the buyer as full, never offered (MEH-3216 follow-up).

Before: a slot her cap per slot had filled vanished from the order menu, so
the buyer never knew the hour existed. Now the menu lists it under
`full_slots`; `slots` stays the orderable list, and ordering a full slot still
answers 409.
"""

from _test_meh3263_order_route__common import (  # noqa: F401 — fixtures
    OTHER_PHONE,
    Shop,
    flag_on,
    send,
    sent,
)


def _menu(client, shop):
    return client.get(f"/producers/{shop.id}/order-menu").json()


def _second_hour(menu):
    starts = sorted({s["start"] for s in menu["slots"] if s["fulfilment"] == "pickup"})
    return starts[1]  # not the first: it may start within the hour


def test_a_filled_slot_moves_from_slots_to_full_slots(client, db, flag_on, sent):
    shop = Shop(db, auto_confirm=False, auto_confirm_slot_cap=1)
    before = _menu(client, shop)
    assert before["full_slots"] == []
    start = _second_hour(before)
    assert send(client, shop, sent, slot_start=start).status_code == 201
    after = _menu(client, shop)
    assert start not in {s["start"] for s in after["slots"]}
    full = [s for s in after["full_slots"] if s["start"] == start]
    assert len(full) == 1 and full[0]["fulfilment"] == "pickup"


def test_a_full_slot_still_refuses_an_order(client, db, flag_on, sent):
    shop = Shop(db, auto_confirm=False, auto_confirm_slot_cap=1)
    start = _second_hour(_menu(client, shop))
    assert send(client, shop, sent, slot_start=start).status_code == 201
    again = send(client, shop, sent, slot_start=start, phone=OTHER_PHONE)
    assert again.status_code == 409, again.text


def test_without_a_cap_nothing_is_ever_full(client, db, flag_on, sent):
    shop = Shop(db, auto_confirm=False, auto_confirm_slot_cap=None)
    start = _second_hour(_menu(client, shop))
    assert send(client, shop, sent, slot_start=start).status_code == 201
    menu = _menu(client, shop)
    assert menu["full_slots"] == []
    assert start in {s["start"] for s in menu["slots"]}
