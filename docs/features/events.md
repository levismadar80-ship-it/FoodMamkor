# אירועים וסדנאות

**מה הם עושים.** בית עסק מפרסם אירוע או סדנה עם תאריך, שעה ומקום; מבקרות נרשמות באתר, מקבלות אישור במייל וקישור ביטול, ובית העסק מקבל הודעה על כל הרשמה.

**Routes**
* `frontend/app/[locale]/(whats-on)/` — ‏`/events` ו-`/experiences` הם שני דפים של מסך אחד: ה-layout המשותף (`frontend/app/[locale]/(whats-on)/layout.js`) מציג את `EventsClient` פעם אחת, והלשונית נגזרת מהכתובת בלבד. מעבר לשונית הוא `router.push` אמיתי (MEH-3463). השומר: `frontend/__tests__/NoHandWrittenRouteChangeGuard.test.js`.
* הרשימה הראשונה נקראת בשרת (MEH-2233): ה-layout קורא את `/events` ואת `/experiences` בלי סינון (cache של 60 שניות) ומעביר אותן כ-`initialRows`. ‏`EventsClient` משתמש ברשימה של הלשונית שאליה הגיעו, פעם אחת, ורק כשבכתובת אין סינון. מעבר לשונית ו-Back בלי סינון מציגים מיד את הרשימה האחרונה הידועה של הלשונית (מהשרת או מטעינה קודמת), בלי שלד, ומרעננים אותה בשקט ברקע (MEH-3626). סינון שולח בקשה כמו קודם. בזמן טעינה אמיתית מוצגים רק «הכל», הצ'יפ שנבחר והצ'יפים שהיו גלויים בלשונית הזאת, כדי שצ'יפ לא יופיע ואז ייעלם. כשיש רשימה מהשרת, הקטגוריות שיש להן שורה ידועות כבר ברינדור הראשון, ולכן שורת הצ'יפים ב-HTML של השרת היא השורה שנשארת (MEH-4109). השומר: `frontend/__tests__/EventsServerFirstList.test.jsx`.
* `frontend/app/[locale]/events/[id]/`
* `frontend/app/[locale]/producer/dashboard/events/` ‏(+ `new`, `[id]/edit`)
* `frontend/app/[locale]/registration/[token]/` — ביטול הרשמה דרך הקישור במייל.

