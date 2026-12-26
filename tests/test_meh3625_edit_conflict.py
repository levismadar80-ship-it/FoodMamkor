"""MEH-3625: two people edit the same record at once.

Each case opens the form twice (two GETs), saves one, then saves the other
with what it was opened with (`seen`), and asserts what is stored.
"""

from datetime import timedelta

import pytest
from app.models.models import Category, Event, Experience, ProducerLocation, Product
from app.schemas.experiences import ExperienceUpdate
from app.services.edit_conflict import EXPERIENCE_LINKED, merge_with_newer
from app.utils.clock import israel_today
from conftest import auth_header, make_producer, make_user
from fastapi import HTTPException


@pytest.fixture()
def shop(db):
    producer = make_producer(db, name="משק לבדיקה", status="approved")
    owner = make_user(db, role="producer", email="owner-3625@example.com")
    owner.producer_id = producer.id
    db.commit()
    admin = make_user(db, role="admin", email="admin-3625@example.com")
    return producer, auth_header(owner), auth_header(admin)


def _put(client, url, headers, opened, **changes):
    """Save the form: the changed fields, and what each was when it opened."""
    seen = {k: opened.get(k) for k in changes}
    return client.put(url, json={**changes, "seen": seen}, headers=headers)


def _whole(opened, fields, **changes):
    """A form that sends every field it shows, changed or not."""
    return {**{f: opened[f] for f in fields}, **changes}


def _conflict(resp):
    assert resp.status_code == 409, resp.text
    assert resp.json()["detail"]["code"] == "edit_conflict"


# ---------- the business page: owner and admin ----------

PAGE = ("description", "short_description", "instagram", "website", "images")


def _open_both(client, producer, owner, admin):
    mine = client.get("/producers/me", headers=owner).json()
    theirs = client.get(f"/admin/producers/{producer.id}", headers=admin).json()
    return mine, theirs


def test_admin_save_keeps_what_the_owner_changed_meanwhile(client, db, shop):
    producer, owner, admin = shop
    mine, theirs = _open_both(client, producer, owner, admin)
    assert (
        _put(
            client, "/producers/me", owner, mine, description="ביצים טריות מהלול שלנו"
        ).status_code
        == 200
    )

    # The admin form sends the whole page, and only the site was changed in it.
    body = _whole(theirs, PAGE, website="https://example.com")
    resp = _put(client, f"/admin/producers/{producer.id}", admin, theirs, **body)

    assert resp.status_code == 200, resp.text
    db.refresh(producer)
    assert producer.description == "ביצים טריות מהלול שלנו"
    assert producer.website == "https://example.com"


def test_both_changed_the_same_field_the_second_is_refused(client, db, shop):
    producer, owner, admin = shop
    mine, theirs = _open_both(client, producer, owner, admin)
    url = f"/admin/producers/{producer.id}"
    assert (
        _put(client, url, admin, theirs, description="גרסה של האדמין").status_code
        == 200
    )

    _conflict(
        _put(
            client,
            "/producers/me",
            owner,
            mine,
            description="גרסה של בעלי העסק",
            website="https://example.com",
        )
    )
    db.refresh(producer)
    assert producer.description == "גרסה של האדמין"
    assert producer.website is None  # refused whole, not half saved


@pytest.mark.parametrize("who", ["owner", "admin"])
def test_a_business_changes_its_categories(client, db, shop, who):
    """MEH-4467: the ids were compared as text against the numbers the form
    sent, so with nobody else editing every change of category was refused."""
    producer, owner, admin = shop
    first = Category(name="דבש לבדיקה", slug="honey-4467", emoji="🍯")
    second = Category(name="ביצים לבדיקה", slug="eggs-4467", emoji="🥚")
    db.add_all([first, second])
    db.flush()
    producer.categories = [first]
    db.commit()
    url, headers = (
        ("/producers/me", owner)
        if who == "owner"
        else (f"/admin/producers/{producer.id}", admin)
    )
    seen = {"category_ids": [first.id]}
    body = {"category_ids": [first.id, second.id], "seen": seen}

    resp = client.put(url, json=body, headers=headers)
    assert resp.status_code == 200, resp.text
    db.refresh(producer)
    assert {c.id for c in producer.categories} == {first.id, second.id}

    # The other tab still holds the first list: that one is a real conflict.
    _conflict(
        client.put(
            url, json={"category_ids": [second.id], "seen": seen}, headers=headers
        )
    )


def test_both_typed_the_same_value_is_not_a_conflict(client, db, shop):
    producer, owner, admin = shop
    mine, theirs = _open_both(client, producer, owner, admin)
    url = f"/admin/producers/{producer.id}"
    assert (
        _put(client, url, admin, theirs, website="https://example.com").status_code
        == 200
    )
    resp = _put(client, "/producers/me", owner, mine, website="https://example.com")
    assert resp.status_code == 200, resp.text


