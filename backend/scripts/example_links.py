"""
Module:   example_links
Purpose:  One working address for every page that opens only from a personal
          link or from a [param] in its path: the link in an email, a shared
          favourites list, a business claim, one order. These links are made
          when a person presses a button, so no seed holds them, and a check
          of "every page" used to skip those pages for lack of an example
          (MEH-4467; Sapir 25/12/2026: a page with no example is not a reason
          to skip a check, the example has to exist).
Usage:    (after the demo seeds of scripts/e2e/start-local-backend.sh)
          python scripts/example_links.py          write the links, print them
          python scripts/example_links.py --check  make every link, then undo
          JWT_SECRET_KEY must be the running backend's, or the signed links
          will not open.
Touches:  the local database only: share_links, favorite_share_links,
          producer_staff, producer_order_destinations, order_handover_links,
          delivery_waitlist, the invite columns of one demo draft, and the
          password of one demo owner who waits for approval.
Does NOT: run on any database host that is not this machine. No link here may
          ever exist on staging or production: each one is a live key.
          Does NOT send an email or call an outside service.
Related:  tests/test_example_links.py (fails on a new page with no example) ·
          app/site_pages.py NOT_FOR_ASSISTANT (the static link pages) ·
          scripts/qa/sweep-coverage.mjs (reads the printed paths).
History:  MEH-4467 (creation).
"""

from __future__ import annotations

import os
import sys
import uuid
from collections.abc import Callable
from datetime import timedelta
from typing import Any
from urllib.parse import urlencode

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from app.auth import create_review_invite_token  # noqa: E402
from app.config import settings  # noqa: E402
from app.database import SessionLocal, engine  # noqa: E402
from app.models import (  # noqa: E402
    Category,
    Producer,
    Product,
    RescueOffer,
    User,
)
from app.models.events import (  # noqa: E402
    Event,
    Experience,
    GroupBuy,
    Registration,
)
from app.models.recipes import ProducerRecipe  # noqa: E402
from app.utils.clock import israel_today, utc_now  # noqa: E402

MAIN = "ruach-hasadeh"
DRAFT = "example-unclaimed"  # one per link page: taking one closes its links
ORDERS = "order-journey-demo"
CONSUMER = "state-buyer-1@example.com"
ADMIN = "demo-admin@example.com"
OWNER = "demo-owner@example.com"
INVITED = "demo-consumer@example.com"
WAITING_OWNER = "state-pending-owner@example.com"
MAIL = "example-link@example.com"
DIET_PAGE_MIN = 5  # frontend/lib/diet-pages.js; the test compares the two
DIET_PARAMS = (
    "vegan",
    "vegetarian",
    "gluten_free",
    "lactose_free",
    "no_added_sugar",
)


class NoExample(Exception):
    """The demo data lacks the row this page needs."""


def _one(query: Any, what: str) -> Any:
    row = query.first()
    if row is None:
        raise NoExample(what)
    return row


def _biz(db: Any, slug: str = MAIN) -> Any:
    return _one(db.query(Producer).filter(Producer.slug == slug), f"business {slug}")


def _draft(db: Any, use: str) -> Any:
    """A draft nobody owns: a claim, an invite and a preview link all answer
    «no longer active» once the business has an owner, as every other demo
    draft has. The name is the seed's approved one."""
    from scripts._seed_every_state import COPY

    row = db.query(Producer).filter(Producer.slug == f"{DRAFT}-{use}").first()
    if row is None:
        row = Producer(
            name=COPY["biz_draft"],
            slug=f"{DRAFT}-{use}",
            status="draft",
            kind="producer",
            city="תל אביב",
            has_physical_location=True,
            offers_delivery=False,
        )
        db.add(row)
        db.flush()
    return row


def _user(db: Any, email: str) -> Any:
    return _one(db.query(User).filter(User.email == email), f"user {email}")


def _q(path: str, **params: Any) -> str:
    return f"{path}?{urlencode(params)}"


def _category(db: Any) -> str:
    return str(_one(db.query(Category.slug).order_by(Category.id), "category")[0])


