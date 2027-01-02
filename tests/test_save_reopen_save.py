"""Save an edit form, open it again, save it unchanged: the data must stay.

The bug this guards against came back many times (PR #5395, the admin note, is
one): the PUT stores a field, the GET the form opens with drops it in silence,
the form reopens blank, and the next save writes the blank over what was stored.

Each case fills EVERY field of the request schema, saves, reads through the
route the form reads (the page is named beside the case), sends that answer back
and compares the whole database before and after. The field list comes from the
schema, so a new field is covered by itself: it fails here until SAMPLES has a
value for it and until the read answer returns it.

The fields of all the cards that save to one route are sent together, and
without `seen`: with it the server would put a lost value back by itself
(services/edit_conflict.py) and hide the loss.

What is tested elsewhere: test_meh3912_admin_notes_readback.py (that one note),
test_meh3625_edit_conflict*.py (two windows open at once),
test_schema_symmetry.py (validation, not reading back), and
frontend/__tests__/HandwrittenSchemaNullParity.test.js (types in the browser).
"""

from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import timedelta
from itertools import zip_longest
from typing import Any, get_args

import pytest
from app.config import settings
from app.database import Base
from app.models.models import Event, Experience, GroupBuy, ProducerLocation, Product
from app.schemas.admin_on_behalf import AdminEventUpdate, AdminExperienceUpdate
from app.schemas.catalog import ProducerLocationUpdate, ProductUpdate
from app.schemas.events import EventUpdate
from app.schemas.experiences import ExperienceUpdate
from app.schemas.group_buys_requests import GroupBuySettingsUpdate
from app.schemas.producer import ProducerAdminUpdate, ProducerUpdate
from app.schemas.product_orders import ProducerOrderSettingsIn
from app.schemas.recipes_outreach import ProducerRecipeUpdate
from app.services import people_photos
from app.services.image_ownership import owner_key
from app.utils.clock import israel_today, utc_now
from conftest import auth_header, make_category, make_producer, make_user
from pydantic import BaseModel


def _day(ahead: int) -> str:
    return (israel_today() + timedelta(days=ahead)).isoformat()


MORNING = [{"open": "08:00", "close": "12:00"}]


# --- a valid value for every field, never the one a new row starts with -------


