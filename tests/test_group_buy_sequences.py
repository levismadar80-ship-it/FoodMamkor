"""Random sequences of what people and the business do to one group buy, and
after every step, what everyone in it was promised (Refs MEH-4467). The method
is in tests/_sequences_common.py.

1. Never more people or units than the limits the business set.
2. The group says it reached its goal exactly when it did.
3. While it is at its goal, everyone in it has been told so.
4. A free place that fits someone who waits is offered to one who waits.
5. Nobody both holds a place and waits for one.
6. A change to the allergens or the pickup reaches everyone who joined before.
7. When the group closes with no goal, or is cancelled, everyone in it hears.
"""

# ruff: noqa: F811 — fixtures are injected by name.

from datetime import timedelta

from fastapi import BackgroundTasks
import pytest
from hypothesis import strategies as st
from hypothesis.stateful import (
    RuleBasedStateMachine,
    initialize,
    invariant,
    precondition,
    rule,
)

from _sequences_common import (  # noqa: F401 — a fixture
    PARTS,
    RUNS,
    buyers,
    example,
    mail_breaks,
    mails,
    play_part,
    reached,
)
from _test_group_buys_api__common import _make_group_buy, _producer_user
from app.models.models import GroupBuyCommit, GroupBuyWaitlist, User
from app.services.group_buy_expiry import expire_unfunded_group_buys
from app.services.user_deletion import delete_user_and_data
from app.utils.clock import utc_now
from conftest import auth_header

PEOPLE = 4
WHO = st.integers(0, PEOPLE - 1)
HOW_MANY = st.integers(1, 3)
# What decides how many may join: the two limits, what was taken off the site,
# and whether joining is open.
ROOM = st.one_of(
    st.fixed_dictionaries({"max_participants": st.sampled_from([3, 2, 4, None])}),
    st.fixed_dictionaries({"max_units": st.sampled_from([2, 4, 6, None])}),
    st.fixed_dictionaries(
        {
            "outside_participants": st.integers(0, 2),
            "outside_units": st.integers(0, 2),
        }
    ),
    st.fixed_dictionaries({"joins_open": st.booleans()}),
)
AT_GOAL = {"group_buy_goal_reached"}
NOT_AT_GOAL = {"group_buy_below_goal", "group_buy_join_confirmed"}


def _since(row):
    return row.created_at


