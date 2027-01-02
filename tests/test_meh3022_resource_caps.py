"""
Module:   test_meh3022_resource_caps
Purpose:  MEH-3022 — nothing a business or a user writes may grow without
          bound. Three guards over the WHOLE app (so the next new route,
          request list or business-owned table is caught the day it lands)
          plus behaviour tests for the caps and limits this ticket added.
Touches:  every mounted write route · every request-body model · every table
          with a FK to producers.id · POST /producers/me/products · POST
          /events · PUT /producers/me · POST /users/me/favorites/{id}.
Related:  backend/app/limits.py (caps + registries) · app/rate_limit.py.
History:  MEH-3022 (creation; scan found 17 unlimited non-admin write routes,
          29 uncapped request lists, 0 per-business caps).

Each guard runs a CONTROL first — a case whose answer is known — so a guard
that silently enumerates nothing fails loudly instead of passing green
(testing.md: "a probe whose null output is also its reassuring output").
"""

from __future__ import annotations

import importlib.util
import inspect
import math
import os
import sys
import typing
import uuid
from datetime import timedelta
from decimal import Decimal
from pathlib import Path
from typing import Annotated

import annotated_types
from pydantic import (
    AfterValidator,
    BaseModel,
    BeforeValidator,
    Field,
    TypeAdapter,
    ValidationError,
    WrapValidator,
    field_validator,
)

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT / "backend") not in sys.path:
    sys.path.insert(0, str(ROOT / "backend"))
os.environ.setdefault("ENV", "test")

# REUSES: tests/test_action_map_complete.py:33 — load the route collector.
_SPEC = importlib.util.spec_from_file_location(
    "action_map", ROOT / "scripts" / "release" / "action_map.py"
)
am = importlib.util.module_from_spec(_SPEC)
sys.modules.setdefault("action_map", am)
_SPEC.loader.exec_module(am)

from app import limits  # noqa: E402
from app.database import Base  # noqa: E402
from app.models.models import Event, Experience, Product  # noqa: E402
from app.rate_limit import limiter  # noqa: E402
from app.utils.clock import israel_today  # noqa: E402
from conftest import auth_header, make_producer, make_user  # noqa: E402
from app.api_errors import detail_text  # noqa: E402

_WRITE = {"POST", "PUT", "PATCH", "DELETE"}


# --------------------------------------------------------------------------
# Guard 1 — every write route carries a rate limit (or a documented exemption)
# --------------------------------------------------------------------------


def _limited_keys() -> set[str]:
    # slowapi keys are "app.routers.<module>.<func>"; collect_routes gives the
    # short module name, so compare on "<module>.<func>".
    return {".".join(k.rsplit(".", 2)[-2:]) for k in limiter._route_limits}


def _write_routes():
    return [r for r in am.collect_routes(am.load_app()) if set(r.methods) & _WRITE]


def unlimited_write_routes() -> list[str]:
    limited = _limited_keys()
    out = []
    for r in _write_routes():
        # The /admin/ prefix exempts a route only when it really is admin-gated:
        # a non-admin route mounted under /admin/ must not slip through.
        if (
            any(r.path.startswith(p) for p in limits.RATE_LIMIT_EXEMPT_PREFIXES)
            and "require_admin" in r.deps
        ):
            continue
        if f"{r.module}.{r.func}" not in limited:
            out.append(f"{','.join(sorted(r.methods))} {r.path}")
    return sorted(out)


def test_guard1_control_enumerates_and_recognises_a_limited_route():
    routes = _write_routes()
    assert len(routes) > 100, "route collector found almost nothing — guard is void"
    limited = _limited_keys()
    login = [r for r in routes if r.path == "/auth/login"]
    assert login and f"{login[0].module}.{login[0].func}" in limited
    # The admin exemption is read off the dependency tree, so the tree must
    # actually name require_admin on a known admin route.
    admin = [r for r in routes if r.path.startswith("/admin/")]
    assert admin and all("require_admin" in r.deps for r in admin[:5]), (
        "admin routes don't expose require_admin in deps — exemption check is void"
    )


def test_guard1_every_non_admin_write_route_is_rate_limited():
    missing = unlimited_write_routes()
    assert missing == [], (
        "Write routes with no @limiter.limit (add one — see app/limits.py "
        f"for the exemption list): {missing}"
    )


