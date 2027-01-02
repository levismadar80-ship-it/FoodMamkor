# פוסט על בית העסק באינסטגרם ובפייסבוק של מהמקור

**מה הוא עושה.** בית עסק שהסכים מקבל פוסט אחד עליו בחשבונות של מהמקור, יום אחרי שהעמוד שלו עלה לאוויר, ב-12:00 שעון ישראל, פוסט אחד ביום לכל היותר (MEH-3324). ההסכמה היא תיבה לא מסומנת בהרשמה ובשיוך העמוד, מתג בעריכת העמוד מתחת לשדה האינסטגרם, ומתג באדמין לכן שניתן בווטסאפ. כיבוי ההסכמה מבטל פוסט שעוד מחכה בתור. הנוסח (ספיר 15/11 ו-9/12) אומר שמשתמשים רק בתמונות מהעמוד, רק כדי לפרסם את בית העסק, ושבסימון בעל העסק מאשר שמותר לפרסם אותן. ספיר מאשרת כל פוסט במסך האדמין, והאתר מפרסם אותו בעצמו דרך Meta בשעה שלו (ראו "מצב" למטה, ספיר 16/12). פוסט שלא אושר לא עולה.

**כשרות.** הכיתוב לא אומר "כשר", גם כשיש תעודה בתוקף: הפוסט נשאר גם אחרי שהתעודה פגה (MEH-2572, `backend/app/services/kashrut_claim_words.py`).

**ניתוק בעלים.** ‏`backend/app/routers/producer_owner_detach.py` מכבה את ההסכמה ומבטל את הפוסט שבתור: ההסכמה שייכת לבעלים שנתנו אותה, ולא עוברת לבאים אחריהם.

**התור (MEH-3327).** פוסט נכנס לתור בכל דרך שבה עמוד עולה לאתר: אישור (`backend/app/routers/admin_decisions.py`), פרסום טיוטה בהסכמה (`backend/app/routers/producer_draft_preview.py`), קבלת הזמנת בעלים שמפרסמת (`backend/app/routers/producer_owner_invite.py`, ובחשבון קיים `backend/app/routers/producer_owner_invite_existing.py`), חזרה מהשהיה, והסרת סימון "עסק בדיקה" (`backend/app/routers/admin_test_business.py`); וגם כשההסכמה נדלקת (מכבויה) לבית עסק שכבר באתר. אחרי פוסט שסומן "לא לפרסם" או "שגיאה" לא נוצר פוסט חדש; רק פוסט שבוטל מפנה מקום. רק עם הסכמה, עמוד מאושר עם כתובת, תמונה, לא עסק בדיקה, ובלי פוסט אחר שלו בתור או שפורסם. המועד: 12:00 שעון ישראל ביום הפנוי הראשון החל ממחר, בלי שבת וחגים (`backend/app/services/hebrew_calendar.py`, ספיר 10/12); יום שנתפס ברגע האחרון (האינדקס "אחד ביום") מעביר ליום הבא. הכנסה לתור נועלת את שורת בית העסק (`with_for_update`), כמו הכיבוי, כך שפוסט לא נכנס רגע אחרי שבוטל. כל יציאה מהאתר (הסתרה, דחייה, מחיקה) עוברת ב-`delist_business` ומבטלת את הפוסט שבתור, אחרי נעילת שורת בית העסק באותו סדר; סימון כעסק בדיקה מבטל גם הוא. התמונה חייבת להיות כתובת העלאה של Cloudinary; אחרת נחשב שאין תמונה. התמונה היא הראשונה בעמוד, חתוכה ב-Cloudinary ל-1080×1350 JPEG.

**המייל לבעלים (ספיר 10/12).** כשהפוסט מסומן "עלה", נשלח לבעל העסק מייל (`notify_owner_brand_post` ב-`backend/app/services/content_notifications.py`) עם הקישור לפוסט, בקשה לאשר את הזמנת ה-Collab כשיש תיוג, וקישור לעמוד. לא נשלח כשפוסט שבוטל מסומן "עלה" מאוחר (בית העסק יצא או ביטל הסכמה), ולא לעסק בדיקה.

