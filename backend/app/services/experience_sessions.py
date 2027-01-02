"""
Module:   experience_sessions
Purpose:  MEH-3441 (stage 2 of MEH-3264) — a recurring workshop's dates. An
          owner lists dates (date + time); places, the waitlist and the
          duplicate check count per date, so a full Friday leaves next Friday
          open and one address can come twice.
Touches:  experiences.sessions (JSONB), registrations.session_date/_time
          (MEH-3440). Reads only, except normalise() which returns the list
          to store.
Does NOT: cancel the sign-ups of a removed date (routers/experiences.py calls
          booking_cancellations.cancel_session_signups); send mail; decide
          whether the workshop is open (routers/registrations.py).
Related:  routers/registrations.py::register_for_experience ·
          routers/experiences.py::update_experience ·
          services/registration_waitlist.py (the `scope` clauses)
History:  MEH-3441 (creation); MEH-4799 (off-site sign-ups only per date);
          MEH-4801 (sign-ups from before the dates join their date)
"""

from __future__ import annotations

from datetime import date, time
from typing import Any

from fastapi import HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.models.models import Experience, Registration
from app.services.date_rules import has_started
from app.services.email_dates import day_time_he
from app.services.registrations import registered_counts
from app.utils.clock import israel_today
from app.constants import SIGNUP_ACTIVE_STATUSES

# MEH-3022: nothing grows without bound. Twelve upcoming dates covers three
# months of a weekly workshop (Airbnb lets a host schedule further, but a
# list here is typed by hand); a date drops off once it has passed.
SESSION_MAX = 12

Key = tuple[date, time]

_TOO_MANY = f"אפשר להוסיף עד {SESSION_MAX} מועדים קדימה."
_DUPLICATE = "המועד הזה כבר ברשימה."
_PAST = "בחרו תאריך עתידי."
_NEED_ONE = {"code": "registration_session_required", "message": "בחרו מועד."}


def _key(s: dict[str, Any]) -> Key:
    return date.fromisoformat(str(s["date"])), time.fromisoformat(str(s["time"]))


def _started(k: Key) -> bool:
    """A date whose start is now or past, on the Israel clock (MEH-3288)."""
    return has_started(*k)


def _stored(s: dict[str, Any]) -> dict[str, Any]:
    d, t = _key(s)
    return {
        "date": d.isoformat(),
        "time": t.strftime("%H:%M"),
        "participants_count": int(s.get("participants_count") or 0),
    }


def upcoming(ex: Experience) -> list[dict[str, Any]]:
    """The dates a visitor can still book, soonest first."""
    return _upcoming(ex.is_recurring, ex.sessions)  # type: ignore[arg-type]


def _upcoming(
    recurring: bool | None, sessions: list[dict[str, Any]] | None
) -> list[dict[str, Any]]:
    if not (recurring and sessions):
        return []
    rows = [_stored(s) for s in sessions]
    return sorted(
        (s for s in rows if not _started(_key(s))), key=lambda s: (s["date"], s["time"])
    )


def has_sessions(ex: Experience) -> bool:
    """Dates decide the places only on a recurring workshop with an upcoming
    one. Once every listed date has passed the workshop is one pool again,
    as before dates existed (its past-date sign-ups hold no places,
    services/registrations.py), rather than closed with nothing to pick."""
    return bool(upcoming(ex))


def refuse_uncounted_tally(ex: Experience, payload: dict[str, Any]) -> None:
    """MEH-4799: the workshop-wide count of off-site sign-ups takes places
    only while the workshop is one pool. With an upcoming date after this
    edit nothing reads it, so saving it would look like held places that the
    site goes on selling: 422, and the count goes on each date
    (`sessions[].participants_count`). 0 clears an old number and is fine."""
    if not payload.get("participants_count"):
        return
    if _upcoming(
        payload.get("is_recurring", ex.is_recurring),
        payload.get("sessions", ex.sessions),
    ):
        raise HTTPException(
            status_code=422,
            detail=api_error_detail(
                "workshop_count_per_date",
                "בחוויה עם מועדים, כתבו ליד כל תאריך כמה נרשמו מחוץ לאתר.",
            ),
        )


