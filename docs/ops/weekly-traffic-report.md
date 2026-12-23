# דוח כניסות שבועי: איך מכינים אותו

MEH-4733. התזכורת נפתחת כל יום שני כ-issue (job `traffic_report` ב-`recurring-checks.yml`). את הדוח כותב Claude בשיחה בפרויקט, כשספיר מבקשת.

## מה יש בדוח

- השבוע האחרון שהסתיים, ראשון עד שבת לפי שעון ישראל, מול השבוע שלפניו.
- לכל היותר **שלוש מסקנות**, טבלה אחת, ומה אי אפשר לדעת.
- כותבים «כניסות» או «צפיות», לא «אנשים». כשהמספרים קטנים, אומרים את זה.
- הדוח הוא מסמך פרטי. הריפו ציבורי: לא כותבים מספרים ב-issue או בקובץ כאן.

## מאיפה המספרים

יומן הבקשות של Vercel (connector, קריאה בלבד): `create_observability_query`, המדד `vercel.request.count`, ‏`granularity {"days": 1}`, ‏`bucketTimezone Asia/Jerusalem`.

הסינון הבסיסי: `request_hostname eq 'mehamakor.co.il' and bot_category eq '' and client_ip_country eq 'IL'`. בלי סינון המדינה, רוב התנועה היא בדיקת הזמינות שלנו.

| מדד | תוספת לסינון |
|---|---|
| כניסות מגוגל | `referrer_hostname eq 'www.google.com' and startswith(route, '/[locale]')`, בלי `/admin`, ‏`/producer/`, ‏`/c/`, ‏`/v/` ו-`/oauth` |
| צפיות בעמודי בתי עסק | POST שנגמר ב-`/view` |
| לחיצות ליצירת קשר | POST שנגמר ב-`/contact-click` או ב-`/whatsapp-click` |
| בדיקות מחיר | POST ל-`/api/product-orders/quote` |
| הזמנות שנשלחו באתר | POST ל-`/api/product-orders` ול-`/api/product-orders/custom` (הזמנה אישית), מכל מדינה |
| טופסי הצטרפות | POST ל-`/api/auth/register/producer`, מכל מדינה |

בהזמנות, בטפסים ובלחיצות מוסיפים `http_status` ל-`groupBy` וסופרים רק תשובות 2xx: בקשה שנדחתה (409, 422, 429) היא לא הזמנה.

## מה בודקים לפני ששולחים

- **יום חריג:** אם יום אחד מחזיק חלק גדול מהשבוע, מפרקים אותו לפי `client_user_agent` ואומרים את זה בדוח. ייתכן שאלה בדיקות שלנו.
- **סך הכניסות, כניסות ישירות ופתיחות של `/join`:** לא מפרסמים. האתר טוען עמודים מראש, והיומן לא מפריד בין זה לפתיחה אמיתית.
- **Sentry pageloads:** לא מתאים. ה-SDK נטען מאוחר (MEH-4277).
- **PostHog:** קריאה בלבד. נותן את השלבים בטופס ההצטרפות (`join_viewed`, ‏`producer_register_step_viewed` לפי `step`, ‏`producer_register_submitted`). תמיד מסננים `properties.$host = 'mehamakor.co.il'`, כי גם staging וה-previews שולחים לאותו פרויקט. סופרים דפדפנים (`uniq(distinct_id)`) ורק של מי שאישרו עוגיות. אזור הזמן של הפרויקט הוא UTC, אז ממירים לשעון ישראל. בודקים אם כמה דפדפנים מחזיקים את רוב הצפיות.