**הסטורי (MEH-4467, ספיר 29/12).** מיד אחרי שהפוסט עלה באינסטגרם ונשמר, עולה סטורי אחד שמתייג את בית העסק, תחת אותו אישור ואף פעם לא בלי הפוסט. מסך האדמין מצייר אותו בדפדפן (אחד עשר עיצובים שמתחלפים לפי יום הפרסום. שישה הם נוף או שולחן ערוך, ותמונת בית העסק היא השמש: למי שמגדל שדות עם מה שהוא מוכר, לכל השאר שולחן עם מה שהוא מוכר. חמישה הם פוסטרים: פסים ותווית נייר, אוכל שממלא את הדף, בול דואר, דף ציורים בעט וציור בצבע. לחוות בשר מצויר הנוף במקום דף הציורים. בכולם מצויר מה שבית העסק מוכר, ובית עסק טבעוני לא מקבל בעלי חיים), והאישור שולח ושומר את התמונה שספיר ראתה. התיוג יושב היכן שהתמונה מדפיסה את ה-@ (`STORY_TAG` ב-`backend/app/models/social_posts.py`). אין חשבון לתייג: אין סטורי. סטורי שנכשל: הפוסט נשאר "עלה", הסיבה ב-`error`, ונשלח מייל לספיר; אין ניסיון חוזר. לפני הסטורי נבדקים שוב החשבון וההסכמה: אם בית העסק שינה אותם אחרי האישור, אין סטורי. אם השרת נעצר בין הפוסט לסטורי, הריצה הבאה רושמת "לא ידוע אם הסטורי עלה", שולחת את המיילים ולא מפרסמת שוב. המייל לבעלים מזכיר את הסטורי רק כשאינסטגרם אישר שהוא עלה. קישור לא נכנס לסטורי: ה-API של Meta לא תומך במדבקת קישור.

**מצב.** חלקים א (טבלה, MEH-3325), ב (הסכמה, MEH-3326) וג (תור ומסך אדמין, MEH-3327). מ-16/12 (ספיר: "כמו הגדולים: כפתור אישור ו-Meta") ספיר מאשרת פוסט בלחיצה במסך האדמין, והאתר מפרסם אותו בעצמו ב-12:00 דרך Meta Graph API: אינסטגרם עם הזמנת Collab לבית העסק, ואז העמוד בפייסבוק (`backend/app/services/social_publisher.py`, משימת `social-publish-noon` ב-`backend/app/startup.py`, רק ב-production ורק עם `META_PUBLISH_TOKEN`). אינסטגרם שסירב: הפוסט מסומן "שגיאה" וספיר מקבלת מייל; פייסבוק שסירב אחרי אינסטגרם: הפוסט "עלה" עם הערה. אין ניסיון חוזר. הפוסט "נתפס" (`publish_started_at`, נשמר לפני הפנייה ל-Meta), כך שקריסה באמצע לא שולחת אותו פעמיים; תפיסה שלא הסתיימה תוך 30 דקות נסגרת כ"שגיאה" עם "לא ידוע אם הפוסט עלה". אין פרסום בשבת, בחג או ביום שאינו היום של הפוסט. אין "ביטול אישור": הדרך חזרה היא "לא לפרסם". פוסט שעוד לא אושר מופיע במייל הבוקר של 08:00 תחת "ממתינים לאישור שלך" (`todays_post_lines` ב-`backend/app/services/social_post_queue.py`, נקרא מ-`backend/app/services/admin_digest.py`), ופוסט שעבר יומו בלי שיצא עובר ליום הפנוי הבא (`slide_overdue`, מ-`backend/app/services/admin_pending_reminder.py`). פוסט שלא אושר לא עולה.

**Routes**
* `GET` / `PUT /producers/me/social-consent` — הבעלים (`backend/app/routers/producer_social.py`).
* `PUT /admin/producers/{producer_id}/social-consent` — אדמין, מקור "whatsapp_admin".
* `POST /auth/register/producer` ו-`POST /producer-claim` מקבלים `social_consent`.
* `GET /admin/social-posts`, ‏`POST /admin/social-posts/{post_id}/approve` ו-`POST /admin/social-posts/{post_id}/outcome` — המסך "פוסטים לרשתות" (`backend/app/routers/admin_social_posts.py`).