def find(ex: Experience, d: date | None, t: time | None) -> dict[str, Any] | None:
    """The upcoming date (d, t), or None."""
    if d is None or t is None:
        return None
    want = (d, t.replace(second=0, microsecond=0))
    return next((s for s in upcoming(ex) if _key(s) == want), None)


def require_choice(
    ex: Experience, d: date | None, t: time | None
) -> dict[str, Any] | None:
    """For a sign-up: the chosen date on a workshop with dates (422 when none
    was chosen, 409 when it is not open), or None on a workshop without."""
    if not has_sessions(ex):
        return None
    if d is None or t is None:
        raise HTTPException(status_code=422, detail=_NEED_ONE)
    found = find(ex, d, t)
    if found is None:
        raise HTTPException(
            status_code=409,
            detail={"code": "registration_closed", "message": "ההרשמה סגורה"},
        )
    return found


def scope(d: date | None, t: time | None) -> tuple[Any, ...]:
    """The filter clauses that keep a count or a lookup to one date. For a
    sign-up with no date (every event, every workshop without dates): the
    undated rows only, so a place freed there is never offered to a
    waitlister of a listed date."""
    if d is None:
        return (Registration.session_date.is_(None),)
    return (Registration.session_date == d, Registration.session_time == t)


def taken(db: Session, ex: Experience) -> dict[Key, int]:
    """{(date, time): places taken by registered sign-ups (party_size)}."""
    rows = (
        db.query(
            Registration.session_date,
            Registration.session_time,
            func.sum(Registration.party_size),
        )
        .filter(
            Registration.experience_id == ex.id,
            Registration.status == "registered",
            Registration.session_date.isnot(None),
        )
        .group_by(Registration.session_date, Registration.session_time)
        .all()
    )
    return {(d, t): int(n) for d, t, n in rows}


def fullest_date(
    db: Session,
    ex: Experience,
    payload: dict[str, Any],
    sessions: list[dict[str, Any]] | None,
) -> int | None:
    """The places taken, once `payload` is saved, on the fullest date still
    ahead: its sign-ups on the site and the owner's off-site number
    (MEH-4467). None: no date is ahead."""
    ahead = _upcoming(payload.get("is_recurring", ex.is_recurring), sessions)
    if not ahead:
        return None
    signed = taken(db, ex)
    if not has_sessions(ex) and ex.event_date and ex.event_date >= israel_today():
        # The edit opens the dates, so adopt_undated moves both numbers to one.
        own = _own_date(
            payload.get("event_date", ex.event_date),
            payload.get("event_time", ex.event_time),
            ahead,
        )
        wide = int(payload.get("participants_count", ex.participants_count) or 0)
        for s in ahead:
            if _key(s) == own:
                signed[own] = signed.get(own, 0) + _undated(db, ex)
                s["participants_count"] = s["participants_count"] or wide
    return max(int(s["participants_count"]) + signed.get(_key(s), 0) for s in ahead)


def _undated(db: Session, ex: Experience) -> int:
    return int(
        db.query(func.coalesce(func.sum(Registration.party_size), 0))
        .filter(
            Registration.experience_id == ex.id,
            Registration.status == "registered",
            Registration.session_date.is_(None),
        )
        .scalar()
    )


def trim_outside_to_cap(db: Session, ex: Experience) -> None:
    """MEH-4467: the owner's off-site number, never more than the places the
    site's own sign-ups left, as on an event (event_writes): a number stored
    above them would swallow the next freed place. Per date when there are."""
    if ex.max_participants is None:
        return
    cap = int(ex.max_participants)
    db.flush()  # the dates adopt_undated has just given
    if not has_sessions(ex):
        on_site = registered_counts(db, experience_ids=[ex.id]).get(ex.id, 0)  # type: ignore[call-overload,list-item]
        outside: Any = ex.participants_count or 0
        left: Any = max(0, cap - on_site)
        ex.participants_count = min(outside, left)
        return
    signed = taken(db, ex)
    out = [_stored(s) for s in ex.sessions or []]  # type: ignore[union-attr]
    for s in out:
        if not _started(_key(s)):
            room = max(0, cap - signed.get(_key(s), 0))
            s["participants_count"] = min(s["participants_count"], room)
    if out != ex.sessions:
        ex.sessions = out  # type: ignore[assignment]


