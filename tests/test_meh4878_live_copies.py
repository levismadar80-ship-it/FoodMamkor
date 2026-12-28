"""MEH-4878: staging's copies of the published businesses. The real script on
the test DB, with an invented page in place of the live site's answer."""

import copy
import http.client
import json
import re
import typing
import urllib.error

import pytest
from pydantic import BaseModel

from app.models import Category, Producer
from app.models.catalog import (
    DeliveryArea,
    ProducerLocation,
    ProductOptionGroup,
    ProductOptionLink,
    ProductVariant,
)
from app.models.product_orders import ProducerOrderSettings
from app.schemas.producer_out import ProducerDetailOut
from scripts import _seed_type_demos_data as photos
from scripts import copy_live_businesses as script
from scripts._live_copy_fields import BUILT, COPIED, LEFT_OUT
from scripts.check_no_demo_data import scan

LIVE_ID = "11111111-1111-4111-8111-111111111111"
BREAD_ID = "22222222-2222-4222-8222-222222222222"
SAUCES_ID = "33333333-3333-4333-8333-333333333333"
LIVE_PHOTO = "https://res.cloudinary.com/x/image/upload/live-photo.jpg"
SECRETS = (
    "0521112233",
    "052-111-2233",
    "+972 52 111 2233",
    "owner@bakery-real.co.il",
    "bakery-real.co.il/order",
    "https://wa.me/972521112233",
    "@real_bakery_il",
)
# What none of the written rows may hold, in any spelling.
TRACES = re.compile(r"52\D{0,3}111\D?2233|bakery-real|real_bakery_il|wa\.me|live-photo")


def _page(**changes):
    bait = " · ".join(SECRETS)
    product = {
        "id": BREAD_ID,
        "name": "כיכר כוסמין",
        "description": f"לחם. {bait}",
        "price_range": "₪30-45",
        "price_min": 30.0,
        "price_max": 45.0,
        "price_unit": "unit",
        "image_url": LIVE_PHOTO,
        "ingredients": f"קמח, מים. {bait}",
        "storage_info": bait,
        "allergens": ["gluten"],
        "position": 0,
        "group_id": "g-1",
        "variants": [
            {"id": LIVE_ID, "name": "גדולה", "price_agorot": 4500, "in_stock": True},
            {"id": LIVE_ID, "name": "קטנה", "price_agorot": 3000, "in_stock": False},
        ],
        "option_groups": [
            {
                "id": SAUCES_ID,
                "name": "תוספות",
                "min_select": 0,
                "max_select": 2,
                "max_per_option": 1,
                "options": [
                    {
                        "id": LIVE_ID,
                        "name": "זיתים",
                        "price_agorot": 300,
                        "in_stock": True,
                        "is_default": False,
                        "size_prices": {"גדולה": 500},
                    }
                ],
            }
        ],
    }
    second = {**product, "id": SAUCES_ID, "name": "חלה", "image_url": None}
    page = {
        "id": LIVE_ID,
        "slug": "invented-bakery",
        "name": "מאפייה מומצאת",
        "kind": "producer",
        "description": f"פלונית אלמונית אופה כל בוקר מ-07:30 עד 14:00. {bait}",
        "short_description": bait,
        "city": "חיפה",
        "lat": 32.794,
        "lng": 34.9896,
        "phone": "052-1112233",
        "secondary_phone": "0521112233",
        "contact_email": "owner@bakery-real.co.il",
        "contact_name": "פלונית אלמונית",
        "website": "https://bakery-real.co.il",
        "instagram": "real_bakery_il",
        "facebook": "https://facebook.com/real_bakery_il",
        "whatsapp_group": "https://chat.whatsapp.com/real_bakery_il",
        "google_place_id": "ChIJreal_bakery_il",
        "payment_info": {"methods": ["bit"], "link": "https://bakery-real.co.il/pay"},
        "primary_contact_method": "instagram",
        "owner_bio": "סיפור אישי של הבעלים",
        "logo_url": LIVE_PHOTO,
        "images": [LIVE_PHOTO] * 12,
        "categories": [{"id": 9001, "slug": "bread"}, {"id": 9002, "slug": "not-here"}],
        "availability_state": "accepting_orders",
        "verified_at": "2026-11-02T08:00:00Z",
        "verification_doc_type": "license",
        "vacation_until": None,
        "opening_date": "2026-10-01",
        "has_physical_location": True,
        "offers_delivery": True,
        "delivery_excluded_cities": [],
        "partner_stores": [],
        "cuisine_styles": [],
        "avg_rating": 4.9,
        "reviews_count": 40,
        "established_year": 1998,
        "custom_questions": [f"יש משלוח? {bait}"],
        "extra_hours": None,
        "locations": [
            {
                "kind": "branch",
                "label": f"הסניף {bait}",
                "city": "חיפה",
                "lat": 32.794,
                "lng": 34.9896,
                "is_primary": True,
                "phone": "0521112233",
                "pickup_note": bait,
                "pickup_group_url": "https://chat.whatsapp.com/real_bakery_il",
                "precision": "approximate",
            }
        ],
        "delivery_areas": [
            {
                "id": LIVE_ID,
                "city": "חיפה",
                "delivery_fee": 20,
                "delivery_days": ["fri"],
            },
            {"id": LIVE_ID, "city": "עכו", "min_order": 100},
        ],
        "product_groups": [{"id": "g-1", "name": "לחמים", "hours": None}],
        "products": [product, second],
        "top_product_id": BREAD_ID,
        "a_field_the_site_added_yesterday": bait,
    }
    return {**page, **changes}


