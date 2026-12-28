# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3506 PR)
"""
Module:   unanswered_topics (service)
Purpose:  «שאלות שהעוזרת לא ידעה לענות עליהן» (MEH-3506): the chat's model
          marks a question about one business that its page does not answer
          with a topic from a closed list; the topic is counted per business
          and month, and the owner sees the topic and the count next to the
          form where the answer is written.
Touches:  DB table producer_unanswered_topics_monthly (upsert, delete, read);
          the rate limiter's store (one count a day per visitor and topic).
Does NOT: store the question, the visitor or the answer. A topic outside the
          list is dropped, so text a visitor types can never land here.
          Accepted risk: a visitor can ask on purpose, many times; one address
          counts once a day per topic, and only that business's owner sees it.
Related:  app/routers/chat.py (asks for the marker, strips it, records) ·
          app/services/producer_faqs.py attach_faqs (the owner's list) ·
          app/routers/producer_faqs.py create_my_faq (an answer clears its
          topic) · app/services/search_terms.py (the same monthly shape).
History:  MEH-3506 (creation).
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

# The marker as the model may really write it: bold, doubled, spaced, with a
# direction mark, without its brackets, cut by the token cap. The visitor never
# sees any of them; without brackets only a key of the list counts as one.
_JUNK = r"[\s*`_\u200e\u200f\u202a-\u202e\u2066-\u2069]*"
_WRAP = _JUNK.replace(r"\s", "", 1)
_MARKER = re.compile(
    rf"{_WRAP}\[(?:{_JUNK}\[)?{_JUNK}topics?(?![a-z])[^\]\n]*(?:{_JUNK}\])*{_WRAP}"
    rf"|{_JUNK}\btopics?{_JUNK}[:=]{_JUNK}(?:{'|'.join(TOPICS)})\b{_JUNK}"
    rf"|{_JUNK}\[(?:{_JUNK}\[)?{_JUNK}(?:t|to|top|topi)?\s*$",
    re.IGNORECASE,
)
_KEY = re.compile(r"topics?[^a-z]*([a-z]+(?:_[a-z]+)*)", re.IGNORECASE)

DAILY_PER_VISITOR = "1/day"
# The owner sees this month and the two before it.
WINDOW_MONTHS = 3


def split_marker(reply: str) -> tuple[str, str | None]:
    """The reply without the marker, and its topic when it is on the list."""
    found = _MARKER.search(reply or "")
    if not found:
        return reply, None
    key = _KEY.search(found.group(0))
    topic = key.group(1).lower() if key else None
    return _MARKER.sub("", reply).strip(), topic if topic in TOPICS else None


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
