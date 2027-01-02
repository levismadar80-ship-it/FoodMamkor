# Mehamakor — Brand

**Single source of truth for brand narrative and voice.**
**Last reviewed:** 2026-10-26 (against ADR-011/013/022/024/027/030/031/035 and the live code — MEH-2358) · **Format:** one-page brand summary (metabrand.digital / zyner.io pattern, pre-launch solo)

> This file holds the **brand narrative** — positioning, voice, anti-patterns, inspiration. For design **tokens** (colors, fonts, spacing, components), see `docs/DESIGN.md`. For permanent **decisions** locking specific elements, see `docs/decisions/ADR-NNN-*.md`. Repository apex SoT is `docs/CONTEXT.md`.

---

## 1 · Positioning

**Mehamakor is not a marketplace yet; a marketplace is the goal ([ADR-047](./decisions/ADR-047-site-today-marketplace-goal.md), 22/12/2026).** What we say about it: "במהמקור מוצאים אוכל מבתי עסק מקומיים. ההזמנה והתשלום ישירות מול בית העסק." "מגזין" is the internal word for how we choose: a person decides what is shown. Today it is a Hebrew-RTL editorial directory for Israeli local food businesses — licensing is two-tier (ADR-022): the license decides the badge, not entry — positioned against the marketplace category that dominates Israeli food discovery (Wolt, 10bis, Cherry, Yad2 food).

The opposing axes:

| Marketplace | Mehamakor |
|---|---|
| Optimize for transaction | Optimize for discovery + trust |
| Ranking bought unseen, or driven by sales / GMV / conversion | Ranking not for sale today; a paid place, if ever, is marked "ממומן"; story, craft, origin |
| Auto-onboard for scale | Manual approval, every business |
| Consumer = wallet | Consumer = reader |
| Producer = supply | Producer = subject of editorial |

**A commission does not make it a marketplace (MEH-3470, 20/11/2026).** Since ADR-042 a booking or order made through the site may carry a commission, billed to the business. The line between the two models is not *whether money changes hands*, it is *who decides what is shown and why*: a person approves every business, and money never buys approval, editorial choice, a badge or verification; a place in the list is not sold today, and a paid one, if it ever comes, is marked "ממומן" (ADR-030 Amendment, 23/12/2026). Editorial guides that also take bookings (the Michelin Guide, The Infatuation) stay guides; the booking is a tool inside the guide. The test below applies to that line, not to the presence of a fee.

This is the DNA, and it holds at every stage. The left column is the kind of marketplace we do not become. A product decision that lets money or sales volume decide what is shown → STOP and ask. Ordering and payment on the site are the goal, not a violation (ADR-047).

## 1b · Which sentence goes where (locked — see ADR-043)

Uniformity where a machine reads, variety where a person reads. Three approved sentences, one job each:

| Sentence | Job | Where |
|---|---|---|
| **במהמקור מוצאים אוכל מבתי עסק מקומיים. ההזמנה והתשלום ישירות מול בית העסק.** | What the site is (`SITE_DESCRIPTION`) | Google meta description, Organization JSON-LD `description`, `llms.txt`, PWA manifest (the /en manifest-en.json carries the English `seo.site.description`, MEH-4380) |
| **אוכל מבתי עסק מקומיים שבחרנו, קרוב לבית, בלי לחפש שעות.** | The promise to someone looking for food (`CANONICAL_SENTENCE`) | About page hero (`about.consumer.hero.subheading`), the shared-link card (og/twitter), JSON-LD `slogan`, the footer brand column (`nav.footer.brand_line`, MEH-3080) |
| **מהמקור — הבית הראשון של העסק שלך. המקום שבו הסיפור מתחיל.** | The promise to a business owner (§2) | Presenting the site to a business. No site surface since 12/12/2026 (MEH-3200) |

- The descriptor leads with **finding** ("מוצאים"), because the problem the site solves is not knowing where to find local food. It then says where the order and the payment happen, the question a cold reader got wrong. Approved word for word by Sapir, 22/12/2026 ([ADR-047](./decisions/ADR-047-site-today-marketplace-goal.md)); it replaced the sentence of 18/11/2026.
- **Do not** replace it with a category noun. "מדריך" was read as "a guide for businesses" (MEH-3424 research).
- A new surface picks its row by who reads it: a machine → the descriptor; a consumer → the brand sentence; a business → the tagline.
- English follows the same roles: descriptor "Mehamakor is where you find food from local businesses. You order from the business and pay it directly." on `seo.site.description` / `seo.home.description`; the share card carries the English hero subheading. The email footer is "מהמקור: אוכל מבתי עסק מקומיים. ההזמנה והתשלום ישירות מול בית העסק."
- What we say about approval and the badge (22/12/2026): every business is approved by us before it goes up; "מאומת" only where we checked a licensing document or an exemption. Not "נבדק", which readers took for a licence or hygiene check. Approval time is "בדרך כלל תוך 3 ימי עסקים". "בחינם" is said of the page itself; of the tools, "בתקופת ההשקה".

## 2 · Tagline (locked — see ADR-011)

