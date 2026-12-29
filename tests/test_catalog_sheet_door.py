"""ADR-044 phase 2: the Sheet / CSV door of catalog sync.

The fetch runs through httpx with a MockTransport, so the real redirect and
host checks of services/catalog_sources.py run; nothing leaves the machine.
"""

import httpx
import pytest

from app.limits import MAX_CATALOG_CONNECTIONS
from app.models import User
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
        "https://evilgoogleusercontent.com/x",
        "https://attacker.googleusercontent.com/x",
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
    r = client.post(
        f"/producers/me/catalog-connections/{cid}/run", headers=auth_header(user)
    )
    assert r.status_code == 200, r.text
    rows = db.query(Product).filter_by(producer_id=producer.id, name="לחם שאור").all()
    assert [p.id for p in rows] == [bread.id]  # the same row, not a re-created twin
    db.refresh(rows[0])
    assert rows[0].is_draft is True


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


# ---------- Fable review findings (09/12) ----------


def _connect(client, user, url=SHEET_URL):
    r = client.post(
        "/producers/me/catalog-connections/sheet",
        json={"url": url, "consent": True},
        headers=auth_header(user),
    )
    assert r.status_code == 200, r.text
    return r.json()["connection"]["id"]


def _rows(n):
    return ("שם,מחיר\n" + "".join(f"מוצר {i},{10 + i}\n" for i in range(n))).encode()


def test_a_relative_redirect_stays_on_google(google):
    google["redirect_to"] = "/spreadsheets/d/x/export?format=csv&again=1"
    with pytest.raises(SourceError):
        fetch_sheet_csv(parse_sheet_url(SHEET_URL))
    assert len(google["hits"]) == 3
    assert all(h.startswith("https://docs.google.com/") for h in google["hits"])


def test_a_shorter_list_waits_for_the_owner_then_runs_when_confirmed(
    client, db, google
):
    user, _ = _owner(db)
    google["body"] = _rows(10)
    cid = _connect(client, user)
    google["body"] = _rows(6)
    path = f"/producers/me/catalog-connections/{cid}/run"
    assert client.post(path, headers=auth_header(user)).json()["outcome"] == "aborted"
    assert client.post(path, headers=auth_header(user)).json()["outcome"] == "aborted"
    r = client.post(path + "?confirm_shrink=true", headers=auth_header(user))
    assert r.json()["outcome"] == "ok"
    conn = db.get(CatalogConnection, cid)
    db.refresh(conn)
    assert conn.status == "active"


def test_adding_a_sku_column_keeps_the_same_products_in_stock(client, db, google):
    user, producer = _owner(db)
    google["body"] = "שם,מחיר\nלחם,30\nחלה,20\n".encode()
    cid = _connect(client, user)
    before = {
        p.name: p.id for p in db.query(Product).filter_by(producer_id=producer.id)
    }
    google["body"] = 'מק"ט,שם,מחיר\nB1,לחם,30\nB2,חלה,20\n'.encode()
    r = client.post(
        f"/producers/me/catalog-connections/{cid}/run", headers=auth_header(user)
    )
    assert r.status_code == 200, r.text
    db.expire_all()
    rows = db.query(Product).filter_by(producer_id=producer.id).all()
    assert {p.name: p.id for p in rows} == before
    assert sorted(p.external_id for p in rows) == ["B1", "B2"]
    assert all(p.in_stock for p in rows)


def test_a_sheet_with_headers_only_is_refused_and_leaves_no_connection(
    client, db, google
):
    user, producer = _owner(db)
    google["body"] = "שם,מחיר\n".encode()
    r = client.post(
        "/producers/me/catalog-connections/sheet",
        json={"url": SHEET_URL, "consent": True},
        headers=auth_header(user),
    )
    assert (r.status_code, r.json()["detail"]["code"]) == (400, "catalog_no_items")
    assert db.query(CatalogConnection).filter_by(producer_id=producer.id).count() == 0


