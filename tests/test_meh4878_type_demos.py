"""MEH-4878: every business type of docs/business-types.md is seeded, and the
seeded rows really are what the type says (they reach the public page, one of
them takes orders). Runs the real seed functions on the test DB."""

import re
from datetime import date, timedelta
from pathlib import Path

import pytest

from app.models import Category, Producer, User
from app.models.product_orders import ProducerOrderSettings
from app.schemas.schemas import DELIVERY_DAYS
from app.services.product_order_menu import takes_orders
from scripts import seed_type_demos
from scripts._seed_type_demos_data import PRODUCT_PHOTOS, TYPE_BUSINESSES
from scripts.check_no_demo_data import scan

ROOT = Path(__file__).resolve().parents[1]
# T10, the market organizer, is seeded by seed_organizer_demo.py.
ORGANIZER_TYPE = "T10"


def roster_types(text: str) -> set[str]:
    return set(re.findall(r"^\| (T\d+) \|", text, re.M))


@pytest.fixture
def seeded(db):
    names = {spec["category"] for spec in TYPE_BUSINESSES}
    db.add_all(Category(name=name, emoji="x") for name in sorted(names))
    db.commit()
    seed_type_demos.seed_type_demos(db)
    return db


def test_every_type_in_the_roster_has_a_seeded_business():
    roster = roster_types((ROOT / "docs/business-types.md").read_text("utf-8"))
    assert ORGANIZER_TYPE in roster
    seeded_types = {spec["type"] for spec in TYPE_BUSINESSES} | {ORGANIZER_TYPE}
    assert roster == seeded_types


def test_a_new_type_row_is_seen():
    assert roster_types("| T11 | סוג חדש |\n| לא סוג | x |\n") == {"T11"}


def test_a_second_run_creates_nothing(seeded):
    assert seed_type_demos.seed_type_demos(seeded) == []
    assert seeded.query(Producer).count() == len(TYPE_BUSINESSES)


def test_the_bakery_and_the_cakes_take_orders_and_the_market_stand_does_not(seeded):
    def takes(slug):
        producer = seeded.query(Producer).filter(Producer.slug == slug).one()
        settings = seeded.get(ProducerOrderSettings, producer.id)
        return takes_orders(producer, settings)

    assert takes("maafiyat-kikar-veshibolet") is True
    assert takes("haugot-shel-efrat") is True
    assert takes("hadochan-shel-naomi") is False


@pytest.mark.parametrize("spec", TYPE_BUSINESSES, ids=lambda s: s["type"])
def test_the_public_page_answers(client, seeded, spec):
    res = client.get(f"/producers/by-slug/{spec['slug']}")
    assert res.status_code == 200
    assert len(res.json()["products"]) == len(spec["products"])


def test_the_days_are_the_ones_the_site_reads():
    # The seed writes past the schema: «thursday» was shown as is on a Hebrew page.
    points = [p for spec in TYPE_BUSINESSES for p in spec.get("locations", [])]
    days = [d for p in points for d in p.get("pickup_days", [])]
    days += [p["order_cutoff_day"] for p in points if p.get("order_cutoff_day")]
    assert days and set(days) <= set(DELIVERY_DAYS)


def test_photos_need_cloudinary_like_the_other_demo_businesses(monkeypatch):
    spec = TYPE_BUSINESSES[0]
    monkeypatch.setattr(seed_type_demos.settings, "cloudinary_cloud_name", "")
    assert seed_type_demos._producer(spec).images == []
    monkeypatch.setattr(seed_type_demos.settings, "cloudinary_cloud_name", "demo")
    assert seed_type_demos._producer(spec).images == spec["images"]


def test_the_release_check_finds_every_row(seeded):
    found = scan(seeded)["hits"]["producers_admin_notes_demo"]
    assert len(found) == len(TYPE_BUSINESSES)


@pytest.mark.parametrize("offset", range(7))
def test_a_workshop_is_on_a_tuesday_whatever_day_the_seed_runs(offset):
    # The weekly reset runs on a Sunday (Israel): +12 and +40 days were Fridays.
    today = date(2026, 12, 27) + timedelta(days=offset)
    for ahead in (12, 40):
        day = seed_type_demos.workshop_date(today, ahead)
        assert day.weekday() == seed_type_demos.TUESDAY
        assert ahead <= (day - today).days < ahead + 7


def test_a_business_deleted_without_its_host_is_seeded_again(db):
    spec = next(s for s in TYPE_BUSINESSES if s.get("workshops"))
    email = f"{spec['slug']}-host@example.com"
    names = {s["category"] for s in TYPE_BUSINESSES}
    db.add_all(Category(name=name, emoji="x") for name in sorted(names))
    db.add(User(email=email, name="left over", role="producer", password_hash="x"))
    db.commit()
    assert spec["slug"] in seed_type_demos.seed_type_demos(db)
    host = db.query(User).filter(User.email == email).one()
    producer = db.query(Producer).filter(Producer.slug == spec["slug"]).one()
    assert host.producer_id == producer.id


def test_every_product_photo_belongs_to_a_seeded_product():
    names = {row[0] for spec in TYPE_BUSINESSES for row in spec["products"]}
    assert set(PRODUCT_PHOTOS) <= names
