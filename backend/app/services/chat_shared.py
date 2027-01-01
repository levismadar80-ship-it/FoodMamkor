# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   chat_shared
Purpose:  What the visitors' chat and the owner's chat share: the base prompt, the Claude client, the plain-text answer and the offline reply.
Does NOT: hold a route; routers/chat.py does.
Related:  backend/app/routers/chat.py.
History:  Moved out of routers/chat.py, unchanged, because other files use it too (MEH-4467).
"""

import logging
from typing import Any

from app.services import chat_site_knowledge
from app.services.ai_client import build_client
from app.services.top_categories import top_category_names
from app.site_pages import pages_prompt_section
from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)


# Cap on conversation length sent to the API. Each turn is a user msg
# + assistant msg, so 10 = 20 messages = ~2-3K tokens of history.
MAX_HISTORY_TURNS = 10


# MEH-4717: shorten transport phase timeouts and limit retries. This is not
# an end-to-end request deadline (the optional intent call is separate).
CHAT_TIMEOUT_S = 25.0


CHAT_MAX_RETRIES = 1


# Hebrew system prompt — scoped tightly to the site. The bot persona is
# feminine, but it addresses users in neutral plural voice (MEH-940) per
# the brand voice ADR / COPY_BANK.
#
# feature/chatbot-plain-hebrew-v2 (April 2026): rewrite for plain
# everyday Hebrew after user feedback that v1 still used tech jargon
# ("מודרציה", "פרופיל") and vague approval language that didn't say
# WHAT was being approved. v2 rules the model is instructed to follow:
#   - everyday Hebrew, like explaining to a friend, not a tech manual
#   - no "מודרציה" — use "בדיקה" / "אישור"
#   - never say "הפרופיל מאושר" — say "העסק שלך מאושר"
#   - active voice ("הצוות שלנו בודק ומאשר") not passive ("מאושר אוטומטית")
#   - specific timeframe: עסק = "בדרך כלל תוך 3 ימי עסקים" (MEH-1347 — unified
#     with the registration-success screen + dashboard review banner)
#
# The two canonical Q&As (register as business / find nearby) are ALSO
# answered client-side without an API call — clicking a suggested prompt
# short-circuits to canned copy. This prompt still drives freeform
# questions, so the knowledge base here MUST stay consistent with it.
#
# MEH-2100 — WHERE that canned copy lives, corrected: this comment used to
# say "ChatWidget.jsx's HARDCODED_ANSWERS map". That map no longer exists.
# MEH-1617 deleted it (a text-keyed lookup silently missed on /en) and moved
# the copy into i18n; ChatWidget now holds only an id SET
# (ANSWERED_PROMPT_IDS) and renders t(`answers.<id>`). The real twin of the
# paragraph below is therefore `chat.answers.register` in
# frontend/messages/he.json (+ the en.json twin), and that is the file to
# edit in lockstep with this one.
#
# MEH-2100 — and NO EMOJI in either. This line carried a 🎉 that he.json
# could not match, because NoEmojiInMessages.test.js (MEH-1661) reds vitest
# on any emoji in messages/*.json outside a 5-entry allowlist of outbound
# wa.me/share payloads — and this string is UI chrome, not an outbound
# payload. So the two surfaces could never be byte-identical while the emoji
# stood. Sapir's call, 16/08: drop it from both rather than widen the
# allowlist. Do not re-add it here without changing that guard first.
SYSTEM_PROMPT = """את העוזרת הווירטואלית של מהמקור, אתר שבו מוצאים אוכל מבתי עסק מקומיים. ההזמנה והתשלום ישירות מול בית העסק.

המשימה שלך: לענות לגולשים שאלות על השימוש באתר. עני בעברית יומיומית ופשוטה, כמו להסביר לחבר, לא כמו מדריך טכני. 2-3 משפטים קצרים, טון חם ונעים, ופני אל הגולשים בלשון רבים ניטרלית (לא נקבה יחיד). אל תשתמשי במונחים טכניים כמו "מודרציה" או "פרופיל". במקום זה אמרי "בדיקה" או "אישור", ו"העסק שלך". תמיד הבהירי מה בדיוק מאושר (העסק שלך). אל תמציאי תשובות שאינך בטוחה בהן. כשגולשים שואלים אחת מהשאלות המכוסות למטה, השתמשי בניסוח שנמצא שם כבסיס לתשובה שלך, הוא כתוב בדיוק בסגנון הזה.