def test_bad_rows_are_listed_up_to_50_then_cut():
    out = parse_csv(("name\n" + "x\n" * 200).encode())
    assert len(out.row_errors) == 50 and out.row_errors_truncated is True


@pytest.mark.parametrize("word", ["לא זמין", "נגמר", "אזל מהמלאי", "sold out"])
def test_out_of_stock_words_mean_out_of_stock(word):
    assert parse_csv(f"שם,במלאי\nלחם,{word}\n".encode()).items[0].in_stock is False


def test_an_unknown_stock_word_is_reported_not_guessed():
    # The row stays, so the product is not hidden as «gone»; its stock is
    # left as it was (None), and the owner is told which row to check.
    out = parse_csv("שם,במלאי\nלחם,אולי\n".encode())
    assert [(i.name, i.in_stock) for i in out.items] == [("לחם", None)]
    assert out.row_errors == [(2, "unknown_stock")]


@pytest.mark.parametrize("price", ["לפי משקל", "25-30", "25 שקל לקילו"])
def test_an_unreadable_price_is_reported_and_the_row_is_kept(price):
    out = parse_csv(f"שם,מחיר\nלחם,{price}\nחלה,25 ₪\nפיתה,\n".encode())
    # The row still carries its stock and text: dropping it would mark the
    # synced product out of stock.
    assert [i.name for i in out.items] == ["לחם", "חלה", "פיתה"]
    assert out.row_errors == [(2, "unknown_price")]


@pytest.mark.parametrize(
    "header",
    ["מחיר (₪)", "מחיר ₪", 'מחיר בש"ח', 'מחיר (ש"ח)', "מחיר (בש״ח)", "Price (ILS)"],
)
def test_a_price_header_with_a_currency_is_read(header):
    cell = '"' + header.replace('"', '""') + '"'
    assert parse_csv(f"שם,{cell}\nלחם,32\n".encode()).items[0].price == "32"


@pytest.mark.parametrize("header", ["מחיר מבצע", "מחיר (מבצע)", "מחיר ($)", "מחירון"])
def test_another_price_column_is_not_the_price(header):
    assert parse_csv(f"שם,{header}\nלחם,32\n".encode()).items[0].price is None


def test_a_renamed_dash_in_the_sheet_keeps_the_same_product(client, db):
    user, producer = _owner(db)

    def upload(name):
        return client.post(
            "/producers/me/catalog-connections/csv",
            files={"file": ("c.csv", f"שם,מחיר\n{name},30\n".encode(), "text/csv")},
            data={"consent": "true"},
            headers=auth_header(user),
        )

    assert upload("לחם - קטן").status_code == 200
    assert upload("לחם – קטן").status_code == 200
    rows = db.query(Product).filter(Product.producer_id == producer.id).all()
    assert [(r.name, r.in_stock) for r in rows] == [("לחם – קטן", True)]


def test_a_sheet_too_big_says_sheet_not_file(client, db, google, monkeypatch):
    user, _ = _owner(db)
    monkeypatch.setattr(catalog_sources, "MAX_SOURCE_BYTES", 10)
    r = client.post(
        "/producers/me/catalog-connections/sheet",
        json={"url": SHEET_URL, "consent": True},
        headers=auth_header(user),
    )
    assert r.json()["detail"]["code"] == "catalog_sheet_too_big"


def test_an_upload_over_5_mb_is_refused(client, db):
    user, producer = _owner(db)
    big = b"name\n" + b"x" * (5 * 1024 * 1024)
    r = client.post(
        "/producers/me/catalog-connections/csv",
        files={"file": ("c.csv", big, "text/csv")},
        data={"consent": "true"},
        headers=auth_header(user),
    )
    assert r.status_code in (400, 413)
    assert db.query(CatalogConnection).filter_by(producer_id=producer.id).count() == 0