def _diet(db: Any) -> str:
    """Every diet page answers 404 below DIET_PAGE_MIN businesses, so all five
    are counted here, not only the one whose address is returned."""
    from app.services.search_service import SearchFilters, search_result

    for param in DIET_PARAMS:
        found = search_result(db, SearchFilters(**{param: True}, limit=1)).total
        if found < DIET_PAGE_MIN:
            raise NoExample(f"{param}: {found} businesses, needs {DIET_PAGE_MIN}")
    return "/producers/diet/vegan"


def _share(db: Any, scope: str, prefix: str) -> str:
    from app.services.share_links import mint_share_code

    code, _ = mint_share_code(
        db,
        producer_id=_draft(db, prefix.strip("/")).id,
        scope=scope,
        ttl_days=7,
        created_by=_user(db, ADMIN).id,
    )
    return f"{prefix}/{code}"


def _claim(db: Any) -> str:
    from app.auth import create_producer_claim_token

    token, *_ = create_producer_claim_token(_draft(db, "claim").id)
    return f"/claim/{token}"


def _owner_invite(db: Any) -> str:
    from app.routers.producer_owner_invite import _mint

    biz = _draft(db, "invite")
    biz.status = "inactive"  # an invite opens only for a hidden or live page
    biz.owner_invite_email = MAIL
    return f"/owner-invite/{_mint(biz, _user(db, ADMIN).id)[0]}"


def _staff_invite(db: Any) -> str:
    """Invites the demo consumer: only the invited address may accept.

    Try it before the claim links: an account that takes a business loses
    the staff invites that were waiting for it."""
    from app.models.producer_staff import ProducerStaff
    from app.routers.producer_staff import _mint_staff_token, _staff_now

    biz, now = _biz(db), _staff_now()
    db.query(ProducerStaff).filter(
        ProducerStaff.producer_id == biz.id, ProducerStaff.invited_email == INVITED
    ).delete()
    row = ProducerStaff(
        producer_id=biz.id,
        invited_email=INVITED,
        role="orders",
        status="pending",
        invited_by=_user(db, OWNER).id,
        created_at=now,
    )
    db.add(row)
    return f"/staff-invite/{_mint_staff_token(row, now)}"


def _save_businesses(db: Any, user: Any) -> None:
    from app.models.engagement import Favorite

    for slug in (MAIN, "sdot-zahav", "kaveret-or-habosmat"):
        biz = _biz(db, slug)
        held = db.query(Favorite).filter_by(user_id=user.id, producer_id=biz.id)
        if held.first() is None:
            db.add(Favorite(user_id=user.id, producer_id=biz.id))


def saved_by_the_consumer(db: Any) -> None:
    """Three businesses and a recipe, saved by the account the browser tests
    sign in with: «המועדפים שלי» is one sentence without them, with no button
    to press."""
    from app.models.engagement import SavedItem

    user = _user(db, INVITED)
    _save_businesses(db, user)
    recipe = _approved_recipe(db)
    held = db.query(SavedItem).filter_by(user_id=user.id, item_id=recipe.id)
    if held.first() is None:
        db.add(SavedItem(user_id=user.id, item_type="recipe", item_id=recipe.id))
    db.flush()


def _shared_favorites(db: Any) -> str:
    from app.models.favorite_share import FavoriteShareLink

    user = _user(db, CONSUMER)
    _save_businesses(db, user)
    link = db.get(FavoriteShareLink, user.id)
    if link is None:
        link = FavoriteShareLink(user_id=user.id, token=uuid.uuid4().hex[:22])
        db.add(link)
    return f"/favorites/shared/{link.token}"


def _registration(db: Any) -> str:
    row = _one(
        db.query(Registration).filter(Registration.status == "registered"),
        "registration",
    )
    return f"/registration/{row.cancel_token}"


def _order(db: Any) -> Any:
    from app.models.product_orders import ProductOrder

    return _one(
        db.query(ProductOrder).filter(
            ProductOrder.idempotency_key.isnot(None),
        ),
        "order",
    )


