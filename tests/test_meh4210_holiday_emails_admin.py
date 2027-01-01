"""MEH-4210: the admin sees the coming holiday emails before the calendar has
written their rows, and may change, cancel or restore one. What is shown must
be what is sent, and a change must never lead to a second email.
"""

import threading
from datetime import UTC, date, datetime, timedelta
from uuid import uuid4

import pytest
from conftest import auth_header, make_category, make_producer, make_user

from app.database import SessionLocal
from app.models import NewsletterSubscriber
from app.models.holiday_campaigns import HolidayCampaign
from app.models.models import Category
from app.services import holiday_campaign_admin as admin_svc
from app.services import holiday_campaign_auto as auto
from app.services import holiday_campaigns as svc
from app.services import holiday_campaigns_job as job

KEY = "tu_bishvat"
URL = "/admin/holiday-campaigns"
# Tu Bishvat 5787 is Saturday 23/01/2027. Its email is due Saturday 16/01 at
# 10:00 Israel, inside Shabbat, so the job sends it after Shabbat is out.
DAY = date(2027, 1, 23)
PURIM = date(2027, 3, 23)
DUE = datetime(2027, 1, 16, 8, 0, tzinfo=UTC)
NOW = datetime(2026, 12, 29, 8, 0, tzinfo=UTC)
JOB_TIME = datetime(2027, 1, 15, 8, 5, tzinfo=UTC)
TEXT = {"subject": "נושא חדש למייל", "body": "טקסט חדש לגמרי של המייל."}


@pytest.fixture(autouse=True)
def _clock(monkeypatch):
    monkeypatch.setattr(admin_svc, "utc_now", lambda: NOW)


@pytest.fixture
def admin(db):
    return auth_header(make_user(db, email="a@example.com", role="admin"))


@pytest.fixture
def sent(monkeypatch):
    out = []

    def fake(to, subject, body, **k):
        out.append((to, subject, body))
        return "sent"

    monkeypatch.setattr(svc, "send_email_result", fake)
    return out


def _fruit_page(db, count=3):
    cat = db.query(Category).filter(Category.slug == "fruit").first()
    if cat is None:
        cat = make_category(db, name=f"קטגוריה {uuid4().hex[:6]}")
        cat.slug = "fruit"
        db.commit()
    for i in range(count):
        make_producer(db, name=f"מטע {i}", category=cat).slug = f"b-{uuid4().hex[:8]}"
    db.commit()


def _subscriber(db):
    db.add(
        NewsletterSubscriber(
            email="yes@example.com",
            consented_at=NOW,
            consent_version="2026-12-footer-v6",
        )
    )
    db.commit()


def _one(client, admin, key=KEY):
    rows = client.get(URL, headers=admin).json()["upcoming"]
    return next(r for r in rows if r["holiday_key"] == key)


def _rows(db):
    db.expire_all()
    return db.query(HolidayCampaign).filter(HolidayCampaign.holiday_key == KEY).all()


def _iso(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def _put(client, admin, **kw):
    body = {**TEXT, "send_at": DUE.isoformat(), "holiday_day": str(DAY), **kw}
    return client.put(f"{URL}/{KEY}", json=body, headers=admin)


def _press(client, admin, action, key=KEY, day=DAY):
    body = {"holiday_day": str(day)}
    return client.post(f"{URL}/{key}/{action}", json=body, headers=admin)


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("get", ""),
        ("put", f"/{KEY}"),
        ("post", f"/{KEY}/cancel"),
        ("post", f"/{KEY}/restore"),
    ],
)
def test_only_an_admin(client, db, method, path):
    user = auth_header(make_user(db, email="c@example.com"))
    body = {"json": {**TEXT, "send_at": DUE.isoformat()}} if method == "put" else {}
    assert getattr(client, method)(URL + path, **body).status_code == 401
    assert getattr(client, method)(URL + path, headers=user, **body).status_code == 403
    assert _rows(db) == []


