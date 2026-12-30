# עדכונים מבית העסק

**מה זה עושה.** בית עסק כותב עדכון קצר על מה שחדש אצלו (עד 300 תווים, ותמונה אם רוצים). העדכון מופיע בעמוד העסק 7, 30 או 90 יום (ברירת המחדל 30), ומי ששמר את העסק מקבל התראה בפעמון הרגיל, כמו על מוצר או אירוע חדשים (סוג ההתראה `new_post`, השדה `notify_new_post`). כל לקוח מקבל התראה על עדכון לכל היותר פעם בשבוע מאותו עסק, והודעה אחת בלבד: ב-WhatsApp למי שהפעיל אותו לעסק הזה, ולשאר בדפדפן; אם ה-WhatsApp לא נשלח, ההודעה עוברת לדפדפן (MEH-4467, 30/12/2026). עד 10 עדכונים פעילים בבת אחת. עדכון נמחק לגמרי 90 יום אחרי שהסתיים. הטקסט עובר בדיקת AI כמו כל טקסט של בעלי עסקים (הסוג `post`). הבדיקה רצה גם לעסק שעוד לא אושר, כי העדכונים שלו יוצאים לאור ברגע האישור. עדכון שסומן כגבולי נשמר, נכנס לסיכום של המנהלת, ולא שולח התראה לעוקבים. עסק שעוד לא אושר לא שולח התראות. התמונה חייבת להיות העלאה של בעלת העסק עצמה. כמו ה«Updates» בפרופיל העסק בגוגל (MEH-4569, ספיר 10/12, אפשרות ג׳).

**מה בעל העסק רואה (MEH-4467, 30/12/2026).** מעל «פרסום העדכון»: כמה לקוחות ביקשו עדכונים וכמה מהם יקבלו התראה עכשיו (`AlertReachLine` עם `kind="post"`, מ-`GET /producers/me/alert-reach`). ליד כל עדכון שפורסם: לכמה לקוחות נשלחה התראה, וכמה מהם הזמינו באתר בשבוע שאחרי. מספר המזמינים מוצג רק אחרי שהשבוע נגמר לכל מי שקיבל את ההתראה, ורק מ-5 מזמינים ומעלה (`RARE_BELOW`), כי מספר שעולה עם הזמנה מגלה מי ביקש עדכונים. לכן בעדכון של 7 ימים הוא לא מופיע. הזמנה שהמשימה השבועית יצרה לא נספרת, והמספרים נעלמים כשהשורות ב-`alert_log` נמחקות אחרי 30 יום. הם לא חלק מהעמוד הציבורי.

**שליחה לקבוצת WhatsApp (MEH-4467, 30/12/2026, ספיר בחרה «בשני המקומות»).** אחרי «העדכון פורסם» יש כפתור «שליחה בוואטסאפ», וליד כל עדכון פעיל אחר קישור קטן באותו שם (`frontend/components/dashboard/UpdateShare.jsx`). הלחיצה פותחת את WhatsApp בלי מספר, ובית העסק בוחר קבוצה או שיחה ושולח בעצמו. ההודעה היא טקסט העדכון ואז «להזמנה: קישור» כשיש הזמנות באתר, או «לכל הפרטים: קישור» כשאין (`frontend/lib/update-share.js`). התמונה של העדכון לא נשלחת: קישור wa.me מעביר טקסט בלבד, ובצ'אט מופיעה התצוגה המקדימה של החנות. עמוד החנות שמור במטמון, ולכן הוא לא קורא מהכתובת איזה עדכון שותף. עסק שעוד לא אושר לא רואה את הכפתור. הלחיצה נספרת (`update_share_tapped`), בלי הטקסט.

