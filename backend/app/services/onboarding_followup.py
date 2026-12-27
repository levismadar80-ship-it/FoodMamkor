"""
Module:   onboarding_followup
Purpose:  Daily-scheduler entry point for the 4 onboarding follow-up emails
          (Day 2 / 5 / 10 / 30 after producer registration). Picks the
          licensed-vs-unlicensed variant for Email 5 based on the producer's
          self-supplied license number + admin-approved status.
Touches:  reads producers + users via SQLAlchemy Session; writes per-step
          `email_followup_{2,3,4,5}_sent_at` timestamps on the producer row;
          dispatches via app.services.email.send_email (Resend, fail-open).
Does NOT: hold the scheduler instance (that lives in app.startup); decide
          when "due" means (the scheduler trigger does — daily 10:00 UTC);
          touch the MEH-287 welcome path (_send_welcome_email /
          notify_producer_registered are anchors and stay frozen).
Related:  backend/app/services/email.py:22 (send_email fail-open contract),
          backend/app/services/auth_emails.py:134 (send_welcome_email anchor —
          do not modify), backend/alembic/versions/20260516_1036_b504e4be4225_
          meh_539_add_followup_email_tracking.py (the 4 timestamp columns +
          idx_producers_created_at this module relies on).
History:  MEH-539 (creation, 2026-05-16) — Phase 2C of MEH-615; MEH-3840
          (Email 5: no promise of future materials, the last 30 days' numbers).
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Tuple

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import settings
from app.market import MARKET  # MEH-4443
from app.models.models import Producer
from app.services.business_owner import owner_account
from app.services import onboarding_day30_numbers as day30
from app.services.email import send_email
from app.services import owner_email_prefs as prefs
from app.services.sanitization import first_name_of

logger = logging.getLogger(__name__)


# MEH-1242: the site-domain constant the emails import; since MEH-4443 it is an
# alias of MARKET.site_domain (app/market.py). The public web domain is
# mehamakor.co.il (matches the frontend SITE_URL default,
# frontend/lib/env.client.js). The email signatures below resolve their domain
# from here via {site_domain} instead of hardcoding the literal 5×.
# (mehamakor.online is the staging alias — never the public-facing address.)
SITE_DOMAIN = MARKET.site_domain


# MEH-1587: the ONLY Producer.status that may enter the onboarding sequence.
# The four bodies below are written in Sapir's first person and assume a
# reviewed, published business ("I went over your profile and everything
# looks good" :213; "if your profile is active" :137 — English paraphrases
# of the Hebrew copy at those lines). Before this filter the candidate query gated
# on created_at + NULL-column only, so a REJECTED business received the full
# 30-day coaching sequence — a founder-credibility failure, not a copy bug.
#
# Producer.status is a free String(20) (models.py:72) with no enum and no DB
# CHECK constraint; the authoritative enumeration is the admin filter pattern
# in routers/admin.py's list_producers — draft | pending | approved |
# rejected | inactive. Equality against this constant admits one of the five, so
# a status added later is excluded by default (fail-closed) rather than
# silently opted into a first-person email.
#
# DO NOT widen this to an IN(...) list without Sapir's sign-off — what a
# pending business receives on day 2/5/10 is an open product question
# (MEH-1587 §8), not an implementation detail.
_ELIGIBLE_STATUS = "approved"

# MEH-539: step → (days_old threshold, Producer column attribute name).
# Column is by step number (the 2nd / 3rd / 4th / 5th email of the sequence),
# the days-old number is the wait window. See migration b504e4be4225.
_FOLLOWUP_STEPS: list[tuple[int, int, str]] = [
    (2, 2, "email_followup_2_sent_at"),
    (3, 5, "email_followup_3_sent_at"),
    (4, 10, "email_followup_4_sent_at"),
    (5, 30, "email_followup_5_sent_at"),
]

# Notifications audit 10/12: the least time between two steps of the series.
# 44 h, not 48: the stamp lands seconds after the daily tick, so 48 h would
# make «two days later» fail by those seconds and wait a third day.
STEP_GAP = timedelta(hours=44)


# ---------- email bodies (Hebrew, approved 16-May-2026 — Drive folder
# 19yWq0iuNgxr59JHRGUV5KPGTh0LpMzKE, Phase 1 of MEH-539; MEH-4467, 24-Dec-2026:
# a few lines reworded so they also fit a business that only hosts workshops) ----------

_EMAIL_2_SUBJECT = "הסיפור שלכם הוא מה שמבדיל אתכם"
_EMAIL_2_BODY = """\
{greeting}