def _business(w: "World") -> dict[str, Any]:
    return {
        "name": "משק השדה הירוק",
        "contact_name": "דנה לוי",
        "description": "ירקות מהשדה שלנו",
        "short_description": "ירקות טריים",
        "city": "חיפה",
        "address": "הדקל 3",
        "lat": 32.81,
        "lng": 34.99,
        "phone": "0521234567",
        "slug": "green-field",
        "secondary_phone": "0531234567",
        "secondary_phone_label": "להזמנות",
        "instagram": "greenfield",
        "website": "https://green.example.com",
        "whatsapp_group": "https://chat.whatsapp.com/AbCdEfGhIjKlMnOpQrStUv",
        "primary_contact_method": "phone",
        "contact_email": "hi@green.example.com",
        "facebook": "https://facebook.com/green",
        "tiktok": "https://www.tiktok.com/@green",
        "external_order_form": "https://forms.example.com/a",
        "reservation_url": "https://tables.example.com/a",
        "top_product_name": "עגבניות",
        "top_product_id": str(w.product.id),
        "price_range": "20-50",
        "owner_bio": "חקלאים דור שלישי",
        "logo_url": w.image,
        "owner_photo_url": w.owner_photo,
        "images": [w.image],
        "grass_fed": True,
        "organic_certified": True,
        "reservist_owned": True,
        "has_delivery": True,
        "kosher": "כשר",
        "producer_license_number": "12345",
        "admin_notes": "לחזור אליה בטלפון",
        "is_recommended": True,
        "recommended_note": "הכי טרי בצפון",
        "category_ids": [w.category.id],
        "delivery_areas": [
            {
                "city": "נשר",
                "min_order": 90,
                "delivery_day": "שני",
                "delivery_days": ["שני", "רביעי"],
                "delivery_fee": 15,
            },
            {
                "city": "עכו",
                "min_order": 150,
                "delivery_day": "ראשון",
                "delivery_days": ["ראשון"],
                "delivery_fee": 25,
            },
        ],
        "delivery_zones": [
            {
                "name": "אזור הצפון",
                "cities": ["עכו"],
                "delivery_days": ["ראשון"],
                "min_order": 150,
                "delivery_fee": 25,
                "free_delivery_above": 400,
                "delivery_days_min": 2,
                "delivery_days_max": 4,
                "order_cutoff_day": "שישי",
                "order_cutoff_time": "12:00",
            },
        ],
        "active_offer": {
            "offer_type": "gift_above",
            "threshold_value": 200,
            "threshold_unit": "ils",
            "headline": "צנצנת ריבה מתנה",
            "starts_at": _day(0),
            "expires_at": _day(9),
        },
        "has_physical_location": True,
        "offers_delivery": True,
        "by_arrangement": True,
        "delivery_nationwide": False,
        "delivery_excluded_cities": [],
        "kashrut_dairy": "parve",
        "partner_stores": ["מעדניית הכרם"],
        "sells_at_markets": True,
        "cuisine_styles": ["mizrahi"],
        "custom_questions": ["יש משלוחים?"],
        "opening_date": _day(20),
        "order_window": {"sunday": MORNING},
        "special_hours": {_day(9): {"ranges": MORNING, "note": "ערב חג"}},
        "extra_hours": [
            {"kind": "kitchen", "always_open": False, "hours": {"monday": MORNING}}
        ],
        "payment_info": {
            "methods": ["cash"],
            "timing": "advance",
            "note": "בביט או במזומן",
            "link": "https://pay.example.com/a",
        },
        "delivery_fee": 30,
        "free_delivery_above": 300,
        "delivery_days_min": 1,
        "delivery_days_max": 3,
        "delivery_min_order": 80,
        "order_lead_days": 2,
        "coverage_cta_enabled": True,
        "google_place_id": "ChIJabc123",
        "opening_hours": "א-ה 08:00-16:00",
        "vegan_scope": "all",
        "vegetarian_scope": "all",
        "gluten_free_facility": "dedicated",
        "lactose_free_facility": "shared",
        "license_expires_at": _day(200),
        "availability_state": "on_vacation",
        "vacation_until": _day(5),
        "established_year": 1990,
        "in_season_until": _day(30),
    }


def _location(w: "World") -> dict[str, Any]:
    return {
        "kind": "pickup",
        "label": "נקודת איסוף בכרמל",
        "city": "חיפה",
        "address": "הדקל 3",
        "lat": 32.81,
        "lng": 34.99,
        "opening_hours": "א-ה 08:00-16:00",
        "phone": "0521234567",
        "is_primary": False,
        "location_precision": "approximate",
        "pickup_days": ["ראשון"],
        "order_cutoff_day": "שישי",
        "order_cutoff_time": "12:00",
        "pickup_note": "הכניסה מאחור",
        "private_pickup_address": "הדקל 3, דלת 2",
        "place_features": ["takeaway"],
    }


def _product(w: "World") -> dict[str, Any]:
    return {
        "name": "גבינת עיזים",
        "cost_materials_agorot": 900,
        "cost_labour_agorot": 400,
        "description": "גבינה רכה",
        "price_range": "20-30",
        "image_url": w.image,
        "price_min": 20,
        "price_max": 30,
        "price_unit": "kg",
        "is_gluten_free": True,
        "is_vegan": True,
        "is_vegetarian": True,
        "is_lactose_free": True,
        "is_no_added_sugar": True,
        "is_low_carb": True,
        "ingredients": "חלב עיזים, מלח",
        "allergens": ["milk", "gluten", "tree_nuts"],
        "may_contain": ["sesame"],
        "storage_info": "בקירור, שבוע",
        "gluten_detail": "קו ייצור נפרד",
        "nuts_detail": "אין אגוזים במקום",
        "no_allergens": False,
        "packaging_supervisor": "הרב לוי",
        "packaging_stamp_url": w.image,
        "available_weekdays": 3,
        "available_from": _day(5),
        "available_until": _day(60),
        "min_order_qty": 2,
        "order_qty_step": 2,
        "contains_alcohol": True,
        "alcohol_strong": True,
    }


