# הפרופיל בגוגל

**מה הוא עושה.** כלי בלשונית «עריכה» של לוח הבקרה, אריח אחרי «קשר» (MEH-3641; עבר מ«כלים» ב-MEH-3723, כי הוא בודק את פרטי העסק). בעלת העסק מקבלת מדריך קצר לפתיחה או לעדכון של פרופיל עסק בגוגל, עם הקישור לעמוד שלה להעתקה ועם הכלל של גוגל נגד תמורה על ביקורות. היא מוצאת את הפרופיל שלה בגוגל ומחברת אותו לעמוד: השרת מקבל חיבור רק כשהשם או הטלפון בגוגל תואמים לבית העסק, ורק כשהפרופיל לא מחובר כבר לבית עסק אחר, והאדמין מקבלת מייל «פרטים רגישים» כשעסק מאושר משנה אותו. אחרי החיבור היא יכולה לבדוק אם השם, הטלפון והאתר בגוגל זהים לעמוד שלה, ולראות את שעות הפתיחה של שני הצדדים זו ליד זו. אותה בדיקה רצה גם לבד פעם ביום מכרטיס השאלות בדף הבית של לוח הבקרה (`frontend/components/producer/GoogleDetailsCheck.jsx`, MEH-4463), ובדפדפן נשמרות רק שלוש התוצאות תחת `mehamakor:google-check:<place_id>`; הרצה כאן מעדכנת אותן. החיבור הוא גם מה שמדליק את שורת הדירוג מגוגל בעמוד הציבורי (מ-10 ביקורות). מגוגל נשמר רק ה-place_id (תנאי השימוש, §3.2.3(b)). בלי מפתח Places הכלי מציג «לא זמין» ולא פונה לגוגל. גם הבדיקה האוטומטית קוראת קודם את מצב החיבור; רק כשזמין ומזהה הפרופיל תואם היא פונה לנתיב הבדיקה. כשלא זמין, הכרטיס משאיר קישור בלבד ומחכה שעה לפני ניסיון נוסף, ללא תוצאה שגויה. כשל אמיתי בנתיב הבדיקה נשאר שגיאת HTTP רגילה. כשגוגל כבר לא מכיר את הפרופיל שחובר (העסק עבר או נסגר וקיבל מזהה חדש, או מזהה לא תקין), נתיב הבדיקה עונה 404 עם המשפט «הפרופיל בגוגל שחובר לעמוד כבר לא קיים בגוגל. אפשר לחבר אותו מחדש.» ולא 503 «לא זמין»; מפתח API שגוי, או 400 אחר של גוגל (למשל field mask), נשאר 503; רק 404 או 400 שההודעה שלו מתחילה ב-«Not a valid Place ID» נחשבים «כבר לא קיים» (`_place_is_gone` ב-`backend/app/services/google_profile.py`). מזהה הדמה של עסק ההדגמה (`DEMO_GOOGLE_PLACE_ID`, הזרע ב-`backend/scripts/_seed_demo_business_p01.py`) לא נשלח לגוגל ולא נחשב חיבור: `live_place_id` מחזיר לו None, כך שמצב החיבור מחזיר `google_place_id: null`, הבדיקה עונה 404 «לא מחובר», ושורת הדירוג לא פונה לגוגל.

**Routes**
* `frontend/app/[locale]/producer/dashboard/google-profile/`

**קבצים מרכזיים**
* `frontend/components/dashboard/google-profile/GoogleProfileTool.jsx` — קורא את המצב ומרכיב את שלושת החלקים.
* `frontend/components/dashboard/google-profile/GoogleProfileHubTile.jsx` — האריח ב-hub של «עריכה», אחרי «קשר», לבית עסק בלבד (MEH-3723). נבדק ב-`frontend/__tests__/EditHubNav.test.jsx`.
* `frontend/components/dashboard/google-profile/GoogleProfileLink.jsx` · `frontend/components/dashboard/google-profile/GoogleProfileCheck.jsx` · `frontend/components/dashboard/google-profile/GoogleProfileGuide.jsx`
* `backend/app/routers/producer_google_profile.py` — ארבעת ה-routes של הבעלים תחת `/producers/me/google-profile`, כל אחד מהם (חוץ מקריאת המצב) 10 בשעה.
* `backend/app/services/google_profile.py` — הקריאות לגוגל וההשוואה: שם (זהה אחרי ניקוי, או לפחות שתי מילים שלמות של השם הקצר ברצף בתוך הארוך), טלפון (נייד או קווי), אתר (כל עמוד באתר שלה, או העמוד שלה כאן ולא של עסק אחר).
* `backend/app/routers/google_rating.py` — הצד של האדמין ושורת הדירוג הציבורית, שקוראת את אותו place_id. שורת הדירוג מוגבלת ל-25 קריאות לגוגל ביום (שעון ישראל, `GOOGLE_DAILY_CALL_CAP`, MEH-4061) כדי להישאר במסגרת החינמית; אחרי ה-25 היא לא מוצגת עד מחר.
* `frontend/components/GoogleRatingLine.jsx` — הדירוג מ-Google בדף בית העסק (MEH-4050): תגית בראש הדף כשב-Google יש יותר ביקורות מאשר אצלנו, וכרטיס בראש אזור הביקורות. בקשה אחת לשניהם. הדירוג מגיע מהדפדפן אחרי הטעינה, ולכן עד שהוא מגיע הכותרת שומרת שורה ריקה בגובה התגית (`GoogleRatingChipSlot`, רק כשאצלנו פחות מ-10 ביקורות), כדי שהדף לא יקפוץ (04/12).

**Flags.** אין. משתמש ב-`GOOGLE_PLACES_API_KEY` הקיים.

**טסטים**
* `tests/test_google_rating.py` — שורת הדירוג הציבורית, כולל התקרה היומית (MEH-4061): 204 אחרי התקרה, איפוס ביום חדש, ובלי ספירה כשאין place_id או מפתח.
* `tests/test_meh3641_owner_google_profile.py` — **השומר**: חיבור רק בהתאמה, 409 על פרופיל של מישהו אחר, ניתוק בלי קריאה לגוגל, «לא זמין» בלי מפתח, שום דבר מגוגל לא נשמר, ומגבלת הקצב.
* `tests/test_meh4149_text_search_service_area.py` — כל חיפוש בגוגל (של האדמין ושל הבעלים) כולל עסקים בלי כתובת חנות (`includePureServiceAreaBusinesses`), ובקשת החיפוש נבנית רק ב-`text_search_request()` ב-`backend/app/services/google_profile.py` (MEH-4149).
* `frontend/__tests__/GoogleProfileTool.test.jsx` — כל המצבים במסך: לא מחובר, 0 / 1 / כמה תוצאות, מחובר, בדיקה שלא רצה / הצליחה / נכשלה, «לא זמין».

**מזהי רישום שזה מכסה.** `google_profile`.