# --------------------------------------------------------------------------
# Guard 2 — every list in a request body has max_length
# --------------------------------------------------------------------------


def _is_list(ann) -> bool:
    if typing.get_origin(ann) in (list, set, tuple):
        return True
    return any(_is_list(a) for a in typing.get_args(ann))


def _models_in(ann):
    if inspect.isclass(ann) and issubclass(ann, BaseModel):
        yield ann
        return
    for a in typing.get_args(ann):
        yield from _models_in(a)


def _body_models() -> set[type[BaseModel]]:
    seen: set[type[BaseModel]] = set()

    def walk(m):
        if m in seen:
            return
        seen.add(m)
        for f in m.model_fields.values():
            for sub in _models_in(f.annotation):
                walk(sub)

    for _methods, _path, _ep, dep in am._iter_api_routes(am.load_app()):
        for bp in dep.body_params:
            for m in _models_in(bp.field_info.annotation):
                walk(m)
    return seen


def uncapped_request_lists(models) -> list[str]:
    out = []
    for m in models:
        for name, f in m.model_fields.items():
            if _is_list(f.annotation) and not any(
                isinstance(x, annotated_types.MaxLen) for x in f.metadata
            ):
                out.append(f"{m.__name__}.{name}")
    return sorted(out)


def test_guard2_control_sees_a_capped_and_an_uncapped_list():
    models = _body_models()
    names = {m.__name__ for m in models}
    assert len(models) > 50 and "ProductCreate" in names

    class _Uncapped(BaseModel):
        tags: list[str] = []

    # The real classifier, a known-bad synthetic case, and a known-good real
    # one (ProductCreate.allergens carries max_length=50).
    assert uncapped_request_lists({_Uncapped}) == ["_Uncapped.tags"]
    from app.schemas.schemas import ProductCreate

    assert uncapped_request_lists({ProductCreate}) == []


def test_guard2_every_request_list_has_max_length():
    missing = uncapped_request_lists(_body_models())
    assert missing == [], f"Request lists without max_length: {missing}"


# --------------------------------------------------------------------------
# Guard 4 — every text in a request body has a size, every number is finite
# --------------------------------------------------------------------------

_HUGE = "א" * 60_000
_SMALL_ENOUGH = 20_000
_SHAPES = {
    "text": _HUGE,
    "list": [_HUGE],
    "dict": {"a": _HUGE},
    "list of dicts": [{"a": _HUGE}],
    "infinity": float("inf"),
}
# Read once, compared or decoded, and never stored or sent on.
_NOT_STORED = {
    "seen": "compared with the row for an edit conflict (schemas/seen.py)",
    "credential": "a passkey answer, checked by the webauthn library",
}
_BOUNDED_ELSEWHERE = {
    "GroupHoursIn.start": "HH:MM only, checked together with `end`",
    "GroupHoursIn.end": "HH:MM only, checked together with `start`",
    "StoryCardUploadRequest.image_data": "a picture; the route checks its size",
    "SocialPostApproveIn.story_image": "a picture; max_length 4,000,000 in the schema",
}


def _field_alone(model: type[BaseModel], field: str) -> TypeAdapter:
    """One field with its own validators, without the checks across fields."""
    info = model.model_fields[field]
    parts: list[object] = [info.annotation, field, *info.metadata]
    wrap = {"before": BeforeValidator, "after": AfterValidator, "wrap": WrapValidator}
    for deco in model.__pydantic_decorators__.field_validators.values():
        if field in deco.info.fields or "*" in deco.info.fields:
            # Python 3.12 unbinds a method that is bound already; 3.13 does not.
            func = deco.func
            if not inspect.ismethod(func):
                func = func.__get__(None, model)
            parts.append(wrap[deco.info.mode](func))
    return TypeAdapter(Annotated[tuple(parts)])


def _lets_through(model: type[BaseModel], field: str, value: object) -> bool:
    try:
        kept = _field_alone(model, field).validate_python(value)
    except ValidationError:
        return False
    if isinstance(value, float):
        return isinstance(kept, (float, Decimal)) and not math.isfinite(kept)
    return len(str(kept)) > _SMALL_ENOUGH  # a validator may cut it