class TestList:
    def test_every_holiday_is_listed_before_any_row_exists(self, client, db, admin):
        rows = client.get(URL, headers=admin).json()["upcoming"]
        assert {r["holiday_key"] for r in rows} == {h.key for h in auto.HOLIDAYS}
        days = [r["holiday_day"] for r in rows]
        assert days == sorted(days)
        assert rows[0]["holiday_key"] == KEY and rows[0]["holiday_day"] == str(DAY)
        assert _rows(db) == []  # a read writes nothing

    def test_what_is_shown_is_what_the_calendar_writes(self, client, db, admin):
        _fruit_page(db)
        shown = _one(client, admin)
        assert auto.ensure_auto_campaigns(db, now=JOB_TIME) == 1
        (row,) = _rows(db)
        for field in ("subject", "body", "cta_path"):
            assert shown[field] == getattr(row, field)
        assert _iso(shown["send_at"]) == row.send_at

    def test_the_real_send_time_is_after_shabbat(self, client, db, admin, sent):
        _fruit_page(db)
        _subscriber(db)
        expected = _iso(_one(client, admin)["expected_at"])
        # The rest window ends at 21:00, after the day's last run (19:05).
        assert expected == datetime(2027, 1, 17, 8, 5, tzinfo=UTC)
        auto.ensure_auto_campaigns(db, now=JOB_TIME)
        svc.send_due(db, now=datetime(2027, 1, 16, 17, 5, tzinfo=UTC))
        assert sent == []
        svc.send_due(db, now=expected)
        assert len(sent) == 1

    @pytest.mark.parametrize(
        ("count", "state"),
        [(0, "few_businesses"), (2, "few_businesses"), (3, "scheduled")],
    )
    def test_a_thin_page_is_said(self, client, db, admin, count, state):
        _fruit_page(db, count)
        row = _one(client, admin)
        assert (row["state"], row["page_businesses"]) == (state, count)

    def test_recipients_and_the_last_sent(self, client, db, admin, sent):
        _fruit_page(db)
        _subscriber(db)
        db.add(NewsletterSubscriber(email="no-consent@example.com"))
        auto.ensure_auto_campaigns(db, now=JOB_TIME)
        svc.send_due(db, now=svc.expected_send(DUE))
        data = client.get(URL, headers=admin).json()
        assert data["recipients"] == 1
        assert [s["recipients_count"] for s in data["sent"]] == [1]

    def test_too_late_to_be_written_is_not_called_scheduled(
        self, client, db, admin, monkeypatch
    ):
        _fruit_page(db)
        late = datetime(2027, 1, 18, 8, 5, tzinfo=UTC)
        monkeypatch.setattr(admin_svc, "utc_now", lambda: late)
        assert _one(client, admin)["state"] == "missed"
        assert auto.ensure_auto_campaigns(db, now=late) == 0


