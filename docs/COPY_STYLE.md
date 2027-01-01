# COPY_STYLE.md — Hebrew UI copy source of truth

> The canonical reference for Hebrew UI copy in Mehamakor, and the entry point
> to every copy rule (§0): allowed vs forbidden terms, the neutral-address verb table, canonical spellings, the RTL-arrow
> rule, and the בית-עסק vs בעלת-עסק usage distinction.
>
> Created by MEH-232 (6/7). Extends — does **not** duplicate — the micro-copy
> guidance in [`docs/DESIGN.md`](./DESIGN.md) and the brand voice in
> [`docs/BRAND.md`](./BRAND.md) §4–7. Where this file and BRAND.md disagree on
> brand positioning, **BRAND.md wins** (Truth Hierarchy). This file owns the
> *mechanical* copy rules (gender, spelling, glyphs); BRAND.md owns *voice*.
>
> Audit that produced this file: [`docs/audits/2026-06-13-copy.md`](./audits/2026-06-13-copy.md).

---

## 0. Where every copy rule lives, and what enforces it

Start here. This file is the entry point; each rule below has ONE home, and a
row here points at it rather than restating it. "Not enforced" means no check
fails when the rule is broken — review is the only gate. (MEH-3654, 21/11/2026.)

| Rule | Its home (SoT) | Enforced by |
|---|---|---|
| Reader address is gender-neutral (plural, verbal noun, impersonal) | [ADR-037](./decisions/ADR-037-neutral-reader-address.md), [BRAND.md §9](./BRAND.md) | Partly: `scripts/checks/brand-lexicon-guard.sh` rules `slash-gender`, `feminine-address`. Feminine imperatives are not checked |
| No slash or dot gender forms (`מסכים/ה`, `ספר/י`) | BRAND.md §9, ADR-037 | `brand-lexicon-guard.sh` `slash-gender` |
| CTA / button voice: plural imperative | [ADR-014](./decisions/ADR-014-voice-rules-hebrew-hybrid.md) | Not enforced |
| «בית עסק» / «בעלת עסק», never «יצרן» | BRAND.md §7, ADR-024, §2 below | `brand-lexicon-guard.sh` `yatzran`; «עסק» alone on the screens a customer chooses on: `CopyVariantsGuard.test.js` |
| What a business gets here: «חנות אונליין במהמקור» in a first offer, «החנות שלכם» after it, «העמוד שלכם» for workshop hosts and market organizers | BRAND.md §11, [ADR-049](./decisions/ADR-049-owner-gets-a-site.md) | `owner-word-guard.sh`, `retired-wording-guard.sh` |
| Not a marketplace; no home-cooking framing; not a periodical | BRAND.md §3 + §7 | `brand-lexicon-guard.sh` `marketplace`, `home-cooking`, `periodical` |
| «קבוצת רכישה» is the feature's name | BRAND.md §7 (MEH-2827) | `brand-lexicon-guard.sh` `group-buy-term` |
| «מאומת / מוצהר», never «מורשה» in consumer copy | BRAND.md §7, ADR-022 | `brand-lexicon-guard.sh` `licensed-term` |
| Say what the site knows, never what the business will do | BRAND.md §7 «דיבור בשם בית העסק», ADR-031 | `frontend/__tests__/CopyHonestyLexicon.test.js` |
| «וואטסאפ» in Hebrew text, Latin only inside a product name | BRAND.md §7 (MEH-2837), §3 below | Not enforced generally (point tests only) |
| One name for each thing, and every other name it has | `scripts/checks/concepts.tsv`, a row for each | `scripts/checks/replaced_wording.py` lists every text that says it, in any name, when a text or the row changes; the row names the check that keeps the other names out |
| One spelling per string: `…`, `״`, no stray trailing `.` | MEH-3462 | `frontend/__tests__/CopyVariantsGuard.test.js` |
| No emoji in copy | BRAND.md §3 Emoji LOCK | `NoEmojiInMessages.test.js`, `NoEmojiInComponents.test.js` |
| No long dash (—) in text a person reads | §8 below | `scripts/checks/long-dash-guard.sh` |
| Quotation marks are the plain `"` | §8 below | `scripts/checks/plain-quotes-guard.sh`, `frontend/__tests__/PlainQuotes.test.js` |
| Copy lives in `messages/*.json`, not in code | MEH-1687 | `frontend/__tests__/HebrewLiteralRatchet.test.js` (ratchet) |
| Every he key exists in en | MEH-978 | `frontend/__tests__/en-parity-guard.test.js` |
| Which sentence goes where (tagline, descriptor) | BRAND.md §1b, ADR-043, ADR-011 | `adr011-tagline.test.js`, `CanonicalSentenceCopy.test.js` |
| New user-facing copy is approved word for word | `.claude/rules/workflow.md` rule 22 | `scripts/checks/hebrew-copy-skills-guard.sh` (skills line only) |
| «אימייל» vs «מייל» | §3 below | Not enforced. **Open: see §3** |
| Forward arrow `→` vs `←` | §4 below | Not enforced. **Open: see §4** |
| Approved strings and why | [COPY_BANK.md](./COPY_BANK.md) | Record, not a check |
| Say a thing once: a help line adds to its title, and what every row shares is written once above the list | §7 below (MEH-4451) | Partly: `scripts/checks/copy-repeat-guard.sh` (he.json: a repeated word pair in one string, a description that restates its title; ratchet) and `frontend/e2e/flows/68-repeated-copy.spec.ts` (the same he.json sentence shown 3+ times on one rendered page; a button or link drawn once in each row of a list counts once) and `103-every-page-said-twice.spec.ts` (shown twice, on every page of a visitor, a customer and an owner; a seventh of the pages a night) and `frontend/__tests__/helpers/repeated-lines.js` (any component test that ends with one of our sentences on screen 3+ times, also in an opened list and with a value inside the sentence). A repeat built from two different keys, or a state no test leaves open, is review only |
| New words are picked by a reader who did not write them, against what the reader of the site wants to know | §10 below | Partly: `scripts/checks/hebrew-copy-skills-guard.sh` (the `Cold read:` entry names a separate reader and says how many strings were judged). Whether the choice is good is review only |
| A working screen explains only what is needed now; the rest is behind a «?» | §9 below | Partly: `scripts/checks/help-length-guard.sh` (he.json: a new explanation over 14 words on an owner, admin or form screen, where only keys named as one count (…hint, intro, help, body), and any new line over 14 words on a customer screen, toast or error; ratchet). Whether a short line is needed is review only, with the monthly count of `scripts/qa/text-sweep.mjs` |

