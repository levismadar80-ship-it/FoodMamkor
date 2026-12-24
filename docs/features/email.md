# מיילים והתראות

**מה הם עושים.** כל המיילים היוצאים: אישורי הרשמה, הודעות לבית העסק, תקצירים, ניוזלטר, ומיילי מערכת. ‏**הכול דרך Resend** — ‏Railway חוסם SMTP.

**Routes**
* `frontend/app/[locale]/newsletter/unsubscribe/` · `frontend/app/[locale]/unsubscribe/weekly/` · `frontend/app/[locale]/unsubscribe/owner/`
* `frontend/app/[locale]/delivery-waitlist/unsubscribe/` · `frontend/app/[locale]/delivery-waitlist/host-confirm/`
* `frontend/app/[locale]/freshness/confirm/` — הבדיקה החודשית «הכול עדיין נכון?» ([page-freshness.md](./page-freshness.md))
* `frontend/app/[locale]/holiday-hours/confirm/` — תזכורת שעות החג ([holiday-hours.md](./holiday-hours.md))

**קבצים מרכזיים**
* `backend/app/services/email.py` — ‏`send_email()`. נכשל פתוח בלי `RESEND_API_KEY`. מייל שנשלח בלי html מקבל אוטומטית את המסגרת הממותגת (MEH-3587).
* `backend/app/services/email_outbox.py` — תור המיילים העמיד (MEH-3535): ‏`enqueue_email()` כותב את המייל לטבלה `email_outbox` באותה טרנזקציה של מה שגרם לו (במיילי האישור: דרך `before_commit` של `_persist_approval`), ו-`dispatch_due()` שולח עם ניסיונות חוזרים. כרגע עוברים בו מיילי ההחלטה על בית עסק (אושר / נדחה / חסר פרט) ומיילי ההרשמה לאירוע ולסדנה.
* `backend/app/routers/resend_webhook.py` · `backend/app/models/email_events.py` — מה Resend מדווח על כל מייל (MEH-3839): נמסר, חזר (bounce), סומן כספאם, נחסם, נלחץ. נשמר שורה לכל אירוע בטבלה `email_events`, עם הדומיין של הנמען ומזהה החשבון, בלי הכתובת. ‏`send_email(..., kind=)` מסמן כל מייל בסוג שלו (`weekly_summary`, `onboarding_2`, `order_new_order`…), וכך אפשר לספור לפי סוג מייל. כבוי (503) עד ש-`RESEND_WEBHOOK_SECRET` מוגדר. נמחק אחרי 30 יום.
* `backend/app/services/email_log.py` · `backend/app/routers/admin_emails.py` · `frontend/app/[locale]/admin/emails/page.jsx` — יומן המיילים שנשלחו (MEH-3404): `send_email` כותב שורה לכל מייל ב-`email_log` (סוג, חשבון, טביעת אצבע של הכתובת, בלי הכתובת והתוכן), המסך מראה אם הגיע לפי `email_events`, ו«שליחה חוזרת» קוראת את המייל בחזרה מ-Resend. **כל `send_email` חייב `kind=` שמופיע ב-`EMAIL_KINDS`, עם שם ב-`admin.emails.kinds`.** נמחק אחרי 30 יום. השומרים: `tests/test_meh3404_email_log.py`, `frontend/__tests__/AdminEmailsPage.test.jsx`.
* `backend/app/services/email_failure_digest.py` — מייל שחזר, סומן כספאם או נחסם אצל בעלים של בית עסק הופך לשורה אחת בסיכום הבוקר של המנהלת (MEH-4259), שורה אחת לכל בית עסק ביממה, עם שם בית העסק ובלי הכתובת. השומר: `tests/test_meh3839_resend_events.py`.
  באותה יממה בעלת העסק מקבלת הודעת וואטסאפ אחת (`owner_email_failing_v1`, `tell_owner`), ו-`email_undeliverable` עונה ל-`GET /users/me/email-status`: האם הכישלון האחרון ב-30 הימים האחרונים בלי מסירה אחריו (נגזר מהאירועים, בלי שדה חדש, ומתנקה לבד במסירה הבאה).
