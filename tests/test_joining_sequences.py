"""
Module:   test_joining_sequences
Purpose:  Random sequences of what the owner, the admin and the email queue do
          to one business on its way to the site, and after every step, what
          the owner was promised (Refs MEH-4467).
Related:  tests/_sequences_common.py (how the sequences are played) ·
          test_joining_message_register.py (the full list of what can happen) ·
          test_admin_approval_transitions.py (one move at a time)
History:  MEH-4467 (creation)

After each move:

1. What reaches the owner is true when it arrives: no «not approved» after the
   approval, no «your shop is live» about a page that is not on the site. An
   email waits in a queue, so the decision can change before it leaves.
2. One approval message, by each channel, for each time the page is approved.
3. An approved business carries no leftover request for changes.
4. No more returns to the queue than the cap, and a draft is never decided.
5. Once the queue is empty, the last thing the owner heard about her request is
   the state it is in.

The email provider fails on and off, as it does in life.
"""

# ruff: noqa: F811 — fixtures are injected by name.

from datetime import timedelta

import pytest
from hypothesis import seed, settings
from hypothesis import strategies as st
from hypothesis.stateful import (
    RuleBasedStateMachine,
    initialize,
    invariant,
    precondition,
    rule,
)

import app.routers.admin_decisions as admin_decisions
import app.services.email as email_module
from app.constants import MAX_PRODUCER_RESUBMISSIONS
from app.models.email_outbox import EmailOutbox
from app.models.models import Producer
from app.services import email_outbox
from app.utils.clock import utc_now
from _sequences_common import RUNS, example, mails, play, reached  # noqa: F401 — a fixture
from conftest import auth_header, make_submit_ready_producer, make_user

# The email that says each decision, and when it is still true.
TRUE_WHILE = {
    "submission_received": lambda p: p.status == "pending",
    "producer_changes_requested": lambda p: (
        p.status == "pending" and p.requested_changes is not None
    ),
    "producer_rejected": lambda p: p.status == "rejected",
    "producer_approved": lambda p: p.status == "approved",
    "page_hidden": lambda p: p.status != "approved",
}
# How the business starts, and what at least one played sequence must get to.
STARTS = {
    "draft": {"submission_received", "producer_changes_requested"},
    "pending": {"producer_approved", "producer_rejected"},
    "rejected": {"producer_rejected", "submission_received"},
    "approved": {"producer_approved", "page_hidden", "approved twice"},
}