Voice and tone stay in BRAND.md §4–7. This file owns the mechanics.

---

## 1. Reader address — gender-neutral (ADR-037)

> **Corrected 21/11/2026 (MEH-3654).** Until today this section said the
> feminine singular imperative («לחצי», «הוסיפי») was REQUIRED product-wide.
> ADR-037 (04/11/2026) replaced that rule; ADR-014 had already moved buttons to
> the plural in May. Anyone who followed the old table wrote copy the site no
> longer uses.

Every string addressed to the reader, consumer or business owner, is
gender-neutral: UI, narrative, share text, emails and server `detail=`
messages. In order of preference (ADR-037 §Decision):

1. Plural imperative or past tense: «שתפו», «נסו שוב», «הצטרפו».
2. Verbal noun or infinitive: «הורדת הכרטיס», «אפשר להזמין».
3. Impersonal phrasing: «פעם היה צריך לדעת…».
4. Masculine plural as the unmarked form where a pronoun is needed:
   «ברוכים הבאים», «אליכם».

No singular second person either: `שלך`, `לך`, `אותך` and the like are not
used in new copy (ADR-037 amendment, 24/11/2026; until then they stayed as
"unmarked"). Write «המוצרים של העסק» or «אפשר לשמור», or «שלכם» / «לכם» when a
pronoun is needed, on consumer and business surfaces alike (ADR-037
amendment, 25/11/2026). `brand-lexicon-guard.sh` (rule
`singular-address`, MEH-3808) fails new ones. `אלייך` is marked feminine and is
not used. Slash and dot forms are never used (BRAND.md §9).