def unbounded_values(models) -> list[str]:
    return sorted(
        f"{m.__name__}.{f} ({shape})"
        for m in models
        for f in m.model_fields
        if f not in _NOT_STORED and f"{m.__name__}.{f}" not in _BOUNDED_ELSEWHERE
        for shape, value in _SHAPES.items()
        if _lets_through(m, f, value)
    )


def test_guard4_control_sees_what_is_open_and_what_is_bounded():
    class _Open(BaseModel):
        text: str
        items: list[str] = Field(max_length=3)
        point: float

    class _Bounded(BaseModel):
        text: str = Field(max_length=10)
        items: list[Annotated[str, Field(max_length=10)]] = Field(max_length=3)
        point: float = Field(ge=-90, le=90)
        cut: str

        @field_validator("cut")
        @classmethod
        def _cut(cls, v: str) -> str:
            return v[:10]

    assert unbounded_values({_Open}) == [
        "_Open.items (list)",
        "_Open.point (infinity)",
        "_Open.text (text)",
    ]
    assert unbounded_values({_Bounded}) == []


def test_guard4_every_request_value_is_bounded():
    assert unbounded_values(_body_models()) == []


def test_guard4_every_bounded_elsewhere_entry_is_still_needed():
    """An entry whose field is gone, or that its schema now bounds by itself,
    is stale (MEH-4821)."""
    models = {m.__name__: m for m in _body_models()}

    def needed(entry: str) -> bool:
        name, _, field = entry.partition(".")
        model = models.get(name)
        return model is not None and field in model.model_fields and any(
            _lets_through(model, field, value) for value in _SHAPES.values()
        )

    stale = sorted(e for e in _BOUNDED_ELSEWHERE if not needed(e))
    assert not stale, f"_BOUNDED_ELSEWHERE entries no longer needed, delete: {stale}"


# --------------------------------------------------------------------------
# Guard 3 — every business-owned table is capped or exempt with a reason
# --------------------------------------------------------------------------


def _owned_tables() -> set[str]:
    out = set()
    for mapper in Base.registry.mappers:
        t = mapper.local_table
        if any(
            fk.column.table.name == "producers"
            for c in t.columns
            for fk in c.foreign_keys
        ):
            out.add(t.name)
    return out


def test_guard3_control_finds_products():
    owned = _owned_tables()
    assert "products" in owned and len(owned) > 10


def test_guard3_every_owned_table_is_capped_or_exempt():
    owned = _owned_tables()
    covered = set(limits.OWNED_TABLE_CAPS) | set(limits.OWNED_TABLE_EXEMPT)
    assert sorted(owned - covered) == [], (
        "Tables owned by a business with no cap in app/limits.py "
        f"(add a cap, or an OWNED_TABLE_EXEMPT reason): {sorted(owned - covered)}"
    )
    assert sorted(covered - owned) == [], (
        f"Stale registry entries: {sorted(covered - owned)}"
    )
    for table, kind in limits.OWNED_TABLE_CAPS.items():
        assert kind in limits.CAPS, (table, kind)
    for table, reason in limits.OWNED_TABLE_EXEMPT.items():
        assert len(reason) > 15, f"{table}: exemption needs a real reason"


# --------------------------------------------------------------------------
# Behaviour — the caps and limits this ticket added
# --------------------------------------------------------------------------


def _owner(db, *, approved: bool = True):
    producer = make_producer(db, status="approved" if approved else "pending")
    user = make_user(
        db,
        role="producer",
        email=f"o{uuid.uuid4().hex[:8]}@example.com",
        email_verified=True,
    )
    user.producer_id = producer.id
    user.is_producer = True
    db.commit()
    db.refresh(user)
    return user, producer


def test_product_cap_refuses_the_next_product_in_hebrew(client, db):
    user, producer = _owner(db)
    for i in range(limits.MAX_PRODUCTS - 1):
        db.add(Product(producer_id=producer.id, name=f"מוצר {i}", price_min=10))
    db.commit()
    payload = {"name": "לחם מחמצת", "price_min": 30}
    ok = client.post("/producers/me/products", json=payload, headers=auth_header(user))
    assert ok.status_code == 201, ok.text  # the 100th is still allowed
    over = client.post(
        "/producers/me/products", json=payload, headers=auth_header(user)
    )
    assert over.status_code == 409
    assert over.json()["detail"].startswith(
        f"אפשר להוסיף עד {limits.MAX_PRODUCTS} מוצרים"
    )