**קבצים מרכזיים**
* `backend/app/models/social_posts.py` — הטבלה `social_posts` והאילוצים שלה.
* `backend/app/services/social_consent.py` — הדלקה, כיבוי וביטול הפוסט שבתור. המקום היחיד שכותב את עמודות ההסכמה.
* `backend/app/services/social_post_queue.py` — הכנסה לתור (מועד, נוסח, תמונה, תיוג) וביטול. נקרא מ-`backend/app/routers/admin_decisions.py`, `backend/app/routers/admin.py` ו-`backend/app/services/booking_cancellations.py`.
* `frontend/app/[locale]/admin/social-posts/page.jsx` — מסך האדמין.
* `frontend/components/admin/PostStory.jsx` — התצוגה המקדימה של הסטורי ליד כפתור האישור; `frontend/components/admin/tagged-story-draw.js` — הציור, עם `frontend/components/admin/story-print/posters.js`, `frontend/components/admin/story-print/sketch.js` ו-`frontend/components/admin/story-print/gouache.js` (הפוסטרים), `frontend/components/admin/story-print/poster-kinds.js` (מה מצויר לכל סוג בית עסק), `frontend/components/admin/story-print/scene.js` (איזה סוג, לפי הקטגוריה) ו-`frontend/components/admin/story-print/words.js` (המילים).
* `frontend/components/SocialConsentCheckbox.jsx` — התיבה בהרשמה (`frontend/app/[locale]/register/producer/steps/ConsentSubmit.jsx`) ובשיוך (`frontend/app/[locale]/claim/ClaimClient.jsx`).
* `frontend/components/SocialConsentToggle.jsx` — המתג בעריכת העמוד (`frontend/app/[locale]/producer/dashboard/edit/cards/ContactChannelsCard.jsx`).
* `frontend/components/admin/AdminSocialConsentToggle.jsx` — המתג במסך העריכה של האדמין.
* הקופי: `social_consent` ו-`admin.producers.social_consent` ב-`frontend/messages/he.json`.

**Flags.** אין.

**טסטים**
* `tests/test_meh3325_social_posts_schema.py` — **השומר** של הטבלה: אילוצים, פוסט אחד ביום, פוסט אחד בתור לעסק.
* `tests/test_meh3326_social_consent.py` — **השומר** של ההסכמה: הרשמה, שיוך, הבעלים, אדמין, וכיבוי שמבטל את התור.
* `frontend/__tests__/SocialConsent.test.jsx` — התיבה, המתג והמתג באדמין, עם הנוסח המאושר.
* `tests/test_meh3327_social_post_queue.py` — **השומר** של התור: מועד, אחד ביום, דילוג על שבת וחגים (שעון ישראל מוקפא), מי לא מקבל פוסט, אישור, השהיה, דחייה, הסכמה, מסך האדמין והמייל לבעלים.
* `tests/test_meh3327_social_publisher.py` — **השומר** של הפרסום: אישור (אדמין בלבד, רק פוסט בתור), ופרסום דרך Meta מזויף: רק מאושר ורק בשעה, רק ב-production עם טוקן, אינסטגרם ואז פייסבוק, שגיאה ומייל, בית עסק שירד, ושתי ריצות שמפרסמות פעם אחת.
* `tests/test_meh4467_post_story.py` — **השומר** של הסטורי: נשמר עם האישור, עולה פעם אחת אחרי הפוסט עם תיוג, ולא נוגע בפוסט כשהוא נכשל.
* `frontend/__tests__/AdminSocialPostsPage.test.jsx` — מסך האדמין.
* `frontend/__tests__/TaggedStoryDraw.test.jsx` — הסטורי: טקסט לא עולה על טקסט, התיוג על ה-@, בכל אחד עשר העיצובים, והרקע לפי מה שבית העסק מוכר: שדות למי שמגדל, שולחן ערוך למי שמכין.

**מזהי רישום שזה מכסה.** אין. זה שירות של מהמקור לבית העסק, לא כלי בתוך העמוד.
