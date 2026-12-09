"""ADR-044 phase 2: the Sheet / CSV door of catalog sync.

The fetch runs through httpx with a MockTransport, so the real redirect and
host checks of services/catalog_sources.py run; nothing leaves the machine.
"""

import httpx
import pytest

from app.limits import MAX_CATALOG_CONNECTIONS
from app.models.catalog import Product
from app.models.catalog_sync import CatalogConnection
from app.services import catalog_sources
from app.services.catalog_sources import (
    SourceError,
    fetch_sheet_csv,
    parse_csv,
    parse_sheet_url,
)
from conftest import auth_header, make_producer, make_user

SHEET_ID = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789"
SHEET_URL = f"https://docs.google.com/spreadsheets/d/{SHEET_ID}/edit?usp=sharing#gid=0"
CSV_OK = "שם,מחיר,יחידה,במלאי\nלחם שאור,32,יחידה,כן\nחלה,25 ₪,יחידה,לא\n".encode()


def _owner(db):
    producer = make_producer(db)
    user = make_user(db, role="producer")
    user.producer_id = producer.id
    db.commit()
    return user, producer


@pytest.fixture
def google(monkeypatch):
    """Answer like Google: the export redirects (307) to googleusercontent,
    which serves the CSV. `state` changes the answers per test."""
    state = {
        "body": CSV_OK,
        "export_status": 307,
        "redirect_to": None,
        "ctype": "text/csv",
        "hits": [],
    }

    def handler(request: httpx.Request) -> httpx.Response:
        state["hits"].append(str(request.url))
        if request.url.host == "docs.google.com":
            if state["export_status"] == 307:
                to = (
                    state["redirect_to"]
                    or "https://doc-0s-sheets.googleusercontent.com/export/x"
                )
                return httpx.Response(307, headers={"location": to})
            return httpx.Response(
                state["export_status"],
                content=b"",
                headers={"content-type": "text/html"},
            )
        return httpx.Response(
            200, content=state["body"], headers={"content-type": state["ctype"]}
        )

    real = httpx.Client

    def client(*a, **kw):
        kw["transport"] = httpx.MockTransport(handler)
        return real(*a, **kw)

    monkeypatch.setattr(catalog_sources.httpx, "Client", client)
    return state


# ---------- the link ----------


def test_a_share_link_becomes_the_csv_export_of_its_tab():
    ref = parse_sheet_url(
        f"https://docs.google.com/spreadsheets/d/{SHEET_ID}/edit#gid=123"
    )
    assert ref.export_url.endswith(f"/d/{SHEET_ID}/export?format=csv&gid=123")
    assert ref.source_key == f"{SHEET_ID}:123"


@pytest.mark.parametrize(
    "url",
    [
        "http://docs.google.com/spreadsheets/d/" + SHEET_ID,  # not https
        "https://evil.example/spreadsheets/d/" + SHEET_ID,
        "https://docs.google.com.evil.example/spreadsheets/d/" + SHEET_ID,
        "https://docs.google.com/document/d/" + SHEET_ID,  # a Doc, not a Sheet
        "https://docs.google.com/spreadsheets/d/short",
        "not a url",
    ],
)
def test_anything_but_a_google_sheets_https_link_is_refused(url):
    with pytest.raises(SourceError) as e:
        parse_sheet_url(url)
    assert e.value.code == "bad_url"


# ---------- the fetch ----------


def test_the_export_redirect_to_googleusercontent_is_followed(google):
    assert fetch_sheet_csv(parse_sheet_url(SHEET_URL)) == CSV_OK
    assert len(google["hits"]) == 2


@pytest.mark.parametrize(
    "target",
    [
        "https://169.254.169.254/latest/meta-data",
        "http://doc-0s-sheets.googleusercontent.com/x",
    ],
)
def test_a_redirect_off_the_google_hosts_is_never_followed(google, target):
    google["redirect_to"] = target
    with pytest.raises(SourceError) as e:
        fetch_sheet_csv(parse_sheet_url(SHEET_URL))
    assert e.value.code == "unreachable"
    assert len(google["hits"]) == 1  # the off-list host was never requested


def test_a_sheet_that_is_not_shared_is_reported_as_not_public(google):
    google["ctype"] = "text/html; charset=utf-8"  # Google's sign-in page
    with pytest.raises(SourceError) as e:
        fetch_sheet_csv(parse_sheet_url(SHEET_URL))
    assert e.value.code == "not_public"


def test_a_file_over_5_mb_is_refused_while_streaming(google, monkeypatch):
    monkeypatch.setattr(catalog_sources, "MAX_SOURCE_BYTES", 10)
    with pytest.raises(SourceError) as e:
        fetch_sheet_csv(parse_sheet_url(SHEET_URL))
    assert e.value.code == "too_big"


# ---------- the parser ----------