def test_without_seen_the_save_is_as_before(client, db, shop):
    producer, owner, admin = shop
    _put(
        client,
        f"/admin/producers/{producer.id}",
        admin,
        {},
        website="https://a.example.com",
    )
    resp = client.put(
        "/producers/me", json={"website": "https://b.example.com"}, headers=owner
    )
    assert resp.status_code == 200, resp.text
    db.refresh(producer)
    assert producer.website == "https://b.example.com"


def test_linked_fields_are_one_edit(client, db, shop):
    """The number from one editor and the label from the other is a pair
    neither of them wrote."""
    producer, owner, admin = shop
    producer.secondary_phone, producer.secondary_phone_label = "0521111111", "להזמנות"
    db.commit()
    mine, theirs = _open_both(client, producer, owner, admin)
    assert (
        _put(
            client,
            f"/admin/producers/{producer.id}",
            admin,
            theirs,
            secondary_phone="0522222222",
            secondary_phone_label="להזמנות",
        ).status_code
        == 200
    )
    _conflict(
        _put(
            client,
            "/producers/me",
            owner,
            mine,
            secondary_phone="0521111111",
            secondary_phone_label="למשלוחים",
        )
    )


def test_an_unknown_or_oversized_seen_changes_nothing(client, db, shop):
    producer, owner, _ = shop
    resp = client.put(
        "/producers/me",
        json={"website": "https://a.example.com", "seen": {"nope": 1, "status": "x"}},
        headers=owner,
    )
    assert resp.status_code == 200, resp.text
    huge = {str(i): i for i in range(101)}
    resp = client.put(
        "/producers/me", json={"website": None, "seen": huge}, headers=owner
    )
    assert resp.status_code == 422


def test_an_untouched_page_echoed_back_is_never_a_conflict(client, db, shop):
    """Every field both shapes carry: the read shape must compare equal to
    itself, or a lone editor would be refused her own save."""
    from app.schemas.schemas import ProducerAdminUpdate

    producer, _, admin = shop
    url = f"/admin/producers/{producer.id}"
    opened = client.get(url, headers=admin).json()
    seen = {k: v for k, v in opened.items() if k in ProducerAdminUpdate.model_fields}
    assert len(seen) > 40
    resp = client.put(
        url, json={"description": "תיאור חדש לגמרי", "seen": seen}, headers=admin
    )
    assert resp.status_code == 200, resp.text


# ---------- product, place, event, workshop ----------


def _product(db, producer):
    row = Product(
        producer_id=producer.id, name="גבינת עיזים", price_min=25, is_draft=False
    )
    db.add(row)
    db.commit()
    return (
        f"/producers/me/products/{row.id}",
        "/producers/me/products",
        row,
        {
            "keep": ("price_min", 30, "price_min", "30.00"),
            "mine": ("description", "גבינה רכה, 200 גרם"),
        },
    )


def _place(db, producer):
    row = ProducerLocation(
        producer_id=producer.id, kind="branch", city="חיפה", is_primary=True
    )
    db.add(row)
    db.commit()
    return (
        f"/producers/me/locations/{row.id}",
        "/producers/me/locations",
        row,
        {
            "keep": ("phone", "0521234567", "phone", "0521234567"),
            "mine": ("pickup_note", "הכניסה מאחור"),
        },
    )


def _event(db, producer):
    row = Event(
        producer_id=producer.id,
        title="קטיף פטל",
        category="קטיף",
        city="גבעת עדה",
        event_date=israel_today() + timedelta(days=10),
        price=40,
    )
    db.add(row)
    db.commit()
    return (
        f"/events/{row.id}",
        "/events/mine",
        row,
        {
            "keep": ("title", "קטיף פטל בזריחה", "title", "קטיף פטל בזריחה"),
            "mine": ("description", "מביאים כובע ומים"),
        },
    )


@pytest.mark.parametrize("make", [_product, _place, _event])
def test_two_tabs_on_one_record(client, db, shop, make):
    producer, owner, _ = shop
    url, list_url, row, case = make(db, producer)
    rows = client.get(list_url, headers=owner)
    assert rows.status_code == 200, rows.text
    opened = next(r for r in rows.json() if r["id"] == str(row.id))
    k_field, k_value, _, _ = case["keep"]
    m_field, m_value = case["mine"]

    first = _put(client, url, owner, opened, **{k_field: k_value})
    assert first.status_code == 200, first.text
    # The second tab sends the whole form, with the old value of the first's field.
    both = {k_field: opened[k_field], m_field: m_value}
    second = _put(client, url, owner, opened, **both)
    assert second.status_code == 200, second.text
    saved = second.json()
    assert saved[k_field] == first.json()[k_field]
    assert saved[m_field] == m_value

    _conflict(_put(client, url, owner, opened, **{m_field: "משהו אחר לגמרי"}))


