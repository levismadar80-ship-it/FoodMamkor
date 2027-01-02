# ביקורות

**מה הן עושות.** לקוחה שיצרה קשר עם בית עסק, שקיבלה ממנו הזמנה או סל הצלה, או שנרשמה באתר לאירוע או לסדנה שלו שכבר היו, יכולה לכתוב ביקורת. דירוג של סל הצלה שנאסף הוא ביקורת על בית העסק, דרך אותו כותב (MEH-4242); הסל שומר רק את מה ששייך לסל. טופס הסל (`frontend/components/rescue/RescueReview.jsx`) מציע כמה מילים ותמונה אחת, שתיהן לא חובה, רק כשהשרת אומר `review_goes_public`; למי שכבר כתבה ביקורת על בית העסק הוא מראה כוכבים ותגים בלבד ואומר שהדירוג לא יופיע בדף (MEH-4467). הביקורת עוברת בדיקת AI, בית העסק יכול להשיב, והניהול יכול להסתיר. יש דיווח על ביקורת מתוך תפריט ⋮. לקוחה יכולה לצרף עד 3 תמונות לביקורת (MEH-3034): מיקום ופרטי מכשיר נמחקים מהקובץ, ובדיקת AI רצה לפני שהתמונה נשמרת. הניהול מסתיר תמונה אחת בלי להסתיר את הביקורת.

**Routes**
* `frontend/app/[locale]/producer/dashboard/reviews/`
* `frontend/app/[locale]/admin/reviews/`
* הביקורות עצמן מרונדרות בתוך דף בית העסק.