def test_hebrew_headers_rows_and_stock_words_are_read():
    out = parse_csv(CSV_OK)
    assert [(i.name, i.price, i.unit, i.in_stock) for i in out.items] == [
        ("לחם שאור", "32", "יחידה", True),
        ("חלה", "25 ₪", "יחידה", False),
    ]
    assert out.row_errors == []


def test_the_sku_is_the_source_id_and_the_name_is_the_fallback():
    out = parse_csv('מק"ט,שם\nA1,לחם\n,חלה\n'.encode())
    assert out.items[0].external_id == "A1"
    assert out.items[1].external_id.startswith("name:")


def test_an_excel_hebrew_file_with_semicolons_is_read():
    raw = "שם;מחיר\nגבינה;40\n".encode("cp1255")
    assert [(i.name, i.price) for i in parse_csv(raw).items] == [("גבינה", "40")]


def test_a_bad_row_is_reported_and_the_rest_are_kept():
    out = parse_csv("name,price\nBread,10\n,5\nBread,12\nCake,30\n".encode())
    assert [i.name for i in out.items] == ["Bread", "Cake"]
    assert out.row_errors == [(3, "missing_name"), (4, "duplicate")]


def test_a_file_with_no_name_column_is_refused_whole():
    with pytest.raises(SourceError) as e:
        parse_csv("מחיר,יחידה\n10,ק״ג\n".encode())
    assert e.value.code == "no_name_column"


# ---------- the routes ----------


