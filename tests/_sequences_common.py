"""Shared by the sequence tests (tests/test_*_sequences.py, Refs MEH-4467):
how long they play, and every email that leaves the app. Not collected by
pytest (no `test_` prefix).

Each of those files plays random sequences of what people and the business do
to one thing (Hypothesis's RuleBasedStateMachine) and checks, after every
step, what everyone was promised. The runs are derandomized: CI plays the same
sequences every time, so a red run is never a fluke.
"""

from collections import Counter
from itertools import count

import pytest
from anyio.from_thread import start_blocking_portal
from hypothesis import HealthCheck, Phase, seed, settings
from hypothesis.internal.conjecture.providers import HypothesisProvider
from hypothesis.stateful import precondition, rule, run_state_machine_as_test

import app.services.email as email_module
import conftest
import tests.conftest
from app.models.billing import BillableEvent
from app.models.email_outbox import EmailOutbox
from app.models.models import User
from app.rate_limit import limiter
from app.services import email_outbox
from app.utils.clock import utc_now

RUNS = settings(
    max_examples=60,
    stateful_step_count=14,
    deadline=None,
    derandomize=True,
    database=None,
    suppress_health_check=list(HealthCheck),
    # No «explain» phase: it replays a failure many times and says little here.
    phases=(Phase.explicit, Phase.generate, Phase.shrink),
)
# A long play is cut into parts, each a test of its own, so none nears the 60 s
# CI gives one test. The parts play different sequences (a seed each, the same
# on every run), and together as many as one whole play.
PARTS = (1, 2)
example = count()  # one number per played sequence, so addresses never repeat
reached: Counter = Counter()  # what the played sequences got to, per test


def play_part(machine, part, runs=RUNS):
    """One part's share of the sequences."""
    share = settings(runs, max_examples=runs.max_examples // len(PARTS))
    play(seed(part)(machine), share)


def play(machine, runs):
    """The same sequences on every run, whatever else was loaded before."""
    with pytest.MonkeyPatch.context() as patch:
        # Hypothesis also draws numbers it finds in the source of every loaded
        # module of the project, so a seed played other sequences after other
        # tests: on CI a part that had always passed never reached a situation
        # it must reach (30/12). It has no public switch for this. If an upgrade
        # renames the method, setattr fails here and says so.
        patch.setattr(HypothesisProvider, "_maybe_draw_constant", lambda *_, **__: None)
        run_state_machine_as_test(machine, settings=runs)


class Mails(list):
    """[(to, kind)]. While `down`, the provider refuses: nothing leaves, and
    what the site keeps for later waits in its queue."""

    down = False

    def start(self, db):
        """A new sequence: the provider is up, and no email of the one before it
        is still in the queue (a full batch of those would go out first)."""
        self.down = False
        self.clear()
        db.query(EmailOutbox).delete()
        db.commit()


@pytest.fixture
def mails(monkeypatch, client):
    """Every email that leaves the app, at its last step: [(to, kind)]."""
    out = Mails()

    def deliver(
        to, subject, body, html=None, reply_to=None, headers=None, kind=None, **_
    ):
        email_module._last_send.quota_reached = False
        email_module._last_send.passing = out.down
        if out.down:
            return "failed"
        out.append((to, kind))
        return "sent"

    monkeypatch.setattr(email_module, "_deliver", deliver)
    monkeypatch.setattr(limiter, "enabled", False)
    # Nobody signs in with a password here, and hashing one for every played
    # sequence was most of the run (60 s and a timeout on CI, 29/12). pytest
    # loads conftest.py under two names, and the sequence tests import from
    # both, so both copies are patched.
    for copy in (conftest, tests.conftest):
        monkeypatch.setattr(copy, "hash_password", lambda _: "x")
    # One event loop for the whole test. A TestClient outside `with` starts a
    # thread and a loop for each request, and a played test sends about 850:
    # on CI that came to 30-57 s of the 60 s a test may take (30/12). `with
    # client` would also start the app's own background jobs.
    with start_blocking_portal() as portal:
        monkeypatch.setattr(client, "portal", portal)
        yield out


def mail_breaks(db, mails):
    """Two more moves for any of the machines: the provider goes down, and it
    comes back and the queue gets its turn. What waited must still be true by
    then, and nothing may be lost, so while it is down the rules about who has
    heard rest, and they must all hold again the moment it is back."""

    class MailBreaks:
        @precondition(lambda self: not mails.down)
        @rule()
        def the_mail_goes_down(self):
            mails.down = True
            self._after()

        @precondition(lambda self: mails.down)
        @rule()
        def the_mail_comes_back(self):
            mails.down = False
            db.expire_all()
            for _ in range(2):  # the second for an email the first queued
                # The queue's next turn, now: twenty minutes ahead of the clock
                # was tomorrow when the run started late in the evening, and an
                # email that says «tomorrow» is rightly dropped by then.
                db.query(EmailOutbox).filter_by(outcome="pending").update(
                    {EmailOutbox.send_after: utc_now()}
                )
                db.commit()
                while email_outbox.dispatch_due(db):
                    pass
            reached["sent late"] += len(mails)
            self._after()

    return MailBreaks


def buyers(db, how_many, tag):
    """Accounts that only ever send a token, so no password is hashed."""
    people = [
        User(
            email=f"p{i}-{tag}@seq.example.com",
            name="דנה כהן",
            password_hash="x",
            role="consumer",
            email_verified=True,
        )
        for i in range(how_many)
    ]
    db.add_all(people)
    db.commit()
    return people


def charged(db, kind):
    """What the business is counted for now: {the order's id}."""
    rows = db.query(BillableEvent.source_id).filter(
        BillableEvent.kind == kind, BillableEvent.status == "counted"
    )
    return {source_id for (source_id,) in rows}