def _event(w: "World") -> dict[str, Any]:
    return {
        "title": "קטיף פטל",
        "description": "מביאים כובע ומים",
        "event_date": _day(12),
        "event_time": "10:00",
        "end_time": "12:00",
        "location": "הכניסה למשק",
        "city": "חיפה",
        "lat": 32.81,
        "lng": 34.99,
        "image_url": w.image,
        "category": "קטיף",
        "price": 40,
        "price_on_request": False,
        "max_participants": 30,
        "participants_count": 4,
        "registration_url": "https://sign.example.com/a",
        "registration_method": "external_url",
        "is_active": False,
        "owner_consent": True,
    }


def _workshop(w: "World") -> dict[str, Any]:
    return {
        "title": "סדנת ריבות",
        "description": "שעתיים של ריבה מהשדה שלנו",
        "category": "בישול",
        "image_url": w.image,
        "event_date": _day(12),
        "event_time": "10:00",
        "duration_minutes": 90,
        "location_type": "public",
        "city": "חיפה",
        "address": "הדקל 3",
        "lat": 32.81,
        "lng": 34.99,
        "max_participants": 20,
        "min_participants": 4,
        "price_per_person": 120,
        "price_on_request": False,
        "requirements": "נעליים סגורות",
        "included": "כל חומרי הגלם",
        "allergens": ["gluten", "eggs"],
        "is_recurring": True,
        "by_arrangement": False,
        "recurring_schedule": "כל יום שלישי",
        "course_meetings": [],
        "sessions": [{"date": _day(14), "time": "10:00", "participants_count": 2}],
        "is_active": False,
        "participants_count": 3,
        "registration_method": "external_url",
        "registration_url": "https://sign.example.com/a",
        "owner_consent": True,
    }


def _recipe(w: "World") -> dict[str, Any]:
    return {
        "title": "סלט עגבניות",
        "description": "סלט קיץ",
        "servings": 4,
        "image_url": w.image,
        "ingredients": "עגבניות, בצל, שמן זית",
        "instructions": "חותכים, מערבבים ומגישים",
        "prep_time_min": 10,
        "cook_time_min": 5,
        "product_ids": [str(w.product.id)],
    }


def _group_buy(w: "World") -> dict[str, Any]:
    return {
        "max_participants": 40,
        "max_units": 200,
        "outside_participants": 1,
        "outside_units": 3,
        "joins_open": False,
        "allergens": ["milk"],
        "pickup_starts_at": f"{_day(20)}T08:00:00Z",
        "pickup_ends_at": f"{_day(20)}T10:00:00Z",
        "pickup_location_id": str(w.branch.id),
    }


def _orders(w: "World") -> dict[str, Any]:
    return {
        "enabled": True,
        "auto_confirm": True,
        "auto_confirm_slot_cap": 4,
        "cancel_cutoff_hours": 12,
        "shabbat_observant": True,
        "min_order_agorot": 5000,
        "slot_minutes": 120,
        "lead_time_hours": 5,
        "time_mode": "day",
        "horizon_days": 21,
        "custom_requests": True,
        "custom_lead_days": 6,
        "auto_confirm_repeats": True,
        "business_id_number": "512345679",
        "seller_address": "הרצל 5",
        "shipping_enabled": True,
        "shipping_fee_agorot": 3000,
        "shipping_free_above_agorot": 40000,
        "shipping_transit_days": 3,
    }


# --- the forms ----------------------------------------------------------------