def machine_for(start, client, db, monkeypatch):
    class OneBusiness(RuleBasedStateMachine):
        def __init__(self):
            super().__init__()
            n = next(example)
            db.query(EmailOutbox).delete()
            db.commit()
            self.producer, self.owner = make_submit_ready_producer(
                db, status="draft", name=f"Farm {n}"
            )
            # Hypothesis replays the random numbers of a sequence, so a random
            # address comes back; ours counts up.
            self.owner.email = f"o{n}@seq.example.com"
            db.commit()
            self.id, self.address = self.producer.id, self.owner.email
            self.slug = f"farm-{n}"  # a taken one is refused, and nothing is approved
            self.admin = make_user(db, role="admin", email=f"j{n}@seq.example.com")
            self.mail_is_down = False
            self.now = utc_now()
            self.heard: list[str] = []  # the kinds that reached the owner
            self.untrue: list[str] = []
            self.whatsapps = 0
            self.approvals = 0
            # The email her last move or the admin's owes her; None after a move
            # that tells her nothing (the gaps of the register).
            self.owed: str | None = None
            monkeypatch.setattr(email_module, "_deliver", self._deliver)
            monkeypatch.setattr(
                admin_decisions, "notify_producer_approved", self._whatsapp
            )

        @initialize()
        def begin(self):
            if start != "draft":
                self.submit()
            if start == "rejected":
                self.reject(seen="now")
            if start == "approved":
                self.approve(seen="now")

        # ---------- the two channels ----------

        def _deliver(self, to, subject, body, html=None, *rest, kind=None, **_):
            kind = kind or (rest[2] if len(rest) > 2 else None)
            if to != self.address:
                return "sent"
            if self.mail_is_down:
                email_module._last_send.passing = (
                    True  # Resend is down, not a bad address
                )
                return "failed"
            self.heard.append(kind)
            reached[kind] += 1
            db.expire_all()
            now = db.get(Producer, self.id)
            if kind in TRUE_WHILE and not TRUE_WHILE[kind](now):
                self.untrue.append(f"\"{kind}\" while the business is {now.status}")
            return "sent"

        def _whatsapp(self, *_, **__):
            self.whatsapps += 1
            return True

        def _status(self):
            db.expire_all()
            return db.get(Producer, self.id).status

        def _decide(self, action, seen, send=lambda shown: {}):
            """The admin's screen shows the status it read: now, or before a
            change it has not seen («old»)."""
            before = self._status()
            shown = before if seen == "now" else "pending"
            r = client.post(
                f"/admin/producers/{self.id}/{action}",
                headers=auth_header(self.admin),
                **send(shown),
            )
            db.expire_all()
            if seen == "old" and before != "pending":
                assert r.status_code == 409, r.text
            if before == "draft":
                assert r.status_code == 409, "a draft was decided"
            return r.status_code == 200, before

        # ---------- the owner ----------

        @precondition(lambda self: self._status() == "draft")
        @rule()
        def submit(self):
            r = client.post(
                "/producers/me/submit-for-review", headers=auth_header(self.owner)
            )
            assert r.status_code == 200, r.text
            self.owed = "submission_received"

        @rule()
        def says_she_is_done(self):
            before = self._status()
            count = db.get(Producer, self.id).resubmission_count
            r = client.post(
                "/producers/me/request-review", headers=auth_header(self.owner)
            )
            if before == "rejected":
                capped = count >= MAX_PRODUCER_RESUBMISSIONS
                assert r.status_code == (409 if capped else 200), r.text
                if capped:
                    reached["at the cap"] += 1
                else:
                    self.owed = "submission_received"
            elif self.owed == "producer_changes_requested":
                self.owed = None  # answered, maybe before the email came

        # ---------- the admin ----------

        @rule(seen=st.sampled_from(["now", "now", "old", "none"]))
        def approve(self, seen):
            def send(shown):
                known = {} if seen == "none" else {"expected_status": shown}
                return {"params": {"slug": self.slug, **known}}

            done, before = self._decide("approve", seen, send=send)
            assert done or before == "draft" or (seen == "old" and before != "pending")
            if done and before != "approved":
                self.approvals += 1
                self.owed = "producer_approved"
            if done and before == "approved":
                reached["approved twice"] += 1

        @rule(seen=st.sampled_from(["now", "now", "old", "none"]))
        def reject(self, seen):
            def send(shown):
                known = {} if seen == "none" else {"expected_status": shown}
                return {"json": {"reason": "חסרה תמונה ברורה", **known}}

            if self._decide("reject", seen, send=send)[0]:
                self.owed = "producer_rejected"

        @precondition(lambda self: self._status() == "pending")
        @rule()
        def ask_for_changes(self):
            r = client.post(
                f"/admin/producers/{self.id}/request-changes",
                json={"feedback": "חסרה תמונה. יש להעלות לפחות תמונה אחת"},
                headers=auth_header(self.admin),
            )
            assert r.status_code == 200, r.text
            self.owed = "producer_changes_requested"

        @precondition(lambda self: self._status() in ("approved", "inactive"))
        @rule()
        def pause_or_bring_back(self):
            was_live = self._status() == "approved"
            self._decide("toggle-status", "now")
            self.owed = "page_hidden" if was_live else None

        # ---------- the queue ----------

        @rule(down=st.booleans())
        def provider(self, down):
            self.mail_is_down = down

        @rule()
        def queue_runs(self):
            self.now += timedelta(minutes=17)  # past the longest wait of a retry
            email_outbox.dispatch_due(db, now=self.now)

        @rule()
        def queue_empties(self):
            """The provider is back and everything owed goes out."""
            self.mail_is_down = False
            self.queue_runs()
            left = db.query(EmailOutbox).filter_by(outcome="pending").count()
            assert left == 0, f"{left} emails still wait"
            if self.owed:
                gave_up = (
                    db.query(EmailOutbox)
                    .filter_by(kind=self.owed, outcome="failed")
                    .count()
                )
                assert self.owed in self.heard or gave_up, (
                    f"owed \"{self.owed}\", heard {self.heard}"
                )
                told = [k for k in self.heard if k in TRUE_WHILE]
                if not gave_up:
                    assert told[-1] == self.owed, (
                        f"the last thing she heard is \"{told[-1]}\", not \"{self.owed}\""
                    )

        # ---------- what must hold after every step ----------

        @invariant()
        def what_reaches_her_is_true(self):
            assert not self.untrue, self.untrue

        @invariant()
        def one_message_for_each_approval(self):
            by_mail = self.heard.count("producer_approved")
            assert by_mail <= self.approvals, f"{by_mail} emails, {self.approvals}"
            assert self.whatsapps <= self.approvals, f"{self.whatsapps} WhatsApps"

        @invariant()
        def the_row_agrees_with_itself(self):
            db.expire_all()
            p = db.get(Producer, self.id)
            assert p.resubmission_count <= MAX_PRODUCER_RESUBMISSIONS
            if p.status == "approved":
                assert p.requested_changes is None
                assert p.rejection_reason is None

    return OneBusiness


@pytest.mark.parametrize("start", STARTS)
def test_any_sequence_keeps_every_promise(start, client, db, mails, monkeypatch):
    reached.clear()
    machine = machine_for(start, client, db, monkeypatch)
    # A seed whose sequences get to everything STARTS asks for.
    play(seed(4)(machine), settings(RUNS, max_examples=25))
    missing = STARTS[start] - set(reached)
    assert not missing, f"no sequence reached: {sorted(missing)}"
