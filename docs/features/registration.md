# הרשמה ואימוץ עסק

**מה היא עושה.** ארבע דרכים שבית עסק מגיע לאתר: הרשמה עצמית בטופס רב-שלבי, אימוץ של דף טיוטה שהצוות הכין (קישור claim), הזמנת בעלים, ופרסום טיוטה באישור כתוב של בעלת העסק אחרי שראתה אותה בקישור תצוגה מקדימה (MEH-3377). ודרך חמישית, מצד האדמין: כשבעלים נרשמו לבד ויש טיוטה מוכנה לאותו עסק, האדמין מעבירה את הטיוטה לחשבון שלהם (MEH-3865, `backend/app/routers/admin_draft_merge.py`). כששולחים לבדיקה והמערכת מוצאת טיוטה כזו, האדמין מקבלת מייל; מי שלוחצים על קישור הבעלות כשכבר יש להם עסק רואים «כתבו לנו ונעביר אותו לחשבון שלכם». ‏`/join` הוא דף השיווק שמסביר מה בית עסק מקבל: שלושה יתרונות וקישור לרשימת הכלים המלאה ב-`/join/tools` (MEH-4024).

**הטופס לבית עסק — 3 שלבים (MEH-3656).** חשבון → פרטי העסק → קטגוריה, וההסכמות וכפתור «הצטרפו» בשלב הקטגוריה. אין מסך פתיחה לפני השלב הראשון, ואין שלב סיפור לבית עסק: תיאור, משפט קצר וקישור לחנות חיצונית נכתבים בלוח הבקרה אחרי ההרשמה. השאלה «איך הגעתם אלינו» (אופציונלית) נשאלת בשלב הקטגוריה, האחרון, מאז MEH-3697 — רכיב אחד לשני המסלולים: `frontend/app/[locale]/register/producer/steps/ReferralSourceField.jsx`. לכל שדה בבקשת ההרשמה יש «בית» — שלב בהרשמה או כרטיס בלוח הבקרה — ברשימה `frontend/lib/signup-field-homes.json` (MEH-3699); שדה שיוצא מההרשמה בלי בית בלוח הבקרה מפיל את `frontend/__tests__/RegisterProducerClient-01.test.jsx`, ושדה חדש בסכמה בלי שורה ברשימה מפיל את `tests/test_meh3699_signup_field_homes.py`. בכל יום ראשון נבדק אחוז העסקים החדשים שענו «מאיפה שמעתם» ושיש להם מיקום, וכשאחד מהם 0% (מ-3 הרשמות ומעלה) נרשמת אזהרה ב-Sentry עם התג `signup_fill_zero` (`backend/app/services/signup_fill_digest.py`); סבב הבוקר היומי של Claude ‏(«סבב בוקר: בריאות האתר») קורא אותה ומטפל, בלי מייל למנהלת המערכת. שלב הסיפור נשאר רק למארגני אירועים. ההסכמות עצמן נמצאות ברכיב אחד שמשמש את שני המסלולים: `frontend/app/[locale]/register/producer/steps/ConsentSubmit.jsx`.

