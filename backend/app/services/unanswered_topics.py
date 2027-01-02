# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3506 PR)
"""
Module:   unanswered_topics (service)
Purpose:  «שאלות שהעוזרת לא ידעה לענות עליהן» (MEH-3506): the chat's model
          marks a question about one business that its page does not answer
          with a topic from a closed list; the topic is counted per business
          and month, and the owner sees the topic and the count next to the
          form where the answer is written. MEH-4821: the same for a question
          about the site itself, counted per month for the admin.
Touches:  DB tables producer_unanswered_topics_monthly (upsert, delete, read)
          and site_unanswered_topics_monthly (upsert, read);
          the rate limiter's store (one count a day per visitor and topic).
Does NOT: store the question, the visitor or the answer. A topic outside the
          list is dropped, so text a visitor types can never land here.
          Accepted risk: a visitor can ask on purpose, many times; one address
          counts once a day per topic, and only that business's owner sees it, or
          the admin for a question about the site. A question about the site
          asked while the chat is about one business is not counted.
Related:  app/routers/chat.py (asks for the marker, strips it, records) ·
          app/services/producer_faqs.py attach_faqs (the owner's list) ·
          app/routers/producer_faqs.py create_my_faq (an answer clears its
          topic) · app/services/search_terms.py (the same monthly shape) ·
          app/services/admin_dashboard.py (`assistant_misses`).
History:  MEH-3506 (creation); MEH-4821 (the site's own topics).
"""

from __future__ import annotations

import logging
import re
from datetime import date
from typing import Any, Literal, get_args

from sqlalchemy import delete, func
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.models.unanswered_topics import ProducerUnansweredTopicMonthly as TopicRow
from app.models.unanswered_topics import SiteUnansweredTopicMonthly as SiteTopicRow
from app.utils.clock import israel_today

logger = logging.getLogger(__name__)

# Only topics with no field of their own on the page: kashrut, prices, hours,
# delivery and allergens have one, and the dashboard's «שאלות שלקוחות שואלים»
# already asks the owner to fill it (services/customer_questions.py).
Topic = Literal[
    "parking",
    "event_orders",
    "custom_orders",
    "gift_wrap",
    "visits",
    "raw_materials",
    "how_made",
    "freezing_serving",
    "order_changes",
    "business_sales",
]
# What the model reads. The words the owner reads are in messages/*.json,
# dashboard.producer.faq.topics.<key>.
TOPICS: dict[str, str] = {
    "parking": "חניה",
    "event_orders": "הזמנה לאירוע או בכמות גדולה",
    "custom_orders": "התאמה אישית של הזמנה, למשל כיתוב על עוגה או ויתור על מרכיב",
    "gift_wrap": "אריזת מתנה",
    "visits": "ביקור, סיור או טעימות במקום",
    "raw_materials": "מאיפה חומרי הגלם",
    "how_made": "איך מכינים או מגדלים",
    "freezing_serving": "הקפאה, חימום והגשה",
    "order_changes": "שינוי או ביטול של הזמנה",
    "business_sales": "מכירה לעסקים, למסעדות ולחנויות",
}
assert set(TOPICS) == set(get_args(Topic))

PROMPT = (
    "רק אם אמרת שהתשובה לא כתובה בעמוד, והשאלה האחרונה היא על בית העסק הזה "
    "ועל אחד הנושאים האלה: "
    + "; ".join(f"{key} = {label}" for key, label in TOPICS.items())
    + ". הוסיפי אחרי התשובה, בשורה נפרדת, את המפתח של הנושא בצורה "
    "[[topic:parking]]. נושא אחד לכל היותר. השורה הזאת לא מוצגת למבקר, אז אל "
    "תזכירי אותה. בכל מקרה אחר אל תוסיפי אותה."
)

