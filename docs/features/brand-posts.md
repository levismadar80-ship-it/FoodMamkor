# פוסט על בית העסק באינסטגרם ובפייסבוק של מהמקור

**מה הוא עושה.** בית עסק שהסכים מקבל פוסט אחד עליו בחשבונות של מהמקור, יום אחרי שהעמוד שלו עלה לאוויר, ב-12:00 שעון ישראל, פוסט אחד ביום לכל היותר (MEH-3324). ההסכמה היא תיבה לא מסומנת בהרשמה ובשיוך העמוד, מתג בעריכת העמוד מתחת לשדה האינסטגרם, ומתג באדמין לכן שניתן בווטסאפ. כיבוי ההסכמה מבטל פוסט שעוד מחכה בתור. הנוסח (ספיר 15/11 ו-9/12) אומר שמשתמשים רק בתמונות מהעמוד, רק כדי לפרסם את בית העסק, ושבסימון בעל העסק מאשר שמותר לפרסם אותן. האתר לא מפרסם בעצמו: הוא שם שורה בתור, ו-Claude מפרסם דרך Metricool, או דרך Meta כשהמכסה החודשית של Metricool נגמרה, רק אחרי «כן» של ספיר (`docs/STANDING_RULES.md`).

**ניתוק בעלים.** ‏`backend/app/routers/producer_owner_detach.py` מכבה את ההסכמה ומבטל את הפוסט שבתור: ההסכמה שייכת לבעלים שנתנו אותה, ולא עוברת לבאים אחריהם.

**לחלק ג.** הכנסת פוסט לתור חייבת לנעול את שורת בית העסק (`with_for_update`), כמו הכיבוי, אחרת פוסט יכול להיכנס לתור רגע אחרי שבוטל.

**מצב.** חלק א (טבלה, MEH-3325) וחלק ב (הסכמה, MEH-3326). התור והפרסום (MEH-3327) עוד לא נבנו.

**Routes**
* `GET` / `PUT /producers/me/social-consent` — הבעלים (`backend/app/routers/producer_social.py`).
* `PUT /admin/producers/{producer_id}/social-consent` — אדמין, מקור «whatsapp_admin».
* `POST /auth/register/producer` ו-`POST /producer-claim` מקבלים `social_consent`.

**קבצים מרכזיים**
* `backend/app/models/social_posts.py` — הטבלה `social_posts` והאילוצים שלה.
* `backend/app/services/social_consent.py` — הדלקה, כיבוי וביטול הפוסט שבתור. המקום היחיד שכותב את עמודות ההסכמה.
* `frontend/components/SocialConsentCheckbox.jsx` — התיבה בהרשמה (`frontend/app/[locale]/register/producer/steps/ConsentSubmit.jsx`) ובשיוך (`frontend/app/[locale]/claim/ClaimClient.jsx`).
* `frontend/components/SocialConsentToggle.jsx` — המתג בעריכת העמוד (`frontend/app/[locale]/producer/dashboard/edit/cards/ContactChannelsCard.jsx`).
* `frontend/components/admin/AdminSocialConsentToggle.jsx` — המתג במסך העריכה של האדמין.
* הקופי: `social_consent` ו-`admin.producers.social_consent` ב-`frontend/messages/he.json`.

**Flags.** אין.

**טסטים**
* `tests/test_meh3325_social_posts_schema.py` — **השומר** של הטבלה: אילוצים, פוסט אחד ביום, פוסט אחד בתור לעסק.
* `tests/test_meh3326_social_consent.py` — **השומר** של ההסכמה: הרשמה, שיוך, הבעלים, אדמין, וכיבוי שמבטל את התור.
* `frontend/__tests__/SocialConsent.test.jsx` — התיבה, המתג והמתג באדמין, עם הנוסח המאושר.

**מזהי רישום שזה מכסה.** אין. זה שירות של מהמקור לבית העסק, לא כלי בתוך העמוד.
