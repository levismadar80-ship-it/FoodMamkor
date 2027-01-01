"""MEH-3977 — «אולי מבית»: catch a shop's product that names another
business on the site (by name, Instagram, website or phone) before the page
goes live, not by chance (Sapir 03/12/2026).

The matcher runs against the real implementation; one case is anchored to the
real pair that started it (Pri Teva's eggs, Ilan Halulan).
"""

import uuid
from types import SimpleNamespace

from app.models import Product
from app.services.product_source_match import (
    INSTAGRAM,
    NAME,
    PHONE,
    WEBSITE,
    match_products,
    name_phrases,
    prepare,
    reasons_for,
    signals_of,
)
from tests.conftest import auth_header, make_producer, make_user


def reasons_in(text, source):
    return reasons_for(prepare(text), source)


def _source(**kw):
    base = dict(
        id=uuid.uuid4(),
        name="משק בורוכוב – אילן הלולן",
        slug="ilanhalulan",
        phone="050-111-2233",
        secondary_phone=None,
        instagram="@ilan.halulan",
        website="https://www.ilan-eggs.co.il/shop",
    )
    base.update(kw)
    return signals_of(SimpleNamespace(**base))


def test_name_parts_are_looked_for_separately_and_short_ones_are_not():
    assert name_phrases("משק בורוכוב – אילן הלולן") == (
        "משק בורוכוב אילן הלולן",
        "משק בורוכוב",
        "אילן הלולן",
    )
    assert name_phrases("משק") == ()


def test_the_real_pair_matches_by_name():
    text = "ביצי מרעה חופש אורגניות, תבנית 12. מגיעות אלינו מאילן הלולן."
    # Hebrew glues «מ» to the name; it still matches.
    assert reasons_in(text, _source()) == (NAME,)
    assert reasons_in("ביצים של אילן הלולן, טריות", _source()) == (NAME,)


def test_each_signal_alone():
    src = _source()
    assert reasons_in("לפרטים: @ilan.halulan", src) == (INSTAGRAM,)
    assert reasons_in("ראו ilan-eggs.co.il", src) == (WEBSITE,)
    assert reasons_in("להזמנות 050 111 2233", src) == (PHONE,)
    assert reasons_in("+972-50-111-2233", src) == (PHONE,)


def test_near_misses_do_not_match():
    src = _source()
    assert reasons_in("ilan.halulan2 is another account", src) == ()
    assert reasons_in("משק בורוכובסקי", src) == ()
    assert reasons_in("נאילן הלולן", src) == ()  # נ is not a prefix letter
    assert reasons_in("050-111-2234", src) == ()
    assert reasons_in("", src) == ()


def test_review_near_misses_and_written_forms():
    src = _source()
    # Website: a longer host, a host inside another domain, www. and a path.
    assert reasons_in("milan-eggs.co.il", src) == ()
    assert reasons_in("ilan-eggs.co.il.evil.com", src) == ()
    assert reasons_in("https://www.ilan-eggs.co.il/shop", src) == (WEBSITE,)
    tenant = _source(website="https://mypips.app/sandra", phone=None, instagram=None)
    assert reasons_in("mypips.app/sandraperot", tenant) == ()
    assert reasons_in("mypips.app/sandra/menu", tenant) == (WEBSITE,)
    # Instagram: a handle is a handle only with @ or the profile URL.
    bio = _source(instagram="@organic", name="ש", phone=None, website=None)
    assert reasons_in("ביצים organic מהמשק", bio) == ()
    assert reasons_in("instagram.com/organic", bio) == (INSTAGRAM,)
    assert reasons_in("ilan.halulan@example.com", src) == ()
    # Phone after a quantity.
    assert reasons_in("תבנית 12 050-111-2233", src) == (PHONE,)


def test_match_skips_linked_products_and_the_business_itself():
    src = _source()
    shop = uuid.uuid4()
    row = lambda **kw: SimpleNamespace(  # noqa: E731
        id=uuid.uuid4(),
        producer_id=shop,
        name="ביצים",
        description="של אילן הלולן",
        ingredients=None,
        source_producer_id=None,
        **kw,
    )
    linked = row()
    linked.source_producer_id = src.producer_id
    own = row()
    own.producer_id = src.producer_id
    fresh = row()
    hits = match_products([linked, own, fresh], [src])
    assert [h.product_id for h in hits] == [fresh.id]


def _url(producer_id):
    return f"/admin/producers/{producer_id}/product-source-suggestions"


def test_route_lists_live_sources_only_drafts_included(client, db):
    shop = make_producer(db, name="פרי טבע")
    shop.slug = "pri-teva-t"
    live = make_producer(db, name="משק בורוכוב – אילן הלולן")
    live.slug = "ilanhalulan-t"
    hidden = make_producer(db, name="מאפיית השדה הירוק", status="hidden")
    hidden.slug = "hidden-t"
    draft_product = Product(
        producer_id=shop.id,
        name="ביצי חופש",
        description="לחם של מאפיית השדה הירוק",
        is_draft=True,
    )
    plain = Product(producer_id=shop.id, name="לחם כוסמין")
    db.add_all([draft_product, plain])
    db.commit()
    admin = make_user(db, role="admin", email=f"a{uuid.uuid4().hex[:6]}@example.com")
    r = client.get(_url(shop.id), headers=auth_header(admin))
    assert r.status_code == 200, r.text
    assert r.json() == []  # the hidden bakery is not a source
    draft_product.description = "ביצים מאילן הלולן"
    db.commit()
    (hit,) = client.get(_url(shop.id), headers=auth_header(admin)).json()
    assert hit["product_id"] == str(draft_product.id)
    assert hit["source_id"] == str(live.id) and hit["reasons"] == ["name"]


def test_route_refuses_non_admins(client, db):
    shop = make_producer(db)
    consumer = make_user(
        db, role="consumer", email=f"c{uuid.uuid4().hex[:6]}@example.com"
    )
    assert client.get(_url(shop.id)).status_code == 401
    assert client.get(_url(shop.id), headers=auth_header(consumer)).status_code == 403