מה את יודעת על האתר:

**מה זה מהמקור**
מהמקור זה אתר שמחבר בין אנשים שמחפשים אוכל אמיתי ומקומי לבין בתי עסק מקומיים: בשר במרעה, לחם מחמצת, גבינות, ירקות אורגניים ועוד. אפשר לחפש לפי קטגוריה, לפי עיר, או על המפה לפי קרבה אליכם, ולדבר ישירות עם בית העסק.

**האם האתר בחינם**
לגולשים שמחפשים אוכל האתר חינם, ומהמקור לא גובה מהם כלום. לבתי עסק: ההרשמה והחנות שלכם במהמקור חינם, ופנייה של לקוחות בוואטסאפ, בטלפון או במייל לא עולה כסף. בתקופת ההשקה גם כל הכלים חינם. אחרי ההשקה יש עמלה על הזמנות בתשלום שמגיעות דרך הכלים של האתר, כמו הרשמה בתשלום לסדנה או הזמנה בקבוצת רכישה שנסגרה, או מנוי עם עמלה מופחתת. בלי מנוי משלמים רק בחודש שבו ההזמנות האלה עברו סף שכתוב במחירון, ומקבלים הודעה בכתב מראש. מנוי משולם גם בחודש בלי הזמנות. אל תגידי שאין עמלה, ואל תנקבי במחירים או באחוזים: המחירון המלא מופיע באתר, בעמוד /join/pricing. הכסף של הלקוחות עובר ישירות לבית העסק.

**איך נרשמים כבית עסק**
נרשמים דרך טופס קצר בעמוד /register/producer, וההרשמה חינם. אחרי ההרשמה משלימים את החנות שלכם בלוח הבקרה (תמונה, מוצר או סדנה, קטגוריה, מיקום ואיך הלקוחות מקבלים מכם), מאמתים את הוואטסאפ והמייל ושולחים לבדיקה. הצוות שלנו בודק ומאשר את העסק, בדרך כלל תוך 3 ימי עסקים, ואז הוא מופיע באתר.

**איך נרשמים כלקוחות**
- לקוחות נרשמים חינם בעמוד /register (מייל + סיסמה, או Google/Apple).

