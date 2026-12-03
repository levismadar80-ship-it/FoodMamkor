"""MEH-4235: the description generator reads what the site knows about the business.

POST /producers/me/bio/generate used to pass only the owner's three answers to
the model. It now adds the business's name, city, categories, published product
names and founding year (bio_generator.bio_facts).
"""

from conftest import auth_header, make_category, make_producer, make_user

from app.models import Product
from app.services import bio_generator as bg


def _owner(db, producer):
    user = make_user(db, role="producer", email="bio4235@example.com")
    user.producer_id = producer.id
    db.commit()
    return user


def test_endpoint_hands_the_business_facts_to_the_generator(client, db, monkeypatch):
    producer = make_producer(db, name="מאפיית הגליל", city="כרמיאל")
    producer.categories = [make_category(db, name="מאפים", emoji="🥖")]
    producer.established_year = 2012
    producer.short_description = "לחם שאור מהגליל"
    db.add_all(
        [
            Product(producer_id=producer.id, name="חלה", position=0),
            Product(producer_id=producer.id, name="לחם שאור", position=1),
            Product(producer_id=producer.id, name="טיוטה", position=2, is_draft=True),
        ]
    )
    db.commit()
    seen = {}

    def _fake(sells, area=None, special=None, facts=None):
        seen["facts"] = facts
        return "תיאור"

    monkeypatch.setattr(bg, "generate_bio", _fake)
    resp = client.post(
        "/producers/me/bio/generate",
        json={"sells": "לחם", "instagram": "@bakery"},
        headers=auth_header(_owner(db, producer)),
    )
    assert resp.status_code == 200, resp.text
    facts = seen["facts"]
    assert facts.name == "מאפיית הגליל"
    assert facts.city == "כרמיאל"
    assert facts.categories == ["מאפים"]
    assert facts.products == ["חלה", "לחם שאור"]  # the draft stays out
    assert facts.established_year == 2012
    assert facts.tagline == "לחם שאור מהגליל"


def test_the_instagram_handle_never_reaches_the_model(client, db, monkeypatch):
    producer = make_producer(db)
    sent = {}

    class _Msgs:
        def create(self, **kwargs):
            sent["text"] = kwargs["system"] + kwargs["messages"][0]["content"]
            raise RuntimeError("stop here")

    class _Client:
        messages = _Msgs()

    monkeypatch.setattr(bg, "_get_client", lambda: _Client())
    client.post(
        "/producers/me/bio/generate",
        json={"sells": "לחם", "instagram": "@bakery_handle"},
        headers=auth_header(_owner(db, producer)),
    )
    assert "לחם" in sent["text"]
    assert "bakery_handle" not in sent["text"]


def test_claim_products_and_tagline_stay_out_of_the_facts(db):
    producer = make_producer(db)
    producer.short_description = "מאפייה כשרה למהדרין"
    db.add_all(
        [
            Product(producer_id=producer.id, name="טחינה אורגנית", position=0),
            Product(producer_id=producer.id, name="חלה", position=1),
        ]
    )
    db.commit()
    facts = bg.bio_facts(db, producer.id)
    assert facts.products == ["חלה"]
    assert facts.tagline is None


def test_an_organizer_gets_no_facts(db):
    producer = make_producer(db, name="סדנאות בגליל")
    producer.kind = "organizer"
    db.commit()
    assert bg.bio_facts(db, producer.id) == bg.BusinessFacts()


def test_product_names_are_capped(client, db):
    producer = make_producer(db)
    db.add_all(
        Product(producer_id=producer.id, name=f"מוצר {i:02d}", position=i)
        for i in range(bg.MAX_PRODUCT_NAMES + 5)
    )
    db.commit()
    facts = bg.bio_facts(db, producer.id)
    assert facts.products == [f"מוצר {i:02d}" for i in range(bg.MAX_PRODUCT_NAMES)]


def test_no_producer_gives_empty_facts(db):
    assert bg.bio_facts(db, None) == bg.BusinessFacts()