**קבצים מרכזיים**
* `backend/app/routers/events.py` · `backend/app/routers/registrations.py` · `backend/app/services/registration_waitlist.py` (רשימת המתנה לאירוע מלא, MEH-3314)
* `backend/app/services/registration_emails.py` — מיילי ההרשמה (אישור, בעלים, ביטול, תזכורת MEH-3312, רשימת המתנה והצעת מקום MEH-3314).
* `frontend/app/[locale]/events/EventsClient.jsx`
* `frontend/components/HostAddCta.jsx` — «הוסיפו אירוע», «הוסיפו חוויה» ו«מארחים חוויה? הוסיפו» ב-`/events` וב-`/experiences` (MEH-3969): בעלת בית עסק עוברת ישר לטופס בלוח הבקרה; אורחת או לקוחה מקבלות חלון קטן עם «רשמו בית עסק» (`/register/producer`), ואורחת גם «כבר רשומים? התחברו» שחוזר לטופס. אדמין לא רואה כפתור. השומר: `frontend/__tests__/HostAddCta.test.jsx`.
* `frontend/components/RegistrationOverlays.jsx` — פס ההרשמה.
* `frontend/components/RegistrationCta.jsx` — כפתור ההרשמה. לחיצה על וואטסאפ, התקשרות או «שאלה» נספרת לבית העסק (`trackChannelClick`, MEH-2991), כמו בדף בית העסק. קישור הרשמה חיצוני לא נספר. שומר: `frontend/__tests__/RegistrationCtaContactCount.test.jsx`. לחיצה על וואטסאפ (הכפתור, רשימת ההמתנה או «שאלה» עם נייד) נשלחת גם ל-PostHog כאירוע `item_whatsapp_click`, עם סוג הדף, הפריט, בית העסק והקישור, כדי לראות כמה הרשמות נסגרות מחוץ לאתר. שום דבר לא נחסם (MEH-3194). שומר: `frontend/__tests__/RegistrationCtaOffSiteWhatsApp.test.jsx`. אירוע «בלי הרשמה» (`registration_method = none`, רק אירועים, MEH-4080) מציג שורה אחת במקום הכפתור ובלי פס הרשמה, והשרת לא מקבל אליו הרשמות. שומרים: `tests/test_meh4080_event_no_signup.py`, `frontend/__tests__/RegistrationCta.test.jsx`. בטופס ההרשמה באתר, מתחת לכפתור, שורה שמציינת מול איזה בית עסק עושים את העסקה ושמהמקור לא צד לה (`frontend/components/public/NotAPartyLine.jsx`, MEH-3570).
* `frontend/components/EventRepeatField.jsx` — «האירוע חוזר כל שבוע» באירוע חדש (MEH-4082): תאריך אחרון, ונוצר אירוע נפרד לכל שבוע עד 26 שבועות, בלי לעבור את 30 האירועים העתידיים. העוקבים מקבלים התראה אחת. שומרים: `tests/test_meh4082_event_repeat_weekly.py`, `frontend/__tests__/EventRepeatField.test.jsx`.
* `frontend/app/[locale]/events/[id]/EventDetailClient.jsx` — תמונת השער: תמונת האירוע, ואם אין, התמונה הראשונה של הבעלים, כמו בכרטיס (MEH-3459). תמונת השיתוף ב-`frontend/app/[locale]/events/[id]/page.js` באותו סדר.
* אין לדף האירוע `loading.js` (הוסר ב-MEH-2109, כדי שתוכן הדף יהיה ב-HTML של השרת). בזמן המעבר נשאר הדף הקודם על המסך עם הפס העליון `frontend/components/NavigationProgress.jsx`. `SkeletonEventDetail` ב-`frontend/components/Skeleton.jsx` נשאר השלד ש-`EventDetailClient` מציג כשהוא קורא את האירוע.
* `frontend/lib/event-entry.js` — `toEventEntry` בונה את שורת האירוע לכל הרשימות. שורה בלי תמונה משלה: ב-`/events` ובבית התמונה הראשונה של הבעלים (MEH-2546); בדף בית העסק ובדף המארגן `withOwnGallery` נותנת תמונה מהגלריה שלו, קודם התמונות שאינן השער ובסבב לפי סדר התאריכים, ואם אין תמונות בכלל נשאר אייקון הקטגוריה (MEH-3892). הטסטים `frontend/__tests__/ProducerActivities.test.jsx` · `frontend/__tests__/OrganizerPage.test.jsx`.
* `frontend/components/EventForm.jsx` · `backend/app/data/form_maps/event.json` · `frontend/lib/event-draft.js` — «יש לכם מודעה על האירוע?» (MEH-3751): בטופס אירוע חדש מדביקים פוסט או הודעה ומקבלים טיוטה של הטופס, בלי שמירה. אותו מנוע ואותו route כמו במתכונים (`backend/app/services/form_filler.py`, `POST /producers/me/ai-fill/event`): קטגוריה רק מהארבע, תאריך רק מהיום ועד שנה, עיר רק מהרשימה ורק אם היא כתובה בטקסט, מחיר ומספר מקומות רק כשהמספר כתוב ליד היחידה שלו («20 ש״ח», «40 משתתפים», «בחינם» הוא 0). כתובת מהטיוטה מנקה את הנעיצה ומעבירה נקודה שמורה שנבחרה ל«כתובת אחרת». לכל שדה «?» עם ההסבר מ-`events.form.help`. הטסטים: `tests/test_meh3751_event_fill.py` · `frontend/__tests__/EventFormAiFill.test.jsx`. מ-04/12 התיבה מופיעה גם כשהאדמין יוצרת אירוע בשם בית עסק, וקוראת דרך `POST /admin/producers/{producer_id}/ai-fill/event` (ב-`backend/app/routers/form_fill.py`). «או העלו צילום של המודעה» (04/12): צילום או PDF של המודעה נהיה הטקסט שלה בתיבה (`POST /producers/me/ai-fill-image`, לאדמין `POST /admin/producers/{producer_id}/ai-fill-image`), ומשם נקראת הטיוטה כרגיל. הטסטים: `tests/test_meh3751_post_image.py` · `frontend/__tests__/FormFillBoxPhoto.test.jsx`.
* `frontend/lib/use-duplicate-source.js` — «שכפול» ברשימת האירועים פותח את `new?from=<id>` עם כל השדות מלאים חוץ מהתאריך. השורה נמצאת ברשימה של העסק עצמו, `/events/mine` (MEH-3438). הטסט `frontend/__tests__/MEH3438LessTyping.test.jsx`.