@pytest.fixture
def site(db):
    db.add(Category(name="לחם", slug="bread", emoji="x"))
    db.commit()
    return db


def _written(db, slug="invented-bakery-copy"):
    db.expire_all()
    return db.query(Producer).filter(Producer.slug == slug).one()


# ------------------------------------------------------------ the closed list


def _models(model, seen):
    seen[model.__name__] = model
    for field in model.model_fields.values():
        for inner in _inner(field.annotation):
            if inner.__name__ not in seen:
                _models(inner, seen)
    return seen


def _inner(annotation):
    if isinstance(annotation, type) and issubclass(annotation, BaseModel):
        return [annotation]
    return [m for arg in typing.get_args(annotation) for m in _inner(arg)]


def test_every_field_of_the_public_page_is_decided_once():
    """A new field on the site lands here: copy it, build it or leave it out,
    in backend/scripts/_live_copy_fields.py."""
    models = _models(ProducerDetailOut, {})
    listed = set(COPIED) | set(BUILT) | set(LEFT_OUT)
    assert listed <= set(models)
    for name in sorted(listed):
        sets = [lists.get(name, frozenset()) for lists in (COPIED, BUILT, LEFT_OUT)]
        decided = [field for fields in sets for field in fields]
        assert sorted(decided) == sorted(models[name].model_fields), name
        # Copied by one name for the answer and the column: a renamed one is BUILT.
        for field in COPIED.get(name, ()):
            assert models[name].model_fields[field].serialization_alias is None, field


# ----------------------------------------------------------------- the copy


def test_no_contact_owner_text_or_photo_of_the_business_reaches_a_row(site):
    assert script.write_copies(site, [_page(order_cancel_cutoff_hours=12)]) == (1, 0)
    producer = _written(site)
    # The source cutoff is a derived order-setting value, not a copied column.
    assert site.query(ProducerOrderSettings).filter_by(producer_id=producer.id).count() == 0
    rows = [
        producer,
        *producer.products,
        *producer.locations,
        *site.query(ProductVariant),
        *site.query(ProductOptionGroup),
        *site.query(DeliveryArea),
    ]
    dump = json.dumps(
        [
            {key: str(getattr(row, key)) for key in row.__mapper__.column_attrs.keys()}
            for row in rows
        ],
        ensure_ascii=False,
    )
    assert not TRACES.search(dump)
    for value in ("פלונית", "סיפור אישי", LIVE_ID, BREAD_ID, SAUCES_ID):
        assert value not in dump
    ours = {v for v in vars(photos).values() if str(v).startswith("https://res.")}
    assert len(producer.images) == 12
    assert set(producer.images) <= ours
    assert producer.products[0].image_url in ours


def test_what_makes_the_page_real_is_kept(site):
    script.write_copies(site, [_page()])
    producer = _written(site)
    assert producer.name == "מאפייה מומצאת"
    assert "07:30 עד 14:00" in producer.description
    assert producer.established_year == 1998
    bread, challah = sorted(producer.products, key=lambda p: p.name != "כיכר כוסמין")
    assert (float(bread.price_min), float(bread.price_max)) == (30.0, 45.0)
    assert producer.top_product_id == bread.id
    assert challah.image_url is None
    assert bread.group_id == producer.product_groups[0]["id"] != "g-1"
    assert {(v.name, v.price_agorot, v.in_stock) for v in bread.variants} == {
        ("גדולה", 4500, True),
        ("קטנה", 3000, False),
    }
    # One group of the business, linked by both dishes.
    group = site.query(ProductOptionGroup).one()
    assert group.options[0]["size_prices"] == {"גדולה": 500}
    assert site.query(ProductOptionLink).count() == 2
    assert {a.city for a in site.query(DeliveryArea)} == {"חיפה", "עכו"}
    # An approximate pin stays approximate: the exact address is not public.
    assert site.query(ProducerLocation).one().location_precision == "approximate"
    # No reviews are copied, so no rating may show.
    assert not producer.avg_rating
    assert not producer.reviews_count


