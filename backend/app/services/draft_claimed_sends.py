# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   draft_claimed_sends
Purpose:  What goes out when a page is claimed through the link the admin sent
          while it was a draft: the admin hears of it, the risk score runs,
          and the owner of a page that still waits for approval gets the same
          welcome a self-registered draft gets.
Touches:  Email and WhatsApp, through the senders it queues (background).
Does NOT: say anything about an approved page: «ממתין לאישור» would be false
          there, so the routes send her the approved email instead (MEH-3945).
Related:  routers/producer_claim.py claim_producer ·
          routers/producer_owner_invite.py and producer_owner_invite_existing.py
          (the three places a draft gets its owner) · services/owner_link.py.
History:  MEH-4821 (moved here from claim_producer when the link became one).
"""

from fastapi import BackgroundTasks

from app.models import Producer, User
from app.services.auth_emails import send_welcome_email
from app.services.auth_notifications import (
    notify_admin_draft_claimed,  # MEH-3410
    notify_producer_registered,
)
from app.services.producer_risk import score_producer


def queue_draft_claimed(
    background_tasks: BackgroundTasks, producer: Producer, user: User
) -> None:
    """Call after the commit, while the session is open. Values are read here,
    not in the tasks: those run after the session closes."""
    # MEH-2952: a test business or a test account claiming it → no sends.
    test = bool(producer.is_test or user.is_test)
    # MEH-3410: the admin hears about the claim now, not only at submit. This
    # is a draft SHE prepared and is waiting on.
    background_tasks.add_task(
        notify_admin_draft_claimed,
        producer.name,  # type: ignore[arg-type]  # Column typed, a plain value at run time
        user.name,  # type: ignore[arg-type]  # Column typed, a plain value at run time
        user.email,  # type: ignore[arg-type]  # Column typed, a plain value at run time
        producer.city,  # type: ignore[arg-type]  # Column typed, a plain value at run time
        test_cause=test,
    )
    background_tasks.add_task(score_producer, producer.id)  # type: ignore[arg-type]  # Column typed, a plain value at run time
    if producer.status != "draft":
        return
    # An account opened from the link carries the business's name, not hers:
    # «היי מאפיית» is no greeting.
    greet = "" if user.name == producer.name else user.name
    background_tasks.add_task(
        notify_producer_registered,
        producer.name,  # type: ignore[arg-type]  # Column typed, a plain value at run time
        producer.phone,  # type: ignore[arg-type]  # Column typed, a plain value at run time
        test_cause=test,
    )
    background_tasks.add_task(
        send_welcome_email,
        user.email,  # type: ignore[arg-type]  # Column typed, a plain value at run time
        greet,  # type: ignore[arg-type]  # Column typed, a plain value at run time
        "producer",
        test_cause=test,
    )
