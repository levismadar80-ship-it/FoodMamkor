"""MEH-4166: the next pickup/delivery date on the server.

The cases live in tests/fixtures/next_handover_cases.json and are read by
frontend/__tests__/nextHandoverShared.test.js too, so the server and the
browser cannot drift to two rules (plan-review.md, invariant 1).
"""

import json
import warnings
from datetime import date, datetime
from pathlib import Path

import pytest

from app.services.next_handover import (
    Cutoff,
    row_cutoff,
    upcoming_dates,
    window_cutoff,
)
from app.services.product_order_slots import ClosedDays

CASES = json.loads(
    (Path(__file__).parent / "fixtures" / "next_handover_cases.json").read_text(
        encoding="utf-8"
    )
)["cases"]


def _closed(spec: dict | None) -> ClosedDays:
    spec = spec or {}
    return ClosedDays(
        dates=frozenset(date.fromisoformat(d) for d in spec.get("dates", [])),
        until=date.fromisoformat(spec["until"]) if spec.get("until") else None,
        open_ended=bool(spec.get("open_ended")),
        opens=date.fromisoformat(spec["opens"]) if spec.get("opens") else None,
    )


def _run(case: dict) -> list[dict[str, str]]:
    own = row_cutoff(*case["cutoff"]) if case.get("cutoff") else None
    now = datetime.fromisoformat(case["now"].replace("Z", "+00:00"))
    return upcoming_dates(
        case["days"],
        own or window_cutoff(case.get("window")),
        _closed(case.get("closed")),
        now,
    )


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_first_date(case: dict) -> None:
    found = _run(case)
    assert (found[0]["date"] if found else None) == case["first"]


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_every_date_is_still_open_and_in_order(case: dict) -> None:
    found = _run(case)
    instants = [f["open_until"] for f in found]
    dates = [f["date"] for f in found]
    assert all(i > case["now"] for i in instants)
    assert dates == sorted(dates) and len(set(dates)) == len(dates)


def test_three_dates_when_the_calendar_is_clear() -> None:
    now = datetime.fromisoformat("2026-11-24T07:00:00+00:00")
    found = upcoming_dates(["שלישי"], None, ClosedDays(), now)
    assert [f["date"] for f in found] == ["2026-12-01", "2026-12-08", "2026-12-15"]


def test_open_until_is_the_cutoff_in_utc() -> None:
    now = datetime.fromisoformat("2026-11-23T09:00:00+00:00")
    found = upcoming_dates(
        ["חמישי"], Cutoff(1, row_cutoff("שני", "12:00").close), ClosedDays(), now
    )  # type: ignore[union-attr]
    # Monday 23/11 12:00 in Israel (UTC+2) is 10:00 UTC.
    assert found[0] == {"date": "2026-11-26", "open_until": "2026-11-23T10:00:00Z"}


def test_no_cutoff_is_open_until_the_start_of_the_day() -> None:
    now = datetime.fromisoformat("2026-11-24T07:00:00+00:00")
    found = upcoming_dates(["רביעי"], None, ClosedDays(), now)
    # Wednesday 25/11 00:00 in Israel is 22:00 UTC the evening before.
    assert found[0] == {"date": "2026-11-25", "open_until": "2026-11-24T22:00:00Z"}


@pytest.mark.parametrize(
    ("day", "close", "expected"),
    [
        ("שני", "12:00", (1, "12:00")),
        ("שני", None, None),
        (None, "12:00", None),
        ("Monday", "12:00", None),
        ("שני", "noon", None),
    ],
)
def test_row_cutoff(day, close, expected) -> None:
    found = row_cutoff(day, close)
    assert (
        None if found is None else (found.weekday, found.close.strftime("%H:%M"))
    ) == expected


def test_window_cutoff_takes_the_last_close_of_the_one_open_day() -> None:
    window = {
        "monday": [
            {"open": "16:00", "close": "20:00"},
            {"open": "08:00", "close": "12:00"},
        ]
    }
    found = window_cutoff(window)
    assert found is not None and (found.weekday, found.close.strftime("%H:%M")) == (
        1,
        "20:00",
    )


def test_window_cutoff_accepts_the_old_single_dict_shape() -> None:
    found = window_cutoff({"friday": {"open": "08:00", "close": "10:00"}})
    assert found is not None and found.weekday == 5