def test_event_cap_counts_upcoming_only(client, db):
    user, producer = _owner(db)
    today = israel_today()
    for i in range(limits.MAX_UPCOMING_EVENTS):
        db.add(
            Event(
                producer_id=producer.id,
                title=f"שוק {i}",
                event_date=today - timedelta(days=i + 1),  # all in the past
                category="שוק",
                is_active=True,
            )
        )
    db.commit()
    payload = {
        "title": "שוק גלם",
        "event_date": (today + timedelta(days=30)).isoformat(),
        "category": "שוק",
        "city": "תל אביב",
    }
    r = client.post("/events", json=payload, headers=auth_header(user))
    assert r.status_code == 201, r.text  # past events never count

    for i in range(limits.MAX_UPCOMING_EVENTS - 1):
        db.add(
            Event(
                producer_id=producer.id,
                title=f"עתידי {i}",
                event_date=today + timedelta(days=i + 2),
                category="שוק",
                is_active=True,
            )
        )
    db.commit()
    over = client.post("/events", json=payload, headers=auth_header(user))
    assert over.status_code == 409
    assert "אירועים עתידיים" in detail_text(over.json()["detail"])


def test_gallery_over_cap_is_refused_in_hebrew(client, db):
    user, _ = _owner(db)
    images = [
        f"https://res.cloudinary.com/demo/image/upload/v1/p{i}.jpg"
        for i in range(limits.MAX_GALLERY_IMAGES + 1)
    ]
    r = client.put("/producers/me", json={"images": images}, headers=auth_header(user))
    assert r.status_code == 422
    assert limits.GALLERY_IMAGES_DETAIL in r.text


def test_favorites_add_is_rate_limited(client, db):
    user = make_user(db, email=f"f{uuid.uuid4().hex[:8]}@example.com")
    absent = "00000000-0000-4000-8000-000000000000"
    codes = [
        client.post(
            f"/users/me/favorites/{absent}", headers=auth_header(user)
        ).status_code
        for _ in range(61)
    ]
    assert 429 not in codes[:60], codes[:60]
    assert codes[60] == 429


def test_event_reactivation_cannot_bypass_the_cap(client, db):
    """Cancel-create-reactivate must not grow the upcoming set past the cap
    (fresh-review finding 1): a PUT that brings an event back meets the cap."""
    user, producer = _owner(db)
    today = israel_today()
    cancelled = Event(
        producer_id=producer.id,
        title="שוק שבוטל",
        event_date=today + timedelta(days=3),
        category="שוק",
        is_active=False,
    )
    db.add(cancelled)
    for i in range(limits.MAX_UPCOMING_EVENTS):
        db.add(
            Event(
                producer_id=producer.id,
                title=f"פעיל {i}",
                event_date=today + timedelta(days=i + 2),
                category="שוק",
                is_active=True,
            )
        )
    db.commit()
    r = client.put(
        f"/events/{cancelled.id}", json={"is_active": True}, headers=auth_header(user)
    )
    assert r.status_code == 409, r.text
    assert "אירועים עתידיים" in detail_text(r.json()["detail"])
    # The mirror: an edit that leaves an already-counted event counted is not a
    # new slot, so it passes even at the cap.
    active = (
        db.query(Event)
        .filter(Event.producer_id == producer.id, Event.is_active.is_(True))
        .first()
    )
    ok = client.put(
        f"/events/{active.id}", json={"title": "שוק מעודכן"}, headers=auth_header(user)
    )
    assert ok.status_code == 200, ok.text


def test_location_cap_refuses_the_next_location_in_hebrew(client, db):
    from app.models.models import ProducerLocation

    user, producer = _owner(db)
    have = (
        db.query(ProducerLocation)
        .filter(ProducerLocation.producer_id == producer.id)
        .count()
    )
    for i in range(limits.MAX_LOCATIONS - have):
        db.add(
            ProducerLocation(
                producer_id=producer.id,
                kind="market_stand",
                city="חיפה",
                label=f"דוכן {i}",
            )
        )
    db.commit()
    payload = {"kind": "market_stand", "city": "חיפה", "label": "דוכן חדש"}
    r = client.post("/producers/me/locations", json=payload, headers=auth_header(user))
    assert r.status_code == 409, r.text
    assert r.json()["detail"].startswith(
        f"אפשר להוסיף עד {limits.MAX_LOCATIONS} כתובות"
    )