**Still feminine, by design (ADR-037):** Sapir's own first-person and founder
voice («אנחנו מכירות»); admin screens and admin-directed messages; the badge
«מובילת קהילה»; a named woman («בעלת עסק» for a specific person).

### Verb table — what to write

| Masculine (no) | Feminine (no, except admin) | Write |
|---|---|---|
| לחץ | לחצי | **לחצו** / «יש ללחוץ» |
| הוסף | הוסיפי | **הוסיפו** |
| שמור | שמרי | **שמרו** / «שמירה» |
| ערוך | ערכי | **ערכו** / «עריכה» |
| מחק | מחקי | **מחקו** / «מחיקה» |
| שלח | שלחי | **שלחו** / «שליחה» |
| בחר | בחרי | **בחרו** |
| הזן | הזיני | **הזינו** |
| כתוב | כתבי | **כתבו** |
| מלא | מלאי | **מלאו** |
| צור | צרי | **צרו** |
| עדכן | עדכני | **עדכנו** |
| פתח | פתחי | **פתחו** |
| הצטרף | הצטרפי | **הצטרפו** |

---

## 2. Producer terms — allowed vs forbidden

The brand is a directory of **בתי עסק**, never "producers/manufacturers".

| Forbidden | Replace with |
|---|---|
| יצרן | **בית עסק** (listing) / **בעלי עסק** (people) |
| יצרנית | **בית עסק** (listing) / **בעלת עסק** (a named woman) |
| יצרנים | **בתי עסק** (listings) / **בעלי עסק** (people) |
| יצרניות | **בתי עסק** (listings) / **בעלות עסק** (people) |

### בית עסק (the business) vs בעלת עסק (the owner) — usage distinction

These are **not interchangeable**. Pick by referent:

- **`בית עסק` / `בתי עסק`** = *the business/listing itself* — the entity that
  appears on a card, has a page, a map pin, a profile. Use when the subject is
  the thing being browsed.
  *e.g.* "5 **בתי עסק** חדשים באזור שלכם", "אנחנו מאשרות כל **בית עסק**",
  "← חזרה לדף **בית העסק**".
- **`בעלת עסק` / `בעלות עסק`** = *the person who owns/runs it* — use when the
  subject is the human (registration, account, addressing the owner).
  *e.g.* "סיבה קצרה שתישלח במייל ל**בעלת העסק**", "רישום **בעלת עסק**".

Rule of thumb: if you could replace it with "the listing" → `בית עסק`. If with
"the owner/she" → `בעלת עסק`.

> **Since ADR-037 (04/11/2026):** copy addressed to business owners in general
> uses the plural «בעלי עסקים» or speaks to them directly («העסק שלכם»).
> «בעלת עסק» is for a specific, named woman and for admin copy. ADR-024 §2's
> owner-noun taxonomy is otherwise unchanged.

> Audience-targeting caveat (BRAND.md §85): when a CTA names the audience, do
> **not** enumerate a subset (`"בעלת עסק, חקלאית או מגדלת"` excludes ~75%).
> Use generic `בעלת עסק` / `בית עסק` framings.

---

## 3. Canonical spellings

| Term | Canonical | Status |
|---|---|---|
| WhatsApp (Hebrew) | **`וואטסאפ`** | **LOCKED** (Sapir, 2026-06-13) — `ווטסאפ` is non-canonical |
| WhatsApp (Latin in copy) | Hebraize; Latin only inside a product name or the legal Meta item | **LOCKED** (Sapir, 2026-11-08, MEH-2837 — see BRAND.md) |
| Email | **`מייל`** | **LOCKED** (Sapir, 2026-11-21, MEH-3665) — `אימייל` is non-canonical; `brand-lexicon-guard.sh` rule `email-term` |
| `וואצאפ` / `ווצאפ` (tsadi forms) | **FORBIDDEN** | never use — not currently present, keep it that way |
| Hebrew punctuation | gershayim `״`, geresh `׳`, em-dash `—` | per DESIGN.md |

### LOCKED — WhatsApp (Sapir, 2026-06-13)