> **מהמקור — הבית הראשון של העסק שלך. המקום שבו הסיפור מתחיל.**

Two clauses, distinct functions:

- **Clause 1** (`מהמקור — הבית הראשון של העסק שלך`) — promise to producers: this is your home, not your channel.
- **Clause 2** (`המקום שבו הסיפור מתחיל`) — promise to readers: curated origin, not an aggregator.

Surfaces may use clause 1 alone where space forbids the full version. Clause 2 must never appear alone — it loses its referent. Modification requires a new ADR superseding ADR-011.

### Tagline vs hero subtitle — different decisions

The **tagline** has no rendered surface on the site since MEH-3200 (12/12/2026, Sapir: it left the footer's "לבתי עסק" group, its last surface; ADR-043 amendment). It stays the sentence for presenting the site to a business. **Not the OpenGraph card or the Hebrew meta description** since 2026-11-18: the meta description carries the descriptor and the OpenGraph card the brand sentence (§1b, [ADR-043](./decisions/ADR-043-site-descriptor.md)). Before that, from 2026-11-12, the meta description carried the canonical sentence (`CANONICAL_SENTENCE`), because ChatGPT read the tagline there as the site's self-description ([ADR-041](./decisions/ADR-041-home-meta-description-canonical-sentence.md), MEH-2968). Until MEH-3200 the footer rendered it from `nav.footer.brand_tagline`; `frontend/__tests__/adr011-tagline.test.js` now pins that no message key carries it. The **hero subtitle** is a separate decision (MEH-620 winner copy from PR #690, 2026-05-16; `עסקים` → `בתי עסק` per ADR-024): `"ישר מהמקור אליכם. את כל בתי העסק כאן בחרנו ואישרנו אחד אחד."` (`he.json` `…subtitle`; MEH-3080 replaced "בתי עסק שכבר בדקנו בשבילכם", an over-claim) — punchy CTA-supporting copy, not the brand tagline. Both are canonical; they serve different surfaces. Don't conflate.

## 3 · Brand LOCKs (cannot change without formal discussion)

### Strategic LOCKs (full set in `docs/CONTEXT.md` §2)

- Editorial choice, never bought. A marketplace is the goal, not the description of today (ADR-047)
- הדף הבסיסי חינם. מחירון גלוי מהיום הראשון, גבייה מבית עסק רק אחרי סף תוצאות; מותרת עמלה על הזמנות (אירוע בתשלום, שקית הצלה, רכישה). כסף לעולם לא משפיע על אישור, בחירה עריכתית, תגים ואימות. כרגע גם אין קידום בתשלום; אם יהיה, מסומן "ממומן" (ספיר 23/12/2026, ADR-030 Amendment) — see docs/decisions/ADR-042-revenue-model-v3.md + docs/PRICING.md
- Manual approval for every business
- Two-tier licensing (ADR-022) — מאומת / מוצהר. Badge free forever. A business without a license, cooked food included, is approved without the מאומת badge (Sapir 17/11, confirmed 24/11, MEH-3743)
- No `"שכנות מבשלות מהבית"` / `"מהמטבח של השכן"` in marketing. `"אוכל ביתי"` is allowed again (Sapir 27/11/2026, MEH-3951)
- No `"יצרן"` / `"יצרנית"` in UI — מונחים per ADR-024: `"בית עסק"` (ישות) · `"בעלי עסקים"` (גנרי) · `"בעלת/בעל עסק"` (ספציפיים)
- No `"marketplace"` / `"מרקטפלייס"` / `"פלטפורמת מסחר"` in UI copy. To a partner or an investor "מרקטפלייס" is said only as the goal (ADR-047)
- No `"מגזין"` word in UI or in any outward explanation (§4: internal use only)

### Visual LOCKs (full token set in `docs/DESIGN.md`)

- Primary green `#2e6853` · cream background `#FBF8F2` (light warm cream, ADR-050 — NEVER pure white) · text `#1C1A17`
- Seed layer (MEH-2833, 08/11): the logo's five seed colours appear only as decoration in the seed shape — never text/buttons/links/status; green stays the only action colour. Rules: `docs/DESIGN.md` → *Seed layer*
- Dark mode (Sapir 06/12/2026, MEH-4348): warm brown-black page `#1A1815`, never pure black; cream text; the primary button stays the brand green, one step lighter (`#337259`). Light stays the default; dark is the visitor's choice (light / dark / automatic, Sapir 06/12, MEH-4353). Palette and rules: `docs/DESIGN.md` → *Dark mode palette*
- Rubik for every text role since 15/12/2026 (Sapir, MEH-3080), headlines at 700; before that Frank Ruhl Libre 900 for Hebrew headlines · DM Sans for body. Details: `docs/DESIGN.md` → typography
- No pure white `#ffffff` anywhere
- No gradient orbs, blurred backgrounds, glassmorphism (signals "app", opposite of "magazine")
- No shadow lift on hover (SaaS pattern)
- No red heart fill on save/like — green or gold only (Ive council guidance)
- No time-stamped framing (`"ISSUE 01"`, `"SPRING 2026"`) — we don't publish issues

### Iconography LOCK (see ADR-013)

- **Tier 1** (functional UI): `@phosphor-icons/react` exclusively. Lucide FORBIDDEN.
- **Tier 2** (category glyphs): the same geometric line family as Tier 1 — 18 glyphs in `frontend/components/icons/CategoryIcons.jsx` (Phosphor + vendored, normalized to regular weight). The hand-drawn track is archived (ADR-013 Amendment 2026-07-22, PR #2026)
- **Tier 3** (editorial illustrations): post-launch only

### Emoji LOCK v2 (MEH-657, surface-scoped)

- ❌ UI / ICU / brand-guidance / editorial surfaces → 0 emojis
- ❌ Email subject + body, and every server-sent notification → 0 emojis (Sapir 22/11, MEH-3668). `scripts/checks/no-emoji-backend-guard.sh` blocks a new one in `backend/app`; the ones left in emails are frozen in its baseline until the open email PRs land and they are removed. Model text (the chat reply, the AI description and review-reply drafts) is stripped of emoji by `ai_text.strip_emoji` before it reaches anyone (MEH-3668).
- ❌ WhatsApp outbound + share strings → no emoji either (Sapir 22/11, MEH-3668): the link card WhatsApp builds from the page's Open Graph tags carries the picture, and the text reads like a person wrote it ("גיליתי את {title} במהמקור, שווה להציץ"). No exception: the 💚 kept in the short outreach message on 22/11 was removed on 13/12/2026 (MEH-4378), under Sapir's rule of 01/12 "No emoji, ever" (`docs/STANDING_RULES.md`). `EXEMPT_KEYS` in `NoEmojiInMessages.test.js` is empty. The Meta-approved templates (`whatsapp_templates.py`) carry none.

## 4 · Voice (full rules in ADR-014, refined by ADR-024, reader address set by ADR-037)

Hybrid Hebrew policy — surface determines grammatical form:

- **UI strings** (buttons, loading, errors, hero H1 + subtitle): gerund (`"טעינה"`) or plural (`"גלו"`, `"הוסיפו"`)
- **Brand voice** (`/about` narrative, founder letter, below-the-fold editorial): reader address is neutral too (ADR-037, 04/11/2026). Feminine stays only in the founder's first-person voice (one founder, ספיר שנפ — Sapir, 22/12/2026) (`"אנחנו מכירות"`) and on admin screens. That first-person voice covers every "אנחנו" spoken by the Mehamakor team on any surface, UI strings and emails included (`"אנחנו בונות טיוטה"`, `"אנחנו בודקות"`; Sapir 14/12/2026, MEH-4124). A "אנחנו" spoken by a business (its page, an owner guide's sample text, a message an owner sends) stays neutral/unmarked plural (`"אנחנו שולחים"`)
- **Forbidden across all surfaces:** slash form (`"טוענ/ת"`), pure masculine (`"המשתמש שלך"`), `"יצרן"`/`"יצרנית"`
- **Surface-function taxonomy (ADR-024, amended by ADR-037):** every reader-facing surface → neutral (plural / verbal noun / impersonal; masculine plural as unmarked). הבהרה: "pure masculine" forbidden = פנייה זכרית לקוראת (`"המשתמש שלך"`), NOT the owner noun (`"בעלי עסקים"` is permitted — סתמי/unmarked)

### Two voice rules from PR #682 precedent

**Audience targeting — no partial category lists.** When a CTA names the audience, do not enumerate a subset (`"בעלת עסק, חקלאית או מגדלת"` excludes ~75% of producers). Use generic framings (`"בעלי עסקים"` / `"בית עסק"` / `"עסק שמייצר אוכל אמיתי"`) and outcome verbs (`"מה שהיא מציעה"`).

**`"מגזין"` — internal use only.** The word describes the editorial thesis internally but must not appear in UI copy. Surface the magazine-tier voice through *what* the copy says (curation signal, producer-page format, founder accountability, story-led framing), not by *labeling* the product as a magazine.

## 5 · Inspiration (curated, single direction)

Editorial premium — Kinfolk lineage, not marketplace lineage:

- **[Kinfolk](https://www.kinfolk.com)** — typographic restraint, warm cream backgrounds, generous whitespace, magazine-page rhythm.
- **[Natoora](https://www.natoora.com)** — producer-first storytelling, full-bleed produce photography, structured product taxonomy without flattening character.
- **[Cherry Bombe](https://cherrybombe.com)** — women-led food editorial, headline typography, founder accountability.
- **[The Infatuation](https://www.theinfatuation.com)** — review-as-narrative, voice-driven recommendations, anti-Yelp positioning.
- **[Smitten Kitchen](https://smittenkitchen.com)** — solo-founder editorial, accumulated trust through consistency.

**Retired** (do not reference, do not use as design north star):

- `gardensweet.com` — was a `docs/DESIGN.md` pre-reset reference; the 4-session design reset moved Mehamakor to editorial premium. Mixing the two directions produces Claude Code drift.

## 6 · Design patterns (canonical home pointers)

Design **patterns** (component-level decisions like navbar shape, hero layout, card composition) don't fit cleanly into ADRs (too granular) or DESIGN.md (which is tokens, not patterns). Their canonical home is the Linear issue that introduced them. This section maintains the pointer index:

| Pattern | Owning Linear issue | Status |
|---|---|---|
| Floating Pill Navbar | MEH-655 | Done 2026-05-22 |
| Hero direction hierarchy (A canonical, B campaign-only) | ADR-018 + MEH-656 (canceled, content absorbed) | LOCKED |
| ProducerCard state token compliance (opacity-on-cream + --fg-muted) | ADR-019 + MEH-656 (canceled, content absorbed) | LOCKED |
| Logo lockup (5-pomegranate-seed) | MEH-637 | Done 2026-05-22 (+ MEH-664 DoD fix). Meaning shown on /about since MEH-3988: five seeds, each its own colour, one flower; the pomegranate is one of the Seven Species; each business its own story, together one whole |
| English lockup on /en (seeds + "Mehamakor", Frank Ruhl Libre 900; /he was the Hebrew images until 15/12/2026; since then seeds + "מהמקור" in Rubik 800, live text, Sapir MEH-3080) | MEH-4380 | `frontend/components/brand/LogoLockup.jsx` — header, error page; the footer brand name follows the locale too. The Hebrew wordmark itself stays as ADR-012 locks it |
| Category glyph system | ADR-013 Amendment + PR #2026 (hand-drawn MEH-683/666 archived) | LOCKED v2.1 |
| Join page: feature groups (phone shelf / desktop list+stage), tiles, toggletip, sticky join bar | MEH-2799 | Done 2026-11-07 (#4123) |
| Closing CTA band (site-wide, shared component) — full-green band that ends every page closing on a business call to action | MEH-2824 | In progress |

**Rule:** before opening a new design pattern, search this index. If the pattern overlaps with a Done entry, extend the existing one rather than starting parallel work.

## 7 · Anti-patterns (forbidden phrasings, beyond LOCKs)

Phrasings that survived to production once and must be caught in review:

- `"home cooks"` (English boilerplate) — caught in `06-press-quotes-bank.md` duplicate, deleted in Phase ζ.
- `"שכנות מבשלות"` / `"מהמטבח של השכן"` — illegal-in-Israel framing, brand LOCK violation. `"אוכל ביתי"` was on this list until 27/11/2026; Sapir removed it (MEH-3951), so it is allowed in copy and the guard no longer flags it.
- `"יצרן/יצרנית"` — use `"בית עסק"` / `"בעלי עסקים"` (ADR-024). **חריג (MEH-1264, Option A):** `"יצרן"` אסור בממשק ובשיווק, למעט כחלק משם רישיון רשמי (`"רישיון יצרן"`, `"מספר רישיון יצרן"`) — דיוק משפטי, lawyer brief §5.3. הצ'יפ הצרכני `"רישיון יצרן"` נשאר AS-IS (שם הרישיון הרשמי של משרד הבריאות).
- `"marketplace"` / `"פלטפורמת מסחר"` — not true today, so not in copy (ADR-047 says when that changes).
- `"שוק"` as a discovery/sort/nav label (e.g. the old `"חדש בשוק"` sort option) — frames Mehamakor as a trade venue, DNA violation (MEH-1218). The sort label is now `"הצטרפו לאחרונה"`. **Not** forbidden: the named `"שוק שישי"` feature (MEH-50) and the event-type category `"שוק"` (a kind of listed event), which describe a real-world market, not the platform.
- Slash gender forms (`"מסכים/ה"`, `"לקוח/ה"`, `"ראה/תה"`, `"ספר/י"`, `"איש/אשת"`) — use a neutral plural or rewrite the sentence (ADR-037). Checked by `scripts/checks/brand-lexicon-guard.sh` (rule `slash-gender`, 18/11/2026). The 65 written before the rule were reworded in the same PR. The lines MEH-3655 made visible (onboarding emails, two he.json strings, the chat FAQ) were reworded from Sapir's approved table in MEH-3664 (21/11/2026), and the slash baseline is empty again.
- `"אלייך"` (double yod, marked feminine) — use `"אליכם"` (ADR-037). ~~`"לך"` / `"שלך"` are unmarked and stay.~~ Admin copy and a named woman keep the feminine (ADR-037). Checked by `scripts/checks/brand-lexicon-guard.sh` (rule `feminine-address`, MEH-3655). Since MEH-3655 the guard also reads email and WhatsApp bodies written as triple-quoted Python strings, which it used to skip as docstrings.
- Singular second person (`"שלך"`, `"משלך"`, `"לך"`, `"אותך"`, `"בשבילך"`, `"אליך"` …) — use neutral wording (`"המוצרים של העסק"`, `"אפשר לשמור"`), or `"שלכם"` / `"לכם"` when a pronoun is needed, on consumer and business surfaces alike (ADR-037 amendments 24/11 and 25/11/2026, §9). Admin copy and a named person keep their form. Checked by `scripts/checks/brand-lexicon-guard.sh` (rule `singular-address`, MEH-3808). The strings written before the rule are in the baseline and get reworded from an approved table.
- `"אימייל"` — the site writes `"מייל"` (`"כתובת המייל"`, `"במייל"`). Sapir left the call to Claude on 21/11/2026; it follows what Israeli services write (btl.gov.il "כתובת המייל", iec.co.il "חשבונית במייל"). Checked by `scripts/checks/brand-lexicon-guard.sh` (rule `email-term`, MEH-3665).
- `"נבדק ידנית"` · `"באופן ידני"` · `"בדיקה ידנית"` next to a badge — the badge ("מאומת", "נבדק על ידינו") already says we checked. Write what the business showed and when we checked it: "בית העסק הציג רישיון בתוקף. בדקנו אותו ב-{date}." Sapir, 02/12/2026. The legal "בדיקת קבלה ידנית" in the terms and "תהליך הקבלה" stays. Checked by `scripts/checks/brand-lexicon-guard.sh` (rule `redundant-check`, MEH-4159).
- `"→"` as a forward or leads-to arrow in Hebrew — use `"←"` (`"הבא ←"`, `"א ← ב"`). Hebrew reads right to left, so `"→"` points back. `"→"` stays only where it leads a back link (`"→ חזרה"`, `"→ הקודם"`). Sapir 21/11/2026. Checked by the same guard (rule `forward-arrow`, MEH-3665).
- `"ISSUE 01"` / `"SPRING 2026"` / time-stamped editorial framing — Mehamakor isn't a periodical.
- Stock illustrations (iStock, Freepik) — kill the "curated" signal.
- Phosphor duotone weight — too playful for editorial; regular weight only.
- `"מורשה"` / `"מורשים"` in consumer copy — regulatory term consumers don't parse; tier language is מאומת / מוצהר only (ADR-022). Legal surfaces (terms, declaration text) may use it.
- `"קבוצת רכש"` / `"רכישה קבוצתית"` / `"קנייה קבוצתית"` / `"קניות קבוצתיות"` — the feature is **"קבוצת רכישה / קבוצות רכישה"**, the common Israeli term (Sapir 08/11/2026, MEH-2827). Definite and prefixed forms follow it: "קבוצת הרכישה", "לקבוצת רכישה", "בקבוצות הרכישה". Keys, routes (`/group-buys`) and API fields keep their names; English stays "group buy".
- `"כפתור הוואטסאפ"` · `"שיחה בוואטסאפ"` · `"לשאול בוואטסאפ"` as THE way to reach a business — each business picks its own primary channel (WhatsApp, phone, email, site, Instagram), so the copy is false for every business on another one. Write `"כפתור יצירת הקשר"`, `"אפשר לפנות לבית העסק ולשאול"`, or `"בוואטסאפ, בטלפון או בערוץ שבחרתם"`. WhatsApp may be named only where the UI is gated on it (a wa.me link, `isWhatsAppPrimary`) or for a WhatsApp-only metric. Sapir 08/12/2026, after correcting it several times. Checked by `scripts/checks/brand-lexicon-guard.sh` (rule `whatsapp-only-channel`, MEH-4459).
- `"WhatsApp"` in Latin letters inside Hebrew text — in Hebrew the app is **"וואטסאפ"**, with prefixes: "בוואטסאפ", "לוואטסאפ", "הודעת וואטסאפ" (Sapir 08/11/2026, MEH-2837 — he.json had "וואטסאפ" on 84 lines and "WhatsApp" on 20). Latin "WhatsApp" stays **only inside a product or legal name**: "WhatsApp Business", "Meta (WhatsApp Cloud API)" — and the privacy policy's third-parties item (`privacy.sections.third_parties.items.meta`) stays as written in full, as legal text. Keys (`whatsapp_cta`…), code identifiers and English copy keep "WhatsApp".

### דיבור בשם בית העסק

**הכלל בשורה אחת:** אומרים מה האתר יודע. לא מה בית העסק יעשה.

**הבעיה:** במצב "הזמנות סגורות" בעמוד בית עסק הופיעה השורה "אפשר לשלוח הודעה גם עכשיו — היא תמתין לבית העסק עד שההזמנות ייפתחו". השורה תוקנה שלוש פעמים (MEH-1546 → MEH-1600 → MEH-1649) ונשארה לא נכונה, כי הבעיה איננה ניסוח: כפתור הוואטסאפ הוא קישור wa.me. ההודעה עוברת מהטלפון של הלקוחה ישירות לבית העסק ואינה נוגעת בשרתים שלנו. זו לא מגבלה טכנית שנתקן — זו החלטת DNA (אסור צ'אט פנימי). לעולם לא נדע אם ההודעה נקראה, נענתה, או נעלמה. כל משפט שמתאר את גורלה הוא ניחוש שאנחנו מציגים כעובדה.

❌ אסור — טענה על התנהגות, זמינות או כוונה של בית העסק:

- `"היא תמתין לבית העסק עד ש..."`
- `"תיענה כשההזמנות ייפתחו"`
- `"בית העסק בדרך כלל חוזר תוך X שעות"`
- `"אפשר לפנות בכל שעה"`
- כל ניסוח שהנושא שלו הוא בית העסק והפועל שלו בעתיד

✅ מותר — עובדה שהאתר מחזיק:

- `"מקבלים הזמנות: ראשון–חמישי 09:00–14:00"` (מתוך `order_window`)
- `"מקבלים הזמנות שוב ביום ג' 09:00"`
- `"משלוח ביום שלישי"`
- שתיקה. אם אין מה להגיד ביושר — הכפתור עומד בפני עצמו.

✅ מותר גם — טענה שבעלת העסק כתבה בעצמה, בגוף ראשון ומיוחסת לה. (לא קיים היום. אם ייבנה — הניסוח שלה, לא שלנו.)

**מבחן מהיר:** מי הנושא של המשפט? אם זה בית העסק — עצרי. אם זה האתר, החלון, או המשלוח — מותר.

**תקדים חיצוני:** Google סגרה את הצ'אט ב-Google Business Profile ביולי 2024 במקום להחזיק ערוץ שאינה יכולה לעמוד מאחוריו. Yelp מציגה "סגור"/"פתוח" ליד השעות ולא יותר. Etsy שולחת auto-reply — אבל מהחשבון של המוכרת ובניסוח שלה.

**הערה לקוד:** האכיפה קיימת כ-lexicon check ב-CI מאז MEH-3351 — `scripts/checks/brand-lexicon-guard.sh`, רץ תחת `Repo guards` דרך `run-all.sh`, על `frontend/messages/*.json`, `frontend/{app,components,lib,hooks}` ו-`backend/app`. **הקובץ הזה הוא ה-SoT:** כלל בבדיקה שאין לו שורה כאן הוא באג בבדיקה, לא כאן. מה שמכוסה ומה שלא: [docs/CORRECTIONS_CHECKS.md](./CORRECTIONS_CHECKS.md). (עד MEH-3351 השורה הזאת אמרה "מתוכננת", במשך כל התקופה שבה היא לא נבנתה.)

**ADR מגבה:** [ADR-031](./decisions/ADR-031-outbound-contact-unobservable.md) — הערוץ היוצא בלתי-נצפה, ומכאן מגבלת הקופי ושער ה-lexicon.

### מצבים ריקים (empty states)

**הכלל בשורה אחת:** הכותרת אומרת מה המצב. התיאור אומר למה זה שווה. הפעולה יושבת בתוך המצב הריק.

**הבעיה:** עד היום §4 הכריע רק את הטון של ריקנות (`"אין תוצאות"` מול `"לא מצאנו בינתיים"`), לא את המבנה — ולכן כל כלי בדשבורד המציא אחד. בקבוצות רכש הכותרת היא הצעת ערך, `"קבוצות רכש = מחיר סיטונאי ללקוחות שלך"`; באירועים היא הצהרת מצב, `"עדיין אין אירועים"`. שתי תבניות לאותו מצב, בשני כלים באותו דשבורד (audit 28/07).

**המבנה:**

1. **כותרת = המצב**, בעברית פשוטה וחמה: `"עדיין אין אירועים"`, `"עדיין אין קבוצות רכש"`. לא הצעת ערך, לא סלוגן, לא שאלה.
2. **תיאור = ההסבר או התועלת** — משפט או שניים, בגובה העיניים. זה המקום של הצעת הערך.
3. **ה-CTA הראשי יושב בתוך המצב הריק** (Polaris), לא ככפתור בראש העמוד. כשהמצב הריק נושא CTA, הכפתור המקביל בראש העמוד לא מרונדר: במסך ריק יש כפתור אחד, לא שניים.
4. **פעולה חסומה: בלי כפתור בכלל** — לא מעומעם ולא פעיל. התיאור מסביר למה הפעולה נעולה ומוביל למה שפותח אותה. כפתור disabled נראה לחיץ ואינו מגיב, וזה בדיוק הבלבול ש-NN/g מתעדת.
5. **Emoji LOCK v2 חל על כל מחרוזת** של מצב ריק. האייקון עובר כקומפוננטת Phosphor ב-prop `icon`, לעולם לא כתו בתוך המחרוזת.

**do / don't** — שתי המחרוזות האמיתיות מה-audit:

**אסור** — הצעת ערך בתפקיד הכותרת:

- `title: "קבוצות רכש = מחיר סיטונאי ללקוחות שלך"`

**מותר** — אותו משפט עצמו, בתפקיד התיאור, מתחת לכותרת שמדווחת על המצב:

- `title: "עדיין אין קבוצות רכישה"`
- `description: "מחיר נמוך יותר ללקוחות שמזמינים יחד. אתם קובעים כמה צריכים להצטרף ועד מתי. …"` (the live string, shortened in the MEH-4237 follow-up; since MEH-4124 it also drops "סיטונאי", which promised a wholesale price, and the singular "שלך")

**נימוק להכרעת מיקום ה-CTA:** ב-מהמקור אין action bar קבוע בעמודי הדשבורד — הכפתור העליון קיים בחלק מהעמודים בלבד. ה"עקביות במיקום" ש-Carbon מגן עליה לא קיימת כאן ממילא, ולכן נשאר רק החיסרון שלה: בעלת עסק מול מסך ריק בלי מוצא.

**תקדים חיצוני:** Shopify Polaris מחזיק את ה-CTA בתוך המצב הריק, ותת-הכותרת מתפקדת אצלו כטקסט גוף שמסביר את הכותרת. IBM Carbon (experimental) מחזיק אותו מחוץ למצב הריק כדי לשמר מיקום קבוע בין מלא לריק. NN/g: פעולה חסומה אינה מוצגת ככפתור מושבת — מסבירים למה.

**הערה לקוד:** הקומפוננטה היא `frontend/components/ui/EmptyState.jsx` (props `title` / `description` / `ctaLabel` / `icon`). ה-CTA מרונדר רק כאשר `ctaLabel` קיים וגם אחד מ-`ctaHref` / `ctaOnClick` — כך שמצב נעול מקבל מצב ריק בלי כפתור, בלי prop חדש. MEH-1709 מיישם את המקרה הנעול (קבוצות רכש לפני אישור העסק), MEH-1630 מאחד את שאר המצבים הריקים ומחיל עליהם את הכלל.

## 8 · How brand decisions are recorded

The brand record is split across three document types:

| What | Where |
|---|---|
| Narrative summary (this file) | `docs/BRAND.md` |
| Permanent locked decisions | `docs/decisions/ADR-NNN-*.md` (e.g. tagline = ADR-011, voice = ADR-014, icons = ADR-013) |
| Token specifications | `docs/DESIGN.md` |
| UI copy strings | `frontend/messages/he.json` (`docs/COPY_BANK.md` is a record up to 11/2026) |

A new brand decision lands as an ADR first, then this file is updated to reference it. Edits to this file without a backing ADR are not permitted — that's how brand drift starts.

## 9 · לשון פנייה (נקבע 16/07/2026 — MEH-1244)

Canonical home of the address-form rule. The Drive copy `03-Brand-Hub/07a-language-rules-נספח-לשון-פנייה-v1.2.md` (06/09) is archive only since 2026-10-26 (ADR-035) — never edit it; this section is the rule. Source: the 16/07 copy review under MEH-1231. Locked copy — reproduced verbatim from the card; not a paraphrase.

**שלוש שכבות, לפי סדר עדיפות:**

1. **ברירת מחדל בכל קופי: ניסוח ניטרלי.** ציוויי רבים ("הגיעו", "קחו", "בחרו"), שמות פועל ("אפשר להזמין", "כדאי להגיע"), משפטים בלי כינוי ממוגדר.
2. ~~**קופי צרכני (דף בית, מדריכים, תוכן מגזיני):** כשנדרש כינוי מסומן — **נקבה** ("אליכן", "שלכן"). בחירה מותגית מודעת: קהל היעד המוגדר הוא נשים 28-45, ומחקר (כריכלי-כץ & רגב, אונ' ת"א) מצא שברירת מחדל זכרית פוגעת בביצועי נשים.~~ **בוטל 04/11/2026 (ADR-037, MEH-2661):** גם כאן ניטרלי; כשנדרש כינוי — רבים סתמי ("אליכם", "ברוכים הבאים"). נקבה רק בקול של ספיר בגוף ראשון ובמסכי האדמין.
3. **ממשקי בעלי עסק (dashboard, טפסי הרשמה, מיילים תפעוליים):** ~~ניטרלי מלא בלבד~~ **עודכן 25/11/2026 (ADR-037, MEH-3854):** אותו כלל כמו בשכבה 2. ניטרלי כברירת מחדל, וכשנדרש כינוי — רבים סתמי ("החנות שלכם", "שימצאו אתכם"). כשיש שם איש/אשת קשר — פנייה אישית בשמם. לא נקבה כפויה — יש גם בעלי עסק גברים.

**אסור:** לוכסנים ונקודות (א.נשים, לקוחות/ים, בעל/ת) בכל קופי עריכתי או שיווקי — שובר את קול המגזין. חריג יחיד: טקסט משפטי (תקנון/פרטיות) אם אין ניסוח ניטרלי סביר.

**בדיקה עצמית:** אם משפט מערבב צורות ("תגיעו... אליכן") — לנרמל לפי השכבה של ה-surface.

**למה:** ביקורת קופי 16/07 (MEH-1231) מצאה ערבוב פניות באותו טקסט. אין תקן רשמי בעברית (האקדמיה לא הכריעה); הכלל מבוסס "לכתוב לכולםן" + ראיית המחקר לעיל + אילוץ קול המגזין (בלי לוכסנים).

_Sweep of the existing copy in `frontend/messages/he.json` against this rule = a separate card, opened after this section merges (report-only, `Refs MEH-1244`)._

## 10 · מי מצטרף למהמקור (הכרעת ספיר 11/11/2026 — ADR-040)

**הכלל: עדיפות למי שמייצר או מגדל בעצמו. זו העדפה, לא תנאי סף.**

v1.3 קבע "רק מי שמייצר או מגדל בעצמו". ספיר תיקנה באותו יום: האתר לפני השקה ואין בו עדיין בתי עסק, ולכן הכלל הוא העדפה ולא חסימה. ההכרעה בכל מקרה נשארת אצל ספיר, באישור הידני.

### שלוש רמות

| רמה | מי | מה עושים |
|---|---|---|
| 1 | מייצר או מגדל בעצמו את מה שהוא מוכר | הליבה. ראשונים בפנייה, ראשונים בבחירת העורכות |
| 2 | מייצר או מגדל בעצמו, ומוכר גם מוצרים של אחרים | מצטרף. עדיף שהדף יציג קודם את המוצרים שלו |
| 3 | מוכר רק מוצרים של אחרים: חנות, מעדנייה, מסעדה | אפשרי, מקרה לגופו, באישור ספיר. לא ברירת מחדל ולא יעד של הפנייה הראשונה |

### מה חל על כל רמה באותה מידה

- רישוי: לפי ADR-022. הרישיון קובע את התג, לא את הכניסה. עסק בלי רישיון מאושר כמו כל עסק אחר, רק בלי תג "מאומת" (ADR-022, תיקון 21/11/2026, MEH-3026; החריג הפרטני של MEH-2299 בוטל).
- אישור ידני של כל עסק.
- בלי מותגי תעשייה (מסמך 07 ב-Drive, סעיף 2): חנות שעיקר המדף שלה תאגידי אינה מתאימה.
- אמת בדף: לא מציגים מוצר של אחרים כאילו בית העסק עשה אותו.
- אוכל מבושל: "אוכל ביתי" מותר מ-27/11/2026 (ספיר, MEH-3951). "שכנות מבשלות" ו"מהמטבח של השכן" עדיין אסורים (§7 · Anti-patterns, §3 · Brand LOCKs).

### מה נשאר סגור גם אחרי התיקון

- **הצהרת המגדל** ("התוצרת שאציע דרך מהמקור היא תוצרת שגידלתי בחלקתי בלבד") נשארת בקטגוריות הגידול. היא נבדקת בטופס ההרשמה ונאכפת ונרשמת גם בשרת (`auth_register_producer.py`, `producer_claim.py`; MEH-2923). מי שמוכר פירות וירקות של אחרים אינו יכול לחתום עליה, ולכן אינו נרשם בקטגוריות האלה בלי שינוי בנוסח ההצהרה. שינוי כזה דורש עורך דין.
- **מארגני קבוצות רכישה שאינם בית עסק** לא מצטרפים כבית עסק (MEH-2913 D2).

### מתי חוזרים לשאלה

כשיש באתר כ-50 בתי עסק מאושרים, או כשרמה 3 מגיעה לרבע מהם, המוקדם מביניהם: דיון פורמלי (§3 · Brand LOCKs — "cannot change without formal discussion") אם להפריד את רמה 3 לסוג רישום נפרד או לסגור אותה. הנימוק: קל להרחיב, קשה לצמצם.

### בקופי

- אין משפט בהרשמה שאומר למי האתר "מיועד" או "לא מיועד". הכלל הוא כלי עבודה פנימי של האישור, לא מסר לנרשמים.
- בממשק לא משתמשים במילה "יצרן" (§7 · Anti-patterns — שם מופיע גם החריג של שם רישיון רשמי). הניסוח הפנימי: "מייצרים או מגדלים בעצמם".

## 11 · "החנות שלכם": מה בית העסק מקבל (הכרעת ספיר 23/12/2026 — [ADR-049](./decisions/ADR-049-owner-gets-a-site.md))

- **בהצעה הראשונה ובכותרת שמציעה:** "חנות אונליין במהמקור". **בכל מקום אחר שבעלי עסק קוראים על מה ששלהם:** "החנות שלכם", בלשון נקבה. בלוח הבקרה, בהרשמה, במדריכים, במיילים, בהודעות פנייה, בשיחות טלפון ובאפליקציית השיחות.
- **מי שמארחים סדנאות ומארגני שוק או אירועים:** "העמוד שלכם", כשהטקסט מיועד רק להם. טקסט משותף לכל העסקים אומר "החנות שלכם".
- לאתר שלנו קוראים שם **"מהמקור"**, ולאתר אחר שכבר יש להם **"אתר אחר שיש לכם"**. חנות במקום פיזי, כשאפשר להתבלבל, היא "החנות הפיזית".
- **"עמוד" נשאר** בתקנון ובפרטיות, ובכל מה שלקוחות קוראים. גם עמודים אחרים (הזמנות, מחירון, דף היום) נשארים "עמוד" או "דף".
- עולים **"לאוויר"**. "טיוטה" רק למה שעוד לא נשלח לבדיקה.
- **למה:** "עמוד" לא אומר לבעלי עסק כלום, ו"אתר" מבטיח דומיין נפרד. "חנות אונליין" היא המילה שמחפשים בישראל, וכך קוראות לזה גם רוב הפלטפורמות שמוכרים דרכן.

---

*This is the canonical brand narrative. When BRAND.md and an ADR disagree, the ADR wins (per Truth Hierarchy in `docs/CONTEXT.md` §3). When BRAND.md and DESIGN.md disagree on a token, DESIGN.md wins.*
