# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467 PR)
"""
Module:   marketing_whatsapp
Purpose:  The one question before any marketing WhatsApp to a customer: did
          this phone already get one today, from any business (MEH-4467)?
          Every WhatsApp comes from the site's one number, so ten businesses
          with news on one day would be ten messages from «Mehamakor», and a
          customer who blocks the number loses her order messages too.
Touches:  DB table marketing_whatsapp_days.
Does NOT: send, or count order messages: those always go out.
Related:  app/routers/alerts.py (followers' alerts), app/services/alert_waiting.py
          (an alert that found the day taken).
History:  MEH-4467 (creation, 30/12/2026)
"""

from __future__ import annotations

from datetime import date, timedelta

from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.models.alert_waiting import MarketingWhatsappDay
from app.services.product_order_no_show import phone_hash
from app.utils.clock import israel_today
from app.utils.phone import canonical_il_msisdn


def _day_key(phone: str | None) -> str | None:
    """One keyed hash for every way to write a number, a foreign one included."""
    digits = "".join(ch for ch in phone or "" if ch.isdigit())
    number = canonical_il_msisdn(phone) or digits
    return phone_hash(number) if number else None


def take_marketing_day(db: Session, phone: str | None, kind: str) -> bool:
    """True: the message may go now, and the phone's day is used. Commits, so a
    second sender sees it before the message is out. A send that Meta did not
    take gives the day back with `release_marketing_day`; a later refusal does not (131049
    means Meta wants no more today)."""
    key = _day_key(phone)
    if key is None:
        return False
    taken = db.execute(
        insert(MarketingWhatsappDay)
        .values(phone_hash=key, day=israel_today(), kind=kind)
        .on_conflict_do_nothing()
        .returning(MarketingWhatsappDay.phone_hash)
    ).first()
    db.commit()
    return taken is not None


def is_taken(db: Session, phone: str | None) -> bool:
    """The phone already got its marketing WhatsApp today."""
    return (
        db.query(MarketingWhatsappDay.phone_hash)
        .filter_by(phone_hash=_day_key(phone), day=israel_today())
        .first()
        is not None
    )


def release_marketing_day(db: Session, phone: str | None) -> None:
    """Nothing went out after all: another business may use the day."""
    db.query(MarketingWhatsappDay).filter_by(
        phone_hash=_day_key(phone), day=israel_today()
    ).delete(synchronize_session=False)
    db.commit()


def forget_marketing_days(db: Session, phones: set[str]) -> None:
    """An account was deleted: its phones go from here too. No commit."""
    keys = {_day_key(phone) for phone in phones} - {None}
    db.query(MarketingWhatsappDay).filter(
        MarketingWhatsappDay.phone_hash.in_(keys)
    ).delete(synchronize_session=False)


def purge_old(db: Session, today: date | None = None) -> None:
    """Only today counts; yesterday stays for a question about it."""
    db.query(MarketingWhatsappDay).filter(
        MarketingWhatsappDay.day < (today or israel_today()) - timedelta(days=1)
    ).delete(synchronize_session=False)
    db.commit()