# Statuses whose handover is still ahead; the others show a day that passed.
_OPEN = ("pending", "change_proposed", "confirmed", "ready")


def order_in_every_status(db: Any) -> int:
    """One order in each status, from the demo consumer to the demo owner's
    business: «ההזמנות שלי» and the owner's order screens are empty without
    them. Skips a status that is already there; returns how many it added."""
    from app.models.product_orders import (
        PRODUCT_ORDER_STATUSES,
        ProductOrder,
        ProductOrderItem,
    )

    biz, buyer = _biz(db), _user(db, INVITED)
    product = _one(
        db.query(Product).filter(Product.producer_id == biz.id).order_by(Product.name),
        "product",
    )
    now, added = utc_now(), 0
    for i, status in enumerate(PRODUCT_ORDER_STATUSES):
        key = f"example-{status}"
        if db.query(ProductOrder.id).filter_by(idempotency_key=key).first():
            continue
        is_open = status in _OPEN
        start = now + timedelta(days=2 + i if is_open else -2 - i)
        order = ProductOrder(
            producer_id=biz.id,
            user_id=buyer.id,
            customer_name=buyer.name,
            customer_phone="0501234567",
            fulfilment="delivery" if i % 2 else "pickup",
            delivery_city="חיפה" if i % 2 else None,
            delivery_address="הנביאים 3" if i % 2 else None,
            slot_start=start,
            slot_end=start + timedelta(hours=2),
            note="בלי שקיות, תודה" if i % 3 == 0 else None,
            estimated_total_agorot=9000,
            status=status,
            pickup_code=f"{4300 + i}" if status != "pending" else None,
            expires_at=now + timedelta(hours=20) if status == "pending" else None,
            confirmed_at=now if status not in ("pending", "declined") else None,
            handed_at=start if status == "handed" else None,
            closed_at=None if is_open else start,
            proposed_slot_start=start + timedelta(days=1)
            if status == "change_proposed"
            else None,
            proposed_slot_end=start + timedelta(days=1, hours=2)
            if status == "change_proposed"
            else None,
            idempotency_key=key,
        )
        order.items = [
            ProductOrderItem(
                product_id=product.id,
                name=product.name,
                unit_price_agorot=4500,
                qty=2,
            )
        ]
        db.add(order)
        added += 1
    db.flush()
    return added


def _buyer_order(db: Any) -> str:
    from app.services.product_order_facts import buyer_link

    from app.services.one_time_secret import token_hash

    order = _order(db)
    link = str(buyer_link(order))
    # The token is signed by this server's secret; an order seeded under
    # another one holds a hash that no link opens.
    order.status_token_hash = token_hash(link.split("#t=")[1])
    return _site_path(link)


def _site_path(url: str) -> str:
    return url.replace(settings.frontend_url, "", 1).replace("/he/", "/", 1)


def _handover(db: Any) -> str:
    from app.models.product_orders import ProductOrder
    from app.schemas.order_handover import HandoverListIn
    from app.services import order_handover

    for order in db.query(ProductOrder).all():
        biz = db.get(Producer, order.producer_id)
        for ahead in range(-1, 8):
            for place in ("", str(order.delivery_zone_name or "")):
                wanted = HandoverListIn(
                    day=israel_today() + timedelta(days=ahead),
                    fulfilment=order.fulfilment,
                    place=place,
                )
                made = order_handover.make_link(db, biz, wanted)
                if made:
                    return f"/order/handover#t={made[0]}"
    raise NoExample("an approved order with a day to hand over")


def _destination(db: Any) -> Any:
    from app.models.order_destinations import ProducerOrderDestination

    biz = _biz(db, ORDERS)
    held = db.query(ProducerOrderDestination).filter_by(
        producer_id=biz.id, address=MAIL
    )
    row = held.first()
    if row is None:
        row = ProducerOrderDestination(
            producer_id=biz.id, channel="email", address=MAIL
        )
        db.add(row)
        db.flush()
    return row


def _destination_verify(db: Any) -> str:
    from app.services import one_time_secret

    row = _destination(db)
    raw, stored = one_time_secret.new_token()
    row.verify_hash, row.verify_expires_at = stored, utc_now() + timedelta(days=1)
    return _q("/order-destinations/verify", token=raw)


