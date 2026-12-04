# קמפייני חגים במייל

**מה הוא עושה.** מייל לפני חג למנויות הניוזלטר (MEH-4210). שום דבר לא נשלח עד שאדמין מאשרת קמפיין. אחרי האישור, משימה שעתית שולחת אותו רק למי שאישרה הרשמה במייל עם נוסח הסכמה מתועד (`consent_version` לא ריק), עם «פרסומת: » בתחילת הנושא, קישור «לבטל הרשמה» וכותרות `List-Unsubscribe` ו-`List-Unsubscribe-Post` (חוק התקשורת §30א; RFC 8058, כפתור ההסרה של Gmail). לא נשלח בשבת ובחג (שעון ישראל), ולא יותר משני קמפיינים ב-30 יום. קמפיין שלא יצא עד 48 שעות אחרי המועד מבוטל, ולא נשלח באיחור. ריצה שנפלה באמצע שליחה נסגרת כ«נשלח» אחרי שעתיים ולא נשלחת שוב, ו-`recipients_count` נשאר ריק. נספרים רק מיילים ש-Resend קיבל; מחוץ ל-production משימה מתוזמנת לא שולחת כלום, כך שבסטייג׳ינג קמפיין יוצא «נשלח» עם 0.

**Routes**
* `GET/POST /admin/holiday-campaigns`, ‏`PUT …/{id}`, ‏`POST …/{id}/approve`, ‏`POST …/{id}/cancel`, ‏`GET …/audience` ב-`backend/app/routers/admin_holiday_campaigns.py`. עדיין אין מסך אדמין (שלב 3).
* `POST/GET /newsletter/unsubscribe/one-click` ב-`backend/app/routers/newsletter_one_click.py` — ההסרה בקליק אחד מתוך תוכנת המייל.

**קבצים מרכזיים**
* `backend/app/models/holiday_campaigns.py` — הטבלה `holiday_campaigns` ומצבי הקמפיין.
* `backend/app/services/holiday_campaigns.py` — מי מקבלת, הרינדור, תקרת 2 ב-30 יום, השליחה.
* `backend/app/services/holiday_campaigns_job.py` — המשימה השעתית (10:05–19:05 שעון ישראל).
* `backend/app/routers/marketing.py` — `NEWSLETTER_CONSENT_VERSION`, נרשם באישור ההרשמה.

**Flags.** אין. המנגנון רדום כל עוד אין קמפיין מאושר.

**טסטים**
* `tests/test_meh4210_holiday_campaigns.py`
* `tests/test_meh4210_consent_wording_pinned.py` — נוסח ההסכמה לא משתנה בלי גרסה חדשה.
* `tests/test_meh3300_newsletter_double_optin.py` — `TestConsentProof`.
