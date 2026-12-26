<!-- dir: rtl — מסמך עברית, יישור לימין -->

# מסמך הגדרות מאגר — מהמקור (תקנה 2 לתקנות אבטחת מידע)

> נכתב 03/12/2026 (MEH-4212). **עדכון:** בכל שינוי מהותי, ובדיקה שנתית עד 31 בדצמבר (תקנה 2(ב)).
> בבדיקה השנתית בודקים גם שאין מידע שנשמר מעבר למטרה (תקנה 2(ג)). ניתוח רמת האבטחה:
> [2026-12-privacy-law-security-level.md](./2026-12-privacy-law-security-level.md).

## 1. תיאור כללי

מאגר אחד: מסד Postgres של האתר mehamakor.co.il (Railway), עם תמונות ב-Cloudinary.
בעלת המאגר ומנהלת המאגר: מהמקור, בהפעלת עוסק יחיד. הסכמה המלאה: [DB_SCHEMA.md](../DB_SCHEMA.md).

## 2. מטרות

1. להציג בתי עסק מקומיים לאוכל ולחבר בינם לבין לקוחות.
2. לנהל חשבונות משתמשות ובעלי עסק (הרשמה, התחברות, הגדרות).
3. להעביר הזמנות, הרשמות לאירועים ופניות מלקוחה לבית העסק (התשלום עובר ישירות לבית העסק).
4. לשלוח הודעות תפעוליות במייל ובוואטסאפ, ועדכונים למי שהסכימה.
5. לפנות לבתי עסק כדי להציע להם להצטרף (לידים).
6. בטיחות ומניעת שימוש לרעה (בדיקת תוכן, מגבלות קצב, חסימות).
7. סטטיסטיקה לבית העסק על הצפיות בעמוד שלו (בלי זיהוי אישי).

## 3. סוגי מידע

| קבוצה | מידע | טבלאות עיקריות |
|---|---|---|
| משתמשות | שם, אימייל, טלפון, עיר, תמונה, מזהי Google/Apple, הסכמות | `users` |
| בתי עסק | שם, איש קשר, טלפון, כתובת, מיקום, רשתות, תמונות | `producers`, `producer_locations`, `producer_staff` |
| הזמנות והרשמות | שם, טלפון, כתובת משלוח, פריטים, סכומים, הערות (בהערה חופשית יכול להופיע מידע בריאותי, למשל אלרגיה) | `product_orders`, `product_order_items`, `product_order_payments`, `registrations`, `rescue_orders`, `group_buy_commits` |
| הערות בית עסק על לקוחה | טלפון, הערה חופשית | `producer_customer_notes` |
| לידים | שם עסק, טלפון, רשתות, הערות, מי הציע | `outreach_leads` |
| תכתובת | הודעות WhatsApp נכנסות ויוצאות, פניות מהאתר | `inbound_messages`, `outbound_messages`, `contact_messages` |
| תוכן משתמשות | ביקורות ודירוגים | `producer_reviews`, `rescue_reviews` |
| דיוור | אימייל לניוזלטר, מועד אישור ההרשמה ומזהה הנוסח שהוצג (MEH-4210); ואחרי ביטול, ההוכחה של אותו אישור ל-7 שנים (MEH-4467) | `newsletter_subscribers`, `newsletter_past_consents` |
| טכני | IP מוצפן, קליקים, צפיות, חיפושים | `producer_page_views`, `producer_contact_clicks`, `search_queries` |

**כמה זמן נשמר מידע על מי שאין לו חשבון (MEH-4841, ספיר 25/12/2026):** פרטי הקונה בהזמנה בלי חשבון, שנתיים אחרי שנסגרה (ההזמנה נשארת בלי הפרטים); מי שמקבל הזמנה במתנה, הכתובת והברכה, 30 יום אחרי שההזמנה נסגרה (MEH-4876); פניות והודעות שקיבלנו, שנה; הרישום של הודעות וואטסאפ ששלחנו, 30 יום; מילות חיפוש, 90 יום; רשימת ההמתנה למשלוח, 30 יום אחרי העדכון ולכל המאוחר שנה אחרי הבקשה (מי שהציעו לארח נקודת מסירה: שנה); ליד שלא הצטרף, שנתיים אחרי העדכון האחרון; הודעת «הסר» בוואטסאפ נשארת, כדי שלא נכתוב שוב. ליד במצב `declined` נשאר, כדי שלא נפנה שוב. הרשימה המלאה לכל טבלה: `docs/data/retention.tsv`.