def test_a_csv_is_not_run_again_and_a_revoked_sheet_is_not_run(client, db, google):
    user, _ = _owner(db)
    csv_id = client.post(
        "/producers/me/catalog-connections/csv",
        files={"file": ("c.csv", CSV_OK, "text/csv")},
        data={"consent": "true"},
        headers=auth_header(user),
    ).json()["connection"]["id"]
    r = client.post(
        f"/producers/me/catalog-connections/{csv_id}/run", headers=auth_header(user)
    )
    assert (r.status_code, r.json()["detail"]["code"]) == (409, "catalog_csv_no_rerun")
    sheet_id = _connect(client, user)
    client.delete(
        f"/producers/me/catalog-connections/{sheet_id}", headers=auth_header(user)
    )
    r = client.post(
        f"/producers/me/catalog-connections/{sheet_id}/run", headers=auth_header(user)
    )
    assert (r.status_code, r.json()["detail"]["code"]) == (
        409,
        "catalog_connection_revoked",
    )


def test_reconnecting_a_disconnected_sheet_brings_back_the_same_row(client, db, google):
    user, producer = _owner(db)
    first = _connect(client, user)
    client.delete(
        f"/producers/me/catalog-connections/{first}", headers=auth_header(user)
    )
    assert _connect(client, user) == first
    assert db.query(CatalogConnection).filter_by(producer_id=producer.id).count() == 1


def test_a_product_of_a_disconnected_sheet_is_deleted_as_usual(client, db, google):
    user, producer = _owner(db)
    cid = _connect(client, user)
    p = db.query(Product).filter_by(producer_id=producer.id).first()
    p.is_draft = False
    db.commit()
    pid = p.id
    client.delete(f"/producers/me/catalog-connections/{cid}", headers=auth_header(user))
    assert (
        client.delete(
            f"/producers/me/products/{pid}", headers=auth_header(user)
        ).status_code
        == 204
    )
    db.expire_all()
    assert db.get(Product, pid) is None


def _owner_hid_one(client, db):
    user, producer = _owner(db)
    _connect(client, user)
    rows = (
        db.query(Product)
        .filter_by(producer_id=producer.id)
        .order_by(Product.name)
        .all()
    )
    for p in rows:
        p.is_draft = False
    db.commit()
    assert (
        client.delete(
            f"/producers/me/products/{rows[0].id}", headers=auth_header(user)
        ).status_code
        == 204
    )
    return producer, rows


def test_the_admin_cannot_delete_a_product_its_owner_hid(client, db, google):
    producer, rows = _owner_hid_one(client, db)
    admin = make_user(db, role="admin")
    r = client.delete(
        f"/admin/producers/{producer.id}/product-drafts/{rows[0].id}",
        headers=auth_header(admin),
    )
    assert r.status_code == 404


def test_the_admin_can_still_reorder_after_an_owner_hid_a_product(db, client, google):
    from app.services.product_organize import set_order

    producer, rows = _owner_hid_one(client, db)
    # The admin's list (drafts included) no longer shows the hidden row.
    set_order(db, producer.id, [p.id for p in rows[1:]], include_drafts=True)


def test_a_hidden_product_does_not_count_toward_the_product_cap(
    client, db, google, monkeypatch
):
    from app import limits

    producer, rows = _owner_hid_one(client, db)
    owner = db.query(User).filter(User.producer_id == producer.id).first()
    # 2 rows: one live, one hidden. A cap of 2 must still take a third product.
    monkeypatch.setitem(limits.CAPS, "products", 2)
    r = client.post(
        "/producers/me/products",
        json={"name": "עוגת שמרים", "price_min": 30},
        headers=auth_header(owner),
    )
    assert r.status_code in (200, 201), r.text