יש משהו אחד שחשוב לנו לדבר עליו לפני שאתם ממלאים את שאר הפרטים: הסיפור.

באתרי אוכל אחרים, השדה «תיאור העסק» הוא בדרך כלל מקום לרשימת מוצרים. במהמקור זה המקום שבו מי שנכנסו לחנות שלכם מחליטים אם להמשיך לקרוא או לסגור את הטאב. הסיפור הוא הכותרת.

לכן הכנו 3 שאלות לפני שכותבים:

1. למה התחלתם?
מה גרם לכם לבחור דווקא את זה? גבינה? אפייה? סדנאות? תנו לקוראים להבין את הרגע הראשון.

2. מה מיוחד אצלכם?
לא יחסית למתחרים. יחסית לעסק הממוצע בקטגוריה. אם אתם אופים לחם, מה הופך את הלחם שלכם לשונה מ-10 מאפיות הלחם הבאות באתר?

3. מי הלקוחות שלכם?
לא «כולם». חשבו על לקוח אחד שקנה מכם או היה אצלכם לאחרונה. אליו אתם כותבים.

---

טיפ אחד שעוזר: קראו בקול. אם זה נשמע כמו פרסומת של רשת, תתחילו מחדש. אם זה נשמע כמו משהו שאתם מספרים לחברים, אתם בדרך הנכונה.

אורך מומלץ: בערך 100 מילים, ועד 750 תווים.

---

רוצים דוגמאות לפני ואחרי?
המדריך המלא: איך לכתוב סיפור טוב על העסק.

לקריאת המדריך:
{frontend_url}/about/for-businesses/guides/business-story

החודש הראשון הוא הכי חשוב. משהו לא מסתדר? עונים למייל הזה ונעזור.

צוות מהמקור
"""

_EMAIL_3_SUBJECT = "תמונות טובות בלי מצלמה ובלי סטודיו"
_EMAIL_3_BODY = """\
{greeting}

עברו כמה ימים. בינתיים, תמונה אחת או שתיים יותר משכנעות מ-100 מילים. ובמהמקור, התמונה הראשונה היא הרגע שבו מחליטים אם להישאר בחנות שלכם.

הנה האמת על תמונות טובות: לא צריך מצלמה מקצועית. הטלפון מספיק. מה שכן צריך זה אור טבעי וקצת כוונה.

1. אור טבעי בלבד. בלי פלאש.
העמידו את המוצר ליד חלון, לא מתחתיו. הזמן הכי טוב: שעת בוקר (9:00–11:00) או אחה"צ מאוחר (15:00–17:00). נורת התקרה? כבו אותה. בצהריים, בשמש ישירה, חכו. היא יוצרת צללים קשים. מעבירים סדנה? צלמו אותה באור יום.

2. אנשים, לא רק מוצרים.
התמונה החזקה ביותר בחנות היא תמונה שרואים בה אתכם, עם המוצרים בידיים או באמצע סדנה. תצטלמו בעבודה, לא בפורטרט במשרד. ידיים שלשות בצק. אופה ליד התנור. מנחה בין המשתתפים. חקלאי בשדה. אנשים קונים מאנשים.

3. תהליך, לא רק תוצאה.
ידיים בקמח. ענבים שנקטפים. גבינה שיוצקים לתבנית. תהליך = שקיפות = אמון.

4. סביבה: תחושת המקום.
המקום שלכם הוא חלק מהסיפור. נוף מהשדה, חזית של המאפייה, חצר הרפת בבוקר, שולחן עץ ישן עם המוצרים. אם זה משק בגליל, שיראו את הגליל.

5. אל תפילטרו יותר מדי.
תיקון עדין של בהירות וניגודיות זה בסדר. פילטרים חזקים שמשנים את הצבעים, לא. שינוי בצבע של המוצר יאכזב את מי שיקבל אותו. מה שרואים בתמונה זה מה שמקבלים.

---

טיפ סודי: צלמו 20 תמונות לכל מוצר או סדנה. בחרו 3. תמיד תקבלו תמונה אחת ש"עובדת" בלי לדעת מראש למה.

רוצים לראות דוגמאות של תמונות שעובדות ושלא?
המדריך המלא: איך לצלם את המוצרים בטלפון.

לקריאת המדריך:
{frontend_url}/about/for-businesses/guides/product-photography