def test_an_owner_name_that_is_the_business_name_stays(site):
    page = _page(name="העוגות של פלונית אלמונית", top_product_id=None)
    script.write_copies(site, [{**page, "top_product_name": "עוגת גבינה"}])
    producer = _written(site)
    assert producer.name == "העוגות של פלונית אלמונית"
    assert "פלונית אלמונית אופה" in producer.description
    assert producer.top_product_name == "עוגת גבינה"
    assert producer.contact_name is None


def test_the_contact_button_leads_to_a_made_up_contact(site):
    script.write_copies(site, [_page()])
    producer = _written(site)
    # The live page's Instagram has no made-up twin, so the button is WhatsApp.
    assert producer.primary_contact_method == "whatsapp"
    assert re.fullmatch(r"0500002\d{3}", producer.phone)
    assert producer.contact_email == "copy-0@example.com"
    assert producer.website == "https://example.com/"
    assert producer.instagram is None


def test_a_copy_is_on_the_site_and_marked_as_a_copy(site, client):
    script.write_copies(site, [_page()])
    listed = client.get("/producers?limit=100").json()
    assert [p["slug"] for p in listed] == ["invented-bakery-copy"]
    page = client.get("/producers/by-slug/invented-bakery-copy")
    assert page.status_code == 200
    assert len(page.json()["products"]) == 2
    assert len(scan(site)["hits"]["producers_admin_notes_demo"]) == 1


PHONE, LINK = "050-0000000", "example.com"


@pytest.mark.parametrize(
    ("text", "instead"),
    [
        ("052-111-2233", PHONE),
        ("0521112233", PHONE),
        ("052 - 111 - 2233", PHONE),
        ("052\u2013111\u20132233", PHONE),
        ("052\u05be1112233", PHONE),
        ("052/1112233", PHONE),
        ("052-\u200e1112233", PHONE),
        ("(052) 1112233", PHONE),
        ("+972-52-1112233", PHONE),
        ("00972521112233", PHONE),
        ("04-8112233", PHONE),
        ("04-8112233 8:00-14:00", f"{PHONE} 8:00-14:00"),
        ("1-800-123456", PHONE),
        ("*2345", PHONE),
        ("a.b+c@mail.example.org", "demo@example.invalid"),
        ("www.some-shop.co.il/menu", LINK),
        ("some-shop.co.il", LINK),
        ("some-shop.info", LINK),
        ("חנות.co.il", LINK),
        ("https://bit.ly/abc", LINK),
        ("bit.ly/abc", LINK),
        ("maps.app.goo.gl/AbC", LINK),
        ("@some_shop", ""),
    ],
)
def test_the_scrub_takes_out(text, instead):
    assert script.scrub(f"לפרטים {text} תודה") == f"לפרטים {instead} תודה"


@pytest.mark.parametrize(
    "text",
    [
        "א׳-ה׳ 08:00-17:00, ו׳ 07:30-13:00",
        "500 גרם · 1.5 ליטר · ₪1,200",
        "מאז 1998, 100% כוסמין, 2026-12-27",
        "250/500/1000 מ״ל",
        "7290012345678",
        "0012345678",
        "החל מ-01.10.2026 08:00",
        "02.10.2026 8:00, 05.10.2026-06.10",
        "₪1500*",
        "ק״ג/יח׳, S/M/L",
    ],
)
def test_the_scrub_leaves_hours_prices_and_sizes(text):
    assert script.scrub(text) == text


def test_the_page_name_inside_a_social_link_is_taken_out(site):
    page = _page(
        facebook="https://www.facebook.com/hidden.bakes",
        website="https://www.goldencrust.co.il/",
        description="בפייסבוק hidden.bakes, או GoldenCrust. שלנו: 1112233",
    )
    script.write_copies(site, [page])
    assert _written(site).description == "בפייסבוק , או . שלנו: 050-0000000"


def test_a_facebook_group_link_leaves_the_word_groups_alone(site):
    page = _page(facebook="https://facebook.com/groups/123", description="for groups")
    assert script.write_copies(site, [page]) == (1, 0)
    assert _written(site).description == "for groups"


def test_a_handle_that_is_the_public_name_stays_in_the_texts(site):
    page = _page(
        name="Shemesh", instagram="shemesh", description="ברוכים הבאים ל-Shemesh"
    )
    assert script.write_copies(site, [page]) == (1, 0)
    assert _written(site).description == "ברוכים הבאים ל-Shemesh"