**«הצעת ניסוח» (MEH-4467, 30/12/2026, ספיר בחרה «כפתור בתוך הטופס»).** מתחת לשדה העדכון: בעלי העסק כותבים כמה מילים, לוחצים, ומקבלים ניסוח שאפשר לערוך. הוא נכנס לשדה רק ב«שימוש בהצעה», ושום דבר לא מתפרסם מעצמו. התמונה, הזמן להצגה והפרסום לא משתנים. אותו כפתור נמצא גם בתשובה ב«שאלות ותשובות» ובשדה «כמה מילים» של בעלי העסק (`frontend/components/dashboard/WritingHelp.jsx`, `backend/app/services/writing_helper.py`). הניסוח לא מוסיף מספר, יום, הבטחה או טענה שלא נכתבו, ולא מוצג אם מספר שנכתב נעלם. הטסטים `frontend/__tests__/WritingHelp.test.jsx` ו-`tests/test_meh4467_writing_help.py`.

> לא «מה חדש»: זה השם של מסך העדכונים של האתר עצמו. ולא «מגזין».

**ההטבה נשארת נפרדת.** מבחינת בעלת העסק זה מסך אחד, «עדכונים והטבות», אבל ההטבה נשמרת בטבלה משלה (`active_offer`), כי רק היא מופיעה בכרטיסים ובמפה. סגירה בחג או בחופשה לא נכתבת כעדכון: הטופס מפנה ל«שעות מיוחדות» ול«מצב חופשה», כדי ששעות הפתיחה יהיו נכונות.

**Routes**
* `frontend/app/[locale]/producer/dashboard/offer/` — «עדכונים והטבות»: כרטיס העדכונים למעלה (`frontend/app/[locale]/producer/dashboard/offer/PostsCard.jsx`), ההטבה מתחתיו. האריח ב«כלים» (`frontend/app/[locale]/producer/dashboard/tools/page.js`).
* `GET/POST /producers/me/posts`, `DELETE /producers/me/posts/{post_id}` — של בעלת העסק (`backend/app/routers/producer_posts.py`).
* `GET /admin/producers/{producer_id}/posts`, `DELETE /admin/producers/{producer_id}/posts/{post_id}` — רשימה ומחיקה בניהול, בעמוד העריכה של העסק (`frontend/components/admin/AdminBusinessPostsPanel.jsx`).
* בעמוד העסק: «עדכונים מבית העסק» מעל המוצרים, העדכון האחרון פתוח והשאר תחת «עוד עדכונים» (`frontend/app/[locale]/producer/[id]/components/ProducerPosts.jsx`, העוגן `#section-posts`, שאליו מקשרת ההתראה). העדכונים מגיעים ב-`posts` של `GET /producers/{id}` (`backend/app/services/producer_detail.py`).

**קבצים מרכזיים**
* `backend/app/models/producer_posts.py` — הטבלה `producer_posts`.
* `backend/app/services/producer_posts.py` — העדכונים הפעילים, ההתראה לעוקבים, ומה ההתראה עשתה (`owner_posts`).
* `frontend/components/producer/AlertReachLine.jsx` · `alert_reach_now` ב-`backend/app/routers/alerts.py` — לכמה לקוחות העדכון יגיע עכשיו.
* `backend/app/limits.py` — `MAX_LIVE_POSTS`.
* `backend/app/services/retention_purge.py` — מחיקה 90 יום אחרי הסיום (`docs/data/retention.tsv`).
* `frontend/components/AlertPrefsPanel.jsx` — השורה «עדכונים חדשים» בהגדרות ההתראות. עוקב שכיבה את כל סוגי ההתראות לא מקבל גם את זו (המיגרציה).

**Flags.** אין.

**טסטים**
* `tests/test_meh4569_producer_posts.py` — ה-API, התקרה, התוקף, ההתראה, המחיקה.
* `tests/test_meh4467_updates_reach.py` — פעם בשבוע, המספר שלפני הפרסום שווה למי שההתראה נשלחת אליו, והמספרים שאחריו.
* `frontend/__tests__/DashboardPostsCard.test.jsx` · `frontend/__tests__/ProducerPosts.test.jsx` · `frontend/__tests__/AdminBusinessPostsPanel.test.jsx` · `frontend/__tests__/DashboardOfferPage.test.jsx`

**מזהי רישום שזה מכסה.** `posts`, `offer`.
