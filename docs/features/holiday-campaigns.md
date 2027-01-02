# קמפייני חגים במייל

**מה הוא עושה.** מייל לפני חג למנויות הניוזלטר (MEH-4210). מאז MEH-4406 (ספיר 14/12/2026, "אוטומטי עם הסכמה") הלוח העברי כותב ומאשר את הקמפיין בעצמו: לכל חג שיש לו עמוד (ראש השנה, סוכות, חנוכה, ט״ו בשבט, פורים, שבועות), שבוע לפני החג ב-10:00, עם קישור לעמוד החג, ורק אם בעמוד יש לפחות 3 בתי עסק. אם כבר יש לחג הזה קמפיין בעונה הזאת (גם של אדמין, גם מבוטל) לא נכתב עוד אחד, כך שביטול של אדמין פירושו "לא השנה". במסך הניהול (`/admin/emails`, לשונית "לקראת חגים") רואים את המייל הבא של כל חג, גם לפני שהלוח כתב אותו: הנוסח, מתי ייצא באמת (אחרי שבת או חג), לכמה מנויים, ואם לא ייצא, למה. אפשר לשנות נוסח ומועד, לבטל לעונה הזאת ולחדש. שינוי נשמר כמאושר, כי טיוטה שאף אחד לא מאשר הייתה עוצרת את המייל בשקט. משימה שעתית שולחת אותו רק למי שאישרה הרשמה במייל עם נוסח הסכמה שאומר "פרסומת" (`NEWSLETTER_ADVERTISING_VERSIONS` ב-`backend/app/services/advertising_mail.py`, מאז MEH-4467 24/12/2026; מי שנרשמה לנוסח קודם יכולה להירשם שוב בפוטר ולאשר), עם "פרסומת: " בתחילת הנושא, שם השולח ודרך פנייה, קישור "לבטל הרשמה" וכותרות `List-Unsubscribe` ו-`List-Unsubscribe-Post` (חוק התקשורת §30א; RFC 8058, כפתור ההסרה של Gmail). לא נשלח בשבת ובחג (שעון ישראל), ולא יותר משני קמפיינים ב-30 יום. קמפיין שלא יצא עד 48 שעות אחרי המועד מבוטל, ולא נשלח באיחור. ריצה שנפלה באמצע שליחה נסגרת כ"נשלח" אחרי שעתיים ולא נשלחת שוב, ו-`recipients_count` נשאר ריק. נספרים רק מיילים ש-Resend קיבל; מחוץ ל-production משימה מתוזמנת לא שולחת כלום, כך שבסטייג׳ינג קמפיין יוצא "נשלח" עם 0.

מי שכבר קיבלה באותו יום מייל אחר שיכול לחכות (ביקורת, עגלה) לא מקבלת את מייל החג: התאריך שלו קבוע, ולכן הוא מדולג ולא נדחה (`backend/app/services/email_one_a_day.py`, MEH-4069).

**Routes**
* `/admin/emails`, לשונית "לקראת חגים".
* `GET /admin/holiday-campaigns`, ‏`PUT …/{holiday_key}`, ‏`POST …/{holiday_key}/cancel`, ‏`POST …/{holiday_key}/restore` ב-`backend/app/routers/admin_holiday_campaigns.py`. הכתובת היא לפי החג ולא לפי שורה, כי עד שבוע לפני החג אין עדיין שורה. כל שינוי נושא גם את `holiday_day` שבכרטיס: אחרי שהחג עבר הוא נדחה (409 `campaign_season_changed`), כדי שמסך שנשאר פתוח לא ישנה את המייל של השנה הבאה.
* `POST/GET /newsletter/unsubscribe/one-click` ב-`backend/app/routers/newsletter_one_click.py` — ההסרה בקליק אחד מתוך תוכנת המייל.

**קבצים מרכזיים**
* `backend/app/models/holiday_campaigns.py` — הטבלה `holiday_campaigns` ומצבי הקמפיין.
* `backend/app/services/holiday_campaigns.py` — מי מקבלת, הרינדור, תקרת 2 ב-30 יום, השליחה.
* `backend/app/services/holiday_campaigns_job.py` — המשימה השעתית (10:05–19:05 שעון ישראל).
* `backend/app/services/holiday_campaign_auto.py` — לוח החגים, הנוסח והתנאים של הקמפיין האוטומטי.
* `backend/app/services/holiday_campaign_admin.py` — מה המסך מציג, ושינוי, ביטול וחידוש. נעילה לכל חג (`lock_season`) מונעת מהמשימה ומהאדמין לכתוב שתי שורות לאותה עונה.
* `frontend/app/[locale]/admin/emails/HolidayEmails.jsx` — הלשונית.
* `backend/app/routers/marketing.py` — `NEWSLETTER_CONSENT_VERSION`, נרשם באישור ההרשמה.

**Flags.** `EMAIL_MARKETING_FROM_ADDRESS` (Refs MEH-4467): כתובת השולח של הקמפיינים, `news.mehamakor.co.il`, כדי שתלונות ספאם על מייל פרסומי לא יפגעו במיילים על הזמנות וסיסמאות. בלי ערך הקמפיינים יוצאים מהכתובת הרגילה. מגדירים רק אחרי שהדומיין מאומת ב-Resend: שליחה מדומיין לא מאומת נדחית. אם השליחה הראשונה נכשלת, כל הקמפיין יוצא מהכתובת הרגילה ונרשמת שגיאה בלוג. תשובה לקמפיין מגיעה ל-contact@. הצעדים: [`docs/audits/2026-08-email-dns-deliverability.md`](../audits/2026-08-email-dns-deliverability.md) "הצעדים".

**טסטים**
* `tests/test_meh4210_holiday_campaigns.py`
* `tests/test_meh4210_holiday_emails_admin.py`, ‏`frontend/__tests__/AdminHolidayEmails.test.jsx` — מסך הניהול.
* `tests/test_meh4069_one_email_a_day.py` — מייל אחד שיכול לחכות ביום.
* `tests/test_meh4467_campaign_sender.py` — הקמפיין יוצא מהכתובת הנפרדת, ושאר המיילים לא.
* `tests/test_meh4406_holiday_campaign_auto.py` — התאריכים מול הלוח, החלון, הסף של 3 ו"ביטול = לא השנה".
* `tests/test_meh4210_consent_wording_pinned.py` — נוסח ההסכמה לא משתנה בלי גרסה חדשה.
* `tests/test_meh3300_newsletter_double_optin.py` — `TestConsentProof`. `tests/test_newsletter_unsubscribe.py` — ההוכחה נשמרת אחרי ההסרה.
