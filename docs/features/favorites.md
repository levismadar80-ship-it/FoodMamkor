# מועדפים והתראות

**מה הם עושים.** לקוחה שומרת בית עסק, גם בלי חשבון, רואה את השמורים שלה במקום אחד, ומגדירה התראות על מה שחדש אצלם. בעמוד הבית יש «נצפו לאחרונה» אחרי צפייה בשלושה בתי עסק, שנשמר בדפדפן ולא בשרת.

**Routes**
* `frontend/app/[locale]/favorites/`
* `frontend/app/[locale]/messages/` — הפניה לשאלות הנפוצות ב-`/about#faq` (אין תיבת הודעות באתר)

**קבצים מרכזיים**
* `frontend/app/[locale]/favorites/FavoritesClient.jsx` — כולל גיליון ההתראות ואת ה-parse-per-row המכוון (ראו `.claude/rules/frontend.md`, החריג של `.loose()`).
* `frontend/lib/guest-favorites.js` · `frontend/lib/use-guest-heart.js` · `frontend/app/[locale]/favorites/GuestFavorites.jsx` — מי שלא מחובר שומר בתי עסק בדפדפן (`guest_favorites`, עד 30, החדש ראשון), ו-`/favorites` מציג אותם. בשמירה השלישית מופיעה פעם אחת הצעה להיכנס לחשבון. חלון הכניסה נפתח רק כשהדפדפן חוסם שמירה או כשהרשימה מלאה, ובית העסק שנלחץ נשמר בחשבון אחרי הכניסה (`frontend/lib/post-login-action.js`). בכניסה `frontend/lib/guest-favorites-merge.js` מעביר אותם לחשבון; שמירה שנכשלה נשארת בדפדפן ומנסים אותה שוב בטעינה הבאה, ויציאה מהחשבון או מחיקתו מוחקות את מה שנשאר, כדי שלא יעבור למי שנכנס אחר כך. בית עסק מושהה מחזיר 404, ולכן שמירה שלו בלי חשבון נמחקת ולא חוזרת איתו. מתכונים, אירועים וחוויות עדיין דורשים חשבון (MEH-4785).
* `frontend/lib/guest-favorites-merge.js` — אחרי כניסה כל שמירה עוברת לחשבון ב-`POST /users/me/favorites/{id}` ונמחקת מהדפדפן. שמירה שנכשלה בגלל רשת נשארת בדפדפן ותעבור בפעם הבאה; עסק שירד מהאתר נמחק מהרשימה.
* `frontend/lib/favorite-save.js` — כל שמירה והסרה, של בית עסק ושל אירוע, חוויה או מתכון, עוברות כאן: הלב מתמלא מיד, וחוזר אחורה אם השרת סירב.
* `frontend/lib/use-heart-save.jsx` — ההודעה אחרי כל לב, במקום אחד: בשמירה קישור «למועדפים», ובהסרה «ביטול» למשך 8 שניות. ההסרה קורית מיד, והתשובה שלה מחזירה מתי בית העסק נשמר ומה היו ההתראות שלו. «ביטול» שולח אותם בחזרה, ובית העסק חוזר לאותו מקום ברשימה עם אותן התראות (`backend/app/services/favorite_undo.py`, MEH-3135). שמירה רגילה מתחילה בלי התראות, כמו קודם.
* `frontend/lib/recently-viewed.js` — «נצפו לאחרונה», תקרה של 5.
* `frontend/lib/favorites-cache.js` · `frontend/lib/use-favorite-producers.js` — רצועת «המועדפים שלכם» בבית שומרת את הגובה שלה בזמן הטעינה רק כשיש בדפדפן גם רמז מהביקור הקודם וגם התחברות שמורה (`token`). זה אותו תנאי של הסקריפט שרץ לפני הציור הראשון ב-`frontend/app/[locale]/home/HomeStaticBlocks.jsx`. רמז שנשאר אחרי שההתחברות פגה פתח את הרצועה וסגר אותה מיד, וגרם לקפיצה של 0.14 בדף הבית (MEH-3858).
* `frontend/components/ShareButton.jsx` · `frontend/lib/share-link.js`
* `frontend/components/AlertPrefsPanel.jsx` · `frontend/components/PhoneVerifyCard.jsx` · `backend/app/services/user_phone_verify.py` — התראות בוואטסאפ נשלחות רק למספר שאומת בקוד ושיש עליו הסכמה בתוקף. «הסר» מבטל את ההסכמה, וקוד חדש מחזיר אותה (MEH-3302). מאז MEH-3640 «הסר» עוצר כל תבנית וואטסאפ למספר הזה, לא רק התראות מועדפים, חוץ מקוד אימות שהיא ביקשה; כל הודעה כתובה מאוחרת יותר ממנה מבטלת את העצירה, לחיצה על כפתור לא (`backend/app/services/whatsapp.py`, `tests/test_meh3640_optout_all_messages.py`). הפאנל שומר את כל הבחירות יחד, לכן כשהטעינה נכשלת מוצג «נסו שוב» במקום הבחירות, ואין שמירה (`frontend/__tests__/NoSaveAfterFailedLoad.test.jsx`).

