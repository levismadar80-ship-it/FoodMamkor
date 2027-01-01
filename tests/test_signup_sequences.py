"""Random sequences of what people and the business do to one event, and after
every step, what everyone who joined was promised (Refs MEH-4467).

The other tests here try one move at a time. The bugs that came back were in a
sequence: a reminder went out, then the date moved, and the new date got no
reminder; a place was freed by raising the limit, not by a cancel, and nobody
on the waitlist heard. A person writing tests does not think of every order of
moves, so Hypothesis plays them (a state machine test, the method of
QuickCheck and of Hypothesis's RuleBasedStateMachine), and after each move the
rules below must hold:

1. Nobody holds a place beyond the limit the business set.
2. A free place with people waiting is offered to one of them.
3. Whoever holds a place and joined before the date, the hour or the event
   itself changed has had an email since that change.
4. The evening before, each person holding a place gets one reminder for the
   date she is coming on, also after the date moved.

A failure prints the shortest sequence that breaks a rule. The runs are
derandomized, so CI plays the same sequences every time and a red run is
never a fluke: rerunning it gives the same red.
"""

# ruff: noqa: F811 — fixtures are injected by name.

from datetime import timedelta
from unittest.mock import patch

import pytest
from hypothesis import settings
from hypothesis import strategies as st
from hypothesis.stateful import (
    RuleBasedStateMachine,
    invariant,
    precondition,
    rule,
    run_state_machine_as_test,
)

import app.services.experience_writes as experience_writes
from app.models.models import Event, Experience, Registration
from app.services import registration_reminders
from app.utils.clock import israel_day_start, israel_today
from _sequences_common import RUNS, example, mail_breaks, mails, reached  # noqa: F401 — a fixture
from conftest import auth_header, make_user
from test_meh2763_registrations import _owner

PEOPLE = 4


def _new_event(db, owner):
    return Event(
        producer_id=owner.producer_id,
        title="יום פתוח במשק",
        event_date=israel_today() + timedelta(days=10),
        category="שוק",
        city="חדרה",
        is_active=True,
        registration_method="site_form",
        max_participants=2,
    )


def _new_workshop(db, owner):
    return Experience(
        title="סדנת לחם מחמצת",
        description="סדנה מעשית ללחם מחמצת עם קמח מקומי ותנור ביתי",
        host_user_id=owner.id,
        event_date=israel_today() + timedelta(days=10),
        location_type="home",
        city="חדרה",
        status="approved",
        is_active=True,
        participants_count=0,
        registration_method="site_form",
        max_participants=2,
    )


KINDS = {
    # kind: (route, a new row, the limits the business can set)
    "event": ("events", _new_event, [1, 2, 3, None]),
    "workshop": ("experiences", _new_workshop, [1, 2, 3]),
}


# What the evening looks like when the random steps begin, and what each start
# gets to by itself, so that reaching it is not left to the dice (the reason is
# in tests/test_order_sequences.py).
STARTS = {
    "empty": set(),
    "two wait": set(),
    "offered": {"waitlist_offer"},
    "declined": {"waitlist_offer", "turned an offer down"},
    "reminded": {"registration_reminder"},
    "approved again": {"approved again"},  # only a workshop's text is approved
}


