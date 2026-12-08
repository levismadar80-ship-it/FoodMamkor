# חוויות

**מה הן עושות.** ביקור מאורח אצל בית העסק — סיור, טעימה, סדנה חוזרת. אותה זרימת הרשמה כמו אירוע, עם קטגוריה משלה ומודרציה של AI על התיאור.

**Routes**
* `frontend/app/[locale]/(whats-on)/experiences/` (לשונית בתוך `frontend/app/[locale]/(whats-on)/layout.js`, MEH-3463; הדף מציג רק את סמן הראש `frontend/app/[locale]/(whats-on)/HubTop.jsx`, ראו events.md, MEH-4338) · `frontend/app/[locale]/experiences/[id]/`
* `frontend/app/[locale]/producer/dashboard/experiences/` ‏(+ `new`, `[id]/edit`)
* `frontend/app/[locale]/admin/experiences/`

**קבצים מרכזיים**
* `backend/app/routers/admin_business_content.py` — אדמין יוצרת ועורכת חוויה בשם בית עסק שיש לו חשבון בעלים (המארח הוא החשבון הזה), עם `owner_consent: true` בכל שמירה. עוברת לאותו תור אישור ואותה בדיקת תוכן כמו חוויה של בעל העסק. אותה פונקציה משותפת: `submit_experience_for` / `update_experience_row` ב-`backend/app/routers/experiences.py` (MEH-3873).
* `frontend/components/admin/AdminBusinessExperiencesPanel.jsx` — הפאנל «חוויות של בית העסק» בעמוד העריכה של עסק באדמין: הרשימה (`GET /admin/producers/{id}/experiences`), «הוספת חוויה», «עריכה» ו«שכפול», עם `ExperienceForm` של בעל העסק ותיבת ההסכמה. לעסק בלי חשבון בעלים מופיע הסבר במקום הכפתור. שומר: `frontend/__tests__/AdminBusinessExperiences.test.jsx` (MEH-3876).
* `backend/app/routers/experiences.py`
* אין לדף החוויה `loading.js` (הוסר ב-MEH-2109, כדי שתוכן הדף יהיה ב-HTML של השרת ולא מוסתר מאחורי שלד). בזמן המעבר נשאר הדף הקודם על המסך עם הפס העליון `frontend/components/NavigationProgress.jsx`. `SkeletonDetail` נשאר השלד ש-`ExperienceDetailClient` מציג כשהוא קורא.
* `frontend/components/ExperienceForm.jsx` · `backend/app/data/form_maps/experience.json` · `frontend/lib/experience-draft.js` — «יש לכם מודעה על החוויה?» (04/12, ההמשך של MEH-3751): בטופס חוויה חדשה מדביקים פוסט או הודעה ומקבלים טיוטה, בלי שמירה. אותו מנוע ואותו route כמו באירועים (`POST /producers/me/ai-fill/experience`). קטגוריה רק מהרשימה, משך בדקות או בשעות, מחיר ומספר מקומות רק כשהמספר כתוב ליד היחידה שלו, עיר רק כשהיא כתובה בטקסט ונמצאת ברשימת הערים. «סוג מיקום» ומינימום הנרשמים לא נכנסים לטיוטה. רק ביצירה. כשהאדמין יוצרת חוויה בשם בית עסק, התיבה קוראת דרך `POST /admin/producers/{producer_id}/ai-fill/experience`. הטסטים: `tests/test_meh3751_experience_group_buy_fill.py` · `frontend/__tests__/ExperienceFormAiFill.test.jsx`. «או העלו צילום של המודעה» (04/12): צילום או PDF של המודעה נהיה הטקסט שלה בתיבה (`POST /producers/me/ai-fill-image`, לאדמין `POST /admin/producers/{producer_id}/ai-fill-image`), ומשם נקראת הטיוטה כרגיל. הטסטים: `tests/test_meh3751_post_image.py` · `frontend/__tests__/FormFillBoxPhoto.test.jsx`.
* `backend/app/services/producer_images.py` — `first_image`: התמונה הראשונה (לא ריקה) של בית העסק המארח נשלחת בכל חוויה כ-`owner_image_url`, ושורה, כרטיס ודף חוויה בלי תמונה משלה מציגים אותה, כמו באירועים (MEH-3894). הטסטים `tests/test_meh3894_first_image.py` · `frontend/__tests__/MEH3894PhotoFallbacks.test.jsx`.
* `backend/app/services/experience_moderation.py` — בדיקת AI, נכשלת פתוח בלי `ANTHROPIC_API_KEY`.
* `backend/app/services/moderation_common.py` — הלקוח, קריאת התשובה והקריאה למודל המהיר, משותפים לבדיקת החוויות, המתכונים ומוצרי השכנים (MEH-3619).
* `backend/app/services/content_publish.py` — פרסום חוויה, משותף לאישור האדמין ולפרסום האוטומטי של מה שה-AI אישר (MEH-4150). פרסום אוטומטי מוסיף שורה לסיכום הבוקר של האדמין (MEH-4188).
* `backend/app/services/experience_sessions.py` — מועדים של סדנה חוזרת (MEH-3441): עד 12 קדימה, ומקומות, המתנה ורישום כפול לכל מועד. סדנה חוזרת בלי מועדים נשארת מאגר מקומות אחד.
* `backend/app/services/experience_interest.py` — חוויה «בתיאום מראש» (MEH-4019): בלי תאריך קבוע. כל עוד אין לה מועד פתוח, «אני רוצה להשתתף» שומר מתעניין (סטטוס `interested`) שלא תופס מקום, עד 50 לחוויה, ובית העסק מקבל מייל. כשבית העסק מוסיף מועד, כל מתעניין מקבל מייל אחד, פעם אחת בלבד, עם קישור הסרה. מתעניינים נשמרים 180 יום (`backend/app/services/retention_purge.py`).
* `frontend/components/ExperienceSessionsField.jsx` — «מועדים» בתוך «החוויה חוזרת» בטופס בעלת העסק (MEH-3447): שורה לכל מועד, הסרת מועד עם נרשמות שואלת קודם. עם `kind="course"` אותו רכיב מציג את מפגשי הקורס (MEH-3898).
* `backend/app/services/course_meetings.py` — קורס (MEH-3898): חוויה אחת עם 2 עד 20 מפגשים והרשמה אחת לכולם. השרת קובע את התאריך של החוויה לפי המפגש הראשון, ולכן ההרשמה נסגרת כשהוא מתחיל. קורס לא יכול להיות גם חוויה חוזרת, ומפגש שכבר התקיים נשאר ברשימה בלי שינוי (אחרת התאריך היה זז קדימה וההרשמה הייתה נפתחת באמצע הקורס). שינוי במפגשים שולח מייל לנרשמות: מפגש ראשון שזז במייל «המועד השתנה» הרגיל, וכל שינוי אחר במייל עם רשימת המפגשים החדשה (`backend/app/services/booking_cancellations.py`). בעמוד החוויה המפגשים מוצגים ב-`frontend/components/CourseMeetingsList.jsx`.
* `frontend/components/HostAddCta.jsx` — «הוסיפו אירוע», «הוסיפו חוויה» ו«מארחים חוויה? הוסיפו» ב-`/events` וב-`/experiences` (MEH-3969): בעלת בית עסק עוברת ישר לטופס בלוח הבקרה; אורחת או לקוחה מקבלות חלון קטן עם «רשמו בית עסק» (`/register/producer`), ואורחת גם «כבר רשומים? התחברו» שחוזר לטופס. אדמין לא רואה כפתור. השומר: `frontend/__tests__/HostAddCta.test.jsx`.
* `frontend/components/ExperienceWhenField.jsx` — «מתי זה קורה?» בטופס החוויה: «תאריך אחד», «כמה מועדים» או «בתיאום מראש» (בלי תאריך, עם «בדרך כלל בימים»). החליף את תיבת «החוויה חוזרת» (MEH-4020). בעמוד החוויה, חוויה בתיאום מראש מראה «מועד בתיאום מראש» במקום אריח התאריך, והכפתור הוא «אני רוצה להשתתף» כל עוד אין מועד פתוח. ברשימות הפס מציג «בתיאום מראש», ובלוח הבקרה מי שהשאירו פרטים מופיעים תחת «מחכים למועד» ב-`frontend/components/RegistrationsList.jsx`.
* `frontend/components/RegistrationCta.jsx` — כפתור ההרשמה. לחיצה על וואטסאפ, התקשרות או «שאלה» נספרת לבית העסק (`trackChannelClick`, MEH-2991), כמו בדף בית העסק. קישור הרשמה חיצוני לא נספר. שומר: `frontend/__tests__/RegistrationCtaContactCount.test.jsx`. לחיצה על וואטסאפ (הכפתור, רשימת ההמתנה או «שאלה» עם נייד) נשלחת גם ל-PostHog כאירוע `item_whatsapp_click`, עם סוג הדף, הפריט, בית העסק והקישור, כדי לראות כמה הרשמות נסגרות מחוץ לאתר. שום דבר לא נחסם (MEH-3194). שומר: `frontend/__tests__/RegistrationCtaOffSiteWhatsApp.test.jsx`. בטופס ההרשמה באתר, מתחת לכפתור, שורה שמציינת מול איזה בית עסק עושים את העסקה ושמהמקור לא צד לה (`frontend/components/public/NotAPartyLine.jsx`, MEH-3570).
* `frontend/components/RegistrationSessionSelect.jsx` — «מועד», השדה הראשון בטופס ההרשמה (MEH-3447). מועד מלא נשאר לבחירה והופך לרשימת ההמתנה של אותו מועד. רשימת הנרשמות בלוח הבקרה (`frontend/components/RegistrationsList.jsx`) מקובצת לפי מועד. שומר: `frontend/__tests__/ExperienceSessionsUi.test.jsx`.
* `frontend/lib/use-duplicate-source.js` — «שכפול» ברשימת החוויות פותח את `new?from=<id>` עם כל השדות מלאים חוץ מהתאריך. השורה נמצאת ב-`/experiences/mine` (MEH-3438). הטסט `frontend/__tests__/NewExperienceDashboardPage.test.jsx`.
* `frontend/components/admin/AdminFeedbackModal.jsx` — חלון המשוב של האדמין («לבקש שינויים» או «לדחות», עם הערה) בדף החוויות באדמין. משותף לחוויות ולמתכונים מאז MEH-3623.
* `frontend/components/ReportButton.jsx` · `backend/app/routers/reports.py` — «דיווח על החוויה» בסוף הדף, למחוברות בלבד (MEH-4182). הדיווח מגיע ל-`/admin/reports` תחת בית העסק, עם שם הפריט וקישור אליו.