* `frontend/components/producer/EmailBouncedBanner.jsx` — הבאנר «מיילים מאיתנו לא מגיעים אליכם» בלוח הבקרה ובהגדרות (Refs MEH-4259); הקישור «עדכון כתובת מייל» פותח את `frontend/components/EmailChangeForm.jsx` בהגדרות (מייל חדש + סיסמה, קישור אימות לכתובת החדשה). השומרים: `tests/test_meh4259_owner_email_banner.py`, `frontend/__tests__/EmailBouncedBanner.test.jsx`.
  ‏`undeliverable_addresses` נותן את אותה תשובה לרשימה שלמה: התג «מיילים לא מגיעים» ב-/admin/users, גם ללקוחות. השומרים: `tests/test_meh4259_customer_bounces.py`, `frontend/__tests__/EmailChangeForm.test.jsx`.
* `backend/app/worker.py` — שירות ה-worker הנפרד ב-Railway (`outboxWorker` ב-`.railway/railway.ts`) שמריץ את התור ואת טיק ההזמנות, אחרי `OUTBOX_EXTERNAL_WORKER=true` בשירות האתר.
* `frontend/components/EmailLinkUnsubscribe.jsx` — דף הנחיתה האחד של כל קישור «הסרה» במייל (ניוזלטר, רשימת המתנה, סיכום שבועי): שולח את הטוקן ב-POST בטעינה, «נסו שוב» על 429/5xx/רשת, והטוקן יורד מכתובת הדף (MEH-3464).
* `backend/app/services/email_layout.py` — **המסגרת האחת של כל מייל** (MEH-3587): לוגו, כרטיס, RTL, כותרת, כפתורים. `send_email` עוטף בה אוטומטית כל מייל שנשלח כטקסט בלבד: שורה «תווית: כתובת» הופכת לכפתור, וגרסת הטקסט יוצאת באותן מילים. קישור באמצע משפט מקבל את מילות המשפט שמוביל אליו, ו«לקישור» רק כשאין כאלה (MEH-4467). מייל חדש לא צריך לבנות HTML כדי להיראות ממותג.
  מאז MEH-3621 גם כל תבנית שנבנתה ביד (איפוס סיסמה, אימות, ברוכים הבאים, ניוזלטר, סלי הפתעה, הסיכום השבועי, אישור ודחיית עסק, דיווחים, ניתוק בעלים) קוראת ל-`frame()`, ואין בקוד שום `<html>` אחר. שורת הערה קטנה מתחת לכפתור היא `note_row()`, ושורת ביטול מנוי מעל החתימה היא `footer_html`. הכותרת הירוקה אומרת על מה המייל (הנושא, או מה שקרה), אף פעם לא רק ברכה: «שלום דנה,» היא `greeting_html()`, השורה הראשונה בגוף (`tests/test_email_headings.py`). השומר: `tests/test_email_logo.py` (מסמך HTML אחד בכל ה-backend) ו-`tests/test_meh3621_email_frame_parts.py`.
* `backend/app/services/hour_ranges.py` — טווח שעות נקרא מההתחלה לסוף: בלי זה «10:00–11:00» בתוך עברית מוצג «11:00–10:00». `frame` מסדר כל מייל וגם את גרסת הטקסט; וואטסאפ מקבל `plain_range` עם מקף רגיל (MEH-4467). `frame` גם שומר מחיר ו-₪ באותה שורה, ומשאיר רווח מתחת למייל שנגמר בטקסט. תאריך עם שנה, במיילים של ההזמנה הקבועה: `backend/app/services/email_dates.py` («יום שישי, 08.01.2027»); במייל על הזמנה אחת היום קרוב, בלי שנה.
  שורות «להפסקת…» / «לא לשלוח…» אחרי החתימה יורדות לשורה הקטנה שמתחת לכרטיס, לא כפתור (`_split_stop_links`, MEH-4467). בכל מייל לבית עסק כפתור מלא אחד, והתווית שלו אומרת לאן הוא מוביל.