**Routes**
* `frontend/app/[locale]/register/` · `frontend/app/[locale]/register/producer/` · `frontend/app/[locale]/register/organizer/`
* `frontend/app/[locale]/join/` · `frontend/app/[locale]/join/pricing/` · `frontend/app/[locale]/join/tools/`
* MEH-4459: בשאלות הנפוצות ב-`/join`, תשובה שאומרת שגוגל או ChatGPT מוצאים את העמוד מקבלת שורת מקור (`FAQ_SOURCES` ב-`frontend/app/[locale]/join/page.js`): ההסבר של גוגל, ודף הסורקים של OpenAI. הטסט: `frontend/__tests__/JoinFaqSources.test.jsx`.
* `frontend/app/[locale]/claim/` · `frontend/app/[locale]/claim/[token]/`
* `frontend/app/[locale]/owner-invite/` · `frontend/app/[locale]/owner-invite/[token]/`
* `frontend/app/[locale]/draft-preview/[token]/` — הטיוטה כמו שתיראה באתר, לקריאה בלבד. מתחת לפס התצוגה המקדימה יש תיבה «מה זה מהמקור?» (02/12): מה האתר, שהעמוד נבנה ממה שבית העסק פרסם ואפשר לתקן או למחוק אותו, לענות «מאשרים», וקישורים ל-/about ול-/join. ‏MEH-4370 (06/12): בקישור קצר (/v/) יש בתיבה גם כפתור «חיבור העמוד לחשבון» ל-/c/ עם אותו קוד, כי קוד התצוגה מקבל עכשיו גם בעלות על טיוטה בלי בעלים (`tests/test_meh4370_preview_code_claims.py`).
* `frontend/app/[locale]/recommend/OwnBusinessRequestClient.jsx` · `backend/app/routers/business_suggestions.py` · `frontend/components/admin/OutreachDemoRequest.jsx` — «נכין לכם עמוד לדוגמה» (07/12/2026): הכפתור בכרטיס הטיוטה ב-`/join` פותח את `/recommend?mine=1`. בית העסק שולח שם, עיר (לא חובה מ-13/12), דרכי קשר (אותם שדות כמו «ערוצי קשר» בלוח הבקרה, `frontend/components/ContactChannelFields.jsx`, אף אחד לא חובה), עוד קישורים, עד 3 תמונות (לא חובה, MEH-4399: אותו `frontend/components/ReviewPhotoPicker.jsx` של הביקורות, שמעלה ל-`POST /upload/request-photo` בלי חשבון, לתיקייה `mehamakor/requests` שרק האדמין רואה; `backend/app/services/request_photos.py`; נמחקות אחרי 60 יום, `backend/app/services/request_photo_purge.py`) ומספר וואטסאפ (חובה), והבקשה נכנסת לרשימת הפניות באדמין כ«ביקשו עמוד» (`source=self_request`), עם הטיוטה שמתאימה לה לפי טלפון, אינסטגרם או אתר (`identity_matches_many` ב-`backend/app/services/business_identity.py`). הכפתור «שליחת העמוד בוואטסאפ» יוצר קישור /v/ ופותח וואטסאפ עם ההודעה; את השליחה עצמה האדמין לוחצת. השומרים: `tests/test_self_request_demo.py` · `tests/test_meh4399_request_photos.py` · `tests/test_meh4399_request_photo_purge.py` · `frontend/__tests__/OutreachDemoRequest.test.jsx` · `frontend/__tests__/OwnBusinessRequest.test.jsx`.
* `frontend/app/[locale]/v/[token]/` · `frontend/app/[locale]/c/[token]/` — הקישורים הקצרים לתצוגה ולבעלות (MEH-3896), `mehamakor.co.il/v/<12 תווים>` ו-`/c/<12 תווים>`. הקישורים הארוכים הישנים ממשיכים לעבוד עד שפג תוקפם.
* `frontend/app/[locale]/recommend/` — המלצה על בית עסק מצד הקהל.

