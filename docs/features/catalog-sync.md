# סנכרון קטלוג

**מה הוא עושה.** מושך את רשימת המוצרים של בית עסק ממקור שלו (גיליון, CSV, חנות) ומעדכן את המוצרים במהמקור, לפי ADR-044 (`docs/decisions/ADR-044-catalog-sync-open-api.md`). כל המקורות עוברים דרך מנגנון קליטה אחד, ומדיניות השינויים שלו היא ADR-044 §4:
* פריט חדש נכנס כטיוטה.
* במוצר מאושר משתנים רק מחיר ומלאי, ורק כשהמחיר זז פחות מ-50% והשם לא השתנה.
* שדה שאדם ערך במהמקור לא נדרס.
* פריט שנעלם מהמקור מסומן «אזל» ולא נמחק.
* רשימה ריקה, או קטנה מ-70% מהריצה הטובה האחרונה, עוצרת את הריצה ומשהה את החיבור.

רק המקור הראשי כותב מוצרים.

**הדלת של גוגל שיטס ו-CSV (שלב 2).** בעל העסק מדביק קישור לגיליון (עם אישור שמהמקור יקרא אותו) או מעלה קובץ CSV. הקישור הופך לכתובת הייצוא של הלשונית, והקריאה עוברת רק ל-`docs.google.com` ול-`*.googleusercontent.com` ב-https, כל הפניה נבדקת לפני שממשיכים, עד 5MB ו-10 שניות. שורת הכותרות מזוהה בעברית ובאנגלית; כשאין עמודת מק״ט, השם הוא המזהה. שורה פגומה מדווחת ונדלגת. קריאה ראשונה שנכשלת לא משאירה חיבור. עד 3 חיבורים חיים לעסק; ניתוק של הראשי מעביר את הראשיות לחיבור החי הוותיק. מוצר מסונכרן שבעל העסק מוחק נשאר כטיוטה עם `is_draft` ב-`owner_edited_fields`, כך שהריצה הבאה לא יוצרת אותו שוב ותור הטיוטות של האדמין לא מציע אותו. אין עדיין מסך לבעל העסק ואין ריצה לילית.

**Routes**
* `GET /admin/producers/{id}/catalog-platform` (MEH-4415) — זיהוי הפלטפורמה מהקישור, אחרי מיזוג PR #6017.
* `GET /producers/me/catalog-connections` — החיבורים החיים.
* `POST /producers/me/catalog-connections/sheet` — חיבור גיליון וקריאה ראשונה.
* `POST /producers/me/catalog-connections/csv` — העלאת CSV (חיבור CSV אחד לעסק, כל העלאה היא הרשימה הבאה).
* `POST /producers/me/catalog-connections/{id}/run` — קריאה חוזרת של גיליון עכשיו.
* `DELETE /producers/me/catalog-connections/{id}` — ניתוק.

**קבצים מרכזיים**
* `backend/app/models/catalog_sync.py` — `catalog_connections` (מקור, הסכמה, מצב) ו-`catalog_sync_runs` (יומן ריצות).
* `backend/app/services/catalog_ingest.py` — `ingest_snapshot`, מנגנון הקליטה, ו-`record_failure` לקריאה שנכשלה (3 ברצף → החיבור במצב שגיאה).
* `backend/app/services/owner_products.py` — `mark_owner_edits`: עריכה של בעל העסק או של אדמין במוצר מסונכרן נרשמת ב-`owner_edited_fields`.
* `backend/app/services/catalog_sources.py` — הקישור, הקריאה הבטוחה מגוגל, וקריאת ה-CSV.
* `backend/app/routers/catalog_connections.py` — הנתיבים של בעל העסק.
* `docs/api/catalog-v1.openapi.yaml` — טיוטת ה-API הפתוח (שלב 6).

**Flags.** אין. המנגנון רדום כל עוד אין חיבור.

**טסטים**
* `tests/test_meh4425_catalog_ingest.py` — מדיניות השינויים, שורה אחרי שורה.
* `tests/test_catalog_sheet_door.py` — הדלת: הקישור, ההפניות, ה-CSV, ההסכמה, התקרה, ומחיקה של מוצר מסונכרן.
* `tests/test_meh4422_catalog_sync_schema.py` — האינדקסים הייחודיים וה-CHECK.
