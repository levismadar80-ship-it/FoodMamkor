"""«לעדכן אותי» — one email when a sold-out product is back (MEH-4000
follow-up, Sapir 29/11/2026).

Cells: a buyer asks on a product the owner marked out → one row; twice → still
one; in stock or daily-stock sold out → 409 (no button); not on an open menu →
404; signed out → 401. The owner flips it back → one email per waiting buyer
and the rows are gone, so a second flip sends nothing. A variant coming back
brings the product back. Ordering switched off → no email. The owner's list
counts 0 / 1 / many. The cap holds at 50.

Rule-5a review (30/11): the email is owed through email_outbox in the same
transaction as the delete; a request kept while ordering was off goes out
when ordering reopens; only a verified address can ask.
"""

import uuid
from datetime import timedelta

import pytest

from app.config import settings
from app.models.catalog import (
    Product,
    ProductOptionGroup,
    ProductOptionLink,
    ProductVariant,
)
from app.models.catalog_sync import CatalogConnection
from app.models.email_outbox import EmailOutbox
from app.models.product_restock import ProductRestockRequest
from app.models.product_orders import ProducerOrderSettings
from app.services import product_restock
from app.services.availability_validation import israel_today
from app.services.catalog_ingest import SourceItem, ingest_snapshot
from app.utils.clock import utc_now
from _test_meh3263_order_route__common import Shop
from tests.conftest import auth_header, make_user
from app.api_errors import detail_text


@pytest.fixture
def flag_on(monkeypatch):
    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)


@pytest.fixture
def mails(db):
    """The emails owed: (to, subject, body) per back_in_stock outbox row."""

    class Owed:
        def rows(self):
            db.expire_all()
            return [
                (r.to_email, r.subject, r.body)
                for r in db.query(EmailOutbox).filter_by(kind="back_in_stock").all()
            ]

        def __iter__(self):
            return iter(self.rows())

        def __len__(self):
            return len(self.rows())

        def __eq__(self, other):
            return self.rows() == other

    return Owed()


def _buyer(db):
    return make_user(db, email=f"b{uuid.uuid4().hex[:8]}@example.com")


def _sold_out(db, shop):
    shop.bread.in_stock = False
    db.commit()
    return shop.bread


def _ask(client, product, user):
    return client.put(
        f"/products/{product.id}/restock-request", headers=auth_header(user)
    )


def _owner_sets(client, shop, product, in_stock):
    return client.put(
        f"/producers/me/products/{product.id}/ordering",
        json={"is_orderable": True, "in_stock": in_stock, "contains_alcohol": False},
        headers=shop.headers,
    )


def _rows(db, product):
    return (
        db.query(ProductRestockRequest)
        .filter(ProductRestockRequest.product_id == product.id)
        .count()
    )


def test_asking_twice_keeps_one_request_and_the_page_reads_it(client, db, flag_on):
    shop = Shop(db)
    bread = _sold_out(db, shop)
    buyer = _buyer(db)
    assert _ask(client, bread, buyer).status_code == 204
    assert _ask(client, bread, buyer).status_code == 204
    assert _rows(db, bread) == 1
    mine = client.get(
        f"/producers/{shop.id}/restock-requests/mine", headers=auth_header(buyer)
    )
    assert mine.status_code == 200
    assert mine.json() == {"product_ids": [str(bread.id)]}


def test_no_request_on_a_product_in_stock_or_sold_out_only_for_today(
    client, db, flag_on
):
    """Daily stock leaves in_stock true: no button, so the route refuses too."""
    shop = Shop(db)
    shop.bread.daily_limit = 1
    db.commit()
    res = _ask(client, shop.bread, _buyer(db))
    assert res.status_code == 409, res.text
    assert _rows(db, shop.bread) == 0


def test_not_on_an_open_menu_is_404(client, db, flag_on):
    shop = Shop(db)
    bread = _sold_out(db, shop)
    row = db.query(ProducerOrderSettings).filter_by(producer_id=shop.producer.id).one()
    row.enabled = False
    db.commit()
    assert _ask(client, bread, _buyer(db)).status_code == 404
    # A product that is not orderable is not on the menu either.
    shop2 = Shop(db)
    shop2.bread.is_orderable = False
    shop2.bread.in_stock = False
    db.commit()
    assert _ask(client, shop2.bread, _buyer(db)).status_code == 404


def test_signed_out_is_401(client, db, flag_on):
    shop = Shop(db)
    bread = _sold_out(db, shop)
    assert client.put(f"/products/{bread.id}/restock-request").status_code == 401


