"""MEH-4406: the calendar writes and approves each holiday's campaign by itself
(Sapir 14/12/2026, «אוטומטי עם הסכמה»). Who receives it, the «פרסומת:» prefix,
the rest windows and the 30-day cap stay in send_due (test_meh4210_...).
"""

from datetime import UTC, date, datetime
from uuid import uuid4

from conftest import make_category, make_producer

from app.models.holiday_campaigns import HolidayCampaign
from app.models.models import Category
from app.services import holiday_campaign_auto as auto

# Tu Bishvat 5787 = Saturday 23/01/2027; its email is due Saturday 16/01 10:00
# Israel (08:00 UTC). Each NOW is 10:05 Israel on the named day.
TU_BISHVAT = date(2027, 1, 23)
EIGHT_DAYS_BEFORE = datetime(2027, 1, 15, 8, 5, tzinfo=UTC)
SEVEN_DAYS_BEFORE = datetime(2027, 1, 16, 8, 5, tzinfo=UTC)
TEN_DAYS_BEFORE = datetime(2027, 1, 13, 8, 5, tzinfo=UTC)
FIVE_DAYS_BEFORE = datetime(2027, 1, 18, 8, 5, tzinfo=UTC)


# --- pure: the Hebrew calendar -------------------------------------------------


def test_next_day_matches_the_published_calendar():
    # Checked against hebcal.com for 5787/5788.
    today = date(2026, 12, 14)
    assert auto.next_day("tu_bishvat", today) == date(2027, 1, 23)
    assert auto.next_day("purim", today) == date(2027, 3, 23)  # leap year: Adar II
    assert auto.next_day("shavuot", today) == date(2027, 6, 11)
    assert auto.next_day("rosh_hashana", today) == date(2027, 10, 2)
    assert auto.next_day("sukkot", today) == date(2027, 10, 16)
    # Hanukkah 5787 began on 5/12/2026, so the next one is 5788's.
    assert auto.next_day("chanuka", today) == date(2027, 12, 25)
    # A plain year: Purim 5788 is 14 Adar.
    assert auto.next_day("purim", date(2027, 6, 1)) == date(2028, 3, 12)


def test_the_day_itself_counts_as_next():
    assert auto.next_day("tu_bishvat", TU_BISHVAT) == TU_BISHVAT


def test_send_time_is_a_week_before_at_ten_israel():
    # January: UTC+2. June: UTC+3.
    assert auto.send_at_for(TU_BISHVAT) == datetime(2027, 1, 16, 8, 0, tzinfo=UTC)
    assert auto.send_at_for(date(2027, 6, 11)) == datetime(2027, 6, 4, 7, 0, tzinfo=UTC)


def test_day_text_names_the_weekday_and_month():
    assert auto.day_text(TU_BISHVAT) == "שבת, 23 בינואר"
    assert auto.day_text(date(2027, 3, 23)) == "יום שלישי, 23 במרץ"


def test_the_email_names_the_evening_the_holiday_begins():
    def first_line(key, day):
        holiday = next(h for h in auto.HOLIDAYS if h.key == key)
        return auto.automatic_campaign(holiday, day)["body"].split("\n")[0]

    purim, sukkot = date(2027, 3, 23), date(2026, 9, 26)
    assert first_line("purim", purim) == "החג מתחיל ביום שני, 22 במרץ, בערב."
    # The evening before the 1st falls in the month before; Saturday has no «יום».
    assert first_line("purim", date(2026, 3, 1)) == "החג מתחיל בשבת, 28 בפברואר, בערב."
    assert first_line("sukkot", sukkot) == "החג מתחיל ביום שישי, 25 בספטמבר, בערב."


# --- DB: what gets written ----------------------------------------------------


def _fruit_page(db, count):
    cat = db.query(Category).filter(Category.slug == "fruit").first()
    if cat is None:
        cat = make_category(db, name=f"קטגוריה {uuid4().hex[:6]}")
        cat.slug = "fruit"
        db.commit()
    for i in range(count):
        p = make_producer(db, name=f"מטע {i}", category=cat)
        p.slug = f"biz-{uuid4().hex[:8]}"
    db.commit()


def _rows(db, key="tu_bishvat"):
    return db.query(HolidayCampaign).filter(HolidayCampaign.holiday_key == key).all()


def test_writes_an_approved_campaign_a_week_before(db):
    _fruit_page(db, 3)
    assert auto.ensure_auto_campaigns(db, now=EIGHT_DAYS_BEFORE) == 1
    [row] = _rows(db)
    assert row.status == "approved"
    assert row.approved_by is None
    assert row.send_at == datetime(2027, 1, 16, 8, 0, tzinfo=UTC)
    assert row.cta_path == "/he/producers/holiday/tu-bishvat"
    assert row.subject == "ט״ו בשבט בעוד שבוע: בתי עסק מקומיים לקראת החג"
    assert row.body.startswith("החג מתחיל ביום שישי, 22 בינואר, בערב.\n\n")
    assert "!" not in row.subject + row.body


def test_runs_every_hour_but_writes_once(db):
    _fruit_page(db, 3)
    auto.ensure_auto_campaigns(db, now=EIGHT_DAYS_BEFORE)
    assert auto.ensure_auto_campaigns(db, now=SEVEN_DAYS_BEFORE) == 0
    assert len(_rows(db)) == 1


def test_nothing_too_early_or_too_late(db):
    _fruit_page(db, 3)
    assert auto.ensure_auto_campaigns(db, now=TEN_DAYS_BEFORE) == 0
    assert auto.ensure_auto_campaigns(db, now=FIVE_DAYS_BEFORE) == 0
    assert _rows(db) == []


def test_a_thin_holiday_page_gets_no_email(db):
    _fruit_page(db, 2)
    assert auto.ensure_auto_campaigns(db, now=EIGHT_DAYS_BEFORE) == 0
    assert _rows(db) == []


def test_an_admin_cancel_means_not_this_year(db):
    _fruit_page(db, 3)
    auto.ensure_auto_campaigns(db, now=EIGHT_DAYS_BEFORE)
    [row] = _rows(db)
    row.status = "cancelled"
    db.commit()
    assert auto.ensure_auto_campaigns(db, now=SEVEN_DAYS_BEFORE) == 0
    assert [r.status for r in _rows(db)] == ["cancelled"]


def test_an_admin_campaign_for_the_holiday_wins(db):
    _fruit_page(db, 3)
    db.add(
        HolidayCampaign(
            holiday_key="tu_bishvat",
            subject="נוסח של הצוות",
            body="גוף",
            cta_path="/he",
            send_at=datetime(2027, 1, 12, 9, 0, tzinfo=UTC),
            status="draft",
        )
    )
    db.commit()
    assert auto.ensure_auto_campaigns(db, now=EIGHT_DAYS_BEFORE) == 0
    assert [r.subject for r in _rows(db)] == ["נוסח של הצוות"]


def test_last_years_campaign_does_not_block_this_year(db):
    _fruit_page(db, 3)
    db.add(
        HolidayCampaign(
            holiday_key="tu_bishvat",
            subject="שנה שעברה",
            body="גוף",
            cta_path="/he",
            send_at=datetime(2026, 1, 25, 8, 0, tzinfo=UTC),
            status="sent",
        )
    )
    db.commit()
    assert auto.ensure_auto_campaigns(db, now=EIGHT_DAYS_BEFORE) == 1
