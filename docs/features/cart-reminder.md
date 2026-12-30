# מייל פרסומת על הזמנה שלא נשלחה (תזכורת עגלה)

**מה הוא עושה.** קונה מחוברת שבחרה מוצרים אצל בית עסק ולא שלחה את ההזמנה מקבלת מייל פרסומת אחד עם העגלה, אם הסכימה (Refs MEH-4069). העגלה נשמרת בדפדפן כמו קודם, ולמחוברת שהסכימה לתזכורת היא נשמרת גם בשרת, עד 7 ימים מהפעם האחרונה שהדפדפן שלח אותה, ולכן לא יותר מ-14 יום מהשינוי שלה (`backend/app/services/retention_purge.py`). ההסכמה נאספת בתיבת סימון בגיליון ההזמנה ובעמוד העגלה (אותה תיבה ואותו נוסח) ובמתג בהגדרות, כי לפי חוק התקשורת §30א תזכורת לקנות היא דבר פרסומת: היא נשלחת רק אחרי הסכמה מראש, «פרסומת: » בתחילת הנושא, קישור להפסקה בכל מייל וכותרות `List-Unsubscribe` ו-`List-Unsubscribe-Post` (RFC 8058). המייל יוצא 3 עד 48 שעות אחרי השינוי האחרון בעגלה, בין 09:20 ל-19:20 שעון ישראל, לא בשבת ובחג, לכל היותר אחד לחשבון בשבוע (`last_reminded_at` בשורת ההסכמה) ואחד לכל עגלה. ביטול לא מוחק את שורת ההסכמה: הוא מסמן `withdrawn_at` ומוחק את העגלות השמורות, כדי שתישאר הוכחה מתי ניתנה ההסכמה ומתי בוטלה. מאז MEH-4467 (24/12/2026) הנוסח שמסמנים אומר «פרסומת», ורק הסכמה לנוסח הנוכחי נחשבת: מי שהסכימה לנוסח הקודם רואה שוב את התיבה ולא מקבלת מייל עד שתסמן. הדף שולח את מפתח הנוסח שהוא הציג (`wording`), ומפתח ישן נדחה ב-409, כך שדף שנפתח לפני שינוי נוסח לא נרשם כהסכמה לנוסח החדש. הנוסח קוצר ב-27/12/2026 (`v4` בגיליון, `v3` בהגדרות) בלי לשנות על מה מסכימים, ולכן הסכמה לנוסח שלפניו עדיין תקפה (`CART_REMINDER_STILL_HOLD`). הסכמה חדשה כותבת על השורה הקיימת, ואם כבר יצאה תזכורת בזכות ההסכמה הקודמת, הקודמת נשמרת ב-`cart_reminder_past_consents`. בתחתית המייל כתוב מי שלח ואיך פונים, ותשובה מגיעה ל-contact@ (`backend/app/services/advertising_mail.py`). שמירת עגלה לבית עסק שלא מפורסם או לא מקבל הזמנות באתר נדחית ב-404. התזכורת לא יוצאת כשבית העסק הפסיק לקבל הזמנות, כשאף מוצר בעגלה לא זמין, או כשנשלחה הזמנה לאותו בית עסק מאז, גם הזמנה בלי חשבון לטלפון המאומת שלה. כשלבית העסק יש מועד סגירה להזמנות, המייל אומר עד מתי אפשר להזמין למועד הקרוב שכל העגלה מתאימה לו (`backend/app/services/cart_order_by.py`); בלי מועד סגירה השורה לא מופיעה. הקישור במייל מחזיר את העגלה בכל מכשיר (`?cart=`) ונושא `from=cart-reminder`, כדי שאפשר יהיה לספור כמה חזרו מהמייל וכמה מהם הזמינו (`cart_reminder_ticked`, `order_sent` ב-`docs/analytics-events.tsv`; רק אחרי הסכמה לעוגיות אנליטיקה). בדף הבית, מי שיש בדפדפן שלה עגלה פתוחה רואה שורה אחת עם הדרך חזרה אליה, גם בלי חשבון ובלי הסכמה למייל, כי דבר לא נשלח. מחוץ ל-production משימה מתוזמנת לא שולחת כלום.

**Routes**
* `PUT/DELETE /users/me/saved-carts/{producer_id}`, ‏`GET/PUT/DELETE /users/me/cart-reminder`, ‏`POST /cart-reminders/unsubscribe`, ‏`POST/GET /cart-reminders/unsubscribe/one-click` ב-`backend/app/routers/saved_carts.py`.
* `/unsubscribe/cart-reminders` — דף ההפסקה מהקישור במייל, `frontend/app/[locale]/unsubscribe/cart-reminders/page.js`.

**קבצים מרכזיים**
* `backend/app/models/saved_carts.py` — הטבלאות `saved_carts`, ‏`cart_reminder_consents` ו-`cart_reminder_past_consents`, ומפתחות הנוסחים.
* `backend/app/services/cart_reminder.py` — שמירת העגלה, ההסכמה, מי זכאית, המייל.
* מול שאר המיילים שיכולים לחכות: לכל היותר אחד כזה ביום לכתובת, לפי `backend/app/services/email_one_a_day.py` (ספיר 30/12/2026). בקשת «איך היה?» על הזמנה קודמת לעגלה: אם היא יצאה היום או תצא היום, התזכורת מחכה לריצה מאוחרת יותר. עגלה שחיכתה יותר מ-48 שעות כבר לא מקבלת תזכורת.
* בדף הבית `frontend/app/[locale]/home/HomeReviewNudge.jsx` לא שואל «איך היה» על בית עסק שיש אצלו עגלה פתוחה.
* `backend/app/services/cart_order_by.py` — «כדי לקבל במועד הקרוב, שלחו את ההזמנה עד…» במייל.
* `backend/app/services/cart_reminder_job.py` — המשימה השעתית (20 אחרי כל שעה, 09:20–19:20).
* `frontend/lib/saved-cart-server.js` — העתקת העגלה לשרת, מ-`frontend/lib/order-cart-saved.js`.
* `frontend/components/public/OrderSheetCartReminder.jsx` — תיבת הסימון, בגיליון ההזמנה ובעמוד העגלה (`frontend/app/[locale]/cart/CartClient.jsx`).
* `frontend/app/[locale]/home/HomeOpenCart.jsx` — «יש לכם מוצרים בעגלה אצל…» בדף הבית.
* `frontend/components/CartReminderSetting.jsx` — המתג ב-/settings. קריאה שנכשלה מציגה «נסו שוב» במקום טעינה בלי סוף (MEH-3625).

**Flags.** אין דגל משלו. המייל יוצא רק לבית עסק שמקבל הזמנות באתר, והמשימה השעתית לא נרשמת בכלל כל עוד `product_orders_enabled` כבוי (כמו ההזמנות הקבועות).

**טסטים**
* `tests/test_meh4069_cart_reminder.py`
* `tests/test_meh4069_one_email_a_day.py` — שבוע של לקוחה, גם בסדר אקראי: לא יוצאים שני מיילים שיכולים לחכות באותו יום.
* `tests/test_cart_order_by.py` — מועד הסגירה במייל.
* `frontend/__tests__/HomeOpenCart.test.jsx` — השורה בדף הבית.
* `frontend/__tests__/CartReminder.test.jsx` — התיבה והמתג.
* `tests/test_cart_reminder_consent_wording.py` — הנוסח שמסמנים לא משתנה בלי מפתח חדש.
* `tests/test_advertising_mail.py` — שם השולח ודרך הפנייה בכל מייל פרסומת.
