# סנכרון קטלוג

**מה הוא עושה.** מושך את רשימת המוצרים של בית עסק ממקור שלו (גיליון, CSV, חנות) ומעדכן את המוצרים במהמקור, לפי ADR-044 (`docs/decisions/ADR-044-catalog-sync-open-api.md`). כל המקורות עוברים דרך מנגנון קליטה אחד, ומדיניות השינויים שלו היא ADR-044 §4:
* פריט חדש נכנס כטיוטה.
* במוצר מאושר משתנים רק מחיר ומלאי, ורק כשהמחיר זז פחות מ-50% והשם לא השתנה.
* שדה שאדם ערך במהמקור לא נדרס.
* פריט שנעלם מהמקור מסומן «אזל» ולא נמחק.
* רשימה ריקה, או קטנה מ-70% מהריצה הטובה האחרונה, עוצרת את הריצה ומשהה את החיבור.

רק המקור הראשי כותב מוצרים. אין עדיין דלת שמפעילה את המנגנון: הדלת של Sheet/CSV היא הכרטיס הבא.

**Routes**
* `GET /admin/producers/{id}/catalog-platform` (MEH-4415) — זיהוי הפלטפורמה מהקישור, אחרי מיזוג PR #6017.

**קבצים מרכזיים**
* `backend/app/models/catalog_sync.py` — `catalog_connections` (מקור, הסכמה, מצב) ו-`catalog_sync_runs` (יומן ריצות).
* `backend/app/services/catalog_ingest.py` — `ingest_snapshot`, מנגנון הקליטה, ו-`record_failure` לקריאה שנכשלה (3 ברצף → החיבור במצב שגיאה).
* `backend/app/services/owner_products.py` — `mark_owner_edits`: עריכה של בעל העסק או של אדמין במוצר מסונכרן נרשמת ב-`owner_edited_fields`.
* `docs/api/catalog-v1.openapi.yaml` — טיוטת ה-API הפתוח (שלב 6).

**Flags.** אין. המנגנון רדום כל עוד אין חיבור.

**טסטים**
* `tests/test_meh4425_catalog_ingest.py` — מדיניות השינויים, שורה אחרי שורה.
* `tests/test_meh4422_catalog_sync_schema.py` — האינדקסים הייחודיים וה-CHECK.