def _people(db: Session, ex: Experience) -> dict[Key, int]:
    """{(date, time): people a removal of that date would cancel} — signed
    up or waiting, by party size (MEH-3447)."""
    rows = (
        db.query(
            Registration.session_date,
            Registration.session_time,
            func.sum(Registration.party_size),
        )
        .filter(
            Registration.experience_id == ex.id,
            Registration.status.in_(SIGNUP_ACTIVE_STATUSES),
            Registration.session_date.isnot(None),
        )
        .group_by(Registration.session_date, Registration.session_time)
        .all()
    )
    return {(d, t): int(n) for d, t, n in rows}


def people_on(db: Session, ex: Experience, keys: list[Key]) -> int:
    """The people removing the dates `keys` cancels."""
    people = _people(db, ex) if keys else {}
    return sum(people.get(k, 0) for k in keys)


def refuse_unasked_cancellations(
    db: Session, ex: Experience, gone: list[Key], confirmed: int | None
) -> None:
    """409 when the save cancels more people than the owner was told. Someone
    can sign up while the form is open; the form asks again with `count`, the
    number now. The caller holds the workshop's row lock (`lock_item`), which a
    sign-up takes too, so nobody joins between this count and the cancel."""
    count = people_on(db, ex, gone)
    if count > (confirmed or 0):
        raise HTTPException(
            status_code=409,
            detail=api_error_detail(
                "workshop_cancels_people",
                "השמירה תבטל את ההרשמה של {count} אנשים למועד שהוסר. הם יקבלו מייל.",
                count=count,
            ),
        )


def public_list(
    db: Session, ex: Experience, *, owner: bool = False
) -> list[dict[str, Any]]:
    """What the page shows: each upcoming date and its places left (None =
    no cap). The owner's off-site tally of a date shares its cap.
    MEH-3447: `registered` — the people a removal would cancel, signed up or
    waiting — goes to the owner / an admin only (her form asks before
    removing such a date); everyone else gets None."""
    out: list[dict[str, Any]] = []
    counts = taken(db, ex) if has_sessions(ex) else {}
    people = _people(db, ex) if owner and has_sessions(ex) else {}
    for s in upcoming(ex):
        signed = counts.get(_key(s), 0)
        left = None
        if ex.max_participants is not None:
            used = s["participants_count"] + signed
            left = max(int(ex.max_participants) - used, 0)
        affected = people.get(_key(s), 0) if owner else None
        out.append({**s, "spots_left": left, "registered": affected})
    return out


def normalise(
    new: list[dict[str, Any]], stored: list[dict[str, Any]] | None, cap: int | None
) -> list[dict[str, Any]]:
    """The list to store from what the owner sent. Past dates drop off; a
    NEW date must be in the future (422 «בחרו תאריך עתידי.»), no date twice
    («המועד הזה כבר ברשימה.»), at most SESSION_MAX left («אפשר להוסיף עד 12
    מועדים קדימה.»). A date's off-site tally is clamped to the cap, as the
    workshop's own is (MEH-2663). A stored date sent with no tally keeps the
    one it has (MEH-4799): «not said» is not «nobody»."""
    old = {_key(s): _stored(s)["participants_count"] for s in stored or []}
    seen: set[Key] = set()
    out: list[dict[str, Any]] = []
    for raw in new:
        s = _stored(raw)
        k = _key(s)
        if k in seen:
            raise HTTPException(status_code=422, detail=_DUPLICATE)
        seen.add(k)
        if "participants_count" not in raw:
            s["participants_count"] = old.get(k, 0)
        if _started(k):
            if k not in old:
                raise HTTPException(status_code=422, detail=_PAST)
            continue  # a stored date that has passed drops off
        if cap is not None:
            s["participants_count"] = min(s["participants_count"], int(cap))
        out.append(s)
    if len(out) > SESSION_MAX:
        raise HTTPException(status_code=422, detail=_TOO_MANY)
    return sorted(out, key=lambda s: (s["date"], s["time"]))