צוות מהמקור
"""

_EMAIL_4_SUBJECT = "איך לא לפספס את ההודעה הראשונה"
_EMAIL_4_BODY = """\
{greeting}

אם החנות שלכם באוויר, כנראה כבר התחילו להגיע הודעות. או יגיעו בקרוב.

הנה האמת על הודעה ראשונה מלקוחות חדשים: זמן התגובה משנה יותר מהתשובה עצמה.

מי שכותב לכם בערב ולא מקבל תשובה עד הצהריים של מחרת כבר מחפש במקום אחר, פשוט כי הוא לא יודע שאתם עוד שם.

5 טיפים שעובדים:

1. ארבע שעות. זה הסף.
לא חייבים לענות מיד, יש לכם עסק לנהל. אבל בתוך 4 שעות בשעות העבודה, תענו משהו. אפילו «היי, ראיתי. אענה בפירוט הערב.» זה מספיק כדי לא לאבד את מי שפנה.

2. אחרי שעות העבודה, הגדירו ציפיות.
אם הודעה הגיעה ב-22:00, אל תרגישו חובה לענות מיד. אבל שורה אחת בבוקר: «בוקר טוב! ראיתי את ההודעה שלך אתמול בלילה. עונה עכשיו בפירוט.» משנה הכל.

3. אישי מנצח תבנית מוכנה. אבל לא לגמרי.
תשובה מוכנה מראש לגמרי משאירה רושם של «פנו לשירות לקוחות». תשובה מאולתרת לגמרי לוקחת לכם 10 דקות לכל הודעה. השילוב: פתיחה אישית («היי דנה, תודה שפנית!»), גוף ההודעה בתבנית, סגירה אישית («מחכה להזמנה שלך, כתבי כשנוח לך»).

4. שאלו לפני שאתם מספרים.
מגיעה הודעה: «יש לכם גבינות?». לפני שאתם שולחים את כל הקטלוג, תשאלו: «כן! בשביל ארוחת ערב לזוג, או אירוח לקבוצה? יש לי המלצות שונות לכל אחד.» כך השיחה רק מתחילה.

5. שיחה לא חייבת להסתיים במכירה.
לפעמים שואלים ולא קונים. זה בסדר. תשובה טובה היום = הזמנה בעוד 3 חודשים.

---

טיפ אחרון: שמרו 5–10 תבניות תגובה. «מחירון מלא», «זמני אספקה», «מועדי סדנאות», «תשלום». זה חוסך שעות.

רוצים דוגמאות של הודעות טובות ופחות טובות?
המדריך המלא: איך להגיב להודעות שמגיעות אליכם.

לקריאת המדריך:
{frontend_url}/about/for-businesses/guides/customer-messages

צוות מהמקור
"""

# MEH-3840: «+ מה הלאה» and its paragraph promised materials no email sends;
# the question «קיבלתם הודעות ראשונות?» is answered by {numbers} instead.
_EMAIL_5A_SUBJECT = "חודש איתנו: סיכום קצר"
_EMAIL_5A_BODY = """\
{greeting}

עבר חודש, ורצינו להגיד תודה.

בתי עסק כמוכם הם הסיבה שמהמקור קיימת.

{numbers}איך הצד שלכם נראה?
מה עובד אצלכם ומה פחות? ספרו לנו בתשובה למייל הזה. כל מייל נקרא.

---

שלושה דברים פשוטים שמחזקים נוכחות:

1. תמונה חדשה, כשיש.
לא צריך צילומים מקצועיים: תמונה מתהליך ההכנה, מיום העבודה או מהמוצר העונתי החדש.

2. להוסיף לתיאור מה חדש.
מה חדש בעסק החודש? מוצר עונתי? סדנה חדשה? שוק חדש שאתם מגיעים אליו? עדכון קטן מספר שאתם פעילים.

3. ביקורת אמיתית אחת.
אם יש לקוחות מרוצים, בקשו מהם משפט קצר עם שם פרטי. ביקורת אחת אמיתית עם סיפור > 50 ביקורות «5 כוכבים» אנונימיות. (במהמקור אין דירוגים אנונימיים. לכל ביקורת יש שם וסיפור.)

---

תודה שבחרתם להצטרף. זה אומר לנו הרבה.