**Flags.** אין.

**טסטים**
* `tests/test_experiences.py` · `tests/test_experience_moderation_unit.py` · `tests/test_meh4150_auto_publish.py`
* `tests/test_meh3441_session_signups.py` — **השומר** של המועדים: מועד מלא לצד מועד פנוי, אותה כתובת בשני מועדים, הסרת מועד מבטלת את ההרשמות שלו.
* `tests/test_meh4019_by_arrangement.py` — **השומר** של «בתיאום מראש»: שמירה בלי תאריך, מתעניין שלא תופס מקום, התקרה של 50, מייל אחד בלבד כשנפתח מועד, הסרה ו-180 יום. בצד הלקוח `frontend/__tests__/ExperienceByArrangementForm.test.jsx` (הטופס) ו-`frontend/__tests__/ExperienceByArrangementVisitor.test.jsx` (העמוד, הכפתור לפי שיטת ההרשמה, הרשימה, דף הביטול ולוח הבקרה).
* `tests/test_meh3898_course_meetings.py` — **השומר** של הקורס: שמירת המפגשים, התאריך לפי המפגש הראשון, הרשמה אחת, סגירה כשהמפגש הראשון התחיל. בצד הלקוח `frontend/__tests__/ExperienceCourse.test.jsx`.
* `tests/test_meh2602_experience_category.py` · `tests/test_meh1176_experience_email_notifications.py` · `tests/test_meh3219_b12_recurring_experience.py`

* `tests/test_meh4423_workshop_host_gate.py` — **השומר** של סדנה כהיצע של העסק: מארחת שמוכרת רק סדנאות שולחת עמוד לבדיקה בלי מוצר, כשיש לה סדנה שלא נדחתה, לא בוטלה ועוד לפניה (או חוזרת, או בתיאום מראש). `backend/app/services/submission_gate.py` (`live_experience_filter`).

**מזהי רישום שזה מכסה.** `experiences`.