def test_window_cutoff_drops_a_range_that_closes_before_it_opens() -> None:
    assert window_cutoff({"monday": [{"open": "12:00", "close": "08:00"}]}) is None
    assert window_cutoff(None) is None


def test_window_cutoff_ignores_a_legacy_list_or_string() -> None:
    assert window_cutoff([{"open": "08:00", "close": "12:00"}]) is None  # type: ignore[arg-type]
    assert window_cutoff("monday 08-12") is None  # type: ignore[arg-type]


def test_attach_upcoming_fails_open(monkeypatch) -> None:
    """A surprise leaves `upcoming` unset; the business page still renders."""
    from types import SimpleNamespace

    from app.services import next_handover

    def boom(*_args: object) -> None:
        raise RuntimeError("broken row")

    monkeypatch.setattr(next_handover, "upcoming_dates", boom)
    loc = SimpleNamespace(
        kind="pickup",
        pickup_days=["שני"],
        order_cutoff_day=None,
        order_cutoff_time=None,
        upcoming=None,
    )
    result = SimpleNamespace(locations=[loc], delivery_areas=[])
    producer = SimpleNamespace(
        id=1,
        order_window=None,
        special_hours=None,
        availability_state=None,
        vacation_until=None,
    )
    next_handover.attach_upcoming(
        result, producer, datetime.fromisoformat("2026-11-24T07:00:00+00:00")
    )
    assert loc.upcoming is None


def test_business_page_carries_the_dates_without_the_closed_one(
    client, db, monkeypatch
):
    """The payload the page, WhatsApp and «הימים הקרובים» all read."""
    from app.models import DeliveryArea
    from app.services import producer_detail
    from tests.conftest import auth_header, make_producer, make_user

    producer = make_producer(db, name="נקודות ומשלוחים של שירה")
    user = make_user(db, role="producer")
    user.producer_id = producer.id
    producer.special_hours = {"2026-12-01": {"ranges": []}}
    producer.offers_delivery = True
    db.add(
        DeliveryArea(
            producer_id=producer.id,
            city="חדרה",
            delivery_days=["חמישי"],
            order_cutoff_day="שני",
            order_cutoff_time="12:00",
        )
    )
    db.commit()
    point = {
        "kind": "pickup",
        "label": "גבעת עדה",
        "city": "גבעת עדה",
        "lat": 32.52,
        "lng": 35.0,
    }
    created = client.post(
        "/producers/me/locations",
        json={**point, "pickup_days": ["שלישי"]},
        headers=auth_header(user),
    )
    assert created.status_code == 201, created.text
    # Tue 24/11/2026 09:00 in Israel.
    monkeypatch.setattr(
        producer_detail,
        "israel_now",
        lambda: datetime.fromisoformat("2026-11-24T07:00:00+00:00"),
    )
    with warnings.catch_warnings(record=True) as seen:
        warnings.simplefilter("always")
        body = client.get(f"/producers/{producer.id}").json()
    # The dates are the schema's type: no Pydantic serializer warning (MEH-4467).
    assert not [w for w in seen if "UpcomingHandover" in str(w.message)]
    pickup = next(loc for loc in body["locations"] if loc["kind"] == "pickup")
    assert [u["date"] for u in pickup["upcoming"]] == [
        "2026-12-08",
        "2026-12-15",
        "2026-12-22",
    ]
    area = body["delivery_areas"][0]
    # Monday's 12:00 cutoff for Thursday 26/11 has passed: next is 3/12.
    assert area["upcoming"][0] == {
        "date": "2026-12-03",
        "open_until": "2026-11-30T10:00:00Z",
    }


def test_an_ai_app_hears_every_town_a_nationwide_business_skips() -> None:
    """MEH-4821: a cut list read as "it delivers there" from town 51 on."""
    from types import SimpleNamespace

    from app.services.mcp_business_out import delivery_extra

    towns = [f"יישוב {n}" for n in range(74)]
    detail = SimpleNamespace(
        delivery_fee=None,
        delivery_min_order=None,
        free_delivery_above=None,
        delivery_days_min=None,
        delivery_days_max=None,
        delivery_excluded_cities=towns,
        delivery_areas=[],
    )
    assert delivery_extra(detail)["excluded_cities"] == towns