**מידע מהרשימה בתוספת הראשונה, פרט 1(3):** לא נאסף ביוזמתנו, פרט להרגלי צריכה שאפשר להסיק
מהזמנות (למשל מוצרים כשרים) ולמידע בריאותי שלקוחה כותבת בעצמה בהערה להזמנה (למשל אלרגיה). בגלל מספר מורשי הגישה (סעיף 6) הרמה נשארת בסיסית.

## 4. העברה לחו״ל

השרתים והספקים בחו״ל (ארה״ב ואירופה). רשימה בסעיף 5.

## 5. ספקים שמעבדים מידע בשבילנו (מחזיקים)

| ספק | מה הוא עושה | הסכם עיבוד (DPA) | מצב (נבדק 16/12/2026) |
|---|---|---|---|
| Railway | שרת ו-Postgres | [railway.com/legal/dpa](https://railway.com/legal/dpa) | **נחתם בשני הצדדים 10/12/2026** (DocuSign; מצד Railway: Head of Operations). עותק חתום בארכיון |
| Vercel | אתר (frontend) | [vercel.com/legal/dpa](https://vercel.com/legal/dpa) (17/03/2026) | בתוקף: חלק מהתנאים לחשבונות Pro ו-Enterprise. החשבון Pro מ-09/11 ([quota inventory](../audits/2026-11-quota-inventory.md)). Hobby לא מכוסה |
| Cloudinary | תמונות | [cloudinary.com/gdpr/dpa](https://cloudinary.com/gdpr/dpa) (יוני 2026) | **פער ידוע**: ההסכם נכנס לתוקף רק עם Order Form. Cloudinary ענתה ב-09/12/2026 (בקשה 400607) שהוא חל רק על Enterprise, וחשבון עצמאי כפוף לתנאי השימוש ולמדיניות הפרטיות בלבד. התמונות הן בעיקר צילומי בתי עסק ומוצרים. דרך לסגור: להעביר את התמונות ל-Cloudflare R2 (שם ההסכם בתוקף), או Enterprise. **מתי חובה לסגור:** לפני שהאתר מעלה תמונות של אנשים (תמונת פרופיל, תמונה בביקורת של לקוחה). החלטה 16/12/2026 |
| Cloudflare (R2) | עותקי תמונות | [cloudflare.com/dpa](https://www.cloudflare.com/dpa) | בתוקף: ההסכם לחשבון עצמאי (Self-Serve Subscription Agreement §6.1) משלב אותו |
| Resend | שליחת מיילים | [resend.com/legal/dpa](https://resend.com/legal/dpa) (31/12/2025) | בתוקף: מחייב עם קבלת התנאים, החתימה «לעיון בלבד» |
| Meta (WhatsApp Cloud API) | שליחת וקבלת הודעות WhatsApp | [WhatsApp Business Data Processing Terms](https://www.whatsapp.com/legal/business-data-processing-terms) | בתוקף דרך תנאי WhatsApp Business שהתקבלו בחשבון העסקי. אין מה לחתום |
| Anthropic | צ'אט, בדיקת תוכן | [anthropic.com/legal/data-processing-addendum](https://www.anthropic.com/legal/data-processing-addendum) (24/02/2025) | בתוקף: Commercial Terms סעיף C משלבים אותו by reference. הודעה על אירוע תוך 48 שעות |
| Sentry | ניטור שגיאות (טקסט מוסתר, `frontend/lib/sentry-browser.js`, נטען אחרי הדף) | [sentry.io/legal/dpa](https://sentry.io/legal/dpa/) | **אושר 10/12/2026** (Data Processing Amendment v5.1.0, בתוך Sentry: Settings → Legal & Compliance) |
| PostHog | אנליטיקה, רק אחרי הסכמה לעוגיות | [posthog.com/dpa](https://posthog.com/dpa) | **נחתם בשני הצדדים 16/12/2026** (PandaDoc; מצד PostHog: VP Operations), בחשבון האירופי שאליו האתר שולח (eu.posthog.com). עותק חתום בארכיון |
| Microsoft Clarity | אנליטיקה, רק אחרי הסכמה לעוגיות | אין: Microsoft מגדירה את עצמה בעלת שליטה ב-Clarity ולא חותמת על הסכם עיבוד ([FAQ](https://claritystatic.blob.core.windows.net/images/Microsoft%20Clarity%20Security%20and%20Privacy%20FAQs.pdf)) | **כבוי בפרודקשן מ-09/12/2026** (משתנה Vercel). לא מדליקים שוב בלי החלטה חדשה, כי אין הסכם שאפשר לחתום. `/privacy` עדיין מזכיר אותו בכוונה, כך שהדף נשאר נכון אם יודלק |
| Google: Gemini API | חיפוש לפי משמעות (מילות חיפוש בלבד, בלי פרט מזהה) | [Gemini API terms](https://ai.google.dev/gemini-api/terms) | בשירות בתשלום: Google מעבדת לפי Data Processing Addendum ולא משתמשת בטקסט. בשירות החינמי: Google רשאית להשתמש בו, וכך כתוב ב-`/privacy` |
| Google: Maps / Places | חיפוש כתובות | [Controller-Controller Data Protection Terms](https://business.safety.google/mapscontrollerterms/) | Google בעלת שליטה עצמאית, לא מעבדת בשבילנו. אין הסכם עיבוד לחתום |
| Google: התחברות (OAuth) | התחברות | — | Google היא בעלת החשבון של המשתמשת ומחזיקה את המידע בעצמה. לא «גורם חיצוני» שמקבל גישה למאגר |
| Google Sheets | גיליון קשר עם בתי עסק: שם, טלפון, מצב העמוד ומה חסר בו (סנכרון כל 30 דקות, MEH-4310) | Workspace בלבד ([Cloud Data Processing Addendum](https://cloud.google.com/terms/data-processing-terms)) | **פער**: הגיליון בחשבון Google פרטי, ולחשבון פרטי אין הסכם עיבוד. לסגור צריך Google Workspace (בתשלום). החלטה של ספיר |
| Apple | התחברות | — | לא פעיל בפרודקשן (ספיר 08/12/2026, `docs/privacy/recipients.tsv` שורה `apple`). לפני הפעלה: שורה ב-`/privacy` |

**ארכיון ורישום.** עותק חתום של כל הסכם, וגרסה ותאריך של כל הסכם שחל דרך תנאי השימוש, נשמרים בתיקייה פרטית בדרייב של העסק («הסכמי עיבוד מידע (DPA)»), יחד עם גיליון מרשם ספקים. הם לא נשמרים כאן, כי הריפו הוא לא מקום לחוזים. פעם בשנה, בדצמבר, בודקים את הטבלה הזו מול `docs/privacy/recipients.tsv`: האם נוסף ספק, והאם השתנה הסכם של ספק קיים.

תקנה 15(א) דורשת הסכם כתוב שמכסה: איזה מידע ולאיזו מטרה, לאילו מערכות יש גישה, סוג העיבוד, משך ההתקשרות והחזרה או השמדה בסופה, אבטחת מידע, סודיות של העובדים, העברה לקבלן משנה, ודיווח שנתי והודעה על אירוע אבטחה. ה-DPA של כל ספק בטבלה מכסה מחיקה בסוף ההתקשרות והודעה על אירוע. תקנה 15(ג): לא חלה על התקשרות עם יחיד. מקור: [קובץ התקנות 7809, 08/05/2017](https://www.gov.il/BlobFolder/generalpage/1files/he/IT2017.pdf).

הרשימה המלאה של מי שמקבל מידע אישי מאיתנו, כולל עוזרי AI שמשתמש מחבר לחשבון, Gemini, ‏Cloudflare R2 ו-Web Push, מתוחזקת מול הקוד ב-[`docs/privacy/recipients.tsv`](../privacy/recipients.tsv) ונבדקת בכל PR (`tests/test_privacy_recipients.py`). הטבלה כאן עוקבת רק אחרי הסכמי העיבוד (DPA).

## 6. מורשי גישה

| מי | גישה |
|---|---|
| ספיר (admin) | כל המאגר דרך `/admin`, Railway ו-Vercel |
| בעל/ת בית עסק וצוות שהוסיפו | רק הנתונים של העסק שלהם, דרך האתר |
| סשנים של Claude | קוד ו-staging; משתמש קריאה בלבד ל-DB של staging (`claude_readonly`). אין גישה ל-DB של פרודקשן |

## 7. סיכונים עיקריים

1. גישה לא מורשית לחשבון admin. מענה: passkey לאדמין, תוקף טוקן קצר (`backend/app/auth.py`).
2. דליפת מידע של עסק אחר (IDOR). מענה: בדיקת בעלות בכל שינוי ([SECURITY.md](../SECURITY.md) §5).
3. העלאת קובץ זדוני. מענה: בדיקת magic bytes (`backend/app/routers/upload.py`).
4. דליפת סוד (מפתח API). מענה: [SECRETS.md](../SECRETS.md), סודות רק במשתני סביבה.
5. ספק שנפרץ. מענה: מינימום מידע לכל ספק, הסכמי עיבוד (סעיף 5).
6. אובדן מידע. מענה: [BACKUPS.md](../BACKUPS.md).

## 8. בעלי תפקידים

מנהלת המאגר ואחראית האבטחה: ספיר. ממונה הגנת פרטיות: לא נדרש (סעיף 17ב1 לחוק).
