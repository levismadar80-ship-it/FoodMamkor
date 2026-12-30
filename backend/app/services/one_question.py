"""
Module:   one_question
Purpose:  Puts the answer to «one optional question at the end of a step» in
          the admin's morning email, so every answer is read in one place.
Touches:  email_outbox (admin_digest rows, purged after 30 days).
Does NOT: commit the shop answer (the caller does), or say who left when an account is
          deleted: the form promises the answer comes without a name.
History:  MEH-4467 (creation, Sapir 30/12/2026).
"""

from sqlalchemy.orm import Session

from app.services import admin_digest

PLACES = {
    "account_deleted": "מחיקת חשבון, למה עזבו",
    "shop_opened": "פתיחת חנות, מה היה קשה או לא ברור",
}


def _answer_line(place: str, text: str, shop: str | None) -> str:
    who = f" ({shop})" if shop else ""
    return f"{PLACES[place]}{who}: {text}"


def keep_answer(db: Session, place: str, text: str, shop: str | None = None) -> None:
    """Queue one line in the caller's transaction."""
    if text:  # nothing but spaces or tags is no answer
        admin_digest.defer_in(db, admin_digest.CHECK, _answer_line(place, text, shop))


def keep_reason_for_leaving(text: str | None) -> None:
    """After the account is gone: its own session, and never raises, so a lost
    answer cannot make a finished deletion look failed. No name goes in."""
    if text:
        admin_digest.defer(
            admin_digest.CHECK, _answer_line("account_deleted", text, None)
        )