class TestChange:
    def test_a_new_text_is_what_goes_out_once(self, client, db, admin, sent):
        """The untouched time falls on Shabbat: a change of the text alone is
        still saved, stays approved, and the calendar adds no second email."""
        _fruit_page(db)
        _subscriber(db)
        r = _put(client, admin)
        assert r.status_code == 200, r.text
        assert r.json()["state"] == "scheduled"
        assert auto.ensure_auto_campaigns(db, now=JOB_TIME) == 0
        svc.send_due(db, now=svc.expected_send(DUE))
        assert [s[1] for s in sent] == ["פרסומת: נושא חדש למייל"]
        assert "טקסט חדש לגמרי" in sent[0][2]

    def test_a_row_the_calendar_already_wrote_is_changed(self, client, db, admin):
        _fruit_page(db)
        auto.ensure_auto_campaigns(db, now=JOB_TIME)
        assert _put(client, admin).status_code == 200
        (row,) = _rows(db)
        assert (row.subject, row.status) == (TEXT["subject"], "approved")
        assert row.approved_by is not None

    @pytest.mark.parametrize(
        ("send_at", "code"),
        [
            (NOW - timedelta(hours=1), "campaign_send_at_past"),
            (datetime(2027, 1, 23, 8, 0, tzinfo=UTC), "campaign_send_at_season"),
            (datetime(2027, 1, 9, 10, 0, tzinfo=UTC), "campaign_send_at_rest"),
        ],
    )
    def test_a_time_that_cannot_work_is_refused(self, client, db, admin, send_at, code):
        r = _put(client, admin, send_at=send_at.isoformat())
        assert r.status_code == 422
        assert r.json()["detail"]["code"] == code
        assert _rows(db) == []

    @pytest.mark.parametrize(
        ("key", "send_at"),
        [
            # Monday 19:30: the next run is on Purim itself.
            ("purim", "2027-03-22T17:30:00Z"),
            # Friday 13:30, then Shabbat and the holiday: no run in time at all.
            ("tu_bishvat", "2027-01-22T11:30:00Z"),
            ("rosh_hashana", "2027-10-01T10:30:00Z"),
        ],
    )
    def test_a_time_whose_next_run_is_too_late_is_refused(
        self, client, db, admin, monkeypatch, key, send_at
    ):
        before = _iso(send_at) - timedelta(days=5)
        monkeypatch.setattr(admin_svc, "utc_now", lambda: before)
        body = {**TEXT, "send_at": send_at}
        body["holiday_day"] = str(auto.next_day(key, before.date()))
        r = client.put(f"{URL}/{key}", json=body, headers=admin)
        assert r.status_code == 422, r.text
        assert r.json()["detail"]["code"] == "campaign_send_at_late"

    def test_a_second_form_keeps_what_the_first_one_moved(self, client, db, admin):
        """Two forms opened on the same email. One moves the time, the other
        fixes the text: both stay. Both changing the text: the second is told."""
        opened = _one(client, admin)
        seen = {f: opened[f] for f in ("subject", "body", "send_at")}
        moved = datetime(2027, 1, 14, 10, 0, tzinfo=UTC)
        first = {**seen, "send_at": moved.isoformat(), "seen": seen}
        assert _put(client, admin, **first).status_code == 200
        r = _put(client, admin, send_at=seen["send_at"], seen=seen)
        assert r.status_code == 200, r.text
        assert _iso(r.json()["send_at"]) == moved
        assert r.json()["subject"] == TEXT["subject"]
        r = _put(client, admin, subject="נושא שלישי", seen=seen)
        assert r.status_code == 409
        assert r.json()["detail"]["code"] == "edit_conflict"

    def test_a_broken_opening_time_is_refused(self, client, db, admin):
        assert _put(client, admin, seen={"send_at": "x"}).status_code == 422

    def test_moved_after_the_job_read_it_does_not_leave_now(
        self, client, db, admin, monkeypatch, sent
    ):
        """The run reads what is due, then the admin moves it to a later day:
        it stays approved for that day."""
        _fruit_page(db)
        _subscriber(db)
        auto.ensure_auto_campaigns(db, now=JOB_TIME)
        run = svc.expected_send(DUE)
        monkeypatch.setattr(admin_svc, "utc_now", lambda: run)
        real = svc.leads_to_thin_page

        def move_then_ask(session, campaign):
            answer = real(session, campaign)
            later = datetime(2027, 1, 19, 10, 0, tzinfo=UTC)
            assert _put(client, admin, send_at=later.isoformat()).status_code == 200
            return answer

        monkeypatch.setattr(svc, "leads_to_thin_page", move_then_ask)
        assert svc.send_due(db, now=run)["sent"] == 0
        assert sent == []
        assert _rows(db)[0].status == "approved"

    def test_a_time_before_the_season_is_refused(self, client, db, admin):
        """Outside the window the calendar would not see the row and would
        send its own email as well."""
        r = client.put(
            f"{URL}/purim",
            json={
                **TEXT,
                "send_at": "2027-01-05T10:00:00Z",
                "holiday_day": str(PURIM),
            },
            headers=admin,
        )
        assert r.json()["detail"]["code"] == "campaign_send_at_season"

    def test_a_moved_time_is_kept(self, client, db, admin):
        _fruit_page(db)
        at = datetime(2027, 1, 14, 10, 0, tzinfo=UTC)
        r = _put(client, admin, send_at=at.isoformat())
        assert _iso(r.json()["expected_at"]) == at + timedelta(minutes=5)

    def test_a_thin_page_still_stops_an_email_saved_early(
        self, client, db, admin, sent
    ):
        _subscriber(db)
        assert _put(client, admin).json()["state"] == "few_businesses"
        assert svc.send_due(db, now=svc.expected_send(DUE))["thin"] == 1
        assert sent == []

    def test_a_line_break_in_the_subject_is_refused(self, client, db, admin):
        assert _put(client, admin, subject="שלום\r\nBcc: x@y.co").status_code == 422

    def test_an_unknown_holiday(self, client, db, admin):
        body = {**TEXT, "send_at": DUE.isoformat(), "holiday_day": str(DAY)}
        assert client.put(f"{URL}/pesach", json=body, headers=admin).status_code == 404

    @pytest.mark.parametrize("action", ["put", "cancel"])
    def test_loses_to_a_run_that_claimed_first(
        self, client, db, admin, monkeypatch, action
    ):
        """The job claims between the read and the write: an email that is
        going out is not marked as something else."""
        _fruit_page(db)
        auto.ensure_auto_campaigns(db, now=JOB_TIME)
        row_id = _rows(db)[0].id
        real = admin_svc.season_row

        def read_then_claim(session, key, day):
            found = real(session, key, day)
            with SessionLocal() as other:
                svc._claim_campaign(other, row_id, DUE)
            return found

        monkeypatch.setattr(admin_svc, "season_row", read_then_claim)
        if action == "put":
            r = _put(client, admin)
        else:
            r = _press(client, admin, "cancel")
        assert r.status_code == 409
        assert r.json()["detail"]["code"] == "campaign_already_sent"
        assert _rows(db)[0].status == "sending"