OWN_ROUTE = "saved by its own form and route; the owner's PUT ignores it"
ADMIN_ONLY = "the admin's field; the owner's PUT ignores it"
NO_EDITOR = "no dashboard editor sends it; the owner's PUT ignores it"

# Fields that are not sent back, each with its reason.
# test_meh1856_closed_write_paths.py checks that the owner's PUT does ignore some of them.
BUSINESS_SKIP = {
    "farmer_declaration_accepted": "a confirm box; the stored answer is a date",
    "delivery_cities": "legacy column, written by nobody (delivery_areas is the store)",
    "delivery_area_cities": "short form of delivery_areas, sent on admin create only",
}
OWNER_SKIP = BUSINESS_SKIP | {
    "name": OWN_ROUTE,  # BusinessNameCard: a request the admin approves
    "city": OWN_ROUTE,  # LocationsEditor, like the four below
    "address": OWN_ROUTE,
    "lat": OWN_ROUTE,
    "lng": OWN_ROUTE,
    "opening_hours": OWN_ROUTE,
    "availability_state": OWN_ROUTE,  # POST /producers/me/availability-state
    "vacation_until": OWN_ROUTE,
    "status": ADMIN_ONLY,
    "admin_notes": ADMIN_ONLY,
    "recommended_note": ADMIN_ONLY,
    "is_recommended": ADMIN_ONLY,
    "license_expires_at": ADMIN_ONLY,
    "google_place_id": ADMIN_ONLY,
    "slug": ADMIN_ONLY,
    "kosher": NO_EDITOR,
    "organic_certified": NO_EDITOR,
    "has_delivery": NO_EDITOR,
    "pickup_points": NO_EDITOR,
    "lactose_free_facility": NO_EDITOR,
}
ADMIN_SKIP = BUSINESS_SKIP | {
    "status": "changed by approve / reject / hide only; the PUT answers 422",
    "pickup_points": "worked out from the locations; the PUT ignores it",
    "active_offer": "no admin form sends it (OffersCard is on the owner page only)",
}


def _main_place(answer: dict[str, Any]) -> dict[str, Any]:
    return next(place for place in answer["locations"] if place["is_primary"])


# A form field that the form takes from another key of the read answer.
Reads = dict[str, Callable[[dict[str, Any]], Any]]
CATEGORIES: Reads = {"category_ids": lambda a: [c["id"] for c in a["categories"]]}
ADMIN_READS: Reads = CATEGORIES | {  # producer-form-initial.js
    "lat": lambda a: _main_place(a)["lat"],
    "lng": lambda a: _main_place(a)["lng"],
}
GROUP_BUY_READS: Reads = {  # GroupBuyOwnerSettings.jsx
    "joins_open": lambda a: not a["joins_closed"],
    "pickup_location_id": lambda a: a["pickup_location"]["id"],
}
CONSENT = {"owner_consent": "a confirm box, ticked again on every save"}
AGREED = {"cancels_people": "her yes to a number the server asked about, not stored"}

NATIONWIDE = {
    "delivery_nationwide": True,
    "delivery_excluded_cities": ["אילת"],
    "delivery_areas": [],
    "delivery_zones": [],
    "has_physical_location": False,
    "by_arrangement": False,
}
BRANCH = {
    "kind": "branch",
    "is_primary": True,
    "pickup_days": [],
    "order_cutoff_day": None,
    "order_cutoff_time": None,
}
NO_ALLERGENS = {
    "allergens": None,
    "gluten_detail": None,
    "nuts_detail": None,
    "no_allergens": True,
}
PRICE_ASKED = {"price": 0, "price_on_request": True}
NOT_SENT = object()
WORKSHOPS = {
    # With dates, the people counted off the site are written beside each date.
    "dates": {"participants_count": NOT_SENT},
    "course": {
        "is_recurring": False,
        "sessions": [],
        "recurring_schedule": None,
        "course_meetings": [{"date": _day(d), "time": "10:00"} for d in (12, 19)],
    },
    "by arrangement": {
        "by_arrangement": True,
        "event_date": None,
        "event_time": None,
        "price_on_request": True,
        "price_per_person": None,
        "participants_count": NOT_SENT,
    },
}


