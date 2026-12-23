# תזכורת על סל שלא נשלח

**מה הוא עושה.** קונה מחוברת שבחרה מוצרים אצל בית עסק ולא שלחה את ההזמנה מקבלת מייל אחד עם הסל, אם ביקשה (Refs MEH-4069). הסל נשמר בדפדפן כמו קודם, ולמחוברת שביקשה את התזכורת הוא נשמר גם בשרת, עד 14 יום מהשינוי האחרון (`backend/app/services/retention_purge.py`). ההסכמה נאספת בתיבת סימון בגיליון ההזמנה ובמתג בהגדרות, כי לפי חוק התקשורת §30א תזכורת לקנות היא דבר פרסומת: היא נשלחת רק אחרי הסכמה מראש, «פרסומת: » בתחילת הנושא, קישור להפסקה בכל מייל וכותרות `List-Unsubscribe` ו-`List-Unsubscribe-Post` (RFC 8058). המייל יוצא 3 עד 48 שעות אחרי השינוי האחרון בסל, בין 09:20 ל-19:20 שעון ישראל, לא בשבת ובחג, לכל היותר אחד לחשבון בשבוע (`last_reminded_at` בשורת ההסכמה) ואחד לכל סל. ביטול לא מוחק את שורת ההסכמה: הוא מסמן `withdrawn_at` ומוחק את הסלים השמורים, כדי שתישאר הוכחה מתי ניתנה ההסכמה ומתי בוטלה. שמירת סל לבית עסק שלא מפורסם או לא מקבל הזמנות באתר נדחית ב-404. הוא לא יוצא כשבית העסק הפסיק לקבל הזמנות, כשאף מוצר בסל לא זמין, או כשנשלחה הזמנה לאותו בית עסק מאז. הקישור במייל מחזיר את הסל בכל מכשיר (`?cart=`). מחוץ ל-production משימה מתוזמנת לא שולחת כלום.

**Routes**
* `PUT/DELETE /users/me/saved-carts/{producer_id}`, ‏`GET/PUT/DELETE /users/me/cart-reminder`, ‏`POST /cart-reminders/unsubscribe`, ‏`POST/GET /cart-reminders/unsubscribe/one-click` ב-`backend/app/routers/saved_carts.py`.
* `/unsubscribe/cart-reminders` — דף ההפסקה מהקישור במייל, `frontend/app/[locale]/unsubscribe/cart-reminders/page.js`.

**קבצים מרכזיים**
* `backend/app/models/saved_carts.py` — הטבלאות `saved_carts` ו-`cart_reminder_consents`.
* `backend/app/services/cart_reminder.py` — שמירת הסל, ההסכמה, מי זכאית, המייל.
* `backend/app/services/cart_reminder_job.py` — המשימה השעתית (20 אחרי כל שעה, 09:20–19:20).
* `frontend/components/CartReminderSetting.jsx` — המתג ב-/settings. קריאה שנכשלה מציגה «נסו שוב» במקום טעינה בלי סוף (MEH-3625).
* `frontend/lib/saved-cart-server.js` — העתקת הסל לשרת, מ-`frontend/lib/order-cart-saved.js`.
* `frontend/components/public/OrderSheetCartReminder.jsx` — תיבת הסימון בגיליון ההזמנה.
* `frontend/components/CartReminderSetting.jsx` — המתג ב-/settings.

**Flags.** אין דגל משלו. המייל יוצא רק לבית עסק שמקבל הזמנות באתר, והמשימה השעתית לא נרשמת בכלל כל עוד `product_orders_enabled` כבוי (כמו ההזמנות הקבועות).

**טסטים**
* `tests/test_meh4069_cart_reminder.py`