Canonical: **`וואטסאפ`**. The variant `ווטסאפ` and the tsadi forms `וואצאפ` /
`ווצאפ` are **non-canonical**; none is left in `he.json` (MEH-3979). Latin
`WhatsApp` is allowed only inside a product name or the legal Meta item
(BRAND.md, MEH-2837). Both are held by
`frontend/__tests__/WhatsAppSpellingGuard.test.js`.

### LOCKED — Email (Sapir, 2026-11-21 — replaces the 2026-06-13 lock)

Canonical: **`מייל`** (`כתובת המייל`, `במייל`, `שלחו מייל`). `אימייל` is
**non-canonical**. Reason: the Israeli-sites research on the MEH-3665 card
found «מייל» the common form in Hebrew interfaces; Sapir approved the call on
21/11. The 2026-06-13 lock said the opposite and is retired; MEH-3665
swept the product to `מייל` and `brand-lexicon-guard.sh` (rule `email-term`)
now fails a new `אימייל` in shipped copy.

---

### English capitals (24/12/2026)

English labels, headings and buttons are in sentence case: a capital only for the
first word and for names («Sign in», «Bread & baking»). Names are Mehamakor,
other companies, places, businesses, a legal document called by its title
(Terms of Use, Privacy Policy, Accessibility Statement), and a button or tab
quoted as it reads on the screen. Guard: `EnglishSentenceCase.test.jsx`.

## 4. RTL directional-arrow rule

**LOCKED (Sapir, 2026-11-21, MEH-3665 — replaces the 2026-06-13 lock):** Hebrew
reads right to left, so «forward» points left. In Hebrew copy **`←`** (U+2190)
is the glyph for forward / continue / next / "leads to" (e.g. `לכל האירועים ←`,
`פרטים טכניים ← אמינות`). **`→`** (U+2192) is used **only** for back /
previous (e.g. `→ חזרה`).

- **carousel / gallery prev/next** arrows (`ImageGallery.jsx`, `Lightbox.jsx`)
  follow the same rule as a pair — never flip one arrow without its partner.
- English copy (`en.json`) is LTR and keeps `→` for forward.

`brand-lexicon-guard.sh` rule `forward-arrow` fails a Hebrew word followed by
`→`. It catches the common shape only: a Latin word or a number right before
the arrow (`ב-WhatsApp → …`, `(30%) → …`), or a quote in gershayim
(`״שלום״ → …`), is not caught.

> The em-dash `—` (U+2014) is the correct connective dash in Hebrew copy (per
> DESIGN.md), distinct from any arrow glyph — leave em-dashes alone.

---

## 5. Brand-positioning terms (cross-ref BRAND.md — do not duplicate)

These are owned by [`docs/BRAND.md`](./BRAND.md); summarized here so copy
authors don't have to context-switch. BRAND.md is authoritative.

| Term | Rule |
|---|---|
| `marketplace` / `פלטפורמת מסחר` | **FORBIDDEN as positioning copy** (BRAND.md §3, DNA violation). The contrastive use "לא בנוי כמו marketplace" (`he.json:2967`) is **pending Sapir** — anti-positioning may be an allowed exception. |
| `מתווך` / `מתווכת` (mediator) | Do **not** position the product as a mediator. The legal disclaimer "אינה מתווכת בעסקאות" (asserting we do NOT mediate) is fine. |
| `אוכל אמיתי` | **Approved** brand value-prop phrasing — keep. |
| `מגזין` (magazine) | Internal/brand-thesis term only, not outbound UI copy (ADR-014). |

---

## 6. How to use this file

- **Before adding/editing any Hebrew UI string:** check §1 (gender), §2
  (producer terms + בית-עסק vs בעלת-עסק), §3 (spelling), §4 (arrows),
  §7 (say it once).
- **When `PENDING Sapir` blocks you:** flag it, do not guess — same discipline
  as the MEH-232 audit.
- This file is the copy SoT; `DESIGN.md` micro-copy guidance points here for
  gender/spelling/glyph mechanics. Voice/tone stays in `BRAND.md` §4–7.

---

## 6b. Proof before approval (Sapir 25/12/2026)