def removed(
    before: list[dict[str, Any]] | None, after: list[dict[str, Any]]
) -> list[Key]:
    """Upcoming dates that were stored and are gone from `after`."""
    keep = {_key(s) for s in after}
    return [
        _key(s) for s in before or [] if _key(s) not in keep and not _started(_key(s))
    ]


def _own_date(
    day: date | None, at: time | None, dates: list[dict[str, Any]]
) -> Key | None:
    """The listed date that is the workshop's own day and hour: exactly it, or,
    when no hour was ever set, that day's first one."""
    same_day = [_key(s) for s in dates if _key(s)[0] == day]
    if at is None:
        return min(same_day, default=None)
    own = (day, at.replace(second=0, microsecond=0))
    return own if own in same_day else None


def adopt_undated(
    db: Session,
    ex: Experience,
    *,
    was_date: date | None,
    was_recurring: bool,
    had_dates: bool,
) -> None:
    """MEH-4801: sign-ups made before the workshop had dates hold no place on
    any of them, so the site sold their places again. Once an edit leaves the
    workshop with dates, they join the date they were made for (the waitlist
    with them), and so does the off-site number of a workshop that had no
    dates until now. Only on the edit that opens the dates: later on they
    could land on a date others have filled. Call after the edit is applied,
    before the commit.

    A one-off's visitors were told one day. When it is still ahead and the
    list leaves it out, the edit is refused (422) rather than leaving them on
    no date: the owner lists it, and removing it later cancels and mails them,
    as for any date. The same when it becomes recurring with no dates yet, or
    the next edit could no longer tell that they were told a day. A recurring workshop's visitors were told its schedule,
    not a day: with no matching date they stay undated, and the owner's list
    names them so. A first day that has passed says nothing about them."""
    dates = upcoming(ex)
    turned = bool(ex.is_recurring) and not was_recurring
    if had_dates or not (ex.is_active and (dates or turned)):
        return
    if was_date is None or was_date < israel_today():
        return
    rows = (
        db.query(Registration)
        .filter(
            Registration.experience_id == ex.id,
            Registration.status.in_(SIGNUP_ACTIVE_STATUSES),
            Registration.session_date.is_(None),
        )
        .with_for_update()
        .all()
    )
    own = _own_date(ex.event_date, ex.event_time, dates)  # type: ignore[arg-type]
    if own is None:
        day: Key = (ex.event_date, ex.event_time or time.max)  # type: ignore[assignment]
        if rows and turned and not _started(day):
            raise HTTPException(
                status_code=422,
                detail=api_error_detail(
                    "workshop_own_date_missing",
                    "כבר יש נרשמים ל-{date}. כדי לשמור, הוסיפו את המועד הזה לרשימה.",
                    # Not text(): its weekday does not fit after «ל-».
                    date=f"{ex.event_date:%d.%m.%Y}"
                    + (f", {ex.event_time:%H:%M}" if ex.event_time else ""),
                ),
            )
        return
    for reg in rows:
        reg.session_date, reg.session_time = own  # type: ignore[assignment]
    if ex.participants_count:
        _move_tally(ex, own)


def _move_tally(ex: Experience, own: Key) -> None:
    """The workshop-wide off-site number goes to `own`, unless the owner typed
    one there in the same edit."""
    out = [_stored(s) for s in ex.sessions or []]  # type: ignore[union-attr]
    for s in out:
        if _key(s) == own and not s["participants_count"]:
            s["participants_count"] = int(ex.participants_count)
            if ex.max_participants is not None:
                s["participants_count"] = min(
                    s["participants_count"], int(ex.max_participants)
                )
    ex.sessions = out  # type: ignore[assignment]
    ex.participants_count = 0  # type: ignore[assignment]


def text(d: date, t: time | None) -> str:
    """«יום שישי, 04.12.2026, 10:00» — the date line the emails carry."""
    return day_time_he(d, t)