class TestCancel:
    def test_cancel_before_the_row_exists_stops_the_calendar(
        self, client, db, admin, sent
    ):
        _fruit_page(db)
        _subscriber(db)
        r = _press(client, admin, "cancel")
        assert r.json()["state"] == "cancelled"
        assert auto.ensure_auto_campaigns(db, now=JOB_TIME) == 0
        svc.send_due(db, now=svc.expected_send(DUE))
        assert sent == []

    def test_restore_brings_back_the_same_email(self, client, db, admin, sent):
        _fruit_page(db)
        _subscriber(db)
        _put(client, admin)
        _press(client, admin, "cancel")
        r = _press(client, admin, "restore")
        assert r.json()["state"] == "scheduled"
        assert r.json()["subject"] == TEXT["subject"]
        svc.send_due(db, now=svc.expected_send(DUE))
        assert len(sent) == 1

    def test_pressing_twice_changes_nothing(self, client, db, admin):
        for path in ("cancel", "cancel", "restore", "restore"):
            assert _press(client, admin, path).status_code == 200
        assert [r.status for r in _rows(db)] == ["approved"]

    def test_a_cancelled_email_is_restored_before_it_is_changed(
        self, client, db, admin
    ):
        _press(client, admin, "cancel")
        r = _put(client, admin)
        assert r.status_code == 409
        assert r.json()["detail"]["code"] == "campaign_cancelled"

    def test_restore_after_its_time_is_refused(self, client, db, admin, monkeypatch):
        _press(client, admin, "cancel")
        monkeypatch.setattr(admin_svc, "utc_now", lambda: DUE + timedelta(hours=49))
        assert _one(client, admin)["state"] == "missed"  # no button that must fail
        r = _press(client, admin, "restore")
        assert r.json()["detail"]["code"] == "campaign_send_at_past"

    def test_restore_with_no_run_left_is_refused(self, client, db, admin, monkeypatch):
        """Under 48 hours have passed, but the job runs again only after them."""
        _press(client, admin, "cancel", "purim", PURIM)
        evening = datetime(2027, 3, 17, 18, 0, tzinfo=UTC)
        monkeypatch.setattr(admin_svc, "utc_now", lambda: evening)
        assert _one(client, admin, "purim")["state"] == "missed"
        r = _press(client, admin, "restore", "purim", PURIM)
        assert r.json()["detail"]["code"] == "campaign_send_at_past"

    def test_a_held_email_never_shows_a_time_that_passed(
        self, client, db, admin, monkeypatch
    ):
        _fruit_page(db)
        auto.ensure_auto_campaigns(db, now=JOB_TIME)
        noon = datetime(2027, 1, 17, 10, 30, tzinfo=UTC)
        monkeypatch.setattr(admin_svc, "utc_now", lambda: noon)
        shown = _iso(_one(client, admin)["expected_at"])
        assert shown == noon + timedelta(minutes=35)


