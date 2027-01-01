# ADR-030 — Premium sells tools, not exposure (refines ADR-027)

**Status:** Accepted (Sapir ✓ 20/07/2026) · §3 trigger and §5 superseded by ADR-042 (14/11/2026); §1 amended 23/12/2026 (below); §2, §4 stand
**Date:** 2026-07-20
**Refines:** ADR-027 (revenue model). **Related:** MEH-617, MEH-1159, MEH-1381, MEH-1382, MEH-1003.

## Context
מחקר תעשייה (20/07/2026): Houzz — כ-45% מההכנסות ממנויי SaaS של כלים לעסקים מעל דירקטורי חינמי; Yelp + The Knot/WeddingWire — paid placement שחק אמון משני הצדדים גם כשהיה מסומן; Michelin — הבחירה העריכתית לא נגישה לכסף. המסקנה: היתר "סימון שקוף" ב-ADR-027 §3 הוא נקודת התורפה — הסימון לא שימר אמון אצל מי שניסה.

## Decision (עדכונים ל-ADR-027)
1. §3 מוקשח: הפרימיום מוכר **כלים בלבד**. כסף לעולם לא משפיע על דירוג, חשיפה, בחירה עריכתית, badges או אישור — **גם עם סימון שקוף**. אין paid visibility במשטחים עריכתיים (עמוד הבית, מפה, חיפוש, "מומלץ").
2. תכולת פרימיום (בנוסף למה ש-027 מונה — סיפור מורחב, גלריה, צילום): analytics מורחב, כלי WhatsApp, קידום אירועים/מתכונים ככלים, ניהול ריבוי-מיקומים (MEH-1382).
3. Trigger מצטבר להפעלת פרימיום: תנאי 027 (30+ עסקים פעילים + דוח פניות פר-עסק) **וגם** אות ביקוש מראיונות MEH-617.
4. אימות ("מאומתת") לעולם לא בתשלום.
5. קאנון "לעולם" בקופי (**נוסח מעודכן 07/11/2026, ספיר, MEH-2799**): «לעולם» **מותר** רק בהבטחת אפס-עמלות-עסקה, ו**אסור** בכל הבטחה אחרת (free-to-join, premium-adjacent — הרחבת כלל COPY_BANK:738). **אף משטח לא חייב להשתמש בו.** ההבטחה עצמה (BRAND §3: הדף הבסיסי חינם, אין עמלות עסקה) נאמרת גם בלי המילה.
   - **מה השתנה:** הנוסח הקודם קבע ששתי מחרוזות «נשארות כמות שהן» (he.json:3087 / COPY_BANK:758). ספיר ביטלה את הנעילה הזו ב-07/11, כשהסירה את «— לעולם» מ-`join.faq.a_cost` ב-`/join`.
   - **איפה «לעולם» מופיע היום:** בשום מקום בקופי. ב-07/11 ספיר הסירה אותו גם מ-`about_business.faq.cost.a` (`/about/for-businesses`), אחרי `join.faq.a_cost`. הכלל נשאר בתוקף לכל קופי עתידי.

## Consequences
- שורת ה-LOCK ב-BRAND.md מעודכנת (ב-PR זה).
- chat.py:92 "אין דמי מנוי" סותר את שכבת הפרימיום של 027 — טיקט קופי נפרד (copy-gated).
- Drive/01-Strategy/02-pricing-model.md מעודכן מחוץ לריפו (אורקסטרטור).
- ADR-027 נשאר בתוקף לכל מה שלא עודכן כאן.

## Amendment — 2026-12-23 — paid promotion is not sold today, and is not ruled out for good

ספיר, 23/12/2026: «לא לתמיד אין קידום בתשלום יכול להיות בעתיד ואפשר לאמץ את כל מה שהאתרים הגדולים עושים», ואז «כן, לכתוב «כרגע»».

- **Today:** no place, ad or promotion is sold. The site says so with «כרגע», never as a promise for good.
- **Later:** a paid place may be added. It needs a new decision by Sapir first, and whoever paid is marked «ממומן» next to the business. This replaces «גם עם סימון שקוף» in §1.
- **Never for money, unchanged:** approving a business, the «מאומת» badge and other badges, editorial choice (§1, §4).
- **The unpaid order** changes every day, so no business stays last (`SORT_DAILY`, docs/features/discovery.md).