_BAGS = " או סלי הפתעה"
# MEH-4821: what the assistant could not answer about the site, for the admin.
# The words she reads are in messages, admin.analytics.assistant_topics.<key>.
SITE_TOPICS: dict[str, str] = {
    "account": "כניסה לחשבון, סיסמה או פרטים אישיים",
    "order_problem": "בעיה בהזמנה, בתשלום או בהחזר כספי",
    "delivery": "משלוח או איסוף",
    "find_food": "איפה מוצאים מוצר, סוג אוכל או בית עסק",
    "diet": "אלרגיות, תזונה או כשרות",
    "events": "סדנאות ואירועים",
    "joining": "הצטרפות של בית עסק, רישיון או אישור",
    "business_tools": "ניהול החנות והכלים של בית עסק",
    "costs": "עלויות, עמלה או מנוי",
    "groups_bags": f"קבוצות רכישה{_BAGS}",
    "technical": "תקלה באתר",
    "about_site": "מי אנחנו, פרטיות או תנאים",
    "other": "משהו אחר שקשור לאתר או לאוכל מקומי",
}

_SITE_PROMPT = (
    "רק אם המידע שקיבלת לא עונה על השאלה האחרונה, והיא קשורה לאתר או לאוכל "
    "מקומי, הוסיפי אחרי התשובה, בשורה נפרדת, את המפתח של הנושא שלה בצורה "
    "[[topic:account]]. הנושאים: "
    + "; ".join(f"{key} = {label}" for key, label in SITE_TOPICS.items())
    + ". נושא אחד לכל היותר. השורה הזאת לא מוצגת למבקר, אז אל תזכירי אותה. "
    "אם ענית על השאלה, או שהיא על בית עסק מסוים, או שהיא לא קשורה לאתר או לאוכל "
    "מקומי, אל תוסיפי אותה."
)


def site_prompt(*, bags: bool) -> str:
    """`bags`: a visitor can reach the surprise bags now. When not, the prompt
    never names them (MEH-3004)."""
    return _SITE_PROMPT if bags else _SITE_PROMPT.replace(_BAGS, "")


# The marker as the model may really write it: bold, doubled, spaced, with a
# direction mark, without its brackets, cut by the token cap. The visitor never
# sees any of them. Double square brackets are always a marker. Without any
# brackets, a site key is a plain English word («topic: delivery times»), so it
# counts only where a line ends, and an unknown key only alone on its line.
_JUNK = r"[\s*`_\u200b-\u200f\u202a-\u202e\u2066-\u2069]*"
_WRAP = _JUNK.replace(r"\s", "", 1)
_MARKER = re.compile(
    rf"{_WRAP}\[{_JUNK}\[[^\[\]]{{0,80}}(?:\]{_JUNK})+"
    rf"|{_WRAP}\[(?:{_JUNK}\[)?{_JUNK}topics?(?![a-z])[^\]\n]*(?:{_JUNK}\])*{_WRAP}"
    rf"|{_JUNK}\btopics?{_JUNK}[:=]{_JUNK}(?:{'|'.join(TOPICS)})\b{_JUNK}"
    rf"|{_JUNK}\btopics?{_JUNK}[:=-]{_JUNK}(?:{'|'.join(SITE_TOPICS)}){_WRAP}(?=\n|$)"
    rf"|(?:^|\n){_WRAP}topics?{_WRAP}[ ]*[:=-][ ]*{_WRAP}[a-z_]+{_WRAP}[ ]*(?=\n|$)"
    rf"|{_WRAP}\({_JUNK}topics?{_JUNK}[:=][^)\n]*\){_WRAP}"
    rf"|{_WRAP}\{{\s*[\"']?topics?[\"']?\s*:[^}}\n]*\}}{_WRAP}"
    rf"|{_JUNK}\[(?:{_JUNK}\[)?{_JUNK}(?:t|to|top|topi)?\s*$",
    re.IGNORECASE,
)
_KEY = re.compile(r"(?:topics?[^a-z]*)?([a-z]+(?:_[a-z]+)*)", re.IGNORECASE)

DAILY_PER_VISITOR = "1/day"
# The owner sees this month and the two before it.
WINDOW_MONTHS = 3


def split_marker(reply: str, topics: dict[str, str] = TOPICS) -> tuple[str, str | None]:
    """The reply without the marker, and its topic when it is on the list."""
    found = _MARKER.search(reply or "")
    if not found:
        return reply, None
    key = _KEY.search(found.group(0))
    topic = key.group(1).lower() if key else None
    return _MARKER.sub("", reply).strip(), topic if topic in topics else None


