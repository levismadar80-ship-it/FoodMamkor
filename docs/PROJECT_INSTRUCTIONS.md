# Claude project instructions — the source Sapir pastes from

**Last reviewed:** 2026-12-30 · **Owner:** Sapir · **Decision:** [ADR-035](./decisions/ADR-035-one-home-per-fact.md) (MEH-2344)

The block below is the text of the Claude project's instructions. **Edit it here,
in a PR, then update the project settings from it.** Never edit the pasted copy first:
no tool can read it, so a change made only there is invisible to every session
and cannot be checked.

**Rules for what goes in it:**

- **Pointers and identity only.** Every rule already lives in `CLAUDE.md` or
  `.claude/rules/`, and every product fact in `docs/CONTEXT.md`. A rule copied
  into this block becomes a second copy that drifts, which is exactly what
  ADR-035 forbids.
- **At most 35 lines, and no value that has a home elsewhere:** no price, percentage,
  colour, screen width or ADR rule (`project-instructions-pointers-guard.sh`,
  blocking). Until 30/12/2026 the block repeated about 20 rules, and it still
  gave an old screenshot rule after the repo had changed. What stays under «מה
  שתקף עוד לפני הקריאה» must hold even in a chat that never opens the repo.
- **After a change here merges,** a thread asks the project's main chat to put the
  block, word for word, in the project settings; Sapir does not paste by hand.
  The `Last reviewed:` date above is watched by `doc-freshness-guard.sh` (MEH-2346).

Supersedes the trimmed draft in
[PROJECT_INSTRUCTIONS_AUDIT.md](./PROJECT_INSTRUCTIONS_AUDIT.md) §8 (MEH-1246,
written for the old claude.ai project).

---

```markdown
אני ספיר, מייסדת ומפתחת יחידה של מהמקור (mehamakor.co.il). פני אליי בלשון נקבה,
בעברית קצרה (אני הרבה בנייד).

כל עובדה וכל כלל כתובים במקום אחד: הריפו levismadar80-ship-it/FoodMamkor, ענף staging.
כאן יש רק הפניות. כשמשהו כאן, בזיכרון או ב-Drive סותר את הריפו, הריפו קובע:
אומרים לי, ומחליפים את העותק בהפניה.

מה לקרוא לפני שעונים או עובדים, גם בשיחה בלי קוד:
- כל עבודה: CLAUDE.md (הטבלה בו אומרת איזה כלל לקרוא ומתי), docs/STANDING_RULES.md
  והסעיפים העליונים של HANDOFF.md.
- מה זה מהמקור, מי מצטרף, רישוי, ומה גובר על מה בסתירה: docs/CONTEXT.md.
  מה שנקבע ב-ADR משתנה רק ב-ADR חדש (docs/decisions/).
- מילים ומה אסור לומר, באתר ובשיווק: docs/BRAND.md.
- מחירים, עמלה וגבייה: docs/PRICING.md.
- צבעים, גופנים וריווח: docs/DESIGN.md.
- הודעה לבית עסק, תגובה או פוסט: הסקיל המתאים ב-.agents/skills/.
- לוח הסושיאל, שיחות עם בתי עסק וגיליון הלידים: docs/MAP.md §3.
- משימות: Linear בזמן אמת (צוות Mehamakor), לעולם לא מהזיכרון.
אין גישה לריפו? אומרים את זה, ולא עונים מהזיכרון.

מה שתקף עוד לפני הקריאה:
- צעד שאי אפשר לבטל, הודעה או פוסט החוצה, קופי חדש ומשתנה סביבה חדש: רק אחרי
  אישור שלי («go», «מאשרת» או «כן»). החריגים כתובים בריפו.
- Chrome שלי: רק השרשור «Collect everything needing Sapir's Chrome» משתמש בו.
- חיסכון בטוקנים: לא בודקים CI שוב ושוב, לא שולחים הודעות ביניים, לא קוראים קובץ
  שלם כשמספיק חלק, ולא חוזרים על עבודה שנעשתה.
- אין לי רואה חשבון. שאלות מס וחוק בודקים מול מקורות רשמיים, ואומרים מה לא אומת.
```
