"""MEH-4650: «sign out of all devices» also ends the order notifications on
those devices. The browser she pressed it on names its own push address and
keeps it; without one, every browser of hers is ended. Another person's
browser on the same business is not touched.

The network is never called: no push is sent here.
"""

from tests.conftest import auth_header
from tests import test_meh3263_order_route as route
from tests.test_meh3263_order_route import Shop
from tests.test_meh4650_order_push import add_device, devices, staff_member, sub_json

flag_on = route.flag_on
URL = "/auth/logout-all-devices"


def endpoints(db, shop):
    return sorted(d.endpoint for d in devices(db, shop.producer.id))


def test_other_devices_stop_hearing_orders_and_this_one_keeps_its_own(client, db, flag_on):
    shop = Shop(db)
    add_device(db, shop, n="phone")
    add_device(db, shop, n="laptop")
    keep = sub_json("phone")["endpoint"]

    res = client.post(URL, json={"keep_endpoint": keep}, headers=shop.headers)

    assert res.status_code == 200, res.text
    assert endpoints(db, shop) == [keep]


def test_without_an_address_every_browser_of_hers_is_ended(client, db, flag_on):
    shop = Shop(db)
    add_device(db, shop, n="phone")
    add_device(db, shop, n="laptop")

    res = client.post(URL, headers=shop.headers)

    assert res.status_code == 200, res.text
    assert endpoints(db, shop) == []


def test_a_staff_members_browser_is_not_hers_to_end(client, db, flag_on):
    shop = Shop(db)
    staff = staff_member(db, shop)
    add_device(db, shop, n="owner")
    add_device(db, shop, user=staff, n="staff")

    res = client.post(URL, headers=shop.headers)

    assert res.status_code == 200, res.text
    assert endpoints(db, shop) == [sub_json("staff")["endpoint"]]


def test_a_staff_member_signing_out_everywhere_ends_only_her_own(client, db, flag_on):
    shop = Shop(db)
    staff = staff_member(db, shop)
    add_device(db, shop, n="owner")
    add_device(db, shop, user=staff, n="staff")

    res = client.post(URL, headers=auth_header(staff))

    assert res.status_code == 200, res.text
    assert endpoints(db, shop) == [sub_json("owner")["endpoint"]]


def test_an_unknown_field_is_refused(client, db, flag_on):
    shop = Shop(db)
    add_device(db, shop, n="phone")

    res = client.post(URL, json={"endpoint": "x"}, headers=shop.headers)

    assert res.status_code == 422
    assert len(endpoints(db, shop)) == 1