* `backend/app/services/registration_emails.py` — `_shell` (עכשיו קורא ל-`frame` של email_layout) ו-`_button`.
* `backend/app/services/email_branding.py` — הלוגו. תמונות במייל נטענות תמיד מ-mehamakor.co.il, בכל סביבה: ה-staging נעול בהגנת Vercel ושרתי התמונות של Gmail/Outlook לא מגיעים אליו (MEH-3583). קישורים במייל ממשיכים ללכת אחרי FRONTEND_URL. שם גם `email_signoff_html()`: החתימה «צוות מהמקור» עם סמל הפרח, שהמסגרת שמה בתחתית כל מייל (MEH-3594). ל-`<img>` של הסמל יש `alt="·"`: כל תמונה במייל צריכה alt לא ריק, והשרת לא שולח אימוג'י. הלוגו עצמו (`frontend/public/email-logo.png`) בלי רקע בכלל, רק הפרח והמילה על פיקסלים שקופים, והמילה בירוק הביניים של המותג #5A8F73 ובגובה מרכז הפרח (MEH-3916): Gmail במצב כהה צובע מחדש רקעים אבל לא תמונות, אז כל רקע אטום (לבן, או תג שמנת) נראה כמלבן על מסך כהה, ומילה כמעט שחורה נעלמת עליו. המסגרת גם מבקשת `color-scheme: light only`, ש-Apple Mail מכבד, Outlook בחלק מהגרסאות, ו-Gmail לא. השומר: `tests/test_email_logo.py`.
* `backend/app/services/rescue_emails.py` · `backend/app/services/rescue_no_show.py` · `backend/app/services/pending_nudge.py`
* `backend/app/services/push.py` — התראות דפדפן.
* `backend/app/services/weekly_owner_summary.py` · `backend/app/routers/producer_me_weekly_summary.py` — הסיכום השבועי לבית העסק. כל מייל נושא `List-Unsubscribe` ו-one-click לפי RFC 8058 (`send_email(..., headers=)`), ובעלת העסק מחזירה או מפסיקה אותו במתג ב«תובנות» (MEH-3212). נשלח רק מ-5 צפיות בשבוע, או פחות כשהייתה לחיצה על וואטסאפ או קשר (`MIN_VIEWS`, `worth_sending`, MEH-3476).
* `backend/app/services/onboarding_followup.py` · `backend/app/services/onboarding_day30_numbers.py` — סדרת הקליטה לבית העסק (יום 2 / 5 / 10 / 30). מייל היום ה-30 («חודש איתנו») מראה את 30 הימים האחרונים מהלוח (צפיות, וואטסאפ, קליקים על קשר, שמירות; שורה של 0 לא מוצגת), ו«הכול עדיין נכון?» לא יוצא בשבוע שאחריו (MEH-3840).
* `backend/app/services/owner_email_prefs.py` · `backend/app/routers/owner_email_unsubscribe.py` — **השער של כל מייל לא-תפעולי לבית עסק** (בדיקת ההתראות, 10/12). שלוש קטגוריות, כמו הגדרות ההתראות של Google Business Profile: טיפים ותזכורות להשלמת הדף (`tips`), תזכורות לעדכון פרטים (`info_reminders`, העדכון החודשי והשאלה על שעות הפעילות לפני חג; לשאלה לפני חג יש גם קישור משלה, «לא לשלוח לי תזכורות לפני חג», שמפסיק רק אותה), ביקורות חדשות (`customer_activity`). הסיכום השבועי נשאר עם עמודה, קישור ומתג משלו (`weekly_summary_opt_out`), ובחג שנופל ביום ראשון הוא לא נשלח. כולן פועלות כברירת מחדל, ובסוף כל מייל קישור «להפסקת…» שמפסיק רק את הקטגוריה שלו (וגם `List-Unsubscribe` one-click). מיילים תפעוליים (הזמנות, הרשמות, אישור ודחייה, חשבון) בלי קישור הפסקה, כמו ב-Airbnb. תזמון: בלי שבת וחג (`rest_day_today`), וטיפים ועדכון חודשי לא יוצאים אם כבר יצא מייל לא-תפעולי ב-20 השעות האחרונות (`mailed_recently`, נקרא מחותמות השליחה שכבר בשורה; הסיכום השבועי והתראת הביקורת לא בודקים את זה). סדרת הקליטה יוצאת לפי הסדר, 44 שעות הפרש לפחות. השומר: `tests/test_owner_email_prefs.py`.
* `backend/app/services/job_heartbeat.py` — ה-heartbeat של משימות הרקע; כשל בשליחה נרשם ב-WARNING ולא נבלע.

