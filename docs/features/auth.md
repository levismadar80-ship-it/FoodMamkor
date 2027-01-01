# הזדהות

**מה היא עושה.** התחברות והרשמה במייל וסיסמה, ‏Google ו-Apple, אימות מייל, איפוס סיסמה (הקישור מהמייל מאמת גם את הכתובת, MEH-4467), ומחיקת חשבון.

**Routes**
* `frontend/app/[locale]/login/` · `frontend/app/[locale]/register/`
* `frontend/app/[locale]/forgot-password/` · `frontend/app/[locale]/reset-password/`
* `frontend/app/[locale]/verify-email/` · `frontend/app/[locale]/account-deleted/`
* `frontend/app/[locale]/settings/`

**קבצים מרכזיים**
* `backend/app/auth.py` — ה-JWT, ה-scope, ‏`token_version`, טביעת האצבע. **כל PR שנוגע כאן עובר גם בדיקת CVE בחיפוש רשת וגם `/security-review`** (`.claude/rules/security.md`).
* `backend/app/routers/auth.py`
* `backend/app/routers/auth_register_producer.py` — ‏`/auth/register/producer` ו-`/auth/register/producer/oauth` (הופרדו מ-`auth.py` ב-MEH-3293).
* `backend/app/config.py` — ‏`JWT_SECRET_KEY` נדרש ב-production; חסר = `RuntimeError` באתחול.
* `frontend/lib/session-verdict.js` — רק 401/403 שהשרת שלנו כתב (JSON עם `detail`) מוחק את החיבור. חסימה של Vercel היא 403 עם דף HTML, והחיבור נשאר (MEH-2467).
* `frontend/components/auth/SignInAgain.jsx` + `frontend/components/auth/SignInAgainForm.jsx` + `frontend/lib/page-in-use.js` — החיבור הסתיים באמצע דף שכתבו בו: הדף נשאר מתחת למסך אטום, ומתחברים שוב במקום. אותו חשבון ממשיך מאותו מקום; חשבון אחר, או «יציאה», מוחקים קודם את הדף (`settle` ב-`frontend/lib/auth-context.js`). שום דבר שנכתב לא נשמר במכשיר (MEH-4467).
* `frontend/lib/safe-redirect.js` — יעד חזרה בטוח אחרי התחברות.
* `frontend/components/LoginPromptModal.jsx` + `frontend/components/LoginPromptGoogle.jsx` — החלונית «רוצה לשמור?» שאורחת רואה בשמירה (בלב של בית עסק רק כשהדפדפן לא יכול לשמור, MEH-4785) / עדכונים / ביקורת / שריון סל / הצטרפות לקבוצת רכישה (MEH-3679): Google בתוך החלונית (נשארים בדף, והפעולה נגמרת לבד דרך `frontend/lib/pending-action.js`; כוונה שמורה חצי שעה, ויכולה לשאת טיוטה — כך טופס הבקשה האישית נפתח שוב עם מה שנכתב, MEH-4389), ו«היכנסו» ל-/login (MEH-3661).
* `backend/app/routers/auth_google_code.py` + `backend/app/services/google_code_exchange.py` — ‏`POST /auth/google/code`: הכפתור של Google שלנו שולח את הקוד החד-פעמי מהחלון של Google, והשרת מחליף אותו אצל Google ב-ID token, בודק שהוא הונפק ל-client שלנו ושהמייל מאומת, ומחזיר אותו. השרת לא מחבר אף אחד בשלב הזה: האתר שולח את ה-token לאותה כתובת שהשתמש בה קודם. דורש `GOOGLE_CLIENT_SECRET` (MEH-3690).
* `frontend/components/ui/GoogleButton.jsx` + `frontend/lib/use-google-code-sign-in.js` — הכפתור «להמשיך עם Google» שלנו, בכל כניסה עם Google: `frontend/components/GoogleAuthButton.jsx` (התחברות, הרשמה, החלונית, דף הבעלות והזמנת בעלים), `frontend/components/ProducerOAuthButtons.jsx` (הרשמת עסק) ו-`frontend/components/AccountDeleteCard.jsx` (אימות לפני מחיקת חשבון). הוא מופיע יחד עם הדף, לחיצה פותחת את החלון של Google, והקוד שחוזר מוחלף ב-`POST /auth/google/code` ב-ID token שנשלח לאותה כתובת כמו קודם (`/auth/google`, `/auth/register/producer/oauth`, `/auth/me/delete`). הכפתור המצויר של Google לא נמצא יותר באתר (MEH-3690).
* `preloadGsiWhenIdle` ב-`frontend/lib/use-google-sign-in.js` טוען את הסקריפט של Google מראש, מ-`frontend/components/LoginPromptModal.jsx`: רק לאורחת שאישרה את כל העוגיות (`hasFullCookieConsent`, כמו האנליטיקס). בלי אישור, הבקשה ל-Google יוצאת רק כשהיא פותחת את החלונית בעצמה (MEH-3744).
* `frontend/lib/post-auth-return.js` — הדף שממנו לקוחה נרשמה באימייל, כדי שקישור האימות יחזיר אותה אליו (24 שעות, localStorage, MEH-3661).
* `frontend/lib/claim-return.js` — בעלת עסק שנרשמת במייל מדף השיוך: הקוד הקצר של הקישור (`/c/<code>`) נשלח עם ההרשמה ונוסף לקישור האימות במייל (`&claim=`), ודף האימות מחזיר אותה ל-`/claim` מכל דפדפן (MEH-3975).
* `frontend/lib/prehydration-flags-inline.js` — סקריפט inline ראשון ב-`<head>`: מסמן `data-cookie-answered` / `data-has-token` / `data-friday-mode` / `data-from-map` (MEH-3856) / `data-came-from-site` (MEH-3944, «→ חזרה» מהציור הראשון) / `data-theme` (MEH-4353, ערכת הצבעים שנבחרה) / `data-greeting` (MEH-4418, הברכה בשורה שמתחת לכותרת דף הבית לפי שעה או חג; השומר: `frontend/__tests__/HomeGreetingBeforePaint.test.jsx`) על `<html>` לפני ה-hydration, וחוסם שליחה נייטיבית של טופס `data-no-native-submit` (הסיסמה לא תגיע ל-URL). `/login` נבנה סטטי עם הטופס ב-HTML (MEH-2233).
* `frontend/lib/stream-settled.js` — ה-`AuthProvider` מפרסם את מצב הכניסה הראשון רק אחרי שכל חלקי הדף שהגיעו בהזרמה נחשפו. עדכון מוקדם יותר גרם ל-React לזרוק את ה-HTML מהשרת ולצייר את הדף שוב בדפדפן, ליד עותק מוסתר (MEH-3718). השומר: `frontend/e2e/flows/52-streamed-page-hydrates.spec.ts`.
* `frontend/lib/storage-fallback.js` — דפדפן שחוסם שמירת נתונים זורק שגיאה כבר בקריאה של `window.localStorage`, ובדיקת הכניסה קוראת אותו בכל דף, אז כל האתר היה מסך שגיאה. הקובץ נותן אחסון זמני בזיכרון לפני שהאפליקציה עולה: הדף נפתח, והכניסה והסל נשכחים בטעינה הבאה (MEH-4467). השומרים: `frontend/__tests__/storageFallback.test.js`, `frontend/e2e/flows/93-blocked-storage.spec.ts`.
* `backend/app/services/one_time_secret.py` — המקום היחיד שמייצר, שומר ובודק סוד חד-פעמי: קישור איפוס סיסמה, קישור אימות מייל, קוד טלפון וקוד הזמנת בעלים. במסד נשמר רק hash (MEH-4258).
* `backend/app/routers/users_me.py` + `backend/app/services/email_change_guard.py` — שינוי מייל: דורש סיסמה, ושולח קישור לכתובת החדשה. הכתובת מתחלפת ושאר המכשירים מתנתקים רק כשלוחצים עליו (`backend/app/services/email_change.py`, MEH-3104, MEH-3425). 5 סיסמאות שגויות לשעה לכל חשבון, בספירה אחת לשינוי מייל, לשינוי סיסמה, למחיקת חשבון ולהוספת מפתח גישה (MEH-4900).
* **מפתח גישה לחשבון אדמין (MEH-3305).** `backend/app/services/admin_passkey.py` (בדיקות WebAuthn, כרטיס חד-פעמי, קודי שחזור), `backend/app/routers/admin_passkey.py` (‏`/auth/passkey/*`), `frontend/lib/webauthn.js`, `frontend/components/PasskeyRecoveryPanel.jsx` (שלב קוד השחזור ב-`/login`), `frontend/app/[locale]/admin/settings/PasskeySettings.jsx` (הוספה, הסרה, קודים). אדמין עם מפתח לא מקבל סשן מ-`/auth/login` / Google / Apple עד שהמפתח (או קוד) מאשר. מכשיר שני (MEH-4804): כשהמפתח היחיד שמור במכשיר אחר, הכרטיס בהגדרות מבקש קוד שחזור, ובקשת יצירה שנעצרה ממשיכה בלחיצה נוספת בלי קוד נוסף; מסך אישור החיבור של עוזרת AI מפנה לשם וחזרה (`?return=`, רק ל-`/oauth/authorize`).
* **כניסה בלי סיסמה לבעלי עסקים (MEH-4467, כבוי במתג `OWNER_PASSKEYS_ON`).** `backend/app/services/owner_passkey.py` (מי רשאי, בדיקת הכניסה, המתג `OWNER_PASSKEYS_ON`), `backend/app/routers/owner_passkey.py` (‏`/auth/owner-passkey/*`). הכניסה היא במפתח לבדו; הוספה והסרה דורשות סיסמה או כניסה טרייה עם Google / Apple. המסכים: `frontend/components/OwnerPasskeyCard.jsx` (הכרטיס בהגדרות, אבטחה), `frontend/components/PasskeyLoginButton.jsx` (הכפתור ב-/login, רק בדפדפן שזוכר מכשיר), `frontend/lib/owner-passkey.js` (מה הדפדפן זוכר, ושם המכשיר), `frontend/components/producer/OwnerPasskeyOffer.jsx` (ההצעה בסקירה, פעם אחת, למי שאין לו מכשיר) ו-`frontend/components/IdentityReauth.jsx` (הוכחת זהות לפני שינוי, משותפת עם מחיקת חשבון). בדיקות: `tests/test_meh4467_owner_passkey.py`, `frontend/__tests__/OwnerPasskeyCard.test.jsx`, `frontend/__tests__/OwnerPasskeyLogin.test.jsx`, `frontend/__tests__/OwnerPasskeyOffer.test.jsx`.