**קבצים מרכזיים**
* `frontend/app/[locale]/register/producer/steps/DetailsStep.jsx` · `frontend/app/[locale]/register/producer/registerProducerShared.js` — «איך הלקוחות מקבלים מכם?» בשלב 2 (MEH-4006): תיבה «קנייה או איסוף אצלכם», ורק כשהיא מסומנת «מתי אפשר להגיע?» עם «בשעות קבועות» / «בתיאום מראש» (`frontend/components/ui/PillChoice.jsx`), ותיבת משלוחים נפרדת. הטסטים `frontend/__tests__/RegisterDeliveryAxis.test.jsx` · `frontend/e2e/flows/38-register-delivery-axis.spec.ts`.
* `frontend/app/[locale]/register/producer/steps/MarketStandsField.jsx` · `backend/app/schemas/market_stands.py` — «דוכן בשוק» (MEH-4423, סוג עסק T9): תיבה שלישית בשלב 2. כשהיא מסומנת נפתחות שורות של שוק: שם השוק, עיר (אותו `CitySearch` כמו עיר העסק) וימים ושעות (לא חובה), עד 5 (בתקרה מופיעה שורה «אפשר עד 5 שווקים» במקום הכפתור). עיר שאינה ברשימה חוסמת את «הבא» כמו עיר העסק, והשרת מחזיר עליה 422. כל שוק נשמר כשורת `producer_locations` מסוג `market_stand`, במרכז העיר (`approximate`), והעסק מקבל `sells_at_markets`. עסק שמוכר רק בדוכן עובר את דרישת המיקום בשליחה לבדיקה כשיש לו דוכן עם עיר, ומחיקת הדוכן האחרון שלו מסורבת (409 `last_market_stand`). בלוח הבקרה התיבה ב«משלוחים ואיסוף» (`frontend/app/[locale]/producer/dashboard/edit/cards/DeliveryCard.jsx`), והשווקים עצמם ב«מיקומים». גם אדמין שיוצר עסק שמוכר רק בדוכן ממלא את אותן שורות (`frontend/components/admin/ProducerForm.jsx`), והשרת מסרב לסימון בלי דוכן. השומרים: `frontend/__tests__/AdminProducerFormMarketStands.test.jsx` · `tests/test_meh4423_market_stand_signup.py` · `frontend/__tests__/RegisterMarketStand.test.jsx` · `frontend/__tests__/SubmissionGateMarketStand.test.js` · `frontend/__tests__/DeliveryCardMarketStand.test.jsx` · `frontend/__tests__/EditHubMarketStandFilled.test.jsx` · `frontend/e2e/flows/68-register-market-stand.spec.ts`.
* `frontend/lib/wizard-step-numbers.js` — המספור בטופס הרב-שלבי: מספר של שלב הוא מיקומו הנראה, לא ערך ה-enum שלו.
* `backend/app/routers/auth_register_producer.py` — הרשמה עצמית של בית עסק, בסיסמה וב-Google/Apple (MEH-3293).
* `backend/app/services/business_identity.py` · `backend/app/routers/producer_identity_check.py` · `frontend/components/RegisterIdentityCheck.jsx` — «נראה שכבר יש עמוד לעסק הזה» (MEH-3884): בדיקה אחת לפי טלפון, מייל, אינסטגרם, אתר ופייסבוק מול כל העסקים, בכל סטטוס, עם בעלים ובלי. בטופס ההרשמה מתחת לכפתור «הבא» (MEH-3918: לא מתחת לשדה הטלפון, כי התשובה מגיעה באיחור ודחפה את השדות שמתחת): אזהרה עם המייל של החשבון, מוסתר בחלקו; אפשר להמשיך (ספיר 26/11). בהרשמה, בשליחה לבדיקה, ביצירת טיוטה ובשינוי פרטי קשר בלוח הבקרה (MEH-4077) האדמין מקבלת מייל על כל זוג חשוד. הבדיקה בטופס לא קוראת מייל מהבקשה (MEH-328), רק את החשבון של מי שמחוברת.
* `backend/app/routers/producer_access_request.py` · `backend/app/services/access_request.py` — «בקשת גישה» באותה אזהרה (MEH-4096): כשלעמוד יש חשבון, כפתור ששולח לבעלים מייל עם השם והמייל של מי שביקשה וקישור להוספה לצוות בעמוד «כלים». הבקשה לא נותנת גישה. העמוד נמצא שוב בשרת לפי הטלפון, בלי מזהה עסק מהדפדפן. עד 3 בקשות ביום לעסק, ואותה כתובת פעם בשבוע.
* `backend/app/services/claim_phone_code.py` · `frontend/app/[locale]/claim/ClaimPhoneCode.jsx` — MEH-4370: קוד בוואטסאפ למספר שבטיוטה לפני חיבור מקישור תצוגה מקדימה (‎/v/).
* `backend/app/routers/producer_claim.py` · `frontend/components/admin/ClaimLinkPanel.jsx` (renders `frontend/components/admin/AdminLinkPanel.jsx`, shared with the preview-link panel, MEH-3464)
* `frontend/components/admin/AccountLinkPanel.jsx` — הפאנל האחד «הקישור לשיוך החשבון» בעמוד העריכה באדמין: בוחר בין קישור ה-claim (טיוטה בלי בעלים) להזמנת בעלים (עמוד מאושר או מוסתר), ומציג «יש בעלים» כשיש (MEH-4273). השומר: `frontend/__tests__/AccountLinkPanel.test.jsx`.
* `frontend/app/[locale]/claim/claim-metadata.js` — התצוגה המקדימה של קישור ה-claim בוואטסאפ: עם טוקן תקף היא מציגה את שם העסק ואת התמונה הראשית; טוקן שפג או בוטל, או תקלה בשרת, משאירים את הכרטיס הכללי. הטוקן לא נכתב לאף תגית (MEH-3403).
* `frontend/app/[locale]/draft-preview/[token]/draft-preview-metadata.js` — אותו דבר לקישור התצוגה (/v/ ו-/draft-preview/): עם קישור תקף התצוגה בוואטסאפ ובמסנג'ר מציגה את הכותרת של קישור ה-claim («העמוד של {שם} במהמקור») ואת התמונה הראשית, במקום כרטיס הלוגו; העמוד נשאר noindex והקוד לא נכתב לאף תגית (MEH-4376).
* `backend/app/services/auth_notifications.py` — `notify_admin_draft_claimed`: מייל לאדמין כשבעלת עסק קולטת טיוטה (MEH-3410; בלי וואטסאפ מאז MEH-3589).
* `backend/app/services/admin_draft_missing.py` · `frontend/app/[locale]/admin/producers/AdminDraftMissing.jsx` — מה חסר בטיוטה שנקלטה, ברשימת האדמין (MEH-3409).
* `backend/app/services/share_links.py` · `backend/app/models/share_links.py` — הקוד הקצר: נוצר באקראי, נשמר רק כ-hash, ונבדק מול הסוג (תצוגה או בעלות) ומול התוקף (MEH-3896).
* `backend/app/routers/producer_draft_preview.py` · `backend/app/services/draft_preview.py` · `frontend/components/admin/DraftPreviewLinkPanel.jsx` (also renders `frontend/components/admin/AdminLinkPanel.jsx`) · `frontend/components/admin/PublishWithConsentPanel.jsx` · `frontend/scripts/capture-page-video.mjs`
* `frontend/app/[locale]/owner-invite/OwnerInviteConsents.jsx` — תיבת ההסכמה האחת (תנאים + הצהרת רישוי, ההצהרה המלאה נפתחת בלחיצה) והצהרת החקלאית, משותפת להזמנת בעלים ול-claim. בהזמנת בעלים הטופס נפתח שלב אחרי שלב (מייל, קוד, סיסמה ותיבה), ומתחת לכרטיס נשמר מקום ריק לשלבים שעוד יגיעו כדי שהפוטר לא יקפוץ (`reserveBelowCard`, MEH-4624), ויש «המשך עם Google» שמעביר לטופס של חשבון קיים (MEH-3662). כניסה עם Google שנעשתה בדף הזה לפני פחות מ-5 דקות מחליפה שם את הקוד במייל (MEH-3675, `backend/app/services/owner_invite_google.py`, `frontend/app/[locale]/owner-invite/useFreshGoogleCredential.js`).
* `backend/app/services/pending_nudge.py` — מיילי ההמשך לעסק שלא סיים.
* `frontend/lib/business-features.js` — ממנו `/join/tools` מרנדר את רשימת הכלים (`frontend/components/join/JoinFeatures.jsx`); ב-`/join` עצמו יש שלושה יתרונות (`frontend/components/join/JoinBenefits.jsx`).

