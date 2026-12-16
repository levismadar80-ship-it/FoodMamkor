"""
MEH-539 Phase 2C — onboarding follow-up email scheduler.

Tests the public entry point app.services.onboarding_followup.send_due_followups:
  1. A 2-day-old producer becomes step-2 due → returns {2: 1, 3: 0, 4: 0, 5: 0}.
  2. Idempotency: the same producer called twice → second call returns
     {2: 0, ...} because email_followup_2_sent_at is now NOT NULL.
  3. Email-5 dual-variant: licensed (status='approved' + license number set)
     → subject A; unlicensed (any other state) → subject B.

send_email is monkeypatched at the onboarding_followup module surface to a
list-append spy, so no Resend HTTP calls are attempted from the test process.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

import pytest

from app.models.models import Producer, User
from app.services import onboarding_followup


@pytest.fixture
def sent_log(monkeypatch):
    """Replace onboarding_followup.send_email with a list-append spy.
    Each call appends (to, subject, body)."""
    captured: list[tuple[str, str, str]] = []

    def fake_send_email(
        to, subject, body, html=None, test_cause=False, kind=None, headers=None
    ):
        captured.append((to, subject, body))

    monkeypatch.setattr(onboarding_followup, "send_email", fake_send_email)
    return captured


def _make_producer_user(
    db,
    *,
    days_old: int,
    status: str = "approved",
    license_number: str | None = None,
    name: str = "ספיר ניסוי",
    email_local: str | None = None,
) -> tuple[Producer, User]:
    """Create a Producer + linked User pair, with the producer's created_at
    backdated to `days_old` days ago. Returns the refreshed (producer, user)."""
    backdated = datetime.now(timezone.utc) - timedelta(days=days_old, hours=1)
    producer = Producer(
        name="חוות הניסוי",
        description="Test producer",
        city="תל אביב",
        lat=32.0853,
        lng=34.7818,
        status=status,
        producer_license_number=license_number,
        created_at=backdated,
    )
    db.add(producer)
    db.flush()

    user = User(
        email=f"{email_local or uuid.uuid4().hex[:8]}@example.com",
        name=name,
        password_hash="$2b$12$placeholder",
        role="producer",
        producer_id=producer.id,
        is_producer=True,
        email_verified=True,
    )
    db.add(user)
    db.commit()
    db.refresh(producer)
    db.refresh(user)
    return producer, user



def _earlier_steps_sent(db, producer, *, through: int = 4, days_ago: int = 3) -> None:
    """Stamp steps 2..`through` as sent `days_ago` days ago, so the next step
    is due (notifications audit 10/12: steps go one at a time, in order, at
    least STEP_GAP apart)."""
    when = datetime.now(timezone.utc) - timedelta(days=days_ago)
    for step in range(2, through + 1):
        setattr(producer, f"email_followup_{step}_sent_at", when)
    db.commit()


def test_step2_due_after_two_days(db, sent_log):
    """A 2-day-old producer with no follow-up sent yet → step 2 fires once."""
    producer, user = _make_producer_user(db, days_old=2)

    counts = onboarding_followup.send_due_followups(db)

    assert counts == {2: 1, 3: 0, 4: 0, 5: 0}
    assert len(sent_log) == 1
    to, subject, body = sent_log[0]
    assert to == user.email
    assert subject == onboarding_followup._EMAIL_2_SUBJECT
    # First-name extraction: the fixture's two-word Hebrew name yields its
    # first word, so the greeting opens with the first name only.
    assert body.startswith("היי ספיר,")

    db.refresh(producer)
    assert producer.email_followup_2_sent_at is not None
    assert producer.email_followup_3_sent_at is None
    assert producer.email_followup_4_sent_at is None
    assert producer.email_followup_5_sent_at is None


def test_step2_idempotent_on_second_run(db, sent_log):
    """Re-running the same scheduler on the same producer skips them —
    email_followup_2_sent_at is NOT NULL after the first call, so the second
    call's WHERE clause excludes them."""
    _producer, _user = _make_producer_user(db, days_old=2)

    first = onboarding_followup.send_due_followups(db)
    second = onboarding_followup.send_due_followups(db)

    assert first == {2: 1, 3: 0, 4: 0, 5: 0}
    assert second == {2: 0, 3: 0, 4: 0, 5: 0}
    assert len(sent_log) == 1  # only the first call sent


