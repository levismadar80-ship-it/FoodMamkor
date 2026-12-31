# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   event_feed
Purpose:  The coming events of a town (or of the whole country) as an iCalendar
          feed a visitor's own calendar app reads again and again, so a new
          event appears there by itself (Sapir 28/12/2026).
Touches:  reads events and their businesses.
Does NOT: hold anything about who subscribed: the address is public and the
          same for everyone, so there is no list of people and no message to
          send. Does NOT list the experiences: most have no single date.
Related:  routers/events.py (the route), services/product_order_feed.py (the
          owner's private feed; the escaping and folding live there),
          frontend/lib/event-ics.js (one event, built in the browser)
History:  MEH-4467 (creation, 28/12/2026)
"""

from datetime import date, datetime, time, timedelta, timezone
from typing import cast

from sqlalchemy.orm import Session, joinedload

from app.market import MARKET
from app.models import Event
from app.services.address_line import address_line
from app.services.listing_delivery_filters import _city_matches  # noqa: PLC2701 — one rule for a city
from app.services.mcp_directory import site_url
from app.services.offer_supply import public_event_feed_query
from app.services.product_order_copy import _no_links  # noqa: PLC2701 — one rule for links
from app.services.product_order_feed import _escape, _fold, _ics_time  # noqa: PLC2701 — one calendar format
from app.utils.clock import ISRAEL_TZ, utc_now

MAX_EVENTS = 300
PRODID = "-//Mehamakor//Events//HE"
ALL_TOWNS_NAME = "אירועים במהמקור"
TOWN_NAME = "אירועים ב{city} · מהמקור"


def _start_end_lines(event: Event) -> list[str]:
    """Israel's wall clock as UTC; an event with no hour is an all-day entry."""
    day = cast(date, event.event_date)
    if event.event_time is None:
        return [
            f"DTSTART;VALUE=DATE:{day:%Y%m%d}",
            f"DTEND;VALUE=DATE:{day + timedelta(days=1):%Y%m%d}",
        ]
    lines = []
    for name, hour in (("DTSTART", event.event_time), ("DTEND", event.end_time)):
        if hour is not None:
            moment = datetime.combine(day, cast(time, hour), tzinfo=ISRAEL_TZ)
            lines.append(f"{name}:{_ics_time(moment.astimezone(timezone.utc))}")
    return lines


def _entry(event: Event, now: datetime) -> list[str]:
    url = site_url(f"events/{event.id}")
    place = address_line(cast(str | None, event.location), cast(str | None, event.city))
    host = str(event.producer.name) if event.producer else ""
    return [
        "BEGIN:VEVENT",
        # The same UID as the «הוספה ליומן» file of the event's page.
        f"UID:event-{event.id}@{MARKET.site_domain}",
        f"DTSTAMP:{_ics_time(now)}",
        *_start_end_lines(event),
        f"SUMMARY:{_escape(_no_links(str(event.title)))}",
        *([f"LOCATION:{_escape(place)}"] if place else []),
        f"DESCRIPTION:{_escape(chr(10).join(p for p in (_no_links(host), url) if p))}",
        f"URL:{url}",
        "END:VEVENT",
    ]


def build_events_calendar(db: Session, city: str | None) -> str:
    """The whole feed, CRLF line ends, every line folded. A cancelled or past
    event is simply not in it, so the calendar app takes it off."""
    query = public_event_feed_query(db).options(joinedload(Event.producer))
    if city:
        query = query.filter(_city_matches(Event.city, city))
    # The id last: at the cap, events at one hour must not take turns in the feed.
    in_order = query.order_by(Event.event_date, Event.event_time, Event.id)
    events = in_order.limit(MAX_EVENTS).all()
    now = utc_now()
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        f"PRODID:{PRODID}",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        f"X-WR-CALNAME:{_escape(TOWN_NAME.format(city=_no_links(city)) if city else ALL_TOWNS_NAME)}",
        f"X-WR-TIMEZONE:{MARKET.time_zone}",
        "REFRESH-INTERVAL;VALUE=DURATION:PT12H",
        "X-PUBLISHED-TTL:PT12H",
    ]
    for event in events:
        lines.extend(_entry(event, now))
    lines.append("END:VCALENDAR")
    return "".join(_fold(line) + "\r\n" for line in lines)