A sentence that says what the site does is checked against the code **before**
anyone reads it for approval, Fable included. Next to each one, write the file
that does it, and follow the value to where it is **used**: a field that saves
and shows a check mark proves nothing (24/12, the workshops page promised that
free places drop after an outside sign-up; the number was saved and never
read). Check every screen that shows the thing, not only the obvious one (an
address hidden on the workshop page still stood on the map). No code, no
sentence. `SiteClaimsEnforced.test.js` then holds the proof, for the groups of
texts in its scope and every FAQ answer; its `OUTSIDE_SCOPE` list says what it
does not cover.

## 7. Say it once (MEH-4451, Sapir 08/12/2026)

Sapir, after the AI-assistants card repeated «מה הוא יכול לעשות» on every row:
«בכללי האתר יכול להיות כפילויות שלא באמת צריך».

- **A help line adds information; it never restates its title or label.** If
  the help line only says the title again in other words, drop it or replace
  it with what the reader doesn't know yet (where it shows, an example, what
  happens next).
- **What is true for every row is written once, above the list or in the
  column header,** not in each row. A field's `aria-describedby` can still
  point every row at that one line.
- **A row's heading speaks for its cards, and a business is on a page once.**
  «הזמנה במהמקור» stood on every card under «בתי עסק שמקבלים הזמנות באתר», and
  the same three businesses were in «צפית לאחרונה» right above (Sapir 29/12).
  Two rows that can hold the same business are drawn by one component, which
  leaves it out of the first. The list of all businesses is not such a row.
  Rendered check: `repeatedCardChecks` in
  `frontend/e2e/_repeated-card-checks.mjs`.
- **A value equal to its title is not shown twice** (`distinctFrom` in
  `frontend/lib/distinct-text.js`).
- **One sentence says one thing.** «כדאי לוודא ישירות מול בית העסק» after
  «בית העסק מצהיר…» says «בית העסק» twice; «כדאי לשאול אותם ישירות» does not.
- **A closed row's line leaves when its details are in view.** The line sums up
  what is hidden; on a desktop the details are always open, so «ל־3 יישובים»
  stood over «לכל אזורי המשלוח (3 יישובים)» (Sapir 26/12). Pass the closed line
  as `closedSummary` of `ui/InfoDisclosureRow.jsx`, and leave in `summary` only
  what the details do not say. Rendered check: `repeatedFactChecks` in
  `frontend/e2e/_screen-checks.mjs` (a number with its noun, phone and desktop).
- Labels next to their own field are not repeats: «איסוף או משלוח» beside each
  order's field is how a form reads.

Industry: style guides state it as a rule (GOV.UK, Singapore SGDS «avoid
repetition», Pega), tables put the shared part in the header, and a second
person reads the page before it ships (GOV.UK «2i»). Linters such as Vale and
Acrolinx read text files only, so they cannot see a sentence that repeats
because a page renders it once per row; spec 68 checks the rendered page as it
opens, and `repeated-lines.js` checks what every component test leaves on
screen. So a list behind a button gets a test that ends with it open and three
rows in it (the diet suggestions, 30/12/2026).

## 8. No long dash, and the other marks of AI text (MEH-3652, Sapir 22/12/2026)

Sapir: long dashes across the site read as written by AI. A reader who thinks
that stops trusting the text around it, so the rule covers everything a person
reads: pages, errors, aria labels, page titles, emails and AI answers.

Write what the dash was doing:

| The dash was | Write | Example |
|---|---|---|
| between what happened and what to do | a full stop | «השמירה לא הצליחה. נסו שוב.» |
| before a list or an explanation | a colon | «נקודות המיקום: חנות, דוכן או נקודת איסוף» |
| a light pause or an aside | a comma, or parentheses | «מוצג בעמוד העסק, למשל…» |
| holding two loose halves together | one sentence | «הפרטים נמצאים בעמוד החוויות» |
| between brand and title | `\|` in a page title, `:` in an email subject | «מהמקור: הסרטון אושר» |