@dataclass
class Form:
    save: str  # "PUT /path"
    read: str
    schema: type[BaseModel]
    sample: Callable[["World"], dict[str, Any]]
    skip: dict[str, str] = field(default_factory=dict)
    reads: Reads = field(default_factory=dict)
    # Fields that cannot all be set at once: one save for each combination.
    ways: dict[str, dict[str, Any]] = field(default_factory=lambda: {"all": {}})


BIZ_WAYS = {"areas": {}, "nationwide": NATIONWIDE}
FORMS = {
    # dashboard/edit/page.js and its cards/
    "owner page": Form(
        "PUT /producers/me",
        "/producers/me",
        ProducerUpdate,
        _business,
        OWNER_SKIP,
        CATEGORIES,
        BIZ_WAYS,
    ),
    # admin/producers/[id]/edit/page.js: ProducerForm + AdminDeliveryPaymentPanel
    "admin business": Form(
        "PUT /admin/producers/{biz}",
        "/admin/producers/{biz}",
        ProducerAdminUpdate,
        _business,
        ADMIN_SKIP,
        ADMIN_READS,
        BIZ_WAYS,
    ),
    # LocationsEditor.jsx, on both pages
    "location": Form(
        "PUT /producers/me/locations/{place}",
        "/producers/me/locations",
        ProducerLocationUpdate,
        _location,
        ways={"pickup": {}, "branch": BRANCH},
    ),
    "admin location": Form(
        "PUT /admin/producers/{biz}/locations/{place}",
        "/admin/producers/{biz}/locations",
        ProducerLocationUpdate,
        _location,
        ways={"pickup": {}, "branch": BRANCH},
    ),
    # ProductsSection.jsx
    "product": Form(
        "PUT /producers/me/products/{product}",
        "/producers/me/products",
        ProductUpdate,
        _product,
        # An unsent field stays as it is (exclude_unset in owner_page_writes).
        {
            "pairs_with": "not in this form: chosen in OrderProductsCard, which "
            "reads and saves it through the order offer (ProductPairsField.jsx)"
        },
        ways={"allergens": {}, "none": NO_ALLERGENS},
    ),
    # EventForm.jsx: dashboard/events/[id]/edit and AdminBusinessEventsPanel.jsx
    "event": Form(
        "PUT /events/{event}",
        "/events/{event}",
        EventUpdate,
        _event,
        ways={"price": {}, "asked": PRICE_ASKED},
    ),
    "admin event": Form(
        "PUT /admin/events/{event}",
        "/admin/producers/{biz}/events",
        AdminEventUpdate,
        _event,
        CONSENT,
        ways={"price": {}, "asked": PRICE_ASKED},
    ),
    # ExperienceForm.jsx: dashboard/experiences/[id]/edit and AdminBusinessExperiencesPanel.jsx
    "workshop": Form(
        "PUT /experiences/{workshop}",
        "/experiences/{workshop}",
        ExperienceUpdate,
        _workshop,
        AGREED,
        ways=WORKSHOPS,
    ),
    "admin workshop": Form(
        "PUT /admin/experiences/{workshop}",
        "/admin/producers/{biz}/experiences",
        AdminExperienceUpdate,
        _workshop,
        CONSENT | AGREED,
        ways=WORKSHOPS,
    ),
    # GroupBuyOwnerSettings.jsx + GroupBuyOutsideCounts.jsx (a group's only edit form)
    "group buy": Form(
        "PATCH /group-buys/{group}/settings",
        "/producers/me/group-buys",
        GroupBuySettingsUpdate,
        _group_buy,
        reads=GROUP_BUY_READS,
    ),
    # RecipeForm.jsx
    "recipe": Form(
        "PATCH /producers/me/recipes/{recipe}",
        "/producers/me/recipes/{recipe}",
        ProducerRecipeUpdate,
        _recipe,
    ),
    # OrderSettingsCard.jsx + use-order-side.js
    "order settings": Form(
        "PUT /producers/me/order-settings",
        "/producers/me/order-settings",
        ProducerOrderSettingsIn,
        _orders,
    ),
}
CASES = [(name, way) for name, form in FORMS.items() for way in form.ways]