**Flags.** ‏`WEBAUTHN_RP_ID` + `WEBAUTHN_ORIGIN` — ריקים = מפתח הגישה כבוי (מקומי, תצוגות vercel.app). ‏OAuth מושבת בחן כשה-client id לא מוגדר (`tests/test_oauth_unconfigured.py`).

**טסטים**
* `frontend/__tests__/PendingAction.test.js` — צריכת כוונה חד-פעמית, תאימות לכוונה ישנה ללא חותמת זמן, ותוקף חצי השעה (כולל הגבול ושעה עתידית).
* `frontend/__tests__/SignInAgain.test.jsx` — אותו חשבון, חשבון אחר, יציאה, לשונית שנייה, וחלון פתוח מתחת.
* `tests/test_meh1641_stolen_token.py` — מפתח כניסה שהועתק מהדפדפן נדחה בלי העוגייה `__Secure-Fgp`, וכל נתיב שמנפיק מפתח קושר אותו אליה (MEH-1641, ADR-048).
* `tests/test_meh3372_login_per_email_limit.py` · `tests/test_auth.py` · `tests/test_expansion_auth_jwt.py` · `tests/test_auth_email_notify.py`
* `tests/test_meh3104_email_change_hardening.py` · `tests/test_meh3425_email_change_followup.py`
* `tests/test_one_time_secrets.py` — קישור האיפוס והאימות עובדים והשורה מחזיקה רק hash, 5 ניחושים שגויים מבטלים קוד, ושומר שמונה כל עמודה בשם token/code (MEH-4258). `tests/test_otp_confirm_concurrency.py` — ניחושים במקביל לא עוקפים את מגבלת ה-5.
* `tests/test_meh3591_missing_emails.py` — המייל «הסיסמה בחשבון שונתה» אחרי שינוי ואחרי איפוס (MEH-3591).
* `tests/test_meh3305_admin_passkeys_routes.py` · `tests/test_meh3305_admin_passkeys_schema.py` · `frontend/__tests__/PasskeySignIn.test.jsx` · `frontend/__tests__/PasskeySettings.test.jsx`
* `tests/test_producer_oauth.py` · `tests/test_oauth_verify_4xx.py` · `tests/test_meh2080_oauth_terms_consent.py`
* `frontend/e2e/flows/30-login-journey-c.spec.ts` · `frontend/e2e/flows/manual/auth.spec.ts` · `frontend/e2e/flows/11-password-policy.spec.ts`
* `frontend/e2e/flows/25-role-reachability.spec.ts`
* `frontend/__tests__/LoginPromptModalGoogle.test.jsx` · `frontend/__tests__/VerifyEmailReturnsToOrigin.test.jsx` · `frontend/__tests__/PostAuthReturn.test.js` — Google בחלונית, החזרה לדף אחרי אימות, ואירועי המדידה (MEH-3661). `frontend/__tests__/GroupBuyJoinSignInInPlace.test.jsx` — הצטרפות לקבוצת רכישה אחרי Google בחלונית (MEH-3679).
* `tests/test_meh3813_google_email_verified.py` — חשבון Google שהמייל שלו לא מאומת נדחה בכל ארבעת הנתיבים (‏`/auth/google`, הרשמת עסק, הזמנת בעלים, מחיקת חשבון), והבדיקה יושבת ב-`verify_google_token` (MEH-3813).
* `tests/test_meh3975_claim_after_verify.py` · `frontend/__tests__/VerifyEmailReturnsToClaim.test.jsx` — הרשמה במייל מקישור השיוך חוזרת לשיוך אחרי האימות (MEH-3975).
* `tests/test_meh3883_oauth_signup_race.py` — כניסה ראשונה עם Google / Apple (גם בהרשמת עסק) שמפסידה במרוץ על אותו מייל: אותו חשבון Google / Apple נכנס, כל השאר 409, אף פעם לא 500 (MEH-4227).
* `tests/test_meh3690_google_code_exchange.py` — החלפת הקוד: טוקן של אפליקציה אחרת נדחה, מייל לא מאומת נדחה, בלי הסוד 503 (MEH-3690).
* `tests/test_meh4467_request_origin.py` — אתר אחר לא יכול לנתק אותה או לאמת מייל בשמה, ואימות המייל נשלח ב-POST (MEH-4467).
* `frontend/e2e/flows/_google-code-stub.ts` — תחליף ל-Google בבדיקות הדפדפן: החלון מחזיר קוד שהבדיקה בוחרת (MEH-3690).
* `frontend/__tests__/SignOutOtherTabs.test.jsx` — התנתקות בלשונית אחת מנתקת גם את האחרות, ומי שנכנסת אחריה מוצגת בכולן. סשן שרק פג לא מוחק מה שנכתב בלשונית אחרת.
* `frontend/__tests__/SignInPagesForgetPassword.test.jsx` — התנתקות זורקת את כל העמודים שנשארו חיים ברקע (`frontend/components/ForgetOnSignOut.jsx`): בלי זה האימייל והסיסמה חיכו ב-/login למי שפתחה אותו אחריה. סשן שרק פג לא מוחק טופס באמצע.
* `frontend/__tests__/use-google-sign-in.test.jsx` — טעינת הסקריפט של Google פעם אחת, וטעינה חוזרת אחרי כישלון (MEH-3690).
* `frontend/__tests__/GoogleCodeSignIn.test.jsx` — הכפתור שלנו מופיע לפני שהסקריפט נטען, לחיצה פותחת את החלון, הקוד מוחלף, וסגירת החלון אינה שגיאה (MEH-3690).
* `frontend/__tests__/GsiPreload.test.jsx` — טעינה מראש לאורחות בלבד (MEH-3744).
* `frontend/__tests__/PrehydrationFlags.test.jsx` — הדגלים, חסימת השליחה הנייטיבית, וטופס ההתחברות ב-HTML של השרת.
* `frontend/__tests__/AuthBootstrapTransient.test.jsx` · `frontend/__tests__/api-refresh-retry.test.js` — תקלת רשת, 5xx או חסימה של Vercel לא מנתקות; 401/403 של השרת שלנו כן (MEH-2467).
* `frontend/__tests__/AuthUnreachablePages.test.jsx` — כשבדיקת ההתחברות לא הגיעה לשרת, ההגדרות, «ההזמנות שלי», דף הבעלות, ההזמנה לצוות, הזמנת הבעלים ודף החיבור לעוזר AI מציגים «נסו שוב» (`AuthUnreachableState`), ולא שולחים לכניסה (MEH-4467).
* `frontend/__tests__/AuthHydrationNoFallback.test.jsx` — ההגדרה הראשונה של מצב ההתחברות לא מחזירה דף שעדיין בהידרציה למסך הטעינה (`startTransition` ב-`frontend/lib/auth-context.js`, MEH-3828).

**מזהי רישום שזה מכסה.** `social_signup`.