def machine_for(client, db, mails):
    class OneGroup(mail_breaks(db, mails), RuleBasedStateMachine):
        """A group with a goal of two people, and room for two and four units."""

        def __init__(self):
            super().__init__()
            mails.start(db)
            n = next(example)
            self.step = 0
            producer, self.owner = _producer_user(
                db, email=f"owner-{n}@seq.example.com"
            )
            self.group = _make_group_buy(db, producer, max_participants=2)
            self.group.max_units = 4
            db.commit()
            self.url = f"/group-buys/{self.group.id}"
            self.people = [(p.id, p.email) for p in buyers(db, PEOPLE, n)]
            self.joined_at: dict[str, int] = {}
            self.changed_at = -1
            self.last_mail: dict[str, int] = {}
            self.told_goal: dict[str, bool] = {}
            mails.clear()

        @initialize(waiting=st.sampled_from([1, 2]), declined=st.booleans())
        def full_and_somebody_waits(self, waiting, declined):
            self.join(0, 1)
            self.join(1, 1)
            for who in range(2, 2 + waiting):
                assert self._wait(who, 1)
            if declined:  # a place opens, and the first in line says no
                assert self._ask(0, "DELETE", "/commit")
                self._after()
                self._stop_waiting(min(self._waiting(), key=_since))
            self._after()

        # ---------- helpers ----------

        def _after(self):
            for to, what in mails:
                reached[what] += 1
                self.last_mail[to] = self.step
                if what in AT_GOAL | NOT_AT_GOAL:
                    self.told_goal[to] = what in AT_GOAL
            mails.clear()
            db.expire_all()
            self.step += 1

        def _account(self, who):
            """None once she deleted her account."""
            return db.get(User, self.people[who][0])

        def _ask(self, who, method, path, body=None):
            user = self._account(who)
            if user is None:
                return False
            kwargs = {"json": body} if body is not None else {}
            r = client.request(
                method, self.url + path, headers=auth_header(user), **kwargs
            )
            assert r.status_code < 500, r.text
            return r.status_code < 300

        def _settings(self, **body):
            r = client.patch(
                f"{self.url}/settings", json=body, headers=auth_header(self.owner)
            )
            assert r.status_code < 500, r.text
            return r.status_code == 200

        def _members(self):
            return (
                db.query(User.email, GroupBuyCommit.quantity)
                .join(GroupBuyCommit, GroupBuyCommit.user_id == User.id)
                .filter(GroupBuyCommit.group_buy_id == self.group.id)
                .all()
            )

        def _waiting(self):
            return (
                db.query(GroupBuyWaitlist)
                .filter(GroupBuyWaitlist.group_buy_id == self.group.id)
                .all()
            )

        def _holding(self):
            """Who (by number) holds a place now."""
            held = {email for email, _ in self._members()}
            return [i for i, (_, email) in enumerate(self.people) if email in held]

        def _running(self):
            return (
                self.group.status in ("open", "funded")
                and self.group.deadline > utc_now()
            )

        # ---------- what people do ----------

        @rule(who=WHO, units=HOW_MANY)
        def join(self, who, units):
            if self._ask(who, "POST", "/commit", {"quantity": units}):
                self.joined_at[self.people[who][1]] = self.step
            self._after()

        @precondition(lambda self: self._holding())
        @rule(data=st.data())
        def leave(self, data):
            who = data.draw(st.sampled_from(self._holding()))
            waiting = bool(self._waiting())
            if self._ask(who, "DELETE", "/commit") and waiting:
                reached["left while others wait"] += 1
            self._after()

        @precondition(lambda self: self._holding() and self._waiting())
        @rule(data=st.data())
        def leave_while_others_wait(self, data):
            """Its own rule, or a whole part plays it once or twice."""
            self.leave(data)

        @precondition(lambda self: self._holding())
        @rule(data=st.data(), units=HOW_MANY)
        def change_units(self, data, units):
            who = data.draw(st.sampled_from(self._holding()))
            self._ask(who, "PATCH", "/commit", {"quantity": units})
            self._after()

        @precondition(lambda self: len(self._holding()) >= 2)
        @rule(data=st.data(), units=HOW_MANY)
        def wait_for_a_place(self, data, units):
            waiting = {row.user_id for row in self._waiting()}
            free = [
                i
                for i, (key, _) in enumerate(self.people)
                if i not in self._holding() and key not in waiting
            ]
            who = data.draw(st.sampled_from(free or range(PEOPLE)))
            self._wait(who, units)
            self._after()

        def _wait(self, who, units):
            took = self._ask(who, "POST", "/waitlist", {"quantity": units})
            if took:
                reached["waits for a place"] += 1
            return took

        @precondition(lambda self: self._waiting())
        @rule(data=st.data())
        def stop_waiting(self, data):
            line = sorted(self._waiting(), key=_since)
            offered = [w for w in line if w.offered_at]
            row = data.draw(st.sampled_from(offered or line))
            self._stop_waiting(row)

        def _stop_waiting(self, row):
            if row.offered_at and len(self._waiting()) > 1:
                reached["turned an offer down"] += 1
            who = [i for i, (key, _) in enumerate(self.people) if key == row.user_id]
            self._ask(who[0], "DELETE", "/waitlist")
            self._after()

        @precondition(lambda self: self._holding())
        @rule(data=st.data())
        def delete_account(self, data):
            user = self._account(data.draw(st.sampled_from(self._holding())))
            tasks = BackgroundTasks()
            delete_user_and_data(db, user, tasks, context="test")
            for task in tasks.tasks:
                task.func(*task.args, **task.kwargs)
            self._after()

        # ---------- what the business does ----------

        @rule(change=ROOM)
        def change_the_room(self, change):
            self._settings(**change)
            self._after()

        @rule(allergens=st.sampled_from([["gluten"], ["milk", "eggs"]]))
        def change_allergens(self, allergens):
            new = allergens != self.group.allergens
            self._tell_everyone(new, allergens=allergens)

        @rule(days=st.sampled_from([1, 2]))
        def change_pickup(self, days):
            start = self.group.deadline + timedelta(days=days)
            self._tell_everyone(
                start != self.group.pickup_starts_at,
                pickup_starts_at=start.isoformat(),
                pickup_ends_at=(start + timedelta(hours=2)).isoformat(),
            )

        def _tell_everyone(self, new, **body):
            if self._settings(**body) and new:
                self.changed_at = self.step
            self._after()

        @precondition(lambda self: self.step > 9 and self._running())
        @rule()
        def cancel_the_group(self):
            members = [email for email, _ in self._members()]
            r = client.patch(
                f"{self.url}/status",
                json={"status": "cancelled"},
                headers=auth_header(self.owner),
            )
            self._closed_now(members, r.status_code == 200)

        # ---------- what the clock does ----------

        @precondition(lambda self: self.group.deadline - utc_now() > timedelta(days=1))
        @rule()
        def last_day(self):
            self.group.deadline = utc_now() + timedelta(hours=10)
            db.commit()
            self._after()

        @precondition(
            lambda self: (
                self._running()
                and self.step > (3 if self.group.status == "open" else 9)
            )
        )
        @rule()
        def deadline_passes(self):
            members = [email for email, _ in self._members()]
            was_open = self.group.status == "open"
            self.group.deadline = utc_now() - timedelta(minutes=1)
            db.commit()
            expire_unfunded_group_buys(db)
            self._closed_now(members, was_open)

        def _closed_now(self, members, closed):
            at = self.step
            self._after()
            if closed and not mails.down:
                assert self.group.status == "cancelled"
                deaf = [m for m in members if self.last_mail.get(m, -1) < at]
                assert not deaf, f"the group closed and {deaf} heard nothing"

        # ---------- what must hold after every step ----------

        @invariant()
        def never_past_the_limits(self):
            rows = self._members()
            people = len(rows) + (self.group.outside_participants or 0)
            units = sum(q for _, q in rows) + (self.group.outside_units or 0)
            cap, cap_units = self.group.max_participants, self.group.max_units
            assert cap is None or people <= cap, f"{people} people, limit {cap}"
            assert cap_units is None or units <= cap_units, (
                f"{units} units, limit {cap_units}"
            )

        @invariant()
        def the_goal_is_what_it_says(self):
            if self._running():
                people = len(self._members()) + (self.group.outside_participants or 0)
                reached = people >= self.group.min_participants
                assert (self.group.status == "funded") == reached, (
                    f"{people} people, goal {self.group.min_participants}, "
                    f"status {self.group.status}"
                )

        @invariant()
        def whoever_is_in_knows_the_goal_was_reached(self):
            if self.group.status == "funded" and not mails.down:
                for email, _ in self._members():
                    assert self.told_goal.get(email), (
                        f"the group is at its goal and {email} was not told"
                    )

        @invariant()
        def a_free_place_is_offered(self):
            if not self._running() or self.group.joins_closed_at is not None:
                return
            rows = self._members()
            cap, cap_units = self.group.max_participants, self.group.max_units
            people = len(rows) + (self.group.outside_participants or 0)
            units = sum(q for _, q in rows) + (self.group.outside_units or 0)
            if cap is not None and people >= cap:
                return
            left = 100 if cap_units is None else cap_units - units
            fits = [w for w in self._waiting() if w.quantity <= left]
            assert not fits or any(w.offered_at for w in fits), (
                f"{left} units free, {len(fits)} who fit wait, nobody was offered"
            )

        @invariant()
        def nobody_both_holds_and_waits(self):
            holding = {
                user_id
                for (user_id,) in db.query(GroupBuyCommit.user_id).filter(
                    GroupBuyCommit.group_buy_id == self.group.id
                )
            }
            both = holding & {w.user_id for w in self._waiting()}
            assert not both, f"{len(both)} hold a place and wait for one"

        @invariant()
        def whoever_joined_heard_of_the_change(self):
            if mails.down:
                return
            for email, _ in self._members():
                if self.joined_at[email] < self.changed_at:
                    assert self.last_mail.get(email, -1) >= self.changed_at, (
                        f"the group changed at step {self.changed_at} and "
                        f"{email} has heard nothing since"
                    )

    OneGroup.TestCase.settings = RUNS
    return OneGroup


# A run that never got here proved nothing (its first version was green with
# not one person on a waitlist).
MUST_REACH = {
    "waits for a place",
    "left while others wait",
    "turned an offer down",
    "group_buy_waitlist_place",
    "group_buy_goal_reached",
    "group_buy_below_goal",
    "group_buy_cancelled",
    "group_buy_expired",
    "group_buy_allergens_changed",
    "group_buy_pickup_changed",
    "sent late",
}


@pytest.mark.parametrize("part", PARTS)
def test_any_sequence_keeps_every_promise(part, client, db, mails):
    reached.clear()
    play_part(machine_for(client, db, mails), part)
    missing = MUST_REACH - set(reached)
    assert not missing, f"no sequence reached: {sorted(missing)}"