**מיילים ללקוחות אחרי הזמנה: מה כבר קיים, ולא בונים שוב (21/12/2026).** מהבדיקה מול האתרים הגדולים (Shopify, Etsy, Wolt) ומול הקוד, לפני שנבנה משהו כפול:
* לקוח חוזר: אין מייל נפרד לבית העסק. התג «לקוח חוזר · N הזמנות» שבכרטיס ההזמנה (MEH-3962) נכנס גם למייל ההזמנה החדשה (`orders_so_far` ב-`backend/app/services/product_order_customers.py`, PR 7011). השומר: `tests/test_repeat_customer_new_order_email.py`.
* «להזמין שוב» כבר קיים בעמוד ההזמנה (MEH-3764, `frontend/lib/order-again.js`).
* «נשארו N» מופיע כשנשארו 3 או פחות מהמלאי היומי האמיתי (`LOW_STOCK_AT` ב-`frontend/lib/daily-stock.js`, מוצג ב-`frontend/components/public/OrderStepper.jsx`).
* מועדפים והתראות מבית עסק: `backend/app/routers/favorites.py` · `backend/app/routers/alerts.py` (ערוצים: וואטסאפ והתראות דפדפן). במקום מייל «חוזרים אלינו» אחרי 45 יום, עמוד ההזמנה מציע את הכפתור הקיים «קבלת עדכונים» מתחת לבית העסק (MEH-2526, `frontend/app/[locale]/order/[id]/OrderBusinessUpdates.jsx`; ספיר בחרה בזה ב-21/12). אם יוחלט בכל זאת על מייל החזרה, הוא נשען על ההסכמה של תזכורת העגלה (PR 6527), עם «פרסומת:» בנושא והסרה בלחיצה אחת (סעיף 30א).
* הסיכום השבועי לבית העסק כבר קיים (`backend/app/services/weekly_owner_summary.py`, למעלה); אין בו עדיין חלק של הזמנות, ולא מוסיפים אותו בלי החלטה חדשה.
* תמונה בביקורת כבר קיימת (MEH-3034, `backend/app/services/review_photos.py`).

**Flags.** `RESEND_WEBHOOK_SECRET` — הסוד של ה-webhook ב-Resend; בלעדיו `/webhook/resend` עונה 503. `OUTBOX_EXTERNAL_WORKER` — מי מריץ את התור: false (ברירת מחדל) = האתר, true = ה-worker. `WEEKLY_OWNER_SUMMARY_ENABLED` — הסיכום השבועי (כבוי עד שהשדה נוסף ל-`config.py`). בלי `ANTHROPIC_API_KEY` תכונות ה-AI מתדרדרות, שכבת ההזדהות לא.

**טסטים**
* `tests/test_meh0000_email_frame.py` — המסגרת: viewport, פלטה, ריפוד בנייד.
* `tests/test_email_hour_ranges.py` · `tests/test_order_emails_one_family.py` (מיילי ההזמנות: כפתור אחד, תמונות, מוכר, כתובת) · `tests/test_meh3587_email_layout.py` · `tests/test_meh3621_email_frame_parts.py` · `tests/test_email_logo.py` · `tests/test_meh2164_newsletter_mobile_width.py` · `tests/test_meh2151_approval_email_cta.py`
* `tests/test_meh3591_missing_emails.py` — «הסיסמה בחשבון שונתה» ואישור הצטרפות לקבוצה (MEH-3591).
* `tests/test_newsletter_unsubscribe.py` · `tests/test_meh2611_newsletter_resend_sync.py` · `tests/test_meh2875_newsletter_kicker.py`
* `tests/test_meh3079_weekly_owner_summary.py` · `tests/test_meh3212_weekly_summary_toggle.py` — הסיכום השבועי, ההסרה, המתג והכותרות.
* `tests/test_onboarding_followup.py` · `tests/test_onboarding_day30_numbers.py` — סדרת הקליטה; מספרי היום ה-30 ב-0 / 1 / הרבה, ושבוע בינו לבין «הכול עדיין נכון?».
* `tests/test_meh3350_heartbeat_logging.py`
* `tests/test_meh3839_resend_events.py` — אירועי Resend: חתימה, כפילות, בלי כתובת, תיוג הסוג, מחיקה אחרי 30 יום.
* `tests/test_meh3535_email_outbox.py` — התור: ניסיון חוזר, ניקוי התוכן, נעילה, ה-worker, ההחלפה בין האתר ל-worker.

**מזהי רישום שזה מכסה.** `email_alerts`, `onboarding_emails`.