def test_back_in_stock_sends_one_email_each_and_only_once(client, db, flag_on, mails):
    shop = Shop(db)
    bread = _sold_out(db, shop)
    buyers = [_buyer(db), _buyer(db)]
    for b in buyers:
        assert _ask(client, bread, b).status_code == 204
    assert _owner_sets(client, shop, bread, in_stock=True).status_code == 200
    assert sorted(to for to, _, _ in mails) == sorted(b.email for b in buyers)
    assert all(subject.startswith("חלה שוב במלאי אצל") for _, subject, _ in mails)
    assert all(f"/producer/{shop.producer.id}" in body for _, _, body in mails)
    assert _rows(db, bread) == 0
    # Out and back again: nobody waits any more, nothing is sent.
    _owner_sets(client, shop, bread, in_stock=False)
    _owner_sets(client, shop, bread, in_stock=True)
    assert len(mails) == 2


def _sheet(db, shop, *products) -> CatalogConnection:
    """The business's connected sheet, with these products from it."""
    conn = CatalogConnection(
        producer_id=shop.producer.id,
        kind="sheet",
        source_url="https://docs.google.com/spreadsheets/d/x",
        source_key="x",
        is_primary=True,
        status="active",
        consent_at=utc_now(),
    )
    db.add(conn)
    db.flush()
    for product in products:
        product.connection_id = conn.id
        product.external_id = str(product.name)
    db.commit()
    return conn


def _sync(db, conn, *products, in_stock=True):
    """One read of that sheet."""
    items = [
        SourceItem(
            external_id=str(p.name), name=str(p.name), price="28", in_stock=in_stock
        )
        for p in products
    ]
    return ingest_snapshot(db, conn, items, utc_now())


@pytest.mark.parametrize("back", [True, False])
def test_a_catalog_sync_that_brings_it_back_sends_the_email(
    client, db, flag_on, mails, back
):
    """The owner's sheet says it is in stock again: the same one email as when
    she presses «חזר למלאי». Still out in the sheet: nothing, and she waits."""
    shop = Shop(db)
    bread = _sold_out(db, shop)
    conn = _sheet(db, shop, bread)
    buyer = _buyer(db)
    assert _ask(client, bread, buyer).status_code == 204

    _sync(db, conn, bread, in_stock=back)

    assert [to for to, _, _ in mails] == ([buyer.email] if back else [])
    assert _rows(db, bread) == (0 if back else 1)


def test_a_failed_notice_never_fails_the_sync_and_goes_out_next_time(
    client, db, flag_on, mails, monkeypatch
):
    shop = Shop(db)
    bread = _sold_out(db, shop)
    conn = _sheet(db, shop, bread)
    buyer = _buyer(db)
    assert _ask(client, bread, buyer).status_code == 204

    def down(*_args):
        raise RuntimeError("the read failed")

    with monkeypatch.context() as broken:
        broken.setattr("app.services.catalog_ingest.take_due_for_producer", down)
        run = _sync(db, conn, bread)
    db.expire_all()
    assert (run.error, conn.status, conn.failure_count) == (None, "active", 0)
    assert bread.in_stock is True
    assert mails == [] and _rows(db, bread) == 1

    _sync(db, conn, bread)
    assert [to for to, _, _ in mails] == [buyer.email]
    assert _rows(db, bread) == 0


def test_one_product_that_fails_keeps_its_request_and_the_other_goes_out(
    client, db, flag_on, mails, monkeypatch
):
    shop = Shop(db)
    bread = _sold_out(db, shop)
    cheese = shop.cheese
    cheese.in_stock = False
    conn = _sheet(db, shop, bread, cheese)
    buyer = _buyer(db)
    for product in (bread, cheese):
        assert _ask(client, product, buyer).status_code == 204
    bread_name = str(bread.name)
    real = product_restock.enqueue_email

    def bread_fails(db, kind, to, subject, *args, **kwargs):
        if bread_name in subject:
            raise RuntimeError("could not be written")
        return real(db, kind, to, subject, *args, **kwargs)

    with monkeypatch.context() as broken:
        broken.setattr(product_restock, "enqueue_email", bread_fails)
        _sync(db, conn, bread, cheese)
    [(to, subject, _)] = mails
    assert to == buyer.email and bread_name not in subject
    assert (_rows(db, bread), _rows(db, cheese)) == (1, 0)


def test_saving_while_still_out_sends_nothing(client, db, flag_on, mails):
    shop = Shop(db)
    bread = _sold_out(db, shop)
    _ask(client, bread, _buyer(db))
    assert _owner_sets(client, shop, bread, in_stock=False).status_code == 200
    assert mails == []
    assert _rows(db, bread) == 1