def machine_for(kind, start, client, db, mails):
    path, make, limits = KINDS[kind]

    class OneItem(mail_breaks(db, mails), RuleBasedStateMachine):
        """One event or one-date workshop, with an on-site form, a limit and a
        waitlist."""

        def __init__(self):
            super().__init__()
            mails.start(db)
            self.owed: dict[str, object] = {}  # the date of a reminder that failed
            n = next(example)
            self.step = 0
            self.owner = _owner(db, email=f"owner-{n}@seq.example.com")
            self.admin = make_user(db, role="admin", email=f"adm-{n}@seq.example.com")
            self.event = make(db, self.owner)
            db.add(self.event)
            db.commit()
            self.people = [f"p{i}-{n}@seq.example.com" for i in range(PEOPLE)]
            self.joined_at: dict[str, int] = {}  # when she last joined
            self.changed_at = -1  # the step of the last change to date, hour, event
            self.reminded: dict[str, list] = {p: [] for p in self.people}
            self.last_mail = {p: -1 for p in self.people}
            self.offers_while_down: list[str] = []
            self.column = (
                Registration.event_id if kind == "event" else Registration.experience_id
            )
            self._some_signed_up_already()

        def _some_signed_up_already(self):
            """Two places, so the third and the fourth wait for one. When one of
            the first two leaves, the third is offered her place."""
            if start == "empty":
                return
            for who in range(4):
                self.join(who)
            if start in ("offered", "declined"):
                self.cancel(0)
            if start == "declined":
                self.turn_the_offer_down()
            if start == "reminded":
                self.evening_before()
            if start == "approved again":
                self.rewrite_the_text()
                self.admin_approves()

        # ---------- helpers ----------

        def _after(self):
            """Read what the step sent, and the rows as they are now."""
            db.expire_all()  # an approval sends the offer once the page is up
            for to, what in mails:
                reached[what] += 1
                if to in self.last_mail:
                    self.last_mail[to] = self.step
                    if what == "registration_reminder":
                        self.reminded[to].append(self.event.event_date)
                    if what == "waitlist_offer" and not self._page_up():
                        self.offers_while_down.append(to)
            mails.clear()
            self.step += 1

        def _page_up(self):
            """A workshop whose text changed waits for the admin's yes, and its page
            opens for nobody until then."""
            return self.event.is_active and (
                kind == "event" or self.event.status == "approved"
            )

        def _rows(self, status):
            return (
                db.query(Registration)
                .filter(
                    self.column == self.event.id,
                    Registration.status == status,
                )
                .all()
            )

        def _edit(self, **body):
            r = client.put(
                f"/{path}/{self.event.id}", json=body, headers=auth_header(self.owner)
            )
            return r.status_code == 200

        def _offered(self):
            return [w for w in self._rows("waitlisted") if w.waitlist_offered_at]

        # ---------- what people do ----------

        @rule(who=st.integers(0, PEOPLE - 1))
        def join(self, who):
            email = self.people[who]
            # Not only her own cancel ends a sign-up: taking the page down does too.
            held = {r.email for r in self._rows("registered")}
            body = {"name": "דנה כהן", "phone": "052-7654321", "email": email}
            r = client.post(
                f"/{path}/{self.event.id}/registrations",
                json=body | {"waitlist": True},
            )
            if r.status_code == 201 and email not in held:
                self.joined_at[email] = self.step
                # She left and came back: a new sign-up, with its own reminder.
                self.reminded[email].clear()
            self._after()

        @rule(who=st.integers(0, PEOPLE - 1))
        def cancel(self, who):
            reg = (
                db.query(Registration)
                .filter(self.column == self.event.id)
                .filter(Registration.email == self.people[who])
                .first()
            )
            if reg is not None:
                client.post(f"/registrations/{reg.cancel_token}/cancel")
            self._after()

        @precondition(
            lambda self: self._offered() and len(self._rows("waitlisted")) > 1
        )
        @rule()
        def turn_the_offer_down(self):
            reached["turned an offer down"] += 1
            self.cancel(self.people.index(self._offered()[0].email))

        # ---------- what the business does ----------

        @rule(limit=st.sampled_from(limits))
        def set_limit(self, limit):
            self._edit(max_participants=limit)
            self._after()

        @rule(days=st.integers(1, 6))
        def postpone(self, days):
            new = self.event.event_date + timedelta(days=days)
            if self._edit(event_date=new.isoformat()):
                self.changed_at = self.step
            self._after()

        @rule(hour=st.sampled_from(["10:00", "17:30"]))
        def move_hour(self, hour):
            if (
                self.event.event_time is None
                or self.event.event_time.strftime("%H:%M") != hour
            ):
                if self._edit(event_time=hour):
                    self.changed_at = self.step
            self._after()

        @rule()
        def take_down_or_bring_back(self):
            was_up = self.event.is_active
            if self._edit(is_active=not was_up) and was_up:
                self.changed_at = self.step
            self._after()

        # ---------- what the site does ----------

        @precondition(lambda self: kind == "workshop" and self._page_up())
        @rule()
        def rewrite_the_text(self):
            """New words wait for the admin's yes, and the page is down till then."""
            assert self._edit(description=f"סדנת לחם, נוסח {self.step}, עם טעימות בסוף")
            self._after()

        @precondition(
            lambda self: kind == "workshop" and self.event.status != "approved"
        )
        @rule()
        def admin_approves(self):
            r = client.post(
                f"/admin/experiences/{self.event.id}/approve",
                headers=auth_header(self.admin),
            )
            assert r.status_code == 200, r.text
            reached["approved again"] += 1
            self._after()

        @precondition(lambda self: self._page_up())
        @rule()
        def evening_before(self):
            eve = self.event.event_date - timedelta(days=1)
            # The hour it runs at: the stamp it writes says for which day it was.
            evening = israel_day_start(eve) + timedelta(hours=17)
            with patch.object(registration_reminders, "utc_now", lambda: evening):
                registration_reminders.send_registration_reminders(db, today=eve)
            self._after()
            if mails.down:
                for reg in self._rows("registered"):
                    if eve + timedelta(days=1) not in self.reminded[reg.email]:
                        self.owed[reg.email] = self.event.event_date
                return
            for reg in self._rows("registered"):
                got = self.reminded[reg.email]
                assert self.event.event_date in got, (
                    f"{reg.email} holds a place on {self.event.event_date} and got "
                    f"no reminder for it the evening before (reminders: {got})"
                )

        # ---------- what must hold after every step ----------

        @invariant()
        def nobody_beyond_the_limit(self):
            cap = self.event.max_participants
            taken = len(self._rows("registered")) + (self.event.participants_count or 0)
            assert cap is None or taken <= cap, f"{taken} places held, limit {cap}"

        @invariant()
        def a_free_place_is_offered(self):
            cap = self.event.max_participants
            waiting = self._rows("waitlisted")
            if not waiting or not self._page_up():
                return
            free = (
                len(waiting)
                if cap is None
                else cap
                - len(self._rows("registered"))
                - (self.event.participants_count or 0)
            )
            offered = self._offered()
            assert len(offered) >= min(free, len(waiting)), (
                f"{free} free place(s), {len(waiting)} waiting, {len(offered)} offered"
            )

        @invariant()
        def a_reminder_that_failed_still_comes(self):
            if mails.down:
                return
            for reg in self._rows("registered"):
                date = self.owed.get(reg.email)
                if date == self.event.event_date:
                    assert date in self.reminded[reg.email], (
                        f"{reg.email}: the reminder for {date} failed once and was lost"
                    )
            self.owed.clear()

        @invariant()
        def whoever_holds_a_place_heard_of_the_change(self):
            if mails.down:
                return
            for reg in self._rows("registered"):
                if self.joined_at.get(reg.email, self.step) < self.changed_at:
                    assert self.last_mail[reg.email] >= self.changed_at, (
                        f"{reg.email} holds a place; the event changed at step "
                        f"{self.changed_at} and she has heard nothing since"
                    )

        @invariant()
        def no_offer_for_a_page_that_is_down(self):
            assert not self.offers_while_down, (
                f"offered a place on a page that is down: {self.offers_while_down}"
            )

        @invariant()
        def one_reminder_per_date(self):
            for who, dates in self.reminded.items():
                assert len(dates) == len(set(dates)), f"{who} reminded twice: {dates}"

    return OneItem


@pytest.fixture
def left_to_the_admin(monkeypatch):
    """The AI check of a workshop's text does not decide."""
    verdict = {"status": "FLAGGED", "reason": None, "suggestion": None}
    monkeypatch.setattr(experience_writes, "validate_experience", lambda _: verdict)


@pytest.mark.usefixtures("left_to_the_admin")
@pytest.mark.parametrize(
    ("kind", "start"),
    [(k, s) for k in KINDS for s in STARTS if k == "workshop" or s != "approved again"],
)
def test_any_sequence_keeps_every_promise(kind, start, client, db, mails):
    reached.clear()
    machine = machine_for(kind, start, client, db, mails)
    run_state_machine_as_test(machine, settings=settings(RUNS, max_examples=12))
    missing = STARTS[start] - set(reached)
    assert not missing, f"no sequence reached: {sorted(missing)}"