- Never swap it for « - »: the sentence stays as loose as it was.
- A range keeps the short dash with no spaces: «10:00–14:00».
- A table cell with no value may show «—» alone.
- No «!» in the site's own Hebrew text either: «תודה, הבקשה התקבלה» (22/12).

**Quotation marks are the plain `"`** (Sapir 31/12/2026): the ones on a Hebrew
keyboard, in pages, emails and messages. Angle quotes («…») are not on it and
not used in Hebrew sites, so a reader takes them for AI text. A name in a
sentence reads: `המוצר "לחם כוסמין" אזל`. The gershayim `״` stays inside
acronyms and units (`סה״כ`, `ק״ג`). Kept as they are: the terms and privacy
pages (their wording has a version) and the message texts Meta approved.
`python3 scripts/codemods/plain_quotes.py` fixes a branch in one run.

**A name of a button, tab or field is bold on the page, without marks** (Sapir
31/12/2026, as Google and Microsoft write). In `he.json` and `en.json` it keeps
the plain `"`, because the same text also goes to emails, the chat and
`aria-label`, where nothing can be bold. The page shows it through
`uiNames(t("key"))` from `components/ui/UiNames.jsx`. Quotations and names of
products, groups and events keep their marks. So do headings and buttons,
which are already bold. A new name in quotes: rebuild the list with
`WRITE_UI_NAMES=1 npx vitest run __tests__/UiNames.test.jsx`.

The same family, for review (no guard): «לא X אלא Y» used for effect, three
adjectives in a row, a slogan as the closing line («פחות X, יותר Y»), and one
sentence chopped into dramatic fragments. The full list is in the
`hebrew-human-comments` skill, which is built on blader/humanizer and
Wikipedia's «Signs of AI writing».

## 9. A working screen explains only what is needed now (Sapir 23/12/2026)

Sapir, on the line under «משלוח חינם» in the filter panel: «לא כדאי לעשות את
זה בסימן … כדי לא להוסיף סתם מלל». §7 asks whether a sentence repeats. This
section asks whether it has to be on screen at all. It covers every screen a
person does something on: the owner dashboard, admin, forms, filter panels and,
since the evening of 23/12, customer screens, pop-up messages and errors. Pages
people come to read (guides, FAQ, /join, /about) have no word limit; the four
questions at the end of this section are asked of them instead.

For each line of explanation, the first answer that fits decides:

1. **The label or the example in the field already says it** → delete it.
2. **It is needed to fill the field right** (a format, a unit, a limit that
   blocks saving) → keep it on screen, in a few words.
3. **It is about money, privacy, consent, a licence or something that cannot be
   undone** → keep it on screen, whole.
4. **It explains why, or a rare case** → behind the label's «?»
   (`FieldHelpLabel`), or the ⓘ of a filter (`FilterOption`).
5. **It says where the thing appears for customers** → once per card, not under
   every field.

An explanation longer than 14 words is almost always number 4.

**A window is counted whole too** (Sapir 27/12/2026, on the order sheet: «למה
כתוב כאן כל כך הרבה מלל»). Every line there was short, and each feature had added
its own. `frontend/__tests__/helpers/window-words.js` fails any test that leaves
a window (`role=dialog`) open with more than 50 explaining words; the two windows
over it are listed there, and the list only shrinks. Before adding a line to a
window, look at the whole window and take one out.

On a customer screen, before a «?»: cut what the button beside it already does,
what happens anyway, and a second reason. «אפשר לכתוב ביקורת עד 90 יום אחרי
הפנייה לבית העסק. אם עוד לא פניתם או שעבר יותר זמן, צרו קשר באחד מכפתורי הקשר
בעמוד, ואז תוכלו לכתוב» became «אפשר לכתוב ביקורת עד 90 יום אחרי פנייה לבית
העסק. צרו קשר דרך הכפתורים שבעמוד, ואז תוכלו לכתוב».