def test_workshop_owner_and_admin(client, db, shop):
    producer, _, admin = shop
    host = make_user(db, role="producer", email="host-3625@example.com")
    host.producer_id = producer.id
    row = Experience(
        host_user_id=host.id,
        title="סדנת ריבות",
        description="שעתיים של ריבה מהשדה שלנו",
        category="בישול",
        city="גבעת עדה",
        location_type="public",
        status="pending",
        is_recurring=True,
        event_date=israel_today() + timedelta(days=9),
        sessions=[
            {
                "date": (israel_today() + timedelta(days=9)).isoformat(),
                "time": "10:00",
                "participants_count": 0,
            }
        ],
    )
    db.add(row)
    db.commit()
    owner = auth_header(host)
    opened = client.get("/experiences/mine", headers=owner).json()[0]
    dates = [
        {k: s[k] for k in ("date", "time", "participants_count")}
        for s in opened["sessions"]
    ]
    assert dates

    first = client.put(
        f"/admin/experiences/{row.id}",
        json={
            "requirements": "נעליים סגורות",
            "owner_consent": True,
            "seen": {"requirements": opened["requirements"]},
        },
        headers=admin,
    )
    assert first.status_code == 200, first.text
    # The owner's form sends its dates back as it got them: not a change.
    second = _put(
        client,
        f"/experiences/{row.id}",
        owner,
        opened,
        sessions=dates,
        requirements=opened["requirements"],
        address="רחוב הגפן 3",
    )
    assert second.status_code == 200, second.text
    assert second.json()["requirements"] == "נעליים סגורות"
    assert second.json()["address"] == "רחוב הגפן 3"
    _conflict(
        client.put(
            f"/admin/experiences/{row.id}",
            json={
                "address": "רחוב אחר 9",
                "owner_consent": True,
                "seen": {"address": None},
            },
            headers=admin,
        )
    )


def _date(days, count=0):
    day = (israel_today() + timedelta(days=days)).isoformat()
    return {"date": day, "time": "10:00", "participants_count": count}


def _merge_workshop(seen, body, now):
    """The merge alone, for the parsed date lists (no route needed)."""
    data = ExperienceUpdate(**body, seen=seen)
    out = merge_with_newer(data, now, linked=EXPERIENCE_LINKED)
    return out.model_fields_set - {"seen"}


def test_workshop_dates_nobody_touched_here_are_kept_as_the_other_left_them():
    opened = {"sessions": [{**_date(9), "spots_left": 5, "registered": 0}]}
    now = {"sessions": [{**_date(9, count=3), "spots_left": 2, "registered": 0}]}
    assert _merge_workshop(opened, {"sessions": [_date(9)]}, now) == set()

    course = [{"date": _date(d)["date"], "time": "10:00"} for d in (9, 16)]
    moved = [{"date": _date(d)["date"], "time": "10:00"} for d in (10, 16)]
    kept = _merge_workshop(
        {"course_meetings": course},
        {"course_meetings": course},
        {"course_meetings": moved},
    )
    assert kept == set()


def test_a_workshop_date_that_started_meanwhile_is_not_an_edit():
    opened = {"sessions": [_date(-1), _date(9)]}
    now = {"sessions": [_date(9)]}
    body = {"sessions": [_date(-1), _date(9), _date(16)]}
    assert _merge_workshop(opened, body, now) == {"sessions"}


def test_both_changed_the_workshop_dates():
    with pytest.raises(HTTPException) as refused:
        _merge_workshop(
            {"sessions": [_date(9)]},
            {"sessions": [_date(9), _date(16)]},
            {"sessions": [_date(9), _date(23)]},
        )
    assert refused.value.status_code == 409


def test_admin_note_keeps_the_delivery_the_owner_turned_on(client, db, shop):
    producer, owner, admin = shop
    _, theirs = _open_both(client, producer, owner, admin)
    turned_on = client.put(
        "/producers/me",
        json={"offers_delivery": True, "delivery_area_cities": ["חיפה", "עכו"]},
        headers=owner,
    )
    assert turned_on.status_code == 200, turned_on.text

    def save(cities):
        body = {
            "offers_delivery": False,
            "delivery_area_cities": cities,
            "admin_notes": "לחזור אליהם",
        }
        seen = {
            "offers_delivery": theirs["offers_delivery"],
            "delivery_area_cities": [a["city"] for a in theirs["delivery_areas"]],
            "admin_notes": theirs.get("admin_notes"),
        }
        return client.put(
            f"/admin/producers/{producer.id}",
            json={**body, "seen": seen},
            headers=admin,
        )

    resp = save([])
    assert resp.status_code == 200, resp.text
    db.refresh(producer)
    assert producer.offers_delivery is True
    assert {a.city for a in producer.delivery_areas} == {"חיפה", "עכו"}
    assert producer.admin_notes == "לחזור אליהם"
    _conflict(save(["צפת"]))


def test_a_deeply_nested_seen_is_refused(client, shop):
    _, owner, _ = shop
    deep = []
    for _ in range(200):
        deep = [deep]
    resp = client.put(
        "/producers/me",
        json={"description": "ביצים", "seen": {"description": deep}},
        headers=owner,
    )
    assert resp.status_code == 422, resp.text