def _signed(module: str, scope: str, subject: Callable[[Any], Any], path: str) -> Any:
    def make(db: Any) -> str:
        import importlib

        from app.services.email_link_token import sign_link

        value = getattr(importlib.import_module(module), scope)
        return _q(path, token=sign_link(value, str(subject(db))))

    return make


def _waitlist(kind: str) -> Any:
    def make(db: Any) -> str:
        from app.models.engagement import DeliveryWaitlistEntry
        from app.services import delivery_waitlist as service

        biz = _biz(db)
        row = db.query(DeliveryWaitlistEntry).filter_by(email=MAIL).first()
        if row is None:
            row = DeliveryWaitlistEntry(
                producer_id=biz.id, city="חיפה", city_key="חיפה", email=MAIL
            )
            db.add(row)
            db.flush()
        token = getattr(service, f"create_{kind}_token")(row.id)
        page = "unsubscribe" if kind == "unsubscribe" else "host-confirm"
        return _q(f"/delivery-waitlist/{page}", token=token)

    return make


def _freshness(db: Any) -> str:
    from app.services.page_freshness import create_confirm_token

    return _q("/freshness/confirm", token=create_confirm_token(_biz(db).id))


def _holiday(db: Any) -> str:
    from app.services.holiday_hours import create_holiday_token

    # «stop» is the one choice that works outside a holiday season.
    return _q(
        "/holiday-hours/confirm",
        choice="stop",
        token=create_holiday_token(_biz(db).id),
    )


def _weekly(db: Any) -> str:
    from app.services.weekly_owner_summary import create_unsubscribe_token

    return _q("/unsubscribe/weekly", token=create_unsubscribe_token(_biz(db).id))


def _owner_emails(db: Any) -> str:
    from app.services.owner_email_prefs import TIPS, create_token

    return _q("/unsubscribe/owner", token=create_token(_biz(db).id, TIPS))


def _newsletter(kind: str) -> Any:
    def make(_db: Any) -> str:
        from app.routers import marketing

        token = getattr(marketing, f"create_{kind}_token")(MAIL)
        return _q(f"/newsletter/{kind}", token=token)

    return make


def _account_link(column: str, expires: str, path: str) -> Any:
    """A password or address link of an account nobody signs in to."""

    def make(db: Any) -> str:
        from app.services import one_time_secret

        user = _user(db, "state-unverified@example.com")
        raw, stored = one_time_secret.new_token()
        setattr(user, column, stored)
        setattr(user, expires, utc_now() + timedelta(days=1))
        return _q(path, token=raw)

    return make


def _oauth(_db: Any) -> str:
    from app.services import oauth_clients

    callback = "https://claude.ai/api/mcp/auth_callback"
    client = oauth_clients.register_client({"redirect_uris": [callback]})
    return _q(
        "/oauth/authorize",
        response_type="code",
        client_id=client["client_id"],
        redirect_uri=callback,
        state="example",
        code_challenge="E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
        code_challenge_method="S256",
        scope="business:read",
    )


def _id_page(model: Any, path: str, *where: Any, suffix: str = "") -> Any:
    def make(db: Any) -> str:
        row = _one(db.query(model).filter(*where), path)
        return f"{path}/{row.id}{suffix}"

    return make


def _own(model: Any, column: str, path: str) -> Any:
    """An edit page: the row has to belong to the demo owner or business."""

    def make(db: Any) -> str:
        user = _user(db, OWNER)
        value = user.producer_id if column == "producer_id" else user.id
        row = _one(db.query(model).filter(getattr(model, column) == value), path)
        return f"{path}/{row.id}/edit"

    return make


def _approved_recipe(db: Any) -> Any:
    return _one(
        db.query(ProducerRecipe).filter(
            ProducerRecipe.producer_id == _biz(db).id,
            ProducerRecipe.moderation_status == "approved",
        ),
        "approved recipe",
    )