* `frontend/lib/save-bloom.js` — כששומרים בית עסק בלב (בכרטיס, `frontend/components/ProducerCard.jsx`, ובעמוד העסק, `frontend/components/FavoriteButton.jsx`) נפתחים מהלב זרעי הלוגו, בארבע וריאציות שמתחלפות בכל שמירה. ביטול שמירה שקט. לא רץ כשמוגדר prefers-reduced-motion. הלב עצמו נשאר ירוק (MEH-643). שכבה קבועה שחותכת את מה שיוצא מהמסך, כדי שלב בקצה המסך לא ירחיב את הדף (ספיר 07/12/2026).

* `frontend/components/producer/AlertReachLine.jsx` — בטופס «מוצר חדש» בלוח הבקרה: כמה לקוחות יקבלו הודעה על מוצר חדש, מ-`GET /producers/me/alert-reach`. הספירה והשליחה משתמשות באותה שאילתה ובאותה בדיקת ערוץ (`alert_reach` ב-`backend/app/routers/alerts.py`, MEH-4281).

* `frontend/app/[locale]/favorites/FavoritesShare.jsx` · `frontend/app/[locale]/favorites/shared/[token]/page.js` · `backend/app/routers/favorites_share.py` — שיתוף בתי העסק השמורים בקישור (MEH-4783). קישור אחד למשתמש; הרשימה חיה ולצפייה בלבד, בלי שם, ובלי אירועים, חוויות ומתכונים. «הפסקת השיתוף» מוחקת את השורה, והקישור מת לתמיד; שיתוף חדש הוא קישור חדש. ה-token מוסתר מ-Sentry, PostHog ו-Clarity (`frontend/lib/claim-token.js`).

**Flags.** אין.

**טסטים**
* `tests/test_meh4783_favorites_share.py` · `frontend/__tests__/FavoritesShare.test.jsx` · `frontend/__tests__/SharedFavoritesPage.test.jsx` — קישור פעיל, נעצר, ריק, חסום ולא קיים, והפאנל בכל מצב (MEH-4783).
* `frontend/__tests__/GuestFavorites.test.jsx` — השמירה בדפדפן, שני הלבבות, המעבר לחשבון והעמוד למי שלא מחובר (MEH-4785).
* `tests/test_meh3135_unsave_undo.py` · `frontend/__tests__/RemovalUndo.test.jsx` — הקישור בשמירה, הביטול בהסרה, ביטול שנכשל, ויציאה מהחשבון באמצע (MEH-3135).
* `frontend/e2e/flows/31-favorites-journey-d.spec.ts`
* `frontend/__tests__/useFavoriteProducersReserve.test.jsx` — רמז בלי כניסה לחשבון שמורה לא שומר מקום.
* `frontend/e2e/flows/50-returning-visitor-no-shift.spec.ts` — הדפים המרכזיים נטענים עם אחסון של מבקרת חוזרת, ובלי קפיצה מעל 0.1 (MEH-3858).
* `frontend/e2e/flows/manual/share.spec.ts`
* `tests/test_meh3302_user_phone_verify.py` · `frontend/__tests__/AlertPrefsWhatsappPaused.test.jsx`
* `frontend/__tests__/SaveBloom.test.js` · `frontend/__tests__/SaveBloomWiring.test.jsx` — סדר הווריאציות, צבעי הלוגו, השכבה החותכת, reduced-motion, ושהלב מפעיל אותה רק בשמירה.
* `tests/test_meh4281_alert_reach.py` · `frontend/__tests__/AlertReachLine.test.jsx` — המספר שבעל העסק רואה שווה למי שההתראה מגיעה אליהן (MEH-4281).

**מזהי רישום שזה מכסה.** `save_share`, `follower_updates` (הצד הצרכני).