# --- one business with one bare row of each kind ------------------------------


VOLATILE = ("id", "created_at", "updated_at")


class World:
    def __init__(self, db: Any, client: Any) -> None:
        self.db, self.client = db, client
        biz = make_producer(db, name="משק לבדיקה")
        owner = make_user(db, role="producer", email="owner-reopen@example.com")
        owner.producer_id, owner.is_producer = biz.id, True
        admin = make_user(db, role="admin", email="admin-reopen@example.com")
        self.owner, self.admin = auth_header(owner), auth_header(admin)
        self.image = f"https://res.cloudinary.com/x/image/upload/mehamakor/u/{owner_key(owner.id)}/a.jpg"
        self.owner_photo = people_photos.url_of(
            people_photos.new_id(people_photos.OWNERS, owner_key(owner.id))
        )
        self.category = make_category(db, "מוצרים מוכנים")
        soon = israel_today() + timedelta(days=30)
        self.product = Product(producer_id=biz.id, name="עגבניות", is_draft=False)
        self.branch = ProducerLocation(
            producer_id=biz.id, kind="branch", city="תל אביב", is_primary=True
        )
        place = ProducerLocation(producer_id=biz.id, kind="branch", city="עכו")
        event = Event(
            producer_id=biz.id,
            title="אירוע",
            category="סדנה",
            city="עכו",
            event_date=soon,
        )
        workshop = Experience(
            host_user_id=owner.id,
            title="סדנה",
            description="סדנה",
            city="עכו",
            status="pending",
            event_date=soon,
        )
        group = GroupBuy(
            producer_id=biz.id,
            title="קנייה",
            product_name="ריבה",
            price_per_unit_regular=30,
            price_per_unit_group=20,
            min_participants=5,
            deadline=utc_now() + timedelta(days=9),
        )
        rows = {
            "product": self.product,
            "place": place,
            "event": event,
            "workshop": workshop,
            "group": group,
        }
        db.add_all([self.branch, *rows.values()])
        db.commit()
        recipe = {
            "title": "מתכון",
            "ingredients": "עגבניות ומלח",
            "instructions": "חותכים ומגישים",
        }
        made = client.post("/producers/me/recipes", json=recipe, headers=self.owner)
        assert made.status_code == 201, made.text
        self.ids = {k: str(row.id) for k, row in rows.items()} | {
            "biz": str(biz.id),
            "recipe": made.json()["id"],
        }

    def call(self, method: str, path: str, body: dict[str, Any] | None = None) -> Any:
        who = self.admin if path.startswith("/admin") else self.owner
        out = self.client.request(
            method, path.format(**self.ids), headers=who, json=body
        )
        assert out.status_code == 200, out.text
        return out.json()

    def reopen(self, form: Form) -> dict[str, Any]:
        answer = self.call("GET", form.read)
        if isinstance(answer, dict):
            return answer
        return next(row for row in answer if row["id"] in form.save.format(**self.ids))

    def stored(self) -> dict[str, list[dict[str, Any]]]:
        """Every table. Left out: row ids and clocks (a replaced child row is the
        same data), the log of admin actions, offers a newer one replaced."""
        self.db.rollback()
        out = {}
        for table in Base.metadata.sorted_tables:
            rows = self.db.execute(table.select()).mappings()
            kept = [
                r for r in rows if table.name != "producer_offers" or r["is_active"]
            ]
            clean = [{k: v for k, v in r.items() if k not in VOLATILE} for r in kept]
            out[table.name] = sorted(clean, key=str)
        del out["admin_audit_log"]
        return out


@pytest.fixture()
def world(db, client, monkeypatch) -> World:
    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)
    return World(db, client)