def test_connecting_a_sheet_reads_it_and_makes_drafts(client, db, google):
    user, producer = _owner(db)
    r = client.post(
        "/producers/me/catalog-connections/sheet",
        json={"url": SHEET_URL, "consent": True},
        headers=auth_header(user),
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert (body["outcome"], body["items_created"]) == ("ok", 2)
    assert body["connection"]["is_primary"] is True
    rows = db.query(Product).filter(Product.producer_id == producer.id).all()
    assert sorted(p.name for p in rows) == ["חלה", "לחם שאור"]
    assert all(p.is_draft for p in rows)


def test_no_consent_no_connection(client, db, google):
    user, producer = _owner(db)
    r = client.post(
        "/producers/me/catalog-connections/sheet",
        json={"url": SHEET_URL, "consent": False},
        headers=auth_header(user),
    )
    assert (r.status_code, r.json()["detail"]["code"]) == (
        400,
        "catalog_consent_required",
    )
    assert google["hits"] == []
    assert db.query(CatalogConnection).filter_by(producer_id=producer.id).count() == 0


def test_a_first_read_that_fails_leaves_no_connection(client, db, google):
    user, producer = _owner(db)
    google["ctype"] = "text/html"
    r = client.post(
        "/producers/me/catalog-connections/sheet",
        json={"url": SHEET_URL, "consent": True},
        headers=auth_header(user),
    )
    assert (r.status_code, r.json()["detail"]["code"]) == (400, "catalog_not_public")
    assert db.query(CatalogConnection).filter_by(producer_id=producer.id).count() == 0


def test_the_connection_cap_counts_live_ones_only(client, db, google):
    user, producer = _owner(db)
    ids = []
    for gid in range(MAX_CATALOG_CONNECTIONS):
        r = client.post(
            "/producers/me/catalog-connections/sheet",
            json={
                "url": f"https://docs.google.com/spreadsheets/d/{SHEET_ID}/edit#gid={gid}",
                "consent": True,
            },
            headers=auth_header(user),
        )
        assert r.status_code == 200, r.text
        ids.append(r.json()["connection"]["id"])
    extra = {
        "url": f"https://docs.google.com/spreadsheets/d/{SHEET_ID}/edit#gid=99",
        "consent": True,
    }
    r = client.post(
        "/producers/me/catalog-connections/sheet", json=extra, headers=auth_header(user)
    )
    assert r.status_code == 409
    assert r.json()["detail"].startswith(
        f"אפשר לחבר עד {MAX_CATALOG_CONNECTIONS} גיליונות"
    )
    assert (
        client.delete(
            f"/producers/me/catalog-connections/{ids[0]}", headers=auth_header(user)
        ).status_code
        == 204
    )
    r = client.post(
        "/producers/me/catalog-connections/sheet", json=extra, headers=auth_header(user)
    )
    assert r.status_code == 200, r.text


def test_disconnecting_the_primary_hands_it_to_the_oldest_live_source(
    client, db, google
):
    user, producer = _owner(db)
    first = client.post(
        "/producers/me/catalog-connections/sheet",
        json={"url": SHEET_URL, "consent": True},
        headers=auth_header(user),
    ).json()["connection"]
    files = {"file": ("c.csv", CSV_OK, "text/csv")}
    second = client.post(
        "/producers/me/catalog-connections/csv",
        files=files,
        data={"consent": "true"},
        headers=auth_header(user),
    ).json()["connection"]
    assert (first["is_primary"], second["is_primary"]) == (True, False)
    client.delete(
        f"/producers/me/catalog-connections/{first['id']}", headers=auth_header(user)
    )
    live = client.get(
        "/producers/me/catalog-connections", headers=auth_header(user)
    ).json()
    assert [(c["id"], c["is_primary"]) for c in live] == [(second["id"], True)]


def test_another_business_cannot_run_or_disconnect_my_sheet(client, db, google):
    user, _ = _owner(db)
    other, _ = _owner(db)
    cid = client.post(
        "/producers/me/catalog-connections/sheet",
        json={"url": SHEET_URL, "consent": True},
        headers=auth_header(user),
    ).json()["connection"]["id"]
    base = f"/producers/me/catalog-connections/{cid}"
    assert client.post(base + "/run", headers=auth_header(other)).status_code == 404
    assert client.delete(base, headers=auth_header(other)).status_code == 404
    assert db.get(CatalogConnection, cid).status == "active"


def test_running_again_applies_a_new_price(client, db, google):
    user, producer = _owner(db)
    cid = client.post(
        "/producers/me/catalog-connections/sheet",
        json={"url": SHEET_URL, "consent": True},
        headers=auth_header(user),
    ).json()["connection"]["id"]
    google["body"] = "שם,מחיר\nלחם שאור,34\nחלה,25\n".encode()
    r = client.post(
        f"/producers/me/catalog-connections/{cid}/run", headers=auth_header(user)
    )
    assert r.status_code == 200, r.text
    bread = db.query(Product).filter_by(producer_id=producer.id, name="לחם שאור").one()
    db.refresh(bread)
    assert float(bread.price_min) == 34


def test_a_failed_run_is_counted_on_the_connection(client, db, google):
    user, _ = _owner(db)
    cid = client.post(
        "/producers/me/catalog-connections/sheet",
        json={"url": SHEET_URL, "consent": True},
        headers=auth_header(user),
    ).json()["connection"]["id"]
    google["export_status"] = 500
    r = client.post(
        f"/producers/me/catalog-connections/{cid}/run", headers=auth_header(user)
    )
    assert (r.status_code, r.json()["detail"]["code"]) == (400, "catalog_unreachable")
    conn = db.get(CatalogConnection, cid)
    db.refresh(conn)
    assert conn.failure_count == 1


# ---------- delete of a synced product ----------


def test_deleting_a_synced_product_hides_it_and_the_next_run_does_not_bring_it_back(
    client, db, google
):
    user, producer = _owner(db)
    cid = client.post(
        "/producers/me/catalog-connections/sheet",
        json={"url": SHEET_URL, "consent": True},
        headers=auth_header(user),
    ).json()["connection"]["id"]
    for p in db.query(Product).filter_by(producer_id=producer.id):
        p.is_draft = False
    db.commit()
    bread = db.query(Product).filter_by(producer_id=producer.id, name="לחם שאור").one()
    r = client.delete(f"/producers/me/products/{bread.id}", headers=auth_header(user))
    assert r.status_code == 204
    db.refresh(bread)
    assert bread.is_draft is True and "is_draft" in bread.owner_edited_fields
    client.post(
        f"/producers/me/catalog-connections/{cid}/run", headers=auth_header(user)
    )
    assert (
        db.query(Product).filter_by(producer_id=producer.id, name="לחם שאור").count()
        == 1
    )


def test_the_admin_draft_queue_never_offers_a_product_its_owner_deleted(
    client, db, google
):
    user, producer = _owner(db)
    admin = make_user(db, role="admin")
    client.post(
        "/producers/me/catalog-connections/sheet",
        json={"url": SHEET_URL, "consent": True},
        headers=auth_header(user),
    )
    rows = db.query(Product).filter_by(producer_id=producer.id).all()
    for p in rows:
        p.is_draft = False
    db.commit()
    gone = rows[0]
    client.delete(f"/producers/me/products/{gone.id}", headers=auth_header(user))
    queue = client.get(
        f"/admin/producers/{producer.id}/product-drafts", headers=auth_header(admin)
    )
    assert queue.status_code == 200 and queue.json() == []
    r = client.post(
        f"/admin/producers/{producer.id}/product-drafts/approve",
        json={"product_ids": None},
        headers=auth_header(admin),
    )
    assert r.json()["approved"] == 0
    db.refresh(gone)
    assert gone.is_draft is True


def test_deleting_a_hand_made_product_still_deletes_it(client, db):
    user, producer = _owner(db)
    p = Product(producer_id=producer.id, name="עוגה")
    db.add(p)
    db.commit()
    pid = p.id
    assert (
        client.delete(
            f"/producers/me/products/{pid}", headers=auth_header(user)
        ).status_code
        == 204
    )
    db.expire_all()
    assert db.get(Product, pid) is None