def test_step5_variant_a_for_licensed_approved(db, sent_log):
    """status='approved' AND non-blank producer_license_number → variant A."""
    producer, _user = _make_producer_user(
        db,
        days_old=30,
        status="approved",
        license_number="12345",
    )
    _earlier_steps_sent(db, producer)

    counts = onboarding_followup.send_due_followups(db)

    # Steps 2-4 went out earlier; this run owes step 5 only.
    # The point of this test is the Email-5 subject, not the count shape.
    assert counts[5] == 1
    # Pull the step-5 send out of the log (any send whose subject matches).
    step5_sends = [s for s in sent_log if s[1] == onboarding_followup._EMAIL_5A_SUBJECT]
    assert len(step5_sends) == 1, "expected exactly one variant-A send"
    assert not [s for s in sent_log if s[1] == onboarding_followup._EMAIL_5B_SUBJECT], (
        "variant B must not fire for an approved+licensed producer"
    )

    db.refresh(producer)
    assert producer.email_followup_5_sent_at is not None


def test_step5_variant_b_for_approved_unlicensed(db, sent_log):
    """Approved but without a usable license → variant B.

    MEH-1587: this test previously carried a third sub-case
    (status='pending', license='999') asserting that a PENDING producer also
    received variant B. That case encoded the bug this ticket fixes — a
    non-approved producer must not enter the sequence at all, so it can no
    longer reach `_is_licensed`. Status eligibility is now covered by
    `test_only_approved_status_enters_sequence` below; what remains here is
    the license half of the variant predicate, on approved producers only:
      a) status=approved, license=None → variant B (no license)
      b) status=approved, license='   ' (whitespace) → variant B (normalised)
    """
    # (a) approved but no license
    no_license, _ = _make_producer_user(
        db,
        days_old=30,
        status="approved",
        license_number=None,
        email_local="no_license",
    )
    _earlier_steps_sent(db, no_license)
    # (b) approved but whitespace-only license — same as no license per
    # license_validation.py:30 _normalize_license convention.
    ws_license, _ = _make_producer_user(
        db,
        days_old=30,
        status="approved",
        license_number="   ",
        email_local="ws_license",
    )
    _earlier_steps_sent(db, ws_license)

    counts = onboarding_followup.send_due_followups(db)

    assert counts[5] == 2, "both approved producers should hit step 5 once"
    variant_a_sends = [
        s for s in sent_log if s[1] == onboarding_followup._EMAIL_5A_SUBJECT
    ]
    variant_b_sends = [
        s for s in sent_log if s[1] == onboarding_followup._EMAIL_5B_SUBJECT
    ]
    assert variant_a_sends == [], "variant A must not fire for either of (a-b)"
    assert len(variant_b_sends) == 2, "both should get variant B"


# --- MEH-1587: status eligibility gate ---------------------------------------
#
# Producer.status is a free String(20) (models.py:72) with no enum and no DB
# CHECK constraint. The authoritative enumeration is the admin filter pattern
# in backend/app/routers/admin.py's list_producers —
#     ^(draft|pending|approved|rejected|inactive|all)$
# ("all" is a query-filter sentinel, never a stored value). These are the five
# real values; every one is asserted below so a future status added to the
# pattern without a decision here shows up as an uncovered value in review.
# (The list used to carry a sixth, `pending_whatsapp`, removed in MEH-2124;
# `draft` joined it in MEH-2100.)

_ALL_PRODUCER_STATUSES = [
    "draft",
    "pending",
    "approved",
    "rejected",
    "inactive",
]
_ELIGIBLE_STATUSES = {"approved"}


@pytest.mark.parametrize("status", _ALL_PRODUCER_STATUSES)
def test_only_approved_status_enters_sequence(db, sent_log, status):
    """One case per Producer.status value: approved is a candidate, every
    other value is not.

    Uses a 30-day-old producer so ALL FOUR windows are open — an ineligible
    status must be filtered out of every step, not just step 2. An eligible
    one gets step 2 only: one email a day, in order (notifications audit
    10/12).
    """
    _make_producer_user(db, days_old=30, status=status, email_local=f"st_{status}")

    counts = onboarding_followup.send_due_followups(db)

    if status in _ELIGIBLE_STATUSES:
        assert counts == {2: 1, 3: 0, 4: 0, 5: 0}, (
            f"status={status!r} is eligible — step 2 alone should fire"
        )
        assert len(sent_log) == 1
    else:
        assert counts == {2: 0, 3: 0, 4: 0, 5: 0}, (
            f"status={status!r} must NOT enter the onboarding sequence"
        )
        assert sent_log == [], (
            f"status={status!r} received {len(sent_log)} email(s) — a "
            "first-person coaching email to a non-approved business"
        )