def _recipe(db: Any) -> str:
    return f"/{MAIN}/recipes/{_approved_recipe(db).id}"


# route -> how to make one address that opens it. A page whose [param] takes a
# fixed list of values (a holiday, a region) names one real value.
EXAMPLES: dict[str, Callable[[Any], str]] = {
    "/[slug]": lambda db: f"/{_biz(db).slug}",
    "/[slug]/recipes/[recipe_id]": _recipe,
    "/admin/producers/[id]/edit": lambda db: f"/admin/producers/{_biz(db).id}/edit",
    "/c/[token]": lambda db: _share(db, "producer_claim", "/c"),
    "/claim/[token]": _claim,
    "/delivery-waitlist/host-confirm": _waitlist("host_confirm"),
    "/delivery-waitlist/unsubscribe": _waitlist("unsubscribe"),
    "/draft-preview/[token]": lambda db: _share(db, "draft_preview", "/draft-preview"),
    "/events/[id]": _id_page(Event, "/events", Event.event_date >= israel_today()),
    "/experiences/[id]": _id_page(
        Experience, "/experiences", Experience.status == "approved"
    ),
    "/favorites/shared/[token]": _shared_favorites,
    "/freshness/confirm": _freshness,
    "/group-buys/[id]": _id_page(GroupBuy, "/group-buys", GroupBuy.status == "open"),
    "/holiday-hours/confirm": _holiday,
    "/join/check/s/[score]": lambda _db: "/join/check/s/80",
    "/join/for/[type]": lambda _db: "/join/for/bakery",
    "/newsletter/confirm": _newsletter("confirm"),
    "/newsletter/unsubscribe": _newsletter("unsubscribe"),
    "/oauth/authorize": _oauth,
    "/order-destinations/verify": _destination_verify,
    "/order/[id]": _buyer_order,
    "/order/handover": _handover,
    "/organizers/[slug]": lambda db: (
        "/organizers/"
        + str(
            _one(
                db.query(Producer).filter(Producer.kind == "organizer"), "organizer"
            ).slug
        )
    ),
    "/owner-invite/[token]": _owner_invite,
    "/p/[slug]": lambda db: _q(
        f"/p/{MAIN}", rt=create_review_invite_token(_biz(db).id)
    ),
    "/producer/[id]": lambda db: f"/producer/{_biz(db).id}",
    "/producer/dashboard/events/[id]/edit": _own(
        Event, "producer_id", "/producer/dashboard/events"
    ),
    "/producer/dashboard/experiences/[id]/edit": _own(
        Experience, "host_user_id", "/producer/dashboard/experiences"
    ),
    "/producer/dashboard/recipes/[id]/edit": _own(
        ProducerRecipe, "producer_id", "/producer/dashboard/recipes"
    ),
    "/producers/[category]": lambda db: f"/producers/{_category(db)}",
    "/producers/[category]/[region]": lambda db: f"/producers/{_category(db)}/haifa",
    "/producers/diet/[dietSlug]": _diet,
    "/producers/holiday/[holidaySlug]": lambda _db: "/producers/holiday/pesach",
    "/producers/region/[region]": lambda _db: "/producers/region/haifa",
    "/registration/[token]": _registration,
    "/rescue/[offerId]": _id_page(
        RescueOffer, "/rescue", RescueOffer.status == "active"
    ),
    "/reset-password": _account_link(
        "reset_token", "reset_token_expires_at", "/reset-password"
    ),
    "/staff-invite/[token]": _staff_invite,
    "/stories/[slug]": lambda _db: "/stories/gindi-farm",
    "/unsubscribe/cart-reminders": _signed(
        "app.services.cart_reminder",
        "UNSUBSCRIBE_SCOPE",
        lambda db: _user(db, CONSUMER).id,
        "/unsubscribe/cart-reminders",
    ),
    "/unsubscribe/review-requests": _signed(
        "app.services.review_request_stop",
        "UNSUBSCRIBE_SCOPE",
        lambda db: _user(db, CONSUMER).email,
        "/unsubscribe/review-requests",
    ),
    "/unsubscribe/order-copies": _signed(
        "app.services.order_destination_outbox",
        "UNSUBSCRIBE_SCOPE",
        lambda db: _destination(db).id,
        "/unsubscribe/order-copies",
    ),
    "/unsubscribe/owner": _owner_emails,
    "/unsubscribe/weekly": _weekly,
    "/v/[token]": lambda db: _share(db, "draft_preview", "/v"),
    "/verify-email": _account_link(
        "email_verify_token", "email_verify_expires", "/verify-email"
    ),
}