**פוסט באינסטגרם של מהמקור.** תיבה לא מסומנת בשלב ההסכמות ובשיוך העמוד: [brand-posts.md](./brand-posts.md).

**Flags.** אין.

**טסטים**
* `frontend/e2e/flows/18-producer-register-wizard.spec.ts` · `frontend/e2e/flows/29-register-journey-a.spec.ts` · `frontend/e2e/flows/32-register-journey-b-oauth.spec.ts`
* `frontend/e2e/flows/manual/register-producer.spec.ts` · `frontend/e2e/flows/manual/join.spec.ts` · `frontend/__tests__/JoinTools.test.jsx`
* `frontend/e2e/flows/46-owner-invite.spec.ts` · `tests/test_producer_owner_invite.py` · `tests/test_producer_claim.py` · `frontend/__tests__/ClaimPhoneCode.test.jsx` · `tests/test_meh3246_invite_gates.py` · `tests/test_meh3268_accept_keeps_incomplete_page_hidden.py` · `tests/test_meh3675_owner_invite_google_fresh.py` · `frontend/__tests__/OwnerInviteExistingGoogle.test.jsx` · `frontend/e2e/flows/71-footer-holds-late-answers.spec.ts` (MEH-4624: הפוטר לא זז כשתשובה מאחרת)
* `tests/test_producer_draft_preview.py` · `frontend/__tests__/DraftPreviewConsentPublish.test.jsx` · `frontend/__tests__/DraftPreviewLinkMetadata.test.js`
* קישור התצוגה המקדימה (`frontend/app/[locale]/v/[token]/`) וקישור הבעלות (`frontend/app/[locale]/c/[token]/`) מקצה לקצה מול השרת האמיתי: קישור תקף, קוד שלא קיים, וקישור של טיוטה שנמחקה (MEH-4130): `frontend/e2e/flows/61-outreach-links.spec.ts`
* קישור claim שנשלח לטיוטה ממשיך לעבוד אחרי «פרסום בהסכמה», והעמוד עובר לבעלת העסק בלי לרדת מהאתר (MEH-3945): `tests/test_meh3945_claim_after_consent_publish.py`
* claim רק עם מייל מאומת, וקישור claim חדש או ניתוק בעלים מבטלים את הקישורים הקודמים של הטיוטה (MEH-4106): `tests/test_meh4106_claim_verified_and_revoked.py`
* `frontend/__tests__/ClaimLinkPreviewMetadata.test.js`
* `frontend/__tests__/OwnerInviteAcceptSignsIn.test.jsx` · `frontend/__tests__/OwnerInviteExistingAccount.test.jsx` · `frontend/__tests__/ClaimPage.test.jsx`
* `tests/test_meh3409_admin_draft_missing.py` · `frontend/__tests__/AdminDraftMissing.test.jsx`
* `tests/test_expansion_registration.py` · `tests/test_organizer_registration.py`
* `tests/test_meh3884_business_identity.py` · `tests/test_meh4096_request_access.py` · `frontend/__tests__/RegisterIdentityCheck.test.jsx`
* «בתיאום מראש» כתשובה של בית העסק (MEH-2447, השדה `by_arrangement`): `tests/test_meh2447_by_arrangement.py` · `frontend/__tests__/Meh2447ByArrangement.test.jsx`
* פיילוט MEH-2913 (קטגוריות 5, רישיון לפי קטגוריה, «איך קונים» בשתי תיבות, קישור לחנות): `frontend/e2e/flows/38-register-delivery-axis.spec.ts` · `frontend/__tests__/RegisterDeliveryAxis.test.jsx` · `frontend/__tests__/StoreLinkForPayload.test.js` · `tests/test_meh2938_register_store_link.py` · `tests/test_producer_categories.py`