@pytest.mark.parametrize("status", _ALL_PRODUCER_STATUSES)
def test_ineligible_status_leaves_sent_columns_null(db, sent_log, status):
    """A filtered-out producer must not have its sent-columns stamped.

    Guards the resume path: if a business is later approved, the columns must
    still be NULL so it enters the sequence from step 2 rather than being
    silently skipped forever by a stamp it never earned an email for.
    """
    producer, _user = _make_producer_user(
        db, days_old=30, status=status, email_local=f"null_{status}"
    )

    onboarding_followup.send_due_followups(db)
    db.refresh(producer)

    stamps = [
        producer.email_followup_2_sent_at,
        producer.email_followup_3_sent_at,
        producer.email_followup_4_sent_at,
        producer.email_followup_5_sent_at,
    ]
    if status in _ELIGIBLE_STATUSES:
        # Only the step that went out is stamped; 3-5 wait for later runs.
        assert stamps[0] is not None
        assert all(s is None for s in stamps[1:])
    else:
        assert all(s is None for s in stamps), (
            f"status={status!r} was filtered out but still got stamped"
        )


def test_rejected_producer_gets_no_email_even_when_licensed(db, sent_log):
    """The MEH-1587 headline regression, asserted end-to-end.

    A rejected business with a license number is exactly the shape that
    previously received Email 5B — "I went over your profile, and everything
    looks good, except one thing still missing: a license" (English paraphrase
    of the Hebrew body) — signed in Sapir's first person, 30 days after being
    rejected. Nothing at all should go out.
    """
    _make_producer_user(
        db,
        days_old=30,
        status="rejected",
        license_number="1234567",
        email_local="rejected_licensed",
    )

    counts = onboarding_followup.send_due_followups(db)

    assert counts == {2: 0, 3: 0, 4: 0, 5: 0}
    assert sent_log == []


def test_approval_mid_sequence_resumes_from_step_two(db, sent_log):
    """A producer pending on day 30, then approved, starts at step 2.

    Documents the intended consequence of gating on CURRENT status: the wait
    windows are measured from created_at, so a late-approved producer is past
    all four. Notifications audit 10/12: she still gets them one at a time —
    step 2 now, nothing more in the same run or the next day.
    """
    producer, _user = _make_producer_user(
        db, days_old=30, status="pending", email_local="late_approval"
    )

    assert onboarding_followup.send_due_followups(db) == {2: 0, 3: 0, 4: 0, 5: 0}
    assert sent_log == []

    producer.status = "approved"
    db.commit()

    assert onboarding_followup.send_due_followups(db) == {2: 1, 3: 0, 4: 0, 5: 0}
    assert len(sent_log) == 1
    # Run again (the next day's tick, step 2 stamped < STEP_GAP ago): nothing.
    assert onboarding_followup.send_due_followups(db) == {2: 0, 3: 0, 4: 0, 5: 0}
    # Two days on, step 3 — and only step 3.
    producer.email_followup_2_sent_at = datetime.now(timezone.utc) - timedelta(days=2, hours=1)
    db.commit()
    assert onboarding_followup.send_due_followups(db) == {2: 0, 3: 1, 4: 0, 5: 0}


def test_organizer_never_enters_the_product_sequence(db, sent_log):
    """MEH-2460: an approved organizer (kind='organizer', ADR-036) sells
    nothing — the product / catalog follow-ups must not reach it. Control: the
    same-aged business in the same run still gets its step-2 email."""
    organizer, _ = _make_producer_user(db, days_old=2, email_local="meh2460-org")
    organizer.kind = "organizer"
    db.commit()
    _business, business_user = _make_producer_user(
        db, days_old=2, email_local="meh2460-biz"
    )

    counts = onboarding_followup.send_due_followups(db)

    assert counts == {2: 1, 3: 0, 4: 0, 5: 0}
    assert [to for to, _, _ in sent_log] == [business_user.email]
    db.refresh(organizer)
    assert organizer.email_followup_2_sent_at is None