צוות מהמקור
"""

# MEH-2296: rewritten for ADR-022 (two-tier licensing). Variant B goes to an
# APPROVED, live business with no license number on file — under the
# declared tier that business is already published, so the old wording
# ("the profile is waiting", "we only show licensed businesses", "we'll
# remove your details") was false and read as a threat. The badge is an
# add-on, never a condition. Copy approved verbatim by Sapir, 22/10/2026.
_EMAIL_5B_SUBJECT = "חודש איתנו, ויש תג שמחכה לעסק"
_EMAIL_5B_BODY = """\
{greeting}

חודש שהחנות שלכם באוויר. תודה.

{numbers}דבר אחד שעוד לא עשינו: תג «מאומת». הוא מופיע ליד שם העסק ואומר ללקוחות שבדקנו רישיון או פטור, ומתי. התג בחינם.

כדי לקבל אותו:
• רישיון ייצור, רישיון עסק או אישור פטור (PDF / תמונה ברורה)
• בתגובה למייל הזה, או דרך לוח הבקרה

אין מסמך כזה? החנות שלכם נשארת בדיוק כמו שהיא. התג הוא תוספת, לא תנאי. ואם אתם בתהליך רישוי, כתבו לנו ונעלה אותו כשיגיע.

לא בטוחים אם צריכים רישיון, או איזה? כתבו לנו בכמה מילים מה אתם מוכרים, ונכוון אתכם.