**קבצים מרכזיים**
* `backend/app/routers/reviews.py`
* `backend/app/routers/review_reply_suggest.py` · `backend/app/services/reply_writer.py` — "הצעת תשובה" (MEH-3480): `POST /reviews/{review_id}/reply/suggest`, רק בעלת העסק שעליו הביקורת. טיוטה בלבד; שום דבר לא נשמר או נשלח עד "שמירה" (`PUT /reviews/{review_id}/reply`, שבודקת אותה). משפט שמבטיח החזר, זיכוי, הנחה, מתנה או משהו בחינם יורד — הסינון הוא רשימה, best-effort, ושמירת התשובה עדיין עוברת בדיקה.
* `frontend/components/AiTextSuggest.jsx` — הכפתור והתצוגה המקדימה הניתנת לעריכה, משותפים עם "הצעת תיאור" של מוצר.
* `backend/app/routers/testimonials.py` · `backend/app/services/testimonials.py` — צילומי מסך של המלצות שבית העסק העלה (MEH-4271), עד 10, ב-`producers.testimonial_images`, והתמונות ב-Cloudflare R2 שלנו תחת people/praise (MEH-4839). נולדים "ממתין", ורק מה שהאדמין אישר מגיע לדף (`ProducerDetailOut.testimonial_images`). זו לא ביקורת: לא בדירוג, לא בספירה ולא ב-JSON-LD.
* `frontend/components/producer/TestimonialsCard.jsx` — הכרטיס "המלצות שקיבלתם" ב-`/producer/dashboard/reviews`: העלאה, סטטוס לכל צילום, מחיקה.
* `frontend/app/[locale]/producer/[id]/components/TestimonialShots.jsx` — "מה לקוחות כתבו לנו" בדף העסק, מיד אחרי "מוצרים": שורה בגלילה הצידה, לחיצה פותחת את ה-Lightbox. ליד הכותרת "!" קטן: לחיצה פותחת Popover עם "צילומים שבית העסק בחר להציג. מהמקור לא מאמתת את מה שכתוב בהם."
* `frontend/app/[locale]/admin/testimonials/page.js` — תור האישור של האדמין; המונה `pending_testimonials` ב-`/admin/dashboard`.
* `backend/app/services/review_conflicts.py` — ביקורת של מי שהיא עכשיו הבעלים של העסק, או של עסק מאותה קטגוריה, יורדת מהרשימה הציבורית ומהדירוג. מחושב בכל קריאה, לא נשמר.
* `frontend/components/ReviewsSection.jsx` — הטופס נפתח כשהשרת עונה `can_write_first` בעמוד הראשון של הביקורות (MEH-4242): מי שקיבלה סל הצלה או הזמנה, או פנתה ממכשיר אחר, כותבת מדף בית העסק בלי ללחוץ קודם על כפתור קשר. אותם תנאים כמו בשמירה עצמה. לחיצה על כפתור קשר באותו ביקור, או קישור לביקורת, פותחים כמו קודם.
* `backend/app/services/review_photos.py` · `backend/app/routers/upload.py` (`POST /upload/review-photo`) · `frontend/components/ReviewPhotoPicker.jsx` · `frontend/components/ReviewPhotoRow.jsx` · `frontend/components/admin/AdminReviewPhotos.jsx` — תמונות בביקורת (MEH-3034). ההעלאה מקודדת מחדש ל-JPEG בלי EXIF/GPS והערות (HEIC נדחה עם הודעה; הטפסים מבקשים מהטלפון JPEG), בודקת ב-AI לפני השמירה (REJECTED = 422 ושום דבר לא נשמר; בלי verdict התמונה עוברת), ושומרת ב-Cloudflare R2 שלנו תחת people/reviews של המעלה (`backend/app/services/people_photos.py`, MEH-4837; תמונות ישנות עוברות לשם בעבודה הלילית, `backend/app/services/people_photos_move.py`, ותמונה שאף שורה לא משתמשת בה נמחקת אחרי שבוע, `backend/app/services/people_photos_cleanup.py`). ביקורת מקבלת רק כתובות משם. הסתרה: `PUT /admin/review-photos/{photo_id}/hide` ו-`/unhide`; תמונה מוסתרת לא חוזרת, לא בעריכה ולא בביקורת על עסק אחר (השוואה לפי מזהה הקובץ; הסתרה חלה על אותו קובץ בכל הביקורות של הכותבת), ואינה תופסת אחד משלושת המקומות. תמונה שהוסרה, ביקורת שנמחקה, חשבון שנמחק ובית עסק שנמחק מוחקים את הקבצים אחרי ה-commit. התמונות מוצגות גם בלוח הבקרה של בית העסק (`frontend/app/[locale]/producer/dashboard/reviews/page.js`).
* `signed_up_and_took_place` ב-`backend/app/services/review_ordered_here.py` — הרשמה באתר לאירוע או לסדנה שכבר היו היא הוכחה לביקורת ראשונה (MEH-4467, 29/12/2026): אותו מייל, מאומת. סימון "לא הגיע" לא חוסם, כדי שבית עסק לא יוכל למנוע ביקורת. בלי התווית "הזמנה דרך מהמקור".
* `send_review_requests` ב-`backend/app/services/registration_reminders.py` — בערב שאחרי אירוע או סדנה, מייל אחד "איך היה" עם קישור לביקורת למי שנרשמה באתר (MEH-4467). פעם אחת לכל בית עסק; לא למי שסומנה "לא הגיע" או שכבר כתבה.
* `backend/app/services/review_asked.py` — שאלנו כבר? שתי העבודות ששואלות "איך היה" (אחרי הזמנה, אחרי אירוע או סדנה) קוראות מכאן, כדי שאדם ישמע על כך פעם אחת. נרשמת נזכרת 30 יום אחרי המועד, ואז ההרשמה נמחקת.
* `backend/app/services/review_ordered_here.py` — "הזמנה דרך מהמקור" (MEH-4127): תווית על ביקורת של מי שקיבלה הזמנה (`handed`) מאותו בית עסק דרך האתר. מחושב בכל קריאה, שאילתה אחת לכל עמוד, לא נשמר ולא משנה דירוג או סדר.
* `frontend/components/producer/RequestReviewCard.jsx` — בקשת ביקורת מלקוחות. מתחת לכפתור קישור למדריך `frontend/app/[locale]/about/for-businesses/guides/asking-for-reviews/` (29/11/2026).
* `backend/app/routers/admin_review_link.py` · `frontend/components/admin/ReviewLinkPanel.jsx` — אותו קישור לבקשת ביקורת, נוצר מעמוד העריכה באדמין לעסק מאושר, כדי לשלוח לבעלים מוכן (MEH-4026). הכתובת נבנית ב-`backend/app/services/review_invite.py`, כמו בצד הבעלים.
* `frontend/components/ReviewCardCanvas.jsx` — כרטיס שיתוף של ביקורת.
* `frontend/app/[locale]/home/HomeReviewNudge.jsx` · `frontend/lib/contact-history.js` — כרטיס "איך היה אצל X?" בדף הבית, למי שפנתה לבית עסק לפני 2–14 ימים (MEH-4092). נשמר בדפדפן בלבד; "כתבו ביקורת" מוביל לטופס בדף בית העסק, ואחרי "לא עכשיו" או הכפתור לא שואלים שוב על אותו עסק.
* `backend/app/services/mcp_owner_reviews.py` — מחיבור AI של בית העסק (שרת ה-MCP של בעלי העסק, MEH-2109): קריאת הביקורות והנתונים של העמוד, ותשובה לביקורת בתצוגה מקדימה ואז אישור, דרך `apply_review_reply` ב-`backend/app/routers/reviews.py`, עם אותה בדיקת AI ואותה מגבלה של 30 בשעה. טסט: `tests/test_owner_mcp_reviews.py`.

**Flags.** אין. בדיקת ה-AI נכשלת פתוח בלי `ANTHROPIC_API_KEY`: ביקורת נשמרת בלי verdict ונבדקת שוב בשמירה הבאה. "הצעת תשובה" בלי מפתח עונה 503 בעברית, ובעלת העסק כותבת בעצמה.