def test_a_variant_back_in_stock_brings_the_product_back(client, db, flag_on, mails):
    shop = Shop(db)
    small = ProductVariant(product_id=shop.bread.id, name="קטנה", in_stock=False)
    db.add(small)
    db.commit()
    buyer = _buyer(db)
    assert _ask(client, shop.bread, buyer).status_code == 204
    res = client.put(
        f"/products/{shop.bread.id}/variants",
        json={"variants": [{"id": str(small.id), "name": "קטנה", "in_stock": True}]},
        headers=shop.headers,
    )
    assert res.status_code == 200, res.text
    assert [to for to, _, _ in mails] == [buyer.email]


def test_a_dish_out_because_a_required_choice_is_out(client, db, flag_on, mails):
    """MEH-4821: the page says «אזל» with «לעדכן אותי», so the request is taken,
    and no email says it is back while nobody can order it."""
    shop = Shop(db)
    sauce = {"id": str(uuid.uuid4()), "name": "טחינה", "price_agorot": 0}
    group = ProductOptionGroup(
        producer_id=shop.producer.id,
        name="רוטב",
        min_select=1,
        options=[{**sauce, "in_stock": False}],
    )
    db.add(group)
    db.flush()
    db.add(ProductOptionLink(product_id=shop.bread.id, group_id=group.id, position=0))
    db.commit()
    db.refresh(shop.bread)
    buyer = _buyer(db)
    assert _ask(client, shop.bread, buyer).status_code == 204
    assert product_restock.take_due(db, shop.bread) == 0
    assert mails == []
    group.options = [{**sauce, "in_stock": True}]
    db.commit()
    db.refresh(shop.bread)
    assert product_restock.take_due(db, shop.bread) == 1
    assert [to for to, _, _ in mails] == [buyer.email]


def test_ordering_switched_off_sends_nothing_and_keeps_the_request(
    client, db, flag_on, mails
):
    shop = Shop(db)
    bread = _sold_out(db, shop)
    _ask(client, bread, _buyer(db))
    row = db.query(ProducerOrderSettings).filter_by(producer_id=shop.producer.id).one()
    row.enabled = False
    db.commit()
    assert _owner_sets(client, shop, bread, in_stock=True).status_code == 200
    assert mails == []
    assert _rows(db, bread) == 1


def test_a_request_kept_while_ordering_was_off_goes_out_when_it_reopens(
    client, db, flag_on, mails
):
    """Off → back in stock (kept) → ordering on again: the email goes then."""
    shop = Shop(db)
    bread = _sold_out(db, shop)
    buyer = _buyer(db)
    _ask(client, bread, buyer)
    row = db.query(ProducerOrderSettings).filter_by(producer_id=shop.producer.id).one()
    row.enabled = False
    db.commit()
    _owner_sets(client, shop, bread, in_stock=True)
    assert mails == []
    settings_now = client.get(
        "/producers/me/order-settings", headers=shop.headers
    ).json()
    body = {
        k: settings_now[k]
        for k in settings_now
        if k
        not in (
            "producer_id",
            "alcohol_licensed",
            "updated_at",
            "created_at",
            "id",
            "slot_alerts_waiting",
        )
    }
    body["enabled"] = True
    res = client.put("/producers/me/order-settings", json=body, headers=shop.headers)
    assert res.status_code == 200, res.text
    assert [to for to, _, _ in mails] == [buyer.email]
    assert _rows(db, bread) == 0


def test_an_unverified_account_cannot_ask(client, db, flag_on):
    shop = Shop(db)
    bread = _sold_out(db, shop)
    unverified = make_user(
        db, email=f"n{uuid.uuid4().hex[:8]}@example.com", email_verified=False
    )
    assert _ask(client, bread, unverified).status_code == 403
    assert _rows(db, bread) == 0


def test_cancel_removes_only_the_callers_request(client, db, flag_on):
    shop = Shop(db)
    bread = _sold_out(db, shop)
    me, other = _buyer(db), _buyer(db)
    _ask(client, bread, me)
    _ask(client, bread, other)
    res = client.delete(
        f"/products/{bread.id}/restock-request", headers=auth_header(me)
    )
    assert res.status_code == 204
    assert _rows(db, bread) == 1


def test_owner_list_counts_none_one_and_many(client, db, flag_on):
    shop = Shop(db)
    bread = _sold_out(db, shop)
    shop.cheese.in_stock = False
    db.commit()
    _ask(client, bread, _buyer(db))
    for _ in range(3):
        _ask(client, shop.cheese, _buyer(db))
    listed = client.get("/producers/me/products/ordering", headers=shop.headers).json()
    waiting = {p["name"]: p["restock_waiting"] for p in listed["products"]}
    assert waiting == {"חלה": 1, "גבינה": 3, "יין": 0}