def _month_back(today: date, months_back: int = 0) -> date:
    index = today.year * 12 + today.month - 1 - months_back
    return date(index // 12, index % 12 + 1, 1)


def _first_today(limiter: Any, request: Any, producer_id: Any, topic: str) -> bool:
    """One visitor asking twice is one question. The address stays in the rate
    limiter, where the chat's own limits already keep it, and is not stored
    with the count. When the limiter cannot tell, the question is not counted."""
    from limits import parse as parse_limit

    return bool(
        limiter._limiter.hit(
            parse_limit(DAILY_PER_VISITOR),
            "chat_topic",
            limiter._key_func(request),
            str(producer_id),
            topic,
        )
    )


def record_topic(
    db: Session, limiter: Any, request: Any, producer_id: Any, topic: str
) -> None:
    """Add one to the topic this month. Commits; never raises: a failed count
    must not cost the visitor the answer."""
    try:
        if topic not in TOPICS or not _first_today(
            limiter, request, producer_id, topic
        ):
            return
        stmt = insert(TopicRow).values(
            producer_id=producer_id,
            month=_month_back(israel_today()),
            topic=topic,
            asked=1,
        )
        db.execute(
            stmt.on_conflict_do_update(
                index_elements=["producer_id", "month", "topic"],
                set_={"asked": TopicRow.asked + 1, "updated_at": func.now()},
            )
        )
        db.commit()
    except Exception as e:  # noqa: BLE001 — telemetry is fail-open by design
        logger.warning("unanswered topic not counted: %s", e)
        db.rollback()


def record_site_topic(db: Session, limiter: Any, request: Any, topic: str) -> None:
    """The same count for a question about the site. Commits; never raises."""
    try:
        if topic not in SITE_TOPICS or not _first_today(
            limiter, request, "site", topic
        ):
            return
        stmt = insert(SiteTopicRow).values(
            month=_month_back(israel_today()), topic=topic, asked=1
        )
        db.execute(
            stmt.on_conflict_do_update(
                index_elements=["month", "topic"],
                set_={"asked": SiteTopicRow.asked + 1, "updated_at": func.now()},
            )
        )
        db.commit()
    except Exception as e:  # noqa: BLE001 — telemetry is fail-open by design
        logger.warning("site topic not counted: %s", type(e).__name__)
        db.rollback()


def site_topics(db: Session, today: date | None = None) -> list[dict[str, Any]]:
    """The site's topics of the last WINDOW_MONTHS, most asked first."""
    since = _month_back(today or israel_today(), WINDOW_MONTHS - 1)
    total = func.sum(SiteTopicRow.asked)
    rows = (
        db.query(SiteTopicRow.topic, total)
        .filter(SiteTopicRow.month >= since, SiteTopicRow.topic.in_(SITE_TOPICS))
        .group_by(SiteTopicRow.topic)
        .order_by(total.desc(), SiteTopicRow.topic)
    )
    return [{"topic": topic, "asked": int(asked)} for topic, asked in rows]


def topics_of(
    db: Session, producer_id: Any, today: date | None = None
) -> list[dict[str, Any]]:
    """The topics of the last WINDOW_MONTHS, most asked first."""
    since = _month_back(today or israel_today(), WINDOW_MONTHS - 1)
    total = func.sum(TopicRow.asked)
    rows = (
        db.query(TopicRow.topic, total)
        .filter(
            TopicRow.producer_id == producer_id,
            TopicRow.month >= since,
            TopicRow.topic.in_(TOPICS),
        )
        .group_by(TopicRow.topic)
        .order_by(total.desc(), TopicRow.topic)
    )
    return [{"topic": topic, "asked": int(asked)} for topic, asked in rows]


def clear_topic(db: Session, producer_id: Any, topic: str) -> None:
    """The owner answered it: forget its count. No commit, it rides the
    caller's transaction. Asked again and still not answered → counted anew."""
    db.execute(
        delete(TopicRow).where(
            TopicRow.producer_id == producer_id, TopicRow.topic == topic
        )
    )