צוות מהמקור
"""


# ---------- helpers ----------


def _greeting(first_name: str) -> str:
    """Build the opening Hebrew greeting line ("Hi X,"). Falls back to the
    bare greeting ("Hi,") when the user has no parseable first name
    (User.name None/empty/whitespace-only)."""
    return f"היי {first_name}," if first_name else "היי,"


def _is_licensed(producer: Producer) -> bool:
    """MEH-539 Email-5 variant predicate (Phase 2A.5 approach + user override
    in Phase 2C prompt): producer is treated as "licensed" only when
    admin-approved AND a non-blank license number was supplied. Whitespace-only
    license values count as "not supplied" — same normalisation as
    backend/app/services/license_validation.py:30."""
    # MEH-1587: unreachable in the scheduler path — send_due_followups' query
    # already admits only _ELIGIBLE_STATUS ("approved"), so this branch cannot
    # fire from there. Kept deliberately: this predicate is BODY selection
    # (5A vs 5B), not the eligibility gate, and it must stay correct if called
    # directly or from a future caller that doesn't pre-filter.
    # DO NOT read this as the status gate — the real one is in the candidate
    # query in send_due_followups.
    if producer.status != "approved":
        return False
    pln = (producer.producer_license_number or "").strip()
    return bool(pln)


def _build_email(
    step: int, producer: Producer, first_name: str, numbers: str = ""
) -> Tuple[str, str]:
    """Pick (subject, body) for one step. Email 5 branches on _is_licensed;
    `numbers` is its day-30 block (MEH-3840), "" when every number is 0."""
    fmt = {
        "greeting": _greeting(first_name),
        "numbers": numbers,
        "frontend_url": settings.frontend_url,
        "site_domain": SITE_DOMAIN,
    }
    if step == 2:
        return _EMAIL_2_SUBJECT, _EMAIL_2_BODY.format(**fmt)
    if step == 3:
        return _EMAIL_3_SUBJECT, _EMAIL_3_BODY.format(**fmt)
    if step == 4:
        return _EMAIL_4_SUBJECT, _EMAIL_4_BODY.format(**fmt)
    if step == 5:
        if _is_licensed(producer):
            return _EMAIL_5A_SUBJECT, _EMAIL_5A_BODY.format(**fmt)
        return _EMAIL_5B_SUBJECT, _EMAIL_5B_BODY.format(**fmt)
    raise ValueError(f"unknown follow-up step: {step}")


def _day30_block(db: Session, producer: Producer) -> str:
    """MEH-3840: the numbers block for Email 5. A failure costs the block,
    never the email — it goes out as it read before, and the error is logged."""
    try:
        n = day30.day30_numbers(db, producer.id)  # type: ignore[arg-type]
    except Exception:  # noqa: BLE001 — the numbers are a lead, not the email
        db.rollback()
        logger.warning(
            "[FOLLOWUP] producer_id=%s day-30 numbers failed",
            producer.id,
            exc_info=True,
        )
        return ""
    return day30.day30_block(str(producer.name or ""), n, settings.frontend_url)


# ---------- public entry point ----------


def send_due_followups(db: Session) -> dict[int, int]:
    """Scheduler entry point. For each of the 4 follow-up steps, find every
    APPROVED producer whose registration is older than the step's window AND
    whose `email_followup_N_sent_at` is still NULL, send the corresponding
    email, and stamp the column with `now()`. Returns {step: count_sent}.

    MEH-1587: the status gate (`_ELIGIBLE_STATUS`) is a correctness boundary,
    not an optimisation — the bodies are first-person and assume a reviewed,
    live business. A producer that leaves `approved` mid-sequence (admin.py:331
    toggles approved↔inactive) stops receiving the remaining steps and its
    unsent columns stay NULL, so it resumes if re-approved.

    Per-producer fail-isolation: any exception inside one iteration is logged
    and the loop continues — the daily run never crashes on a bad row.
    Per-producer commit (not batch): if Resend silently drops a delivery the
    column still flips to non-null and we accept that risk (Phase 2A.5).
    """
    counts: dict[int, int] = {2: 0, 3: 0, 4: 0, 5: 0}
    now = datetime.now(timezone.utc)
    # Notifications audit 10/12: no tip goes out on Shabbat or a festival.
    # The stamps stay NULL, so the next weekday's run sends it.
    if prefs.rest_day_today():
        return counts

    previous_column: Any = None
    for step, days_old, column_attr in _FOLLOWUP_STEPS:
        cutoff = now - timedelta(days=days_old)
        column = getattr(Producer, column_attr)
        # Notifications audit 10/12: the steps go out in order and at least
        # STEP_GAP apart. Before, a business approved after a month in review
        # was past every window at once and got all four emails the same day.
        in_order: list[Any] = (
            [previous_column.isnot(None), previous_column <= now - STEP_GAP]
            if previous_column is not None
            else []
        )
        previous_column = column
        candidates = (
            db.query(Producer)
            .filter(
                Producer.status == _ELIGIBLE_STATUS,
                # MEH-2460 (review #3711 F8): the sequence is about products,
                # photos and the catalog — an organizer (ADR-036) sells
                # nothing. Narrows the audience; no copy changes.
                Producer.kind == "producer",
                # MEH-2974 (closed decision 7): the sequence counts from the
                # day the OWNER arrived, not the day the row was created.
                #
                # For a self-registered business those are the same moment and
                # `owner_invite_accepted_at` is NULL, so the COALESCE falls
                # back to `created_at` and the behaviour is byte-identical —
                # that equivalence is the control in
                # tests/test_producer_owner_invite.py::TestOnboardingFollowupClock
                # (`test_a_self_registered_business_is_unchanged`), without
                # which the new-path test could pass because the whole
                # sequence broke.
                #
                # For an admin-built business they are not: Sapir can build the
                # page weeks before its owner ever opens the invite. Keyed on
                # `created_at`, such an owner would receive «עברו כמה ימים»
                # (step 3) and «חודש איתנו» (step 5) on day one — or, worse,
                # the whole sequence would already be past due and she would
                # get all four at once, on the day she arrived.
                func.coalesce(Producer.owner_invite_accepted_at, Producer.created_at)
                <= cutoff,
                column.is_(None),
                *in_order,
            )
            .all()
        )
        for p in candidates:
            try:
                # Stopped «tips», or already mailed today (this tick's earlier
                # step included): wait, unstamped, for a later run.
                if prefs.send_block_reason(p, prefs.TIPS, now) is not None:
                    continue
                user = owner_account(db, p.id)
                if not user or not user.email:
                    continue
                first_name = first_name_of(user.name)  # type: ignore[arg-type]
                numbers = _day30_block(db, p) if step == 5 else ""
                subject, body = _build_email(step, p, first_name, numbers)
                stop_line, stop_headers = prefs.stop_footer(p.id, prefs.TIPS)  # type: ignore[arg-type]
                # MEH-2952: a test business / test owner → dropped and logged.
                send_email(
                    user.email,  # type: ignore[arg-type]
                    subject,
                    f"{body.rstrip()}\n\n{stop_line}\n",
                    test_cause=bool(p.is_test or user.is_test),
                    headers=stop_headers,
                    kind=f"onboarding_{step}",
                )
                setattr(p, column_attr, datetime.now(timezone.utc))
                db.commit()
                counts[step] += 1
                logger.info("[FOLLOWUP] step=%d producer_id=%s sent", step, p.id)
            except Exception as e:  # noqa: BLE001 — fail-open per producer
                db.rollback()
                logger.warning(
                    "[FOLLOWUP] step=%d producer_id=%s failed: %s",
                    step,
                    p.id,
                    e,
                )
                continue

    return counts