def test_a_visitor_and_a_customer_are_refused_on_every_catalog_route(client, db):
    """The five routes are the owner's own: no token → 401, a customer → 403."""
    customer = make_user(db, role="consumer")
    db.commit()
    as_customer = auth_header(customer)
    sheet = {"url": SHEET_URL, "consent": True}
    csv_file = {"file": ("c.csv", CSV_OK, "text/csv")}

    assert client.get("/producers/me/catalog-connections").status_code == 401
    assert (
        client.get("/producers/me/catalog-connections", headers=as_customer).status_code
        == 403
    )
    assert (
        client.post("/producers/me/catalog-connections/sheet", json=sheet).status_code
        == 401
    )
    assert (
        client.post(
            "/producers/me/catalog-connections/sheet", json=sheet, headers=as_customer
        ).status_code
        == 403
    )
    r = client.post(
        "/producers/me/catalog-connections/csv",
        files=csv_file,
        data={"consent": "true"},
    )
    assert r.status_code == 401
    r = client.post(
        "/producers/me/catalog-connections/csv",
        files=csv_file,
        data={"consent": "true"},
        headers=as_customer,
    )
    assert r.status_code == 403
    assert client.post("/producers/me/catalog-connections/1/run").status_code == 401
    assert (
        client.post(
            "/producers/me/catalog-connections/1/run", headers=as_customer
        ).status_code
        == 403
    )
    assert client.delete("/producers/me/catalog-connections/1").status_code == 401
    assert (
        client.delete(
            "/producers/me/catalog-connections/1", headers=as_customer
        ).status_code
        == 403
    )


def test_a_blank_stock_cell_is_in_stock_and_no_stock_column_says_nothing():
    # The ingest leaves stock alone for None, so a cleared «לא» must not be None.
    with_column = parse_csv("שם,במלאי\nלחם,\nחלה,לא\n".encode()).items
    assert [i.in_stock for i in with_column] == [True, False]
    assert parse_csv("שם,מחיר\nלחם,30\n".encode()).items[0].in_stock is None


def test_clearing_the_sold_out_word_puts_the_product_back(db):
    from app.models.catalog_sync import CatalogConnection
    from app.services.catalog_ingest import ingest_snapshot
    from app.utils.clock import utc_now
    from conftest import make_producer

    conn = CatalogConnection(
        producer_id=make_producer(db).id,
        kind="sheet",
        source_url="https://docs.google.com/spreadsheets/d/x",
        source_key="x",
        is_primary=True,
        status="active",
        consent_at=utc_now(),
    )
    db.add(conn)
    db.commit()
    seen = []
    for word in ("כן", "לא", ""):
        items = parse_csv(f"שם,מחיר,במלאי\nלחם,30,{word}\n".encode()).items
        ingest_snapshot(db, conn, items, utc_now())
        seen.append(db.query(Product).filter_by(connection_id=conn.id).one().in_stock)
    assert seen == [True, False, True]


# ---------- rows that could not be read (MEH-4467) ----------


def _stock_of(db, producer):
    db.expire_all()
    return {
        p.name: p.in_stock
        for p in db.query(Product).filter_by(producer_id=producer.id).all()
    }


def test_a_row_that_cannot_be_read_does_not_mark_its_product_sold_out(
    client, db, google
):
    user, producer = _owner(db)
    google["body"] = (
        "שם,מחיר,במלאי\nלחם,30,כן\nחלה,20,כן\nפיתה,5,כן\nבאגט,12,כן\n".encode()
    )
    cid = _connect(client, user)
    # The owner typed a stock word the reader does not know on one row.
    google["body"] = (
        "שם,מחיר,במלאי\nלחם,30,כן\nחלה,20,אולי\nפיתה,5,כן\nבאגט,12,כן\n".encode()
    )
    r = client.post(
        f"/producers/me/catalog-connections/{cid}/run", headers=auth_header(user)
    )
    assert r.status_code == 200, r.text
    assert r.json()["row_errors"] == [{"row": 3, "reason": "unknown_stock"}]
    assert _stock_of(db, producer) == {
        "לחם": True,
        "חלה": True,
        "פיתה": True,
        "באגט": True,
    }


