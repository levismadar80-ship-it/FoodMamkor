"""
Module:   content_publish
Purpose:  Put a recipe or an experience on the site: the one place that does
          it, called by the admin's «אישור» and by the auto-publish of an item
          the AI really approved (MEH-4150).
Touches:  producer_recipes (moderation_status, published, moderation_notes);
          experiences (status, admin_feedback, rejection_reason); the
          favourite new_recipe alert (alerts.fire_alerts); IndexNow; the
          owner's «אושר» email (only when the admin approved by hand);
          experience_interest (a date opened while it waited).
Does NOT: run the AI check (producer_recipe_moderation / experience_moderation)
          or decide whether a verdict may publish (moderation_common
          .auto_publishable); reject or request changes (admin routers).
Related:  backend/app/routers/admin_recipes.py approve_recipe;
          backend/app/routers/admin_experiences.py approve_experience;
          backend/app/routers/producer_recipes.py; backend/app/routers/experiences.py.
History:  MEH-4150 (creation, 02/12/2026 — moved out of the two admin approve
          routes so auto-publish and the admin share it; Sapir approved
          auto-publishing what the AI approves).
"""

from __future__ import annotations


from fastapi import BackgroundTasks
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Experience, Producer, ProducerRecipe
from app.services.business_owner import owner_email
from app.services import experience_interest as interest_svc
from app.services import indexnow


def ping_recipe(
    background_tasks: BackgroundTasks, db: Session, recipe: ProducerRecipe
) -> None:
    """MEH-2852: the recipe page appeared or went away. Public only under an
    approved business with a slug (sitemap.js lists slugged producers only)."""
    producer = db.query(Producer).filter(Producer.id == recipe.producer_id).first()
    if indexnow.is_public_business(producer):
        indexnow.schedule(background_tasks, indexnow.recipe_urls(producer, recipe.id))


def _recipe_path(producer: Producer | None, recipe: ProducerRecipe) -> str:
    # The public recipe page is slug-keyed (/{slug}/recipes/{id}); a
    # slug-less producer has no addressable recipe page, so fall back to the
    # producer page rather than emit a dead link.
    if producer and producer.slug:
        return f"/{producer.slug}/recipes/{recipe.id}"
    return f"/producer/{recipe.producer_id}"


def _fire_new_recipe_alert(
    background_tasks: BackgroundTasks,
    db: Session,
    producer: Producer | None,
    recipe: ProducerRecipe,
) -> None:
    # REUSES: producer_me.py delivery-area call site — lazy import +
    # BackgroundTasks fan-out; fire_alerts is fail-open end to end.
    from app.services.alert_sends import fire_alerts
    from app.schemas.schemas import AlertContent

    # Copy approved by Sapir 20/07; "לך" dropped under MEH-3815 (BRAND §9,
    # no singular address). The business name gives the notification its
    # context, consistent with the 🚚 delivery template.
    producer_name = producer.name if producer else ""
    body = (
        f"מתכון חדש מ{producer_name} מחכה באתר"
        if producer_name
        else "מתכון חדש מחכה באתר"
    )
    background_tasks.add_task(
        fire_alerts,
        db,
        recipe.producer_id,  # type: ignore[arg-type]
        "new_recipe",
        AlertContent(
            title=f"מתכון חדש: {recipe.title}",
            body=body,
            url=_recipe_path(producer, recipe),
        ),
    )


def _auto_digest_line(
    db: Session, noun: str, title: object, business: Producer | None, path: str
) -> None:
    """MEH-4188: one line in tomorrow's admin digest for an item the AI
    published on its own (MEH-4150), with the admin screen that can take it
    down. Inside the caller's transaction. Test businesses are left out."""
    from app.services import admin_digest
    from app.services.auth_notifications import _sanitize_wa_param

    if business is None or business.is_test:
        return
    site = settings.frontend_url.rstrip("/")
    # Copy approved by Sapir, 02/12/2026. The sanitizer drops line breaks, so
    # an owner's title cannot forge a second line or a link in the email.
    admin_digest.defer_in(
        db,
        admin_digest.AUTO,
        f"{noun}: {_sanitize_wa_param(str(title or ''))} של "
        f"{_sanitize_wa_param(str(business.name or ''))}. להסתרה: {site}{path}",
    )