* `backend/app/services/approved_edit_moderation.py` — בדיקת AI לטקסט של אירוע בעסק מאושר, ביצירה ובעריכה של בעלת העסק (MEH-4184). REJECTED מחזיר 422, FLAGGED מוסיף שורה לסיכום הבוקר. מסלול האדמין לא נבדק.
* `backend/app/routers/admin_business_content.py` · `frontend/components/admin/AdminBusinessEventsPanel.jsx` — האדמין מוסיפה ועורכת אירועים (וחוויות, דרך ה-API) בשם בית עסק, מתוך עמוד העריכה של העסק באדמין (MEH-3873). אותו `EventForm` (`adminProducerId`), עם תיבה חובה שבית העסק אישר בכתב; ההסכמה נרשמת ביומן פעולות האדמין. עובד גם לעסק שעוד אין לו חשבון בעלים; חוויה צריכה חשבון בעלים. הטסט `tests/test_meh3873_admin_business_content.py`.
* `backend/app/routers/producer_draft_preview.py` · `frontend/app/[locale]/draft-preview/[token]/DraftPreviewClient.jsx` — אירועים בטיוטה (MEH-4181): בטיוטה בלי בעלים האדמין שומרת אירוע בלי התיבה, כי בית העסק מאשר את העמוד ואת האירוע יחד ב«פרסום העמוד». התצוגה המקדימה `/v/<code>` מציגה את האירועים מ-`GET /producer-preview/{token}/events` (שורה בלי קישור, כי לאירוע עוד אין עמוד ציבורי). עד הפרסום האירוע לא מופיע בשום מקום ציבורי. הטסט `tests/test_meh4181_draft_events.py`.
* `frontend/components/ReportButton.jsx` · `backend/app/routers/reports.py` — «דיווח על האירוע» בסוף הדף, למחוברות בלבד (MEH-4182). הדיווח מגיע ל-`/admin/reports` תחת בית העסק, עם שם הפריט וקישור אליו.

**Flags.** אין.

**טסטים**
* `tests/test_meh4184_event_groupbuy_moderation.py` — בדיקת ה-AI באירוע ובקבוצת רכישה.
* `tests/test_events.py` · `tests/test_event_end_time.py` · `tests/test_events_cross_owner.py` · `tests/test_events_mine.py`
* `tests/test_meh2763_registrations.py` · `tests/test_meh3373_registration_recipient_limit.py` · `tests/test_meh1161_event_producer_gate.py` · `tests/test_meh3314_registration_waitlist.py` · `tests/test_meh3315_party_size_attendance.py`
* `frontend/e2e/flows/manual/dashboard-manage-events.spec.ts` · `frontend/e2e/flows/08-calendar-view.spec.ts`

**מזהי רישום שזה מכסה.** `events`.