**טסטים**
* `tests/test_reviews.py`
* `tests/test_meh2349_review_ai_flag.py` · `tests/test_meh2390_review_fail_open_rechecks.py`
* `tests/test_meh2348_review_hide_sticky.py` · `tests/test_meh2381_review_edited_after_hidden.py` · `tests/test_meh2389_review_hide_not_found_code.py` · `tests/test_meh2409_deleted_review_edit_404.py`
* `tests/test_meh3221_reviews_public_name.py` · `tests/test_meh3223_report_admin_email.py`
* `tests/test_meh3480_review_reply_suggest.py` · `frontend/__tests__/ReviewReplySuggest.test.jsx` — "הצעת תשובה": רק הבעלים, כלום לא נשמר, הבטחות יורדות, מגבלות.
* `tests/test_meh4026_admin_review_link.py` · `frontend/__tests__/AdminLinkPanels.test.jsx` — קישור הביקורת מהאדמין: רק אדמין, רק עסק מאושר, הטוקן קשור לעסק.
* `frontend/__tests__/HomeReviewNudge.test.jsx` · `frontend/__tests__/ContactHistoryReviewNudge.test.js` — כרטיס הביקורת בדף הבית: חלון 2–14 ימים, 0/1/רבים, סגירה לתמיד.
* `frontend/e2e/flows/58-visitor-contact-review-journey.spec.ts` — מסע המבקרת מול ה-backend האמיתי: לחיצה על WhatsApp בדף עסק, וכעבור 3 ימים הכרטיס בבית מוביל לביקורות של אותו עסק ונסגר לתמיד.
* `tests/test_meh4467_signup_review_request.py` — המייל אחרי אירוע או סדנה: מי מקבלת, מתי, ופעם אחת לכל בית עסק.
* `tests/test_meh4127_review_ordered_here.py` · `frontend/__tests__/ReviewOrderedHere.test.jsx` — "הזמנה דרך מהמקור": רק הזמנה שנמסרה, רק מאותו בית עסק; 0/1/רבים.
* `tests/test_meh4271_testimonials.py` — צילומי המלצות: רק מאושר ציבורי, בעלים רק של העסק שלה, מגבלה 10, magic bytes, הדירוג לא זז.
* `frontend/__tests__/TestimonialShots.test.jsx` — הבלוק הציבורי (0 / 1 / הרבה, פתוח / סגור).
* `frontend/__tests__/TestimonialsCard.test.jsx` · `frontend/__tests__/AdminTestimonialsQueue.test.jsx` — הכרטיס של בעלת העסק ותור האדמין (0 / 1 / הרבה).
* `tests/test_meh4467_review_after_signup.py` — הרשמה שפותחת ביקורת ומה לא פותח אותה: 0/1/2 הרשמות, מבוטלת, המתנה, תאריך עתידי, מייל לא מאומת, סדנה שנדחתה, בית עסק אחר.
* `frontend/components/ui/RatingDistribution.jsx` — כמה דירוגים לכל כוכב: בביקורות של בית העסק ובסיכום דירוגי הסלים בלוח הבקרה (MEH-4467).
* `tests/test_meh4242_one_review.py` — מערכת ביקורות אחת: דירוג סל הופך לביקורת על בית העסק, נבדק, נספר בדירוג, לא דורס ביקורת קודמת; הזמנה שנמסרה פותחת את הטופס; `can_write_first` אומר מה שהשמירה תענה; טקסט ותמונה מהסל, ומה נשאר עם הסל. `frontend/__tests__/RescueReviewWords.test.jsx` — הטופס של הסל. `frontend/__tests__/ReviewsSection.test.jsx` — הטופס בדף נפתח לפיו (0/1/רבים).
* `tests/test_meh3034_review_photos.py` · `frontend/__tests__/ReviewPhotos.test.jsx` — תמונות: ניקוי EXIF/GPS, דחייה לפני שמירה, רק העלאה של המחברת מתיקיית הביקורות, תקרה של 3, הסתרה באדמין; 0/1/רבים בטופס ובתצוגה. הטופס שולח רשימת תמונות רק אחרי שהביקורת הקודמת נפתחה בו, או כשנוספה תמונה, כדי שקריאה שנכשלה לא תמחק תמונות שמורות; ורשימה שלא נטענה מציגה "נסו שוב" (`frontend/__tests__/ReviewsSection.test.jsx`, MEH-3625).
* `tests/test_meh4837_people_photos.py` — תמונות של אנשים ב-R2: שמירה, מחיקה, בעלות על הכתובת, והמעבר הלילי מ-Cloudinary.
* `tests/test_meh3258_review_conflicts.py` — ניגוד עניינים (בעלים / מתחרה) וכל הטריגרים לחישוב הדירוג מחדש.

**מזהי רישום שזה מכסה.** `reviews_contacted`, `review_request`.