def _refuse_remote() -> None:
    host = (engine.url.host or "").lower()
    if host not in ("localhost", "127.0.0.1"):
        sys.exit(f"REFUSING to make links on '{host}': every link is a live key.")


def owner_shop_takes_orders(db: Any) -> None:
    """The demo owner's shop takes orders, custom requests too, with the
    settings and hours of the demo shop that already does; that shop, open at
    every hour, takes custom requests as well. Without them the product
    choices editor, the filled settings and the request form (a date picker on
    top of a form) have no page to open on."""
    from app.models.product_orders import ProducerOrderSettings, ProducerOrderWindow

    biz = _biz(db)
    model = _one(
        db.query(Producer).filter(Producer.slug == "order-journey-demo"),
        "demo shop that takes orders",
    )
    for table in (ProducerOrderSettings, ProducerOrderWindow):
        if db.query(table).filter(table.producer_id == biz.id).first():
            continue
        for row in db.query(table).filter(table.producer_id == model.id).all():
            values = {
                c.name: getattr(row, c.name)
                for c in table.__table__.columns
                if c.name not in ("id", "producer_id", "created_at", "updated_at")
            }
            db.add(table(producer_id=biz.id, **values))
    db.flush()
    db.query(ProducerOrderSettings).filter(
        ProducerOrderSettings.producer_id.in_([biz.id, model.id])
    ).update({"custom_requests": True})


def live_update(db: Any) -> None:
    """An update on the demo business page, so its delete question opens."""
    from app.models.producer_posts import ProducerPost

    biz = _biz(db)
    if db.query(ProducerPost).filter_by(producer_id=biz.id).first() is None:
        body = "השבוע יש לחם כוסמין ולחם שיפון, אפשר להזמין עד יום רביעי בערב"
        ends = utc_now() + timedelta(days=30)
        db.add(ProducerPost(producer_id=biz.id, body=body, expires_at=ends))
        db.flush()


def make_all(db: Any) -> tuple[dict[str, str], dict[str, str]]:
    """(route -> path, route -> why there is none). Each link is made in its
    own savepoint, so one that fails leaves the others alone."""
    made: dict[str, str] = {}
    failed: dict[str, str] = {}
    order_in_every_status(db)
    owner_shop_takes_orders(db)
    saved_by_the_consumer(db)
    live_update(db)
    for route, build in EXAMPLES.items():
        try:
            with db.begin_nested():
                made[route] = build(db)
                db.flush()
        except Exception as exc:  # noqa: BLE001 — reported below, per page
            failed[route] = f"{type(exc).__name__}: {str(exc)[:160]}"
    return made, failed


def let_the_waiting_owner_sign_in(db: Any) -> None:
    """The owner of a business that waits for approval, the only one who may
    open /producer/dashboard/preview. The seed gives her a password nobody
    knows; here, on this machine only, she gets the demo owner's."""
    from app.auth import hash_password

    password = os.environ.get("DEMO_OWNER_PASSWORD")
    if password:
        _user(db, WAITING_OWNER).password_hash = hash_password(password)


def main() -> None:
    _refuse_remote()
    check = "--check" in sys.argv[1:]
    db = SessionLocal()
    try:
        made, failed = make_all(db)
        let_the_waiting_owner_sign_in(db)
        if check:
            db.rollback()
        else:
            db.commit()
    finally:
        db.close()
    for route, path in made.items():
        print(f"ok   {route}" if check else f"{route}\t{path}")
    for route, why in failed.items():
        print(f"::error::no example for {route}: {why}")
    if failed:
        sys.exit(1)


if __name__ == "__main__":
    main()