def test_a_contact_the_scrub_missed_drops_the_business(site):
    hidden = _page(description="אפשר להתקשר: 052, אחר כך 111, ובסוף 2233")
    good = _page(slug="another-one")
    assert script.write_copies(site, [hidden, good]) == (1, 1)
    assert [p.slug for p in site.query(Producer)] == ["another-one-copy"]


@pytest.mark.parametrize(
    "broken",
    [{"slug": "x"}, _page(products=[{"name": None}]), _page(city="x" * 500), []],
)
def test_one_bad_business_does_not_stop_the_rest(site, broken):
    good = _page(slug="another-one")
    assert script.write_copies(site, [broken, good]) == (1, 1)
    assert [p.slug for p in site.query(Producer)] == ["another-one-copy"]


def test_a_second_run_adds_nothing(site):
    page = _page()
    before = copy.deepcopy(page)
    assert script.write_copies(site, [page]) == (1, 0)
    assert page == before
    assert script.write_copies(site, [page]) == (0, 0)
    assert site.query(Producer).count() == 1


@pytest.mark.parametrize("tier", ["declared", None])
def test_the_declared_badge_shows_only_where_the_live_page_has_it(site, client, tier):
    site.query(Category).update({"requires_license": False})
    site.commit()
    page = _page(verified_at=None, verification_tier=tier)
    script.write_copies(site, [{**page, "created_at": "2026-11-02T08:00:00Z"}])
    answer = client.get("/producers/by-slug/invented-bakery-copy").json()
    assert answer["verification_tier"] == tier


def test_a_pin_that_does_not_say_how_exact_it_is_is_shown_as_an_area(site):
    page = _page()
    del page["locations"][0]["precision"]
    script.write_copies(site, [page])
    assert site.query(ProducerLocation).one().location_precision == "approximate"


# ----------------------------------------------------------------- the run


def test_the_read_covers_businesses_on_vacation(monkeypatch):
    monkeypatch.setattr(script, "PAUSE_S", 0)

    def get(path, **params):
        if path != "/producers":
            return {"slug": path.rsplit("/", 1)[-1]}
        away = params.get("availability_state") == "on_vacation"
        return [{"slug": "away"}] if away else [{"slug": "open"}, {"slug": "away"}]

    assert [p["slug"] for p in script.fetch_live(get)] == ["open", "away"]


def test_one_page_that_does_not_answer_is_left_out(monkeypatch):
    monkeypatch.setattr(script, "PAUSE_S", 0)

    def get(path, **params):
        if path == "/producers":
            return [{"slug": "a"}, {"slug": "b"}]
        if path.endswith("/a"):
            raise http.client.IncompleteRead(b"")
        return {"slug": "b"}

    assert [p["slug"] for p in script.fetch_live(get)] == ["b"]


def test_a_live_site_that_is_down_does_not_fail_the_reset(site, monkeypatch, capsys):
    def down(*args, **kwargs):
        raise urllib.error.URLError("down")

    monkeypatch.setattr(script.urllib.request, "urlopen", down)
    script.main(["--local"])
    assert "NONE" in capsys.readouterr().out
    assert site.query(Producer).count() == 0


def test_a_database_that_refuses_does_not_fail_the_reset(monkeypatch, capsys):
    def refuse(*args):
        raise RuntimeError("down")

    monkeypatch.setattr(script, "fetch_live", list)
    monkeypatch.setattr(script, "write_copies", refuse)
    script.main(["--local"])
    assert "NONE" in capsys.readouterr().out


def test_env_production_is_refused_on_a_local_database(monkeypatch):
    monkeypatch.setattr(script.settings, "env", "production")
    monkeypatch.setattr(script, "fetch_live", lambda: pytest.fail("read the live site"))
    with pytest.raises(SystemExit, match="REFUSING"):
        script.main(["--local"])


def test_a_local_run_without_the_flag_reads_nothing(monkeypatch, capsys):
    monkeypatch.setattr(script, "fetch_live", lambda: pytest.fail("read the live site"))
    script.main([])
    assert "skipped on a local database" in capsys.readouterr().out


def test_production_is_refused_before_anything_is_read(monkeypatch):
    class Remote:
        url = type("U", (), {"host": "postgres.railway.internal"})

    monkeypatch.setattr("scripts.seed_demo_producers.engine", Remote)
    monkeypatch.setenv("RAILWAY_ENVIRONMENT", "production")
    monkeypatch.setattr(script, "fetch_live", lambda: pytest.fail("read the live site"))
    with pytest.raises(SystemExit) as stop:
        script.main(["--local"])
    assert stop.value.code not in (0, None)