def test_group_buy_cap_counts_open_and_funded_only(client, db):
    from app.models.models import GroupBuy
    from app.utils.clock import utc_now

    user, producer = _owner(db)

    def seed(status):
        db.add(
            GroupBuy(
                producer_id=producer.id,
                title="רכש קמח מלא",
                product_name="קמח מלא",
                unit="שק",
                price_per_unit_regular=120,
                price_per_unit_group=90,
                min_participants=3,
                deadline=utc_now() + timedelta(days=7),
                city="חיפה",
                status=status,
            )
        )

    for i in range(limits.MAX_OPEN_GROUP_BUYS):
        seed("open" if i % 2 else "funded")
    for status in ("cancelled", "fulfilled"):
        seed(status)  # closed ones never count
    db.commit()
    payload = {
        "title": "רכש שמן זית",
        "product_name": "שמן זית כתית",
        "unit": "ליטר",
        "price_per_unit_regular": 80,
        "price_per_unit_group": 60,
        "min_participants": 3,
        "deadline": (utc_now() + timedelta(days=10)).isoformat(),
        "city": "חיפה",
        "fulfillment_note": "איסוף מהמשק ביום שישי",
    }
    over = client.post("/group-buys", json=payload, headers=auth_header(user))
    assert over.status_code == 409, over.text
    assert "קבוצות רכישה פתוחות" in detail_text(over.json()["detail"])

    gb = db.query(GroupBuy).filter(GroupBuy.status == "open").first()
    gb.status = "cancelled"
    db.commit()
    ok = client.post("/group-buys", json=payload, headers=auth_header(user))
    assert ok.status_code == 201, ok.text


def test_delivery_cities_over_cap_is_refused_in_hebrew(client, db):
    user, _ = _owner(db)
    cities = [f"עיר {i}" for i in range(limits.MAX_DELIVERY_CITIES + 1)]
    r = client.put(
        "/producers/me", json={"delivery_cities": cities}, headers=auth_header(user)
    )
    assert r.status_code == 422
    assert limits.DELIVERY_CITIES_DETAIL in r.text


def test_a_past_workshop_moved_to_a_new_date_meets_the_cap(client, db):
    """MEH-4467: 30 upcoming and one past; giving the past one a new date, or
    making it regular, would have made 31."""
    user, _producer = _owner(db)
    today = israel_today()

    def workshop(title, day):
        ex = Experience(
            title=title,
            description="לשים בצק יחד",
            category="workshop",
            host_user_id=user.id,
            status="approved",
            event_date=day,
        )
        db.add(ex)
        return ex

    past = workshop("סדנה שהייתה", today - timedelta(days=20))
    rejected = workshop("סדנה שנדחתה", today + timedelta(days=9))
    rejected.status = "rejected"
    cap = limits.CAPS["experiences"]
    rows = [workshop(f"סדנה {i}", today + timedelta(days=i + 2)) for i in range(cap)]
    db.commit()
    day = (today + timedelta(days=5)).isoformat()
    for change in ({"event_date": day}, {"is_recurring": True}):
        r = client.put(f"/experiences/{past.id}", json=change, headers=auth_header(user))
        assert r.status_code == 409, r.text
    # A rejected one holds no slot, and an edit sends it back to review.
    r = client.put(
        f"/experiences/{rejected.id}",
        json={"title": "סדנה בשם חדש"},
        headers=auth_header(user),
    )
    assert r.status_code == 409, r.text
    # Cancelling it leaves it rejected, so the cap has nothing to say.
    r = client.put(
        f"/experiences/{rejected.id}",
        json={"is_active": False},
        headers=auth_header(user),
    )
    assert r.status_code == 200, r.text
    # One that already holds a slot moves freely, and a free slot is usable.
    ok = client.put(
        f"/experiences/{rows[0].id}", json={"event_date": day}, headers=auth_header(user)
    )
    assert ok.status_code == 200, ok.text
    db.delete(db.get(Experience, rows[1].id))
    db.commit()
    ok = client.put(
        f"/experiences/{past.id}", json={"event_date": day}, headers=auth_header(user)
    )
    assert ok.status_code == 200, ok.text