def test_the_cap_holds_at_fifty_open_requests(client, db, flag_on):
    shop = Shop(db)
    buyer = _buyer(db)
    for i in range(product_restock.MAX_OPEN_RESTOCK_REQUESTS):
        p = Product(producer_id=shop.producer.id, name=f"מוצר {i}", price_min=10)
        db.add(p)
        db.flush()
        db.add(ProductRestockRequest(user_id=buyer.id, product_id=p.id))
    db.commit()
    bread = _sold_out(db, shop)
    res = _ask(client, bread, buyer)
    assert res.status_code == 409
    assert "50" in detail_text(res.json()["detail"])


def _on_vacation(db, shop, days):
    shop.producer.availability_state = "on_vacation"
    shop.producer.vacation_until = (
        None if days is None else israel_today() + timedelta(days=days)
    )
    db.commit()


@pytest.fixture(autouse=True)
def _daytime(monkeypatch):
    """The tick's emails wait for a weekday morning: these tests are at one."""
    monkeypatch.setattr(product_restock, "_quiet_now", lambda: False)


@pytest.mark.parametrize("days", [None, 90], ids=["no-return-date", "no-date-to-order"])
def test_no_email_while_a_vacation_leaves_nothing_to_order(
    client, db, flag_on, mails, days
):
    shop = Shop(db)
    bread = _sold_out(db, shop)
    assert _ask(client, bread, _buyer(db)).status_code == 204
    _on_vacation(db, shop, days)
    assert _owner_sets(client, shop, bread, in_stock=True).status_code == 200
    product_restock.take_due_all(db)
    assert len(mails) == 0
    assert _rows(db, bread) == 1


def test_a_vacation_with_dates_to_order_after_it_does_not_hold_the_email(
    client, db, flag_on, mails
):
    shop = Shop(db)
    bread = _sold_out(db, shop)
    assert _ask(client, bread, _buyer(db)).status_code == 204
    _on_vacation(db, shop, 2)
    assert _owner_sets(client, shop, bread, in_stock=True).status_code == 200
    assert len(mails) == 1


@pytest.mark.parametrize("ends", ["owner", "date"])
def test_the_held_email_goes_when_the_vacation_ends(client, db, flag_on, mails, ends):
    shop = Shop(db)
    bread = _sold_out(db, shop)
    assert _ask(client, bread, _buyer(db)).status_code == 204
    _on_vacation(db, shop, None)
    assert _owner_sets(client, shop, bread, in_stock=True).status_code == 200
    if ends == "owner":
        res = client.post(
            "/producers/me/availability-state",
            json={"state": "accepting_orders"},
            headers=shop.headers,
        )
        assert res.status_code == 200, res.text
    else:
        _on_vacation(db, shop, -1)
    db.expire_all()  # the tick opens its own session
    # The order tick: nobody saved the product again.
    assert product_restock.take_due_all(db) == 1
    assert len(mails) == 1
    assert _rows(db, bread) == 0
    assert product_restock.take_due_all(db) == 0


def test_one_product_that_raises_does_not_stop_the_sweep(
    client, db, flag_on, mails, monkeypatch
):
    shop = Shop(db)
    bread = _sold_out(db, shop)
    assert _ask(client, bread, _buyer(db)).status_code == 204
    real, calls = product_restock.take_due, []

    def first_raises(db_, product):
        calls.append(product.id)
        if len(calls) == 1:
            raise RuntimeError("bad row")
        return real(db_, product)

    monkeypatch.setattr(product_restock, "take_due", first_raises)
    bread.in_stock = True
    db.commit()
    assert product_restock._take_each(db, [bread, bread]) == 1
    assert len(mails) == 1


def test_the_sweep_keeps_the_requests_where_a_job_may_not_send(
    client, db, flag_on, mails, monkeypatch
):
    shop = Shop(db)
    bread = _sold_out(db, shop)
    assert _ask(client, bread, _buyer(db)).status_code == 204
    bread.in_stock = True
    db.commit()
    monkeypatch.setattr(product_restock, "scheduled_send_blocked", lambda: "a job")
    assert product_restock.take_due_all(db) == 0
    assert _rows(db, bread) == 1


def test_a_product_back_during_a_sale_is_named_with_no_price(
    client, db, flag_on, mails
):
    shop = Shop(db)
    bread = _sold_out(db, shop)
    assert _ask(client, bread, _buyer(db)).status_code == 204
    bread.sale_price_agorot = 1500
    bread.sale_started_at = utc_now() - timedelta(days=1)
    bread.sale_ends_at = utc_now() + timedelta(days=5)
    db.commit()
    assert _owner_sets(client, shop, bread, in_stock=True).status_code == 200
    menu = client.get(f"/producers/{shop.id}/order-menu")
    assert menu.status_code == 200, menu.text
    (row,) = [p for p in menu.json()["products"] if p["id"] == str(bread.id)]
    assert row["in_stock"]
    ((_, subject, body),) = list(mails)
    assert row["name"] in body and shop.producer.name in body
    assert "₪" not in subject + body
