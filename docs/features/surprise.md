# הפתיעו אותי

**מה הוא עושה.** ‏`/surprise`: סיבובים של 12 כרטיסים להחלקה, מכל מה שנמכר באתר (ספיר, 02/01/2027). ימינה שומר, שמאלה ממשיך, וכל החלקה אפשר לעשות גם בכפתור או בחץ במקלדת. יש ביטול של ההחלקה האחרונה. החלקה אף פעם לא מזמינה, לא משריינת ולא מצטרפת: זה קורה רק בעמוד שהכרטיס פותח.

הכרטיסים הם מוצרים עם תמונה, מחיר ומלאי (עד שניים מכל בית עסק, בלי אלכוהול), ומה שפתוח עכשיו מסלי ההפתעה, קבוצות הרכישה, האירועים והחוויות: עד ארבעה כאלה בסיבוב, מפוזרים בין המוצרים. כשנשמרה עיר מוצג רק מה שאפשר לקבל בה, ואפשר לעבור לכל הארץ. סיבוב חדש מתחיל במה שעוד לא נראה בביקור הזה, ומה שנשמר לא חוזר.

**מה חכם בסדר.** קודם מה שלא נראה בביקור הזה, אחר כך בתי עסק שלא נפתחו לאחרונה (`frontend/lib/recently-viewed.js`), ובין ההצעות קודם מה שנגמר ראשון. הכול על המכשיר, בלי לשלוח דבר.

**סימנים בכרטיס.** «טבעוני» ו«צמחוני» של המוצר, «נשארו 2 מקומות» בסדנה. «ללא גלוטן», «ללא לקטוז» וכשרות לא מופיעים: לכל אחד מהם יש בעמוד העסק משפט שחייב לעמוד לידו, ובכרטיס אין לו מקום.

מה שסומן «אהבתי» נשמר בדפדפן בלבד (`liked_cards`, עד 50), ונמחק ביציאה מהחשבון. סל או קבוצה שנגמר זמנם נעלמים מהרשימה לבד. שמירה בחשבון היא שלב נפרד, כי `saved_items` מכיר רק מתכון, אירוע וחוויה.

**סוג חדש של כרטיס** הוא עוד מתאם ל-`DeckItem` ב-`frontend/lib/surprise-deck.js`, ולא החלקה חדשה.

**Routes**
* `frontend/app/[locale]/surprise/page.js` — העמוד. הכניסה: `frontend/app/[locale]/home/HomeSurpriseEntry.jsx`, אחרי רשימת בתי העסק.
* `GET /search/card-products?city=` ב-`backend/app/routers/search.py` — המוצרים.

**קבצים מרכזיים**
* `frontend/components/ui/SwipeDeck.jsx` — ההחלקה עצמה, בלי לדעת מה הכרטיס. מבוססת על beUI ועל Kibo UI, ‏MIT; הרישיונות ב-`frontend/components/ui/SwipeDeck.LICENSE.txt`.
* `frontend/components/surprise/SurpriseDeck.jsx` — העמוד · `frontend/components/surprise/DeckCardFace.jsx` — מה כתוב בכרטיס · `frontend/components/surprise/LikedCards.jsx` — «אהבתי».
* `frontend/lib/surprise-deck.js` — קריאה, ערבוב וחלוקה לסיבובים · `frontend/lib/liked-cards.js` — מה נשמר.
* `frontend/lib/whats-on-entries.js` · `frontend/lib/use-offer-words.jsx` — שורת ההצעה והמילים שלה, משותפות עם «מה קורה» בדף הבית.

**Flags.** אין. סלי ההפתעה נכנסים רק כש-`NEXT_PUBLIC_RESCUE_BAGS_ENABLED` דלוק.

**מדידה.** ‏`surprise_viewed`, ‏`surprise_swiped`, ‏`surprise_opened` (`docs/analytics-events.tsv`).

**טסטים**
* `tests/test_card_products.py` — המוצרים והעיר.
* `frontend/__tests__/SwipeDeck.test.jsx` · `frontend/__tests__/SurpriseDeck.test.jsx` — הכפתורים, הביטול, הסיבוב והרשימה.
* `frontend/e2e/flows/107-swipe-deck.spec.ts` — אצבע אמיתית, גלילה של העמוד מעל כרטיס, ולחיצה על הקישור.
