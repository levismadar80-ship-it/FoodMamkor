# כתיבת מדריך לבתי עסק

כל מדריך תחת `/about/for-businesses/guides` נכתב באותו מבנה. ספיר אישרה אותו ב-9/12/2026, אחרי שהמדריכים התארכו ונעשו קשים לקריאה בטלפון.
המבנה לקוח ממדריכי הסגנון של Google ושל Microsoft, ומהמבנה של מאמרי עזרה אצל Mozilla ו-Zendesk (מקורות בסוף).

## המבנה

1. **פתיחה** (`subtitle`, השורה שמתחת לכותרת): למה המדריך חשוב לבעל העסק, במשפט או שניים. לא תוכן עניינים.
2. **צעדים**: רשימה ממוספרת (`ol`) מיד אחרי הפתיחה, 2 עד 7 צעדים.
   - כל צעד מתחיל בפועל בציווי רבים: «בחרו», «הוסיפו», «שלחו».
   - קודם איפה, אחר כך מה: «בלשונית «עריכה», בכרטיס …, סמנו …».
   - צעד אחד הוא פעולה אחת, בשורה או שתיים בטלפון.
   - צעד שלא חובה מתחיל ב«רוצים …?».
3. **«לעומק»**: חלקים סגורים (`details`). הכותרת שלהם גלויה, ולחיצה פותחת. כאן נכנסים דוגמאות, הסברים למה, ומה לא לעשות.
4. **בסוף, אם צריך**: «עזרה אם נתקעתם», קישור למדריך קשור, או עמלה בשורה אחת עם קישור למחירון.

## לפני שכותבים מדריך חדש

- **בדקו שאין כבר מדריך על הנושא** (`frontend/lib/owner-guides.js`). אם יש, הרחיבו אותו. כל נושא נכתב במקום אחד, ושאר המדריכים מקשרים אליו. מספרים שמשתנים (עמלה, מחירים) נמצאים רק בעמוד המחירון.
- **כל מילה בעברית** עוברת את `hebrew-content-writer` ו-`clarify`, ואחר כך קריאה בעיניים של בעל עסק שלא מכיר את האתר. מילים פשוטות, בלי מונחים מקצועיים.
- **שמות של כפתורים ולשוניות** כתובים בדיוק כמו בלוח הבקרה (העתיקו מ-`he.json`).
- **ספיר מאשרת נוסח חדש מילה במילה** לפני מיזוג (כלל 22).
- **ב-PR** כתבו איזה מדריך קיים בדקתם, ולמה הנושא לא נכנס אליו.

## מה נבדק אוטומטית

`frontend/__tests__/OwnerGuideShapeGuard.test.jsx` נכשל כש:
- אין פתיחה, או שהיא ארוכה מ-200 תווים;
- המדריך לא נפתח ברשימה ממוספרת (חריגים עם סיבה ברשימה `OPENS_DIFFERENTLY`, שרק מתקצרת);
- יש יותר מ-7 צעדים, או צעד ארוך מ-220 תווים;
- הטקסט הגלוי (מחוץ לחלקים הסגורים) ארוך מ-2,200 תווים (חריגים ברשימה `LONGER`, שרק מתקצרת).

מה שאף בדיקה לא רואה: שצעד באמת מתחיל בפועל, ושהנושא לא כתוב כבר במדריך אחר. את זה בודק הסוקר (כלל 5a).

## איך בונים את זה בקוד

- המבנה של כל מדריך הוא `BLOCKS_STRUCTURE` ב-`page.js` שלו, והטקסט ב-`guides.<ns>.body` ב-`he.json` וב-`en.json`.
- חלק סגור: `{ type: "details", key, list: { type: "ul" | "ol" | "p", key, count? } }`. הכותרת היא `body.<key>`, והתוכן הוא בלוק אחד (`components/GuideDetails.jsx`).
- צילום מסך של מקום בלוח הבקרה נכנס אחרי הבלוק שמפנה אליו (`frontend/lib/guide-dashboard-links.js`).

## מקורות

- [Google developer documentation style guide: Procedures](https://developers.google.com/style/procedures)
- [Microsoft Writing Style Guide: Writing step-by-step instructions](https://learn.microsoft.com/en-us/style-guide/procedures-instructions/writing-step-by-step-instructions)
- [Mozilla: Anatomy of a knowledge base article](https://support.mozilla.org/en-US/kb/anatomy-of-a-knowledge-base-article)
- [Zendesk: Adding article summaries](https://z3n-90312.zendesk.com/hc/en-us/articles/4873231660447-Adding-article-summaries-to-knowledge-base-articles)