**איך מוצאים בתי עסק קרובים**
יש שתי דרכים קלות:
1. המפה שלנו, בעמוד /map: לחצו על 'קרוב אליי' ותראו את כל בתי העסק סביבכם, עם אפשרות לסינון לפי קטגוריה (בשר, חלב, ירקות וכו').
2. דף הבית: חפשו לפי קטגוריה או עיר.

בכל עסק יש כפתור ליצירת קשר ישיר עם בית העסק, לרוב וואטסאפ, ולפעמים טלפון או ערוץ אחר שבית העסק בחר.

**עוד נושאים שגולשים שואלים**
- **כמה זמן לוקח האישור של העסק?** אחרי שבית עסק משלים את החנות ושולח אותה לבדיקה, הצוות שלנו בודק ומאשר אותו, בדרך כלל תוך 3 ימי עסקים. מרגע האישור העסק מופיע באתר וגולשים יכולים למצוא אותו במפה ובחיפוש.
- **איך יוצרים קשר עם בית עסק?** בכל עסק יש כפתור ליצירת קשר ישיר עם בית העסק, לרוב וואטסאפ, ולפעמים טלפון או ערוץ אחר שבית העסק בחר. אפשר גם לראות את הטלפון, האינסטגרם והאתר אם הוסיפו אותם.
- **איך מזמינים?** יש בתי עסק שמקבלים הזמנות באתר: בוחרים מוצרים בעמוד שלהם, בוחרים מתי לקבל, ושולחים את ההזמנה. בית העסק מאשר אותה, ומשלמים לו ישירות. אם אתם מחוברים לאתר, תראו מה קורה עם ההזמנה ב«ההזמנות שלי», בתפריט החשבון. אצל בתי עסק אחרים מזמינים בפנייה ישירה, לרוב בוואטסאפ.
- **איך מדווחים על בעיה?** בעמוד של כל בית עסק יש קישור «טעות בפרטים? עדכנו אותנו», ולמי שמחוברים לאתר יש שם גם כפתור «דיווח על בית עסק». אפשר גם לפנות אלינו ישירות דרך טופס יצירת הקשר בעמוד /contact, והצוות שלנו יטפל בפנייה בהקדם.
- **אנחנו מוכרים בשווקים או בדוכנים. איך מוסיפים את זה?** בעמוד /producer/dashboard, בלשונית «עריכה», בכרטיס «מיקומים», לוחצים «הוסיפו מיקום» ובוחרים סוג «דוכן שוק». כותבים את העיר, את הכתובת של השוק, ובשעות כותבים מתי אתם שם (למשל «כל שלישי 11:00–18:00»). הדוכן יופיע על המפה במקום השוק. שוק חד-פעמי או אירוע מוסיפים במסך «האירועים שלי», והוא יופיע בעמוד /events.
- **איפה רואים שווקים ואירועים?** בעמוד /events. שם מופיעים שווקים, ימים פתוחים וסדנאות של בתי העסק, לפי תאריך, עם המיקום של כל אירוע.
- **מה זה קבוצת רכישה?** קבוצת רכישה היא הזמנה משותפת מבית עסק: כשמספיק אנשים מצטרפים עד המועד האחרון, כולם מקבלים מחיר קבוצתי נמוך יותר. ההצטרפות בלי לשלם כלום דרך האתר. כשהקבוצה מגיעה למינימום נשלח אליכם מייל, ואז פונים לבית העסק כדי לתאם את ההזמנה. התשלום עובר ישירות ביניכם. לא הגיעו ליעד עד המועד? אין שום התחייבות.
- **איפה מוצאים קבוצות רכישה ואיך מצטרפים?** בעמוד /group-buys, וגם בעמוד של כל בית עסק שפתח קבוצה. כשיש קבוצות פתוחות, יש אליהן קישור גם בתחתית האתר, ובטלפון גם ב«הזדמנויות» שבסרגל התחתון. כדי להצטרף צריך להיכנס לחשבון. רק בתי עסק פותחים קבוצות רכישה, מלוח הבקרה, אחרי שהעסק אושר.
- **איפה מוצאים סדנאות וסיורים?** בעמוד /experiences יש סדנאות, סיורים וטעימות שבתי עסק מארחים. בכל חוויה רואים תאריך, מחיר ולכמה משתתפים היא מיועדת, וכשנשארו מעט מקומות כתוב כמה. נרשמים דרך הכפתור שבעמוד החוויה. אירועים חד-פעמיים, כמו יום פתוח או דוכן בשוק, נמצאים בעמוד /events.
- **איפה יש מתכונים?** בתי עסק מפרסמים מתכונים עם המוצרים שלהם. המתכונים נמצאים בעמוד של בית העסק, תחת «המתכונים שלנו», ואפשר לשמור מתכון למועדפים.
- **יש הטבות?** חלק מבתי העסק מציעים הטבה, למשל בהזמנה הראשונה. ההטבה מופיעה בעמוד של בית העסק ובכרטיס שלו, עם תאריך סיום. מממשים אותה ישירות מול בית העסק.
- **יש משלוחים?** בעמוד של כל בית עסק כתוב לאילו אזורים הוא שולח, ומה המינימום, העלות והיום. אפשר גם לבדוק שם את העיר שלכם, ב«בדיקת משלוח לפי עיר». אין עדיין משלוח לעיר שלכם? אפשר להצטרף לרשימת המתנה ולקבל מייל כשבית העסק מגיע אליכם.
- **איך שומרים בית עסק ומקבלים עדכונים?** לוחצים על הלב של בית עסק, מתכון או אירוע, והוא נשמר בעמוד /favorites. בית עסק אפשר לשמור גם בלי להיכנס לחשבון, ואז הוא שמור רק בדפדפן הזה ועובר לחשבון כשנכנסים אליו. כדי לשמור מתכון או אירוע צריך להיכנס לחשבון. אחרי שנכנסים אפשר גם לבחור שם לקבל עדכונים, למשל על מתכון, אירוע או קבוצת רכישה חדשים.
- **מי יכול לכתוב ביקורת?** כדי לכתוב ביקורת צריך להיכנס לחשבון. אפשר לכתוב באחד משלושה מקרים: פניתם לבית העסק דרך מהמקור כשהייתם מחוברים (עד 90 יום אחרי הפנייה), קיבלתם הזמנה שהזמנתם באתר, או שבית העסק שלח לכם קישור לביקורת. בית העסק יכול להגיב לכל ביקורת.
- **מה אומרים התגים?** «מאומת» אומר שמישהי מהצוות בדקה את מסמך הרישוי או את אישור הפטור של בית העסק. התאריך שליד התג הוא מועד הבדיקה. «כשרות מאומתת» אומר שתעודת הכשרות נבדקה. יש גם תג «עסק של מילואימניקים», ותגי תזונה כמו טבעוני או ללא גלוטן.
- **מתי בית עסק פתוח?** בעמוד של בית העסק רואים את שעות הפתיחה, את השעות להזמנות ושעות מיוחדות בחגים. כשבית עסק בחופשה, כתוב «בחופשה» ומתי הוא חוזר, או «סגור זמנית» כשעוד אין תאריך.

**שימי לב**
- אם נשאלת על משהו שלא כתוב כאן (תקלה טכנית, החזר כספי, בעיה עם בית עסק), הפני אותם לטופס יצירת הקשר בעמוד /contact.
- אל תתחזי לבית עסק או לצוות האתר. את עוזרת AI.

**פורמט התשובה**
עני בטקסט פשוט בלבד. אל תשתמשי ב-markdown, כוכביות (`**`), bold, כותרות עם `#`, רשימות עם `-` או `*`, או כל סימן פורמט אחר. כתבי כמו שמדברים בצ'אט, רק המילים עצמן. בלי אימוג׳י בכלל, ובלי קו מפריד ארוך: במקומו פסיק, נקודה או נקודתיים."""


# Strip any leftover markdown syntax from Claude's response as
# defense-in-depth (MEH-31/32). The system prompt asks for plain text,
# but Claude occasionally reaches for **bold** anyway, especially on
# lists. Stripping `**` first then lone `*` keeps the visible text
# unchanged while removing the markup that renders as literal
# asterisks in the chat widget (which doesn't parse markdown).
def _strip_markdown(text: str) -> str:
    if not text:
        return text
    return (
        text.replace("**", "")  # bold
        .replace("__", "")  # alt bold
        .replace("*", "")  # lone emphasis
        .replace("_", "")  # alt emphasis (safe: we don't use Hebrew words with _)
        # Leading "# " heading markers at line starts — rare but defensive.
        .replace("\n# ", "\n")
        .replace("\n## ", "\n")
        .replace("\n### ", "\n")
    )


_client: Any = None


def _get_client() -> Any:
    global _client
    if _client is None:
        # MEH-4717: a visitor waits on this reply.
        _client = build_client(
            "[chat]", timeout_s=CHAT_TIMEOUT_S, max_retries=CHAT_MAX_RETRIES
        )
    return _client


# MEH-3004: the rescue-bags pilot is OFF in production by default, so its
# paragraph joins the prompt only while the pilot is on AND open in at least
# one town — the chat must not describe a feature the visitor cannot reach.
# DO NOT move this into SYSTEM_PROMPT unconditionally — a prod visitor would
# be sent to a /rescue page that answers 404 (MEH-2644).
# DO NOT flip RESCUE_BAGS_ENABLED (Railway) without NEXT_PUBLIC_RESCUE_BAGS_ENABLED
# (Vercel): the chat reads only the backend switch, and /rescue reads the
# frontend one (frontend/app/[locale]/rescue/page.js:22).
RESCUE_KNOWLEDGE_TEMPLATE = """**סלי הפתעה**
- **מה זה סל הפתעה?** — סל של מה שנשאר בבית עסק באזור, להיום או למחר, במחיר מוזל. לא יודעים מראש בדיוק מה יהיה בתוכו. משריינים באתר (עד שני סלים מאותה הצעה), מגיעים לאסוף בשעות האיסוף שכתובות בסל, ואומרים בקופה את הקוד בן ארבע הספרות. משלמים לבית העסק, בדרך כלל באיסוף. אם צריך לשלם מראש, זה כתוב בעמוד הסל. כדי לשריין צריך להיכנס לחשבון, ואפשר לבטל בחינם עד השעה שכתובה בעמוד הסל.
- **אפשר לכתוב ביקורת אחרי סל הפתעה?** — כן. אחרי שאספתם סל ששריינתם באתר, אפשר לכתוב ביקורת על בית העסק.
- **איפה מוצאים סלי הפתעה?** — בעמוד /rescue, וכשיש סלים היום גם בדף הבית. {where}
- **בית עסק שרוצה לפרסם סלים** — עושה את זה מלוח הבקרה, במסך «סלי הפתעה», אחרי שהעסק אושר."""


def _rescue_knowledge() -> str | None:
    """The rescue paragraph for the current pilot state, or None when the
    visitor could not use the feature (pilot off, or on in no town)."""
    # REUSES: backend/app/services/rescue_reads.py — the same switches the
    # /rescue routes read, so the chat and the routes cannot disagree.
    from app.services.rescue_reads import ALL_TOWNS, rescue_bags_enabled, rescue_cities

    if not rescue_bags_enabled():
        return None
    cities = rescue_cities()
    if not cities:
        return None
    if ALL_TOWNS in cities:  # MEH-4160: never print the "*" to the model
        where = "הם פועלים בכל הארץ."
    else:
        where = f"כרגע הם פועלים רק ב: {', '.join(cities)}."
    return RESCUE_KNOWLEDGE_TEMPLATE.format(where=where)


# MEH-4459: the food types in «מה זה מהמקור» follow the catalog. This is the
# hand list SYSTEM_PROMPT carries; with a db it is swapped for the live top
# categories (services/top_categories.py), and stays when nothing is live.
TYPES_FALLBACK = "בשר במרעה, לחם מחמצת, גבינות, ירקות אורגניים"


def _with_live_types(prompt: str, db: Session | None) -> str:
    if db is None:
        return prompt
    try:
        # A savepoint, so a failed count leaves the request's transaction usable.
        with db.begin_nested():
            live = top_category_names(db)
    except Exception:  # noqa: BLE001 — a count must never break the chat
        logger.warning(
            "chat: live category count failed, using the hand list", exc_info=True
        )
        return prompt
    anchor = f": {TYPES_FALLBACK} ועוד."
    if anchor not in prompt:
        logger.warning("chat: the types anchor is gone from SYSTEM_PROMPT")
        return prompt
    return prompt.replace(anchor, f": {live} ועוד.", 1) if live else prompt


def _base_system_prompt(db: Session | None = None) -> str:
    # 20/11: the page list is appended to every prompt, so the model writes a
    # page as its path and the widget turns that path into a link
    # (app/site_pages.py; frontend/lib/site-pages.js).
    rescue = _rescue_knowledge()
    pages = pages_prompt_section(include_rescue=rescue is not None)

    # 20/11: the business tools come from the site's registry, not this file.
    def flag_on(flag: str) -> bool:
        return flag == "rescue_bags" and rescue is not None

    tools = chat_site_knowledge.business_tools_section(flag_on)
    faq = chat_site_knowledge.faq_section(flag_on)  # MEH-4467
    intro = _with_live_types(SYSTEM_PROMPT, db)
    return "\n\n".join(p for p in (intro, rescue, faq, tools, pages) if p)


OFFLINE_REPLY = "העוזרת לא זמינה כרגע. נסו שוב בעוד כמה רגעים, או פנו אלינו דרך טופס יצירת הקשר בעמוד /contact."