@pytest.mark.parametrize("written", [False, True])
@pytest.mark.parametrize("action", ["put", "cancel", "restore"])
def test_a_card_from_last_season_changes_nothing(
    client, db, admin, monkeypatch, action, written
):
    """The card was read before Tu Bishvat 2027 and pressed after it, when the
    next one is a year away: refused, and the 2028 email stays as it was."""
    shown = _one(client, admin)["holiday_day"]
    after = datetime(2027, 1, 23, 22, 1, tzinfo=UTC)  # 00:01 on the 24th in Israel
    monkeypatch.setattr(admin_svc, "utc_now", lambda: after)
    following = date.fromisoformat(_one(client, admin)["holiday_day"])
    assert following.year == 2028
    if written:
        email = auto.automatic_campaign(admin_svc._holiday(KEY), following)
        status = "cancelled" if action == "restore" else "approved"
        db.add(HolidayCampaign(**email, status=status))
        db.commit()

    def state():
        return [(r.status, r.subject, r.send_at, r.approved_by) for r in _rows(db)]

    before = state()
    if action == "put":
        send_at = datetime(following.year, 2, 1, 8, 0, tzinfo=UTC).isoformat()
        r = _put(client, admin, holiday_day=shown, send_at=send_at)
    else:
        r = _press(client, admin, action, day=shown)
    assert r.status_code == 409
    assert r.json()["detail"]["code"] == "campaign_season_changed"
    assert state() == before
    assert len(before) == int(written)


def test_on_the_holiday_itself_it_is_still_this_season(client, db, admin, monkeypatch):
    last = datetime(2027, 1, 23, 21, 59, tzinfo=UTC)
    monkeypatch.setattr(admin_svc, "utc_now", lambda: last)
    assert _press(client, admin, "cancel").status_code == 200


def test_a_write_must_name_its_season(client, db, admin):
    assert client.post(f"{URL}/{KEY}/cancel", headers=admin).status_code == 422
    assert client.post(f"{URL}/{KEY}/restore", headers=admin).status_code == 422
    body = {**TEXT, "send_at": DUE.isoformat()}
    assert client.put(f"{URL}/{KEY}", json=body, headers=admin).status_code == 422


def test_two_writers_at_once_leave_one_row(db):
    """The job and an admin write the same season's row at the same moment.
    The lock lets the second see the first's row; without it there are two."""
    first, second = SessionLocal(), SessionLocal()
    try:
        auto.lock_season(first, KEY)
        assert auto.season_row(first, KEY, DAY) is None
        done = threading.Event()

        def cancel():
            admin_svc.cancel(second, KEY, DAY, now=JOB_TIME)
            done.set()

        thread = threading.Thread(target=cancel)
        thread.start()
        assert not done.wait(0.5)  # it waits for the first writer
        email = auto.automatic_campaign(admin_svc._holiday(KEY), DAY)
        first.add(HolidayCampaign(**email, status="approved"))
        first.commit()
        thread.join(5)
        assert [r.status for r in _rows(db)] == ["cancelled"]
    finally:
        first.close()
        second.close()


def test_the_shown_hours_are_the_jobs_hours():
    minute, hours, *_ = job.CAMPAIGN_CRON.split()
    assert int(minute) == svc.RUN_MINUTE
    assert hours == f"{svc.RUN_HOURS[0]}-{svc.RUN_HOURS[-1]}"