# --- the checks ---------------------------------------------------------------


def _fields(form: Form) -> set[str]:
    return set(form.schema.model_fields) - {"seen"} - set(form.skip)


def _nested(annotation: Any) -> type[BaseModel] | None:
    """The model inside `list[Model] | None`, if there is one."""
    if isinstance(annotation, type) and issubclass(annotation, BaseModel):
        return annotation
    return next(filter(None, map(_nested, get_args(annotation))), None)


def _as_sent(sent: Any, read: Any, at: str, lost: list[str]) -> Any:
    """`read` cut down to the keys the form sends; what is missing goes to `lost`."""
    if isinstance(sent, dict) and isinstance(read, dict):
        lost += [f"{at}.{key}" for key in sent if key not in read]
        return {
            k: _as_sent(v, read[k], f"{at}.{k}", lost)
            for k, v in sent.items()
            if k in read
        }
    if isinstance(sent, list) and sent and isinstance(read, list):
        return [_as_sent(sent[0], item, at, lost) for item in read]
    return read


@pytest.mark.parametrize("name", FORMS)
def test_every_field_has_a_sample(world, name):
    form = FORMS[name]
    sample = form.sample(world)
    missing = _fields(form) - set(sample)
    for key in _fields(form) & set(sample):
        inner = _nested(form.schema.model_fields[key].annotation)
        for way in [sample, *form.ways.values()] if inner else []:
            rows = way.get(key) or []
            for row in rows if isinstance(rows, list) else [rows]:
                missing |= {f"{key}.{k}" for k in inner.model_fields if k not in row}
    missing -= {"delivery_zones.previous_name"}  # a rename's old name, not stored
    assert not missing, (
        f"{form.schema.__name__} takes {sorted(missing)} with no sample value here. Add one to "
        f"{form.sample.__name__}(), or, if the form never sends it back, a reason to its skip dict."
    )
    bare = world.reopen(form)
    values = {
        k: [sample[k], *(w[k] for w in form.ways.values() if k in w)]
        for k in _fields(form)
    }
    same = [k for k, v in values.items() if k in bare and all(x == bare[k] for x in v)]
    assert not same, (
        f"{name}: a new row already holds this sample, so it proves nothing: {same}"
    )
    unknown = set(form.skip) - set(form.schema.model_fields)
    assert not unknown, (
        f"{name}: skipped fields that no longer exist: {sorted(unknown)}"
    )


@pytest.mark.parametrize(("name", "way"), CASES)
def test_saving_a_reopened_form_changes_nothing(world, name, way):
    form = FORMS[name]
    values = {**form.sample(world), **form.ways[way]}
    consent = {k: values[k] for k in form.skip if k == "owner_consent"}
    body = {
        k: values[k] for k in _fields(form) if values.get(k, NOT_SENT) is not NOT_SENT
    }
    method, path = form.save.split()
    world.call(method, path, body | consent)
    answer = world.reopen(form)

    lost: list[str] = []
    again = {}
    for key, sent in body.items():
        try:
            read = form.reads[key](answer) if key in form.reads else answer[key]
        except (KeyError, StopIteration, TypeError):
            lost.append(key)
            continue
        if read in (None, "", [], {}) and sent not in (None, "", [], {}):
            lost.append(key)
        again[key] = _as_sent(sent, read, key, lost)
    assert not lost, (
        f"{form.save} takes {sorted(lost)}, but {form.read} does not return what was saved: "
        "the form reopens without it and the next save erases it. Add it to the read schema."
    )

    before = world.stored()
    world.call(method, path, again | consent)
    after = world.stored()
    changed = {
        f"{table}.{column}: {old.get(column)!r} -> {new.get(column)!r}"
        for table in before
        for old, new in zip_longest(before[table], after[table], fillvalue={})
        for column in old | new
        if old.get(column) != new.get(column)
    }
    assert not changed, f"saving {name} again, untouched, changed: {sorted(changed)}"