* משפך ההצטרפות ב-PostHog (MEH-4406, פריט 4): `frontend/__tests__/JoinFunnelEvents.test.jsx` · `frontend/__tests__/OwnBusinessRequest.test.jsx`

## משפך ההצטרפות (PostHog)

הגדרה שנקבעה בלי ספיר ב-08/12 (לפי המקובל בתעשייה), ומחכה לתיקון שלה מול ההגדרה בחשבון השני:

1. `join_viewed` — כל טעינה של הרכיב ב-/join (גם חזרה בתוך האתר נספרת שוב) (`frontend/components/join/JoinViewBeacon.jsx`; ‏`from` = תג ‎`?from=`‎ של האתר או `other`/`none`, ‏`entry` = internal/external/none).
2. `join_cta_clicked` — לחיצה על «מצטרפים» (`frontend/components/BusinessCtaLink.jsx`, ‏`placement`: ‏join-hero · join-sticky · join-closing · join-tools · join-pricing · join-pricing-closing). נשלח רק לאורחת: בעלת עסק מחוברת ומנהלת רואות כפתור אחר. כפתורים אחרים לאשף (‏/join/orders, מדריכי הכלים, תוצאת בדיקת הנוכחות, ‏/about/for-businesses) לא מסומנים; כל כניסה לאשף נספרת בכל זאת בשלב 3.
3. `producer_register_step_viewed` — כל שלב באשף (`step`), כבר קיים מאז MEH-435.
4. `producer_register_submitted` / `producer_register_error` — שליחה.
5. יציאה שנייה: `own_page_requested` — בקשת עמוד לדוגמה (`/recommend?mine=1`, ‏MEH-4399).
6. אישור ופרסום — לא ב-PostHog (קורה בשרת, אחרי שהדפדפן נסגר): סופרים מהניהול, לפי סטטוס העסק.

הנשירה בכל שלב נקראת ב-PostHog כ-Funnel על האירועים 1→2→3→4. אין כאן משתני סביבה חדשים ואין שינוי בבסיס הנתונים; האירועים נשלחים רק בהסכמה לעוגיות ורק כשמפתח PostHog מוגדר (`frontend/lib/analytics.js`).

**מזהי רישום שזה מכסה.** `draft_claim`, `social_signup`, `onboarding_emails`, `wa_approval`, `guides`.