- Never a hover-only tip: a phone has no hover. The «?» opens in place on tap.
- A picture of the thing (a channel's logo beside its field) replaces the
  sentence that describes it.

Industry: Shopify's Polaris says help text must not repeat the label and is
often not needed; GOV.UK (DWP) keeps a field's hint to a few words. What decides
if a field stays right is visible, never inside a tip.

**Four questions for every text, pages people read included** (Sapir 23/12/2026,
«בכללי לאתר»). The cold read (`.claude/rules/testing.md` «Rule 5a») asks them:

Before the four, **who does it speak to** (Sapir 24/12/2026, «למה דווקא בחרת
אינסטגרם או וואטסאפ»). The reader gets only the page title, the first paragraph
and the first choice on the screen, and answers for each type in
`docs/business-types.md` that the text addresses: «is this about me?». One «no»
means the opening assumes something. Name every way, or say it without naming
one. An example deeper on the page may be one type's. An assumption about how
people sell or buy that nobody measured is written in the PR as an assumption.

1. **Short:** which words can go without the reader losing anything?
2. **Scannable:** does someone who reads only the headings and the first words of
   each paragraph still get it?
3. **Main point first:** is the answer in the first sentence?
4. **Plain:** is there a word a customer or a business owner would not say?

Nielsen Norman Group measured a concise version of one site 58% more usable and a
scannable one 47% (nngroup.com, «Concise, SCANNABLE, and Objective», 1997; the
numbers are from a search summary, the page itself was not reachable from here).

## 10. The writer does not judge its own words (Sapir 28/12/2026)

Sapir, on a question that had passed every check above: «מה זה השאלה אפשר לבטל
את ההזמנה אפשר לנסח יותר חכם», then «צריך להוסיף את זה ככלל». The sentence was
short, true and clear. It still made the reader dig for the one thing they came
for. §9 and the cold read ask «is it understood?». This section asks «is it the
right thing to say?».

**Before writing**, one line for each new sentence: who reads it, where on the
screen, and the question in their head, in their words («until when can I still
change my mind?»). Then two or three versions that really differ, not one
sentence with a word swapped.

**A separate reader picks**: a fresh subagent that did not write the words. It
gets the line, the versions with no mark of the favourite, and the strings
around them. It is told to look for what is wrong, and may answer «none». Each
version passes or fails on six questions, with a reason; one «no» is a fail:

1. **The right question.** Does it speak to what the reader wants to know or do
   here? A yes/no question whose real answer is a time, a price or a place fails.
2. **The answer first.** Do the first words give it? «כן», «ניתן», the name of a
   page and the conditions come after.
3. **The thing by its name.** «האיסוף או המשלוח», not «המועד»; no «היא» or «זה»
   that sends the reader back to look.
4. **What to do.** If the reader has a next step, is it there or on the button
   beside it?
5. **True in every state.** 0, 1 and many; pickup only; the limit has passed. The
   writer lists the states and checks them in the code (§6b). A state the reader
   only guesses at comes back as a question, not as a fail.
6. **Said aloud.** Would someone at the counter say it like this?

| Failed | Why | Now |
|---|---|---|
| «אפשר לבטל הזמנה?» «כן, בעמוד ההזמנה, עד 24 שעות לפני המועד, כל עוד היא לא מוכנה.» | 1, 2, 3 | «עד מתי אפשר לבטל הזמנה?» «עד 24 שעות לפני האיסוף או המשלוח, כל עוד ההזמנה לא מוכנה.» |

A sentence Sapir sends back is added to this table in the same PR that fixes
it, so the next reader is shown what she rejects. At ten rows, drop the one that
teaches least.

The PR body says who judged, in the `Cold read:` entry: `Cold read: fresh Sonnet
subagent, business page questions, 14 strings read, 2 judged, 1 rewritten`.

Industry: Anthropic found that agents asked to rate their own work praise it
with confidence, and that a separate evaluator is far easier to make strict; it
gave writer and evaluator the same written criteria and showed the evaluator
judged examples (anthropic.com/engineering/harness-design-long-running-apps,
about design and code, not copy).

Tried on 28/12 with ten sentences and no hint: a Sonnet reader failed the three
that had already been rejected here (the cancel question, «כמה יחידות יוצאות
ממנה», «לאן הולך המחיר») and passed three good ones. It also failed four others,
mostly on states it guessed, which is why question 5 says who checks them.