def publish_recipe(
    db: Session,
    recipe: ProducerRecipe,
    background_tasks: BackgroundTasks,
    *,
    notify_owner: bool,
    was_public: bool | None = None,
) -> None:
    """Approve and publish. MEH-1361: the only code path that makes a recipe
    publicly visible, so the new_recipe favourite alert fires here, on the
    false→true `published` transition. `notify_owner`: the «המתכון אושר»
    email — sent when the admin approved by hand; an auto-publish shows the
    owner the result on screen instead (MEH-4150). `was_public`: whether it
    was on the site before the caller touched it — an owner's edit clears
    `published` before re-moderating, so it passes the value it read first."""
    from app.services.content_notifications import notify_recipe_approved

    was_published = bool(recipe.published) if was_public is None else was_public
    recipe.moderation_status = "approved"  # type: ignore[assignment]
    recipe.moderation_notes = None  # type: ignore[assignment]
    recipe.published = True  # type: ignore[assignment]
    producer = db.query(Producer).filter(Producer.id == recipe.producer_id).first()
    if not notify_owner:  # MEH-4188: the auto path (admin approval notifies)
        _auto_digest_line(db, "מתכון", recipe.title, producer, "/admin/recipes")
    db.commit()
    db.refresh(recipe)

    if not was_published:
        _fire_new_recipe_alert(background_tasks, db, producer, recipe)

    # MEH-2602: tell the owner, as experiences do.
    email = owner_email(db, recipe.producer_id) if notify_owner else None
    if email:
        background_tasks.add_task(
            notify_recipe_approved,
            email,
            recipe.title,  # type: ignore[arg-type]
            _recipe_path(producer, recipe)
            if indexnow.is_public_business(producer)
            else None,
            test_cause=bool(producer and producer.is_test),  # MEH-2952
        )
    # MEH-2852: queued last — background tasks run in order, so a slow ping
    # (5s timeout) never holds the owner's email or the alerts.
    ping_recipe(background_tasks, db, recipe)


def ping_experience_if_public(
    background_tasks: BackgroundTasks, ex: Experience
) -> None:
    """MEH-2852: public only when the host's business is approved
    (visible_experiences_query)."""
    business = ex.host.producer if ex.host else None
    if indexnow.is_public_business(business):
        indexnow.schedule(background_tasks, indexnow.experience_urls(ex.id))


def publish_experience(
    db: Session,
    ex: Experience,
    background_tasks: BackgroundTasks,
    *,
    notify_host: bool,
) -> None:
    """Approve and publish an experience. `notify_host`: the «החוויה אושרה»
    email — sent when the admin approved by hand, not on an auto-publish
    (MEH-4150: the host sees it on screen)."""
    from app.services.experience_notifications import (
        host_test_cause,
        notify_host_approved,
    )

    from app.services.registration_waitlist import offer_open_places, queue_offers

    ex.status = "approved"  # type: ignore[assignment]
    ex.admin_feedback = None  # type: ignore[assignment]
    ex.rejection_reason = None  # type: ignore[assignment]
    # MEH-4019: a date opened while it waited for approval reaches the
    # interested visitors now that the page is up (once each).
    interest_svc.notify_date_opened(db, ex)
    if not notify_host:  # MEH-4188: the auto path (admin approval notifies)
        business = ex.host.producer if ex.host else None
        _auto_digest_line(db, "חוויה", ex.title, business, "/admin/experiences")
    offers = offer_open_places(db, ex)  # MEH-4801: an edit that waited for review
    db.commit()
    queue_offers(background_tasks, offers)
    db.refresh(ex)
    ping_experience_if_public(background_tasks, ex)  # MEH-2852: the page appeared

    if notify_host and ex.host and ex.host.email:
        notify_host_approved(
            ex.host.email,
            ex.title,  # type: ignore[arg-type]
            str(ex.id),
            test_cause=host_test_cause(ex.host),  # MEH-2952
            on_site=indexnow.is_public_business(ex.host.producer),
        )