def test_rows_past_the_row_limit_do_not_mark_their_products_sold_out(
    client, db, google, monkeypatch
):
    user, producer = _owner(db)
    google["body"] = "שם,מחיר\nלחם,30\nחלה,20\nפיתה,5\nבאגט,12\n".encode()
    cid = _connect(client, user)
    monkeypatch.setattr(catalog_sources, "MAX_ROWS", 3)
    r = client.post(
        f"/producers/me/catalog-connections/{cid}/run", headers=auth_header(user)
    )
    assert r.status_code == 200, r.text
    assert _stock_of(db, producer)["באגט"] is True


def test_doubled_quotes_are_read_right_in_a_long_file():
    # The dialect was guessed from the first 4,096 characters, which here end
    # inside a quoted cell: «""» then stayed doubled in the text.
    desc = 'עוגה ""טובה"" ' * 400
    raw = ('שם,מחיר,תיאור\nלחם,30,"' + desc + '"\nחלה,20,רגיל\n').encode()
    items = parse_csv(raw).items
    assert items[0].description == ('עוגה "טובה" ' * 400).strip()
    assert [(i.name, i.price) for i in items] == [("לחם", "30"), ("חלה", "20")]


def test_semicolons_are_still_found_in_a_long_quoted_file():
    desc = 'עוגה ""טובה"" ' * 400
    raw = ('שם;מחיר;תיאור\nלחם;30;"' + desc + '"\nחלה;20;רגיל\n').encode()
    assert [(i.name, i.price) for i in parse_csv(raw).items] == [
        ("לחם", "30"),
        ("חלה", "20"),
    ]


def test_only_a_row_with_no_name_is_unread_and_keeps_its_sku():
    # An unknown stock word leaves the row in (its stock says nothing); a row
    # with a SKU and no name still names a product that is in the sheet.
    raw = "שם,מקט,במלאי\nלחם,A1,אולי\n,B2,כן\nחלה,C3,כן\n".encode()
    got = parse_csv(raw)
    assert [(i.external_id, i.stock_unread) for i in got.items] == [
        ("A1", True),
        ("C3", False),
    ]
    assert got.unread_ids == {"B2"}


def test_an_unread_row_with_no_id_stops_the_gone_marking():
    got = parse_csv("שם,מחיר,במלאי\nלחם,30,כן\n,25,אולי\n".encode())
    assert [i.external_id for i in got.items] == ["name:לחם"]
    assert got.unread_overflow is True


def test_a_row_that_names_no_product_keeps_every_product_until_a_clean_sync(
    client, db, google
):
    # Enough valid rows that the shrink guard lets the run through.
    user, producer = _owner(db)
    google["body"] = _rows(10)
    cid = _connect(client, user)
    path = f"/producers/me/catalog-connections/{cid}/run"
    damaged = _rows(9).decode() + ",99\n"  # «מוצר 9» left out, a row with no name
    google["body"] = damaged.encode()
    assert client.post(path, headers=auth_header(user)).json()["outcome"] == "ok"
    db.expire_all()
    last = db.query(Product).filter_by(producer_id=producer.id, name="מוצר 9").one()
    assert last.in_stock is True
    google["body"] = _rows(9)
    assert client.post(path, headers=auth_header(user)).json()["outcome"] == "ok"
    db.expire_all()
    db.refresh(last)
    assert last.in_stock is False


def test_unread_rows_past_their_own_limit_stop_the_gone_marking(monkeypatch):
    monkeypatch.setattr(catalog_sources, "MAX_ROWS", 1)
    monkeypatch.setattr(catalog_sources, "MAX_UNREAD_IDS", 2)
    raw = "שם,מחיר\nלחם,30\nחלה,20\nפיתה,5\nבאגט,12\n".encode()
    got = parse_csv(raw)
    assert got.unread_overflow is True
    assert got.unread_ids == set()
