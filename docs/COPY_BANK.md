# מהמקור — COPY BANK
> A record of past copy decisions, up to 2026-11-07. It is not updated any more.
> The live wording is `frontend/messages/he.json`; the definition of the site and the words we use are in
> [ADR-047](./decisions/ADR-047-what-mehamakor-is.md) (22/12/2026). Where a row here differs, they win.
> **Status key:** ✅ Merged to staging · ⏳ PR open · 🕐 Pending
>
> Rule: document only **merged** copy. Pending entries show the MEH ticket to watch.

---

## Section 1 — Hero & Header copy

### H1 — Homepage hero title
| Field | Value |
|---|---|
| **Current** | `האוכל הכי טוב קרוב אלייך. פשוט לא ידעת איפה.` |
| **i18n key** | `home.hero.title` |
| **Status** | ✅ |
| **Why** | Direct, factual, non-boastful. Addresses the problem (doesn't know where) without promising a solution upfront. Pre-Linear decision. |

### Subtitle — Homepage hero
| Field | Value |
|---|---|
| **Current** | `עוגות, פירות, ירקות, שמנים ועוד, ישר מהמקור` (Sapir 31/12: nobody stands between the customer and the business, and it is the site's name; en unchanged: `Cakes, fruit, vegetables, oils and more, straight from the businesses`) |
| **Previous** | «from the businesses» at the end of the same sentence (MEH-4780, 22/12) · `ישר מהמקור אליכם: מהחווה, מהמאפייה ומהמטבחים הקרובים` (MEH-3080) · `ישר מהמקור אליכם. בתי עסק שכבר בדקנו בשבילכם.` (MEH-2842; «בדקנו» read as an overclaim, MEH-1692) · `ישר מהמקור הביתה. בתי עסק שכבר בדקנו בשבילך.` (MEH-2661, 04/11 — the neutral-address sweep) · `ישר מהמקור אלייך. בתי עסק שכבר בדקנו בשבילך.` (the value still live on the site) · `ישר מהמקור אלייך. עסקים שכבר בדקנו בשבילך.` (MEH-620 wording; `עסקים` → `בתי עסק` in MEH-1308) · earlier `בתי עסק מקומיים, כולם במקום אחד.` |
| **i18n key** | `home.hero.subtitle` |
| **Status** | ✅ (MEH-620, PR #690; value corrected per MEH-1308, PR #1904; `אלייך` → `הביתה` in MEH-2661; `הביתה` → `אליכם` in MEH-2842) |
| **Why** | MEH-522 ideation winner (variant κ). H1 asks "לא ידעת איפה" → Sub answers "אנחנו כבר בדקנו". Closes the arc; uses "כבר" work-already-done signal. **08/11 (MEH-2842):** MEH-2661's `הביתה` reads oddly — Sapir rejected it and approved `אליכם` / `בשבילכם` verbatim. Neutral plural per ADR-014, and it keeps the κ arc intact. |
| **MEH** | MEH-620 (refs MEH-522) · MEH-2661 · MEH-2842 · MEH-3080 |

### Subtitle — Friday variant
| Field | Value |
|---|---|
| **Current** | `שישי בפתח. מה הולך על שולחן השבת?` (MEH-3001: shown from Thursday 18:00, so it no longer says Friday has arrived) |
| **i18n key** | `home.hero.friday_subtitle` |
| **Status** | ✅ |
| **Why** | Context-aware copy shown on Fridays. Connects to the Shabbat shopping ritual. |

### Search placeholder
| Field | Value |
|---|---|
| **Current** | `לחם מחמצת, ביצים אורגניות, ירקות ופירות` |
| **i18n key** | `home.search.placeholder` |
| **Status** | ✅ |
| **Why** | Real product examples from producers on the platform. Guides intent. |

### Near me CTA button
| Field | Value |
|---|---|
| **Current** | `קרוב אליי` |
| **i18n key** | `home.location.near_me` |
| **Status** | ✅ (MEH-41; MEH-3080 moved it from the hero to the one location row above the businesses list, HomeLocationControl.jsx) |
| **Why** | Short, location-action verb. |
| **MEH** | MEH-41 (location feature) |

### Header banner CTA
| Field | Value |
|---|---|
| **Current** | ⏳ **PENDING** |
| **Status** | ⏳ PR #575 (MEH-520) — awaiting merge |
| **MEH** | MEH-520 |

### Nav — Add business
| Field | Value |
|---|---|
| **Current** | `הוסיפו את העסק שלך` |
| **i18n key** | `nav.add_business` |
| **Status** | ✅ |

---

## Section 2 — Trust signals & Social proof

### Stats counter — businesses label
| Field | Value |
|---|---|
| **Current** | `בתי עסק` |
| **Previous** | `בתי עסק מאומתים` (deprecated per MEH-579 over-claim guard) |
| **i18n key** | `home.stats.businesses` |
| **Status** | ✅ (refs MEH-579; removed in i18n sweep, likely MEH-472) |
| **Note** | Prior `MEH-654` reference was a typo (MEH-654 = adversarial-review CI job, unrelated to copy) — corrected per MEH-746/MEH-750. |
| **Why** | MEH-579 over-claim guard prohibits unsubstantiated trust claims pre-launch. "מאומתים" implied vetting infrastructure that doesn't exist yet. Removed in i18n sweep (likely MEH-472). Doc now matches actual key `home.stats.businesses` in `frontend/messages/he.json`. |
| **MEH** | MEH-654 (doc sync), MEH-521 (original entry), MEH-579 (over-claim guard) |

### Stats counter — categories label
| Field | Value |
|---|---|
| **Current** | `קטגוריות` |
| **i18n key** | `home.stats.categories` |
| **Status** | ✅ |

### Stats counter — countrywide label
| Field | Value |
|---|---|
| **Current** | `מכל רחבי הארץ` |
| **i18n key** | `home.stats.countrywide` |
| **Status** | ✅ |

### Stats fallback (< 5 approved producers)
| Field | Value |
|---|---|
| **Current** | `מתחילות עכשיו · בכל רחבי הארץ 🌿` |
| **i18n key** | `home.stats.fallback` |
| **Status** | ✅ (MEH-521) |
| **Why** | Shows when producer count < 5. Avoids showing "0 businesses". Warm, aspirational tone. |
| **MEH** | MEH-521 (PR #576) |

### Trust band — lead, below threshold (< 25 approved businesses)
| Field | Value |
|---|---|
| **Current** | `בלי מתווך באמצע · איסוף עצמי או משלוח, ישירות מבית העסק` |
| **Previous** | `בתי עסק שכבר בדקנו בשבילך` |
| **i18n key** | `home.trust.lead` |
| **Status** | ⏳ (locked by Sapir 31/07; Phase 2 ships the render) |
| **Why** | Two independent reasons. **(1) Verbatim duplication.** The previous value was a byte-exact substring of `home.hero.subtitle` (`ישר מהמקור אלייך. בתי עסק שכבר בדקנו בשבילך.`) — the same sentence twice on one screen, ~100 lines apart in two files. **(2) Structural fact, not outcome promise.** The new line claims only what the architecture guarantees: there is no intermediary, and fulfilment is pickup-or-delivery from the business itself. It deliberately does **not** say "cheaper" or "תחסכי כסף" — a promise about an outcome that real food from a small business frequently breaks. Precedent: Barn2Door leads on `no markups`, a structural fact, never on savings. |
| **Anti-pattern avoided** | "נבדקו" / "אושר" are compliance register and describe a regulatory process. `verification_doc_type` can be `license` \| `exemption` \| `cosmetics`, so the blanket claim over-reaches what any single business was actually checked for. The licensing claim stays on the badge, narrowly worded per MEH-762 / ADR-022 and `.claude/rules/labels.md`. Same over-claim family as MEH-986 (kashrut), MEH-1259 (organic), MEH-1439 (dietary), MEH-1492 (editorial priority). |
| **Open, non-blocking** | The hero says `ישר מהמקור אלייך` and this line says `ישירות מבית העסק` — an echo, not a duplication. A shortened variant `בלי מתווך באמצע · איסוף עצמי או משלוח` exists. **Default is the full string above**; it changes only on an explicit instruction from Sapir. |
| **MEH** | MEH-1692 (lock), MEH-579 / MEH-884 (over-claim guard), MEH-762 / ADR-022 (verification wording) |

### Trust band — count, at/above threshold (>= 25 approved businesses)
| Field | Value |
|---|---|
| **Current** | `{count} בתי עסק · כל אחד נבחר אישית` |
| **i18n key** | new key (Phase 2 establishes the name); `{count}` interpolated from `GET /stats` → `producers_count` |
| **Status** | ⏳ (locked by Sapir 31/07; Phase 2 ships the render) |
| **Why** | **"נבחר", not "נבדק" — magazine, not marketplace.** A marketplace *checks*; a magazine *chooses*. Value 1 in Brand Hub `04-mission-vision-values` (**external — not a repo file**; listed as a BRAND.md source in `docs/CONSOLIDATION-PLAN-2026-05-23.md:295`, and the value is not currently mirrored into `docs/BRAND.md`): *"כל עסק שנכנס — נבחר. ידנית. בכוונה."* "נבחר אישית" is a claim about editorial judgement, true in 100% of cases and independent of `verification_doc_type` — so unlike "נבדקו" it cannot over-claim. |
| **Why numbers at all** | Three competitors with the same architecture all pair words with numbers and **none of them leads on a verification claim**: CrowdFarming (`directly from the source` · 3,515 farmers), LocalHarvest (`close to you` · 40,000+ farms), Open Food Network (`trade local produce` · 2,500+ businesses in 15+ countries). Words say what it is and where it came from; numbers say why to trust it. |
| **Threshold** | **25 approved businesses.** Below it the bar shows the sentence above; at or above it the bar shows this count. Rationale: a low number is negative social proof — the count has to be worth showing before it replaces a sentence that stands on its own. Distinct from the pre-existing `STATS_DISPLAY_THRESHOLD = 5` (MEH-521), which gates the separate secondary stats line. |
| **Numerals** | LTR-isolated per the established trust-band treatment (`dir="ltr"`, tabular-nums) — numerals never inherit RTL flow. |
| **MEH** | MEH-1692 (lock), MEH-521 (original stats threshold) |

### Trust strip — 8 attributes
| Field | Value |
|---|---|
| **Current** | 🕐 **PENDING** |
| **Status** | 🕐 Not yet merged (likely MEH-522+) |

### Comparison strip — סופר vs מהמקור
| Field | Value |
|---|---|
| **Current** | 🕐 **PENDING** |
| **Status** | 🕐 Not yet implemented |

### Nav trust strip — homepage (collapsing)
| Field | Value |
|---|---|
| **Current** | 🗑️ REMOVED 05/12/2026 (MEH-4321: Sapir, «אין כבר היכרות אישית עם כל בית עסק»; the strip, its gate and the key are gone from Header.jsx and he/en). Was `היכרות אישית עם כל בית עסק`, and `שיחה אישית עם כל בית עסק` until 24.10 (MEH-2305: Sapir does not commit to a call with every business; the admin checklist calls only on doubt) |
| **Previous** | `כל בית עסק עובר אישור אישי` (placeholder shipped in #1262) |
| **i18n key** | `nav.trust_strip` |
| **Status** | ⏳ (PR for this copy lock; supersedes the #1262 placeholder) |
| **Why** | MEH-579 over-claim-safe — "conversation" register, not "approval/verified". Differentiates from the hero subtitle + trust band, which lead with `עסקים שכבר בדקנו בשבילך`. |
| **MEH** | MEH-884 (Chunk 2 trust strip), MEH-579 (over-claim guard) |

---

## Section 3 — Content sections

### "איך זה עובד" — Step 1
| Field | Value |
|---|---|
| **Title** | `מצאו` |
| **Body** | `גלו בתי עסק קרובים אליכם — ירקות טריים, גבינות מהחווה, לחם מחמצת` |
| **i18n keys** | `home.how_it_works.step01_title` / `home.how_it_works.step01_text` |
| **Status** | ✅ |

### "איך זה עובד" — Step 2
| Field | Value |
|---|---|
| **Title** | `צרו קשר` |
| **Body** | `דברו ישירות עם בית העסק בוואטסאפ, בטלפון או באינסטגרם` |
| **i18n keys** | `home.how_it_works.step02_title` / `home.how_it_works.step02_text` |
| **Status** | ✅ |

### "איך זה עובד" — Step 3
| Field | Value |
|---|---|
| **Title** | `קבלו` |
| **Body** | `האוכל מגיע אלייך טרי. כל בית עסק כאן עומד מאחורי מה שהיא מציעה.` |
| **Previous body** | `אוכל אמיתי וטרי, ישר מהמקור — בלי מתווכים, בלי הנחות על האיכות` |
| **i18n keys** | `home.how_it_works.step03_title` / `home.how_it_works.step03_text` |
| **Status** | ✅ (MEH-609, PR #682, 2026-05-16) |
| **Why** | Drops double-negative ("בלי X, בלי Y") for positive outcome + founder-accountability framing per Brand Hub v1.1 §8-9 + discovery synthesis F6. |
| **MEH** | MEH-609 |

### Categories — subheading
| Field | Value |
|---|---|
| **Current** | `כל קטגוריה — בית עסק אחר, סיפור אחר.` |
| **Previous** | `ישר מבית העסק — בלי מתווכים` |
| **i18n key** | `home.categories.subheading` |
| **Status** | ✅ (MEH-606, PR #682, 2026-05-16) |
| **Why** | Drops saturated formula (5/7 Israeli competitors use a variant per Sub 2 Anti-pattern 1). Option A from issue menu chosen. |
| **MEH** | MEH-606 |

### Sapir quote — Homepage
| Field | Value |
|---|---|
| **Current** | `אוכל אמיתי, מאנשים אמיתיים, ממש ליד הבית.` |
| **Attribution** | `ספיר, מייסדת מהמקור →` |
| **i18n keys** | `home.founder_quote.text` / `home.founder_quote.attribution` |
| **Status** | ✅ |

### Sapir quote — /about page prominent callout
| Field | Value |
|---|---|
| **Current** | `אוכל טוב — לא שומרים לעצמנו` |
| **Previous** | `כי מה שאוכלים — חשוב. ומאיפה קונים — חשוב יותר` |
| **i18n key** | `about.consumer.parallax.quote` |
| **Location** | `frontend/app/[locale]/about/AboutClient.jsx` (ParallaxQuote) |
| **Status** | ✅ (MEH-750) |
| **Why** | S8 review: old quote ranked source over food ("ומאיפה קונים — חשוב יותר" = where you buy matters more), a nutritional contradiction. New line echoes the brand idiom (newsletter heading) — good food is shared, not hoarded. |
| **MEH** | MEH-750 |

### /about — Founder story (greeting + 6 paragraphs)
| Field | Value |
|---|---|
| **Current** | `greeting` `למה הקמנו את מהמקור` · `p1` `אנחנו אוהבות אוכל טוב, ועוד יותר את האנשים שעומדים מאחוריו. תמיד היה לנו חשוב לדעת מאיפה האוכל שלנו מגיע, ורצינו לאכול יותר טוב — יותר בריא, יותר מקומי.` · `p2` `אבל מהר מאוד גילינו שזה לא נגיש. כדי למצוא אוכל איכותי באמת, היינו צריכות לחפש שעות — לשאול את האנשים הנכונים, להצטרף לקבוצות וואטסאפ, לחפש בגוגל ובאינסטגרם.` · `p3` `ואז הבנו: הבעיה היא לא שאין אוכל טוב. הבעיה שלא יודעים איפה למצוא אותו.` · `p4` `כמה דקות מהבית יש חקלאית שקוטפת ירקות בבוקר. בשכונה ליד יש מאפייה קטנה שאופה מחמצת. מאחורי כל אחד מהם יש סיפור, ורוב האנשים בכלל לא מכירים אותו. אז ממשיכים לקנות בסופר — לא כי זה הכי טוב, אלא כי זה הכי נוח.` · `p5` `וכאן נולדה מהמקור. המטרה שלנו פשוטה: לתת לסיפורים האלה מקום. מקום אחד להכיר את מי שעומד מאחוריהם ולמצוא אוכל מקומי קרוב לבית. בלי לחפש שעות.` · `p6` `אנחנו מזמינות אתכם להכיר אותם איתנו.` |
| **Previous** | (MEH-757, then plural voice) `p1` `תמיד היה לנו חשוב לדעת מאיפה האוכל שלנו מגיע. רצינו לקנות יותר טוב…` · `p4` `יש חקלאים שמוכרים ירקות טריים כמה דקות מהבית…` · `p5` `וכאן נולדה מהמקור. מקום אחד שמרכז אוכל אמיתי, מקומי ובריא — קרוב לבית. בלי לחפש שעות.` |
| **Anchor phrase** | `בלי לחפש שעות` (canonical, MEH-719) — still closes `p5` |
| **i18n keys** | `about.consumer.story.greeting` / `.p1`–`.p6` (he + en) |
| **Location** | `frontend/app/[locale]/about/AboutClient.jsx` (the story) |
| **Status** | ✅ (MEH-3988) |
| **Why** | Sapir 28/11: open with love for food and the people behind it, short lines, end on an invitation; «לתת לסיפורים האלה מקום» is the stated goal. Voice inspiration: Soul to Table (ideas, not text). Plural voice kept (two founders since MEH-3323). Reader address follows BRAND.md §9 (neutral, generic plural when a pronoun is needed; the approved draft's singular-feminine «אותך/שלך/את בוחרת» normalised, MEH-3808 guard). No «אמיתי» in the new copy (Sapir); «יותר בריא, יותר מקומי» and the supermarket line kept from the old copy (Sapir 28/11; «לקנות» → «לאכול» in p1). |
| **MEH** | MEH-3988 (previous: MEH-757) |

### /about — Sub copy paragraph 1
| Field | Value |
|---|---|
| **Current** | `כל מה שקרוב אלייך, במקום אחד.` |
| **Previous** | `העסקים שתמיד היו — רק שעכשיו את רואה אותם.` |
| **Location** | `frontend/app/[locale]/about/AboutClient.jsx:157` |
| **Status** | ✅ (MEH-208/MEH-209, PR #579) |
| **Why** | Old closer was arrhythmic and passive ("businesses that always existed"). New copy is direct, rhythm-preserving, non-boastful. PR #579 merged 2026-05-10. |
| **MEH** | MEH-208 / MEH-209 |

### /about — Benefits section — 🗑️ RETIRED (23/12/2026)
| Field | Value |
|---|---|
| **Was** | `למה מהמקור` with three pillars: `קרוב אלייך` · `אפשר לסמוך` · `בחירה שתומכת` (keys `about.consumer.benefits.*`) |
| **Status** | 🗑️ Retired, Sapir 23/12/2026 (Refs MEH-2827): the page said the same thing in the hero, the comparison table and «כך אנחנו בוחרות». |

### /about — About the logo (MEH-3988)
| Field | Value |
|---|---|
| **Current** | `heading` `מה הסיפור של הלוגו?` (23/12/2026, was `על הלוגו` with an eyebrow) · `body1` `חמישה גרגירי רימון, כל אחד בצבע משלו, שנוגעים זה בזה ויוצרים פרח אחד. הרימון הוא אחד משבעת המינים, פרי של הארץ הזאת. כל גרגיר עומד בפני עצמו, ויחד הם שלם.` · `body2` `ככה גם בתי העסק שכאן: לכל אחד הסיפור שלו.` · `closing` `וכל בחירה באחד מהם עוזרת לפרח הזה לגדול.` · `image_alt` `הלוגו של מהמקור: חמישה גרגירי רימון` · wordmark reuses `about.comparison.col_brand` (messages-hygiene) |
| **i18n keys** | `about.consumer.logo.*` (he + en) |
| **Location** | `frontend/components/about/LogoStory.jsx` (`data-testid="about-logo"`, the last closed row under «שאלות נפוצות») |
| **Status** | ✅ (MEH-3988) |
| **Why** | The meaning of the MEH-637 mark was nowhere a reader could see it. Closing line ties to «בחירה שתומכת». |

### /about — Values intro opening + contact subtitle (MEH-3988)
| Field | Value |
|---|---|
| **values.intro** | prepended `מאחורי כל מוצר יש אדם, משפחה, עסק קטן וסיפור. ` — rest unchanged. Taken almost verbatim from Soul to Table at Sapir's explicit request (one sentence). Removed again 23/12/2026 when the page was shortened. |
| **contact.subtitle** | `מכירים בית עסק שאתם אוהבים? יש לכם שאלה או רעיון? נשמח לשמוע.` (was `שאלות, רעיונות, או סתם שלום — נשמח לשמוע מכם`). Instead of a WhatsApp button, which MEH-2832 (one contact form) rules out. Retired 23/12/2026: the closing band's `contact.heading` is `יש לכם שאלה או רעיון?`. |
| **values.quality.body** | `חומרי גלם שאפשר לזהות…` (was `חומרי גלם אמיתיים שאפשר לזהות…`; Sapir 28/11, no «אמיתי» on /about) |
| **Status** | ✅ (MEH-3988) |

### /about — Criteria admission headline — 🗑️ RETIRED
| Field | Value |
|---|---|
| **Was** | `לא כל עסק נכנס למהמקור. אלו הקריטריונים שאנחנו בודקות:` |
| **Status** | 🗑️ Retired (MEH-750) — not present on the live page. The values section uses `about.consumer.values.heading` = `כך אנחנו בוחרות` + `values.intro`. Stale row removed to stop drift. |
| **MEH** | MEH-750 |

### Testimonials — /about placeholder state
| Field | Value |
|---|---|
| **Heading** | `הסיפורים שעוד ייכתבו כאן` |
| **Subtitle** | `המקום הזה שמור לסיפורים שלכן.` |
| **CTA** | `יש לכם סיפור? ספרו לנו` |
| **Previous** | `מה אומרים עלינו` / `הסיפורים מגיעים בקרוב` / `גם את רוצה לשתף? כתבי לנו` |
| **i18n keys** | `about.consumer.testimonials.heading` / `.subtitle` / `.cta` |
| **Status** | ✅ (MEH-750) |
| **Why** | S8: old `מה אומרים עלינו` promised testimonial content that doesn't exist yet. Reframed as an honest "stories yet to be written" placeholder. |
| **MEH** | MEH-750 |

### EditorialBreath pull-quote (§06) — SHELVED
| Field | Value |
|---|---|
| **Quote** | `תכירי את מי שמאחורי האוכל` |
| **i18n key** | (removed — was `home.editorial_breath.quote`) |
| **Status** | 🕐 Shelved (MEH-733, 2026-06-05) |
| **Why** | Removed pre-launch (lone numeral, semantic mismatch with categories); intended future home: Producer Stories MEH-542 opener. |
| **MEH** | MEH-733 (refs MEH-542) |

### EditorialBreath pull-quote (§06) — SHELVED
| Field | Value |
|---|---|
| **Quote** | `תכירי את מי שמאחורי האוכל` |
| **i18n key** | (removed — was `home.editorial_breath.quote`) |
| **Status** | 🕐 Shelved (MEH-733, 2026-06-05) |
| **Why** | Removed pre-launch (lone numeral, semantic mismatch with categories); intended future home: Producer Stories MEH-542 opener. |
| **MEH** | MEH-733 (refs MEH-542) |

---

## Section 4 — Producer-facing copy

### /register/producer — Step 2 subhead
| Field | Value |
|---|---|
| **Current** | `כמה שדות בלבד — את שאר הפרטים משלימים בלוח הבקרה, לפני השליחה לבדיקה.` |
| **Previous** | `כמה שדות בלבד — תשלימו את שאר הפרטים מהדשבורד אחרי האישור.` — wrong: the submission gate requires a photo and a product BEFORE review (`submission_gate.py:58-62`), so "after approval" told owners to wait for an approval that could never come (MEH-2305). Before that: `3 שדות בלבד — תשלימי...` (literal "3" — drift) |
| **i18n key** | `register.producer.steps.business.subtitle` |
| **Location** | `frontend/app/[locale]/register/producer/page.js:393` |
| **Status** | ✅ (MEH-608, PR #683, 2026-05-16) |
| **Why** | Step 2 actually renders 6 fields after MEH-530 (license) + MEH-532 (description) shipped. Count-free wording prevents future drift per synthesis Finding F11. |
| **MEH** | MEH-608 |

### /register/producer — Licensing declaration (continuous commitment)
| Field | Value |
|---|---|
| **Current (he)** | `הצהרה: אנחנו אחראים לבדוק אילו רישיונות והיתרים העסק צריך ולעמוד בדרישות החוק. ידוע לנו שמהמקור בודקת רק מסמך שהצגנו לה (רישיון, אישור פטור או רישום), ורק במועד שבו הצגנו אותו. תג «מאומת» ניתן רק אחרי בדיקה כזו. הפרטים שמסרנו נכונים, ונעדכן אם משהו ישתנה.` |
| **en** | `Declaration: we are responsible for checking which licences and permits the business needs and for meeting the law's requirements. We know that Mehamakor checks only a document we presented to it (a licence, an exemption approval or a registration), and only at the time we presented it. The “verified” badge is given only after such a check. The details we gave are true, and we will update them if anything changes.` |
| **Previous (he)** | v4: `…ידוע לנו שמהמקור בודקת רישיונות רק לבתי עסק עם תג «מאומת».…` · v3: `הצהרה: אנחנו אחראים לבדוק אילו רישיונות והיתרים נדרשים לפעילות העסק ולעמוד בדרישות החוק. ידוע לנו שמהמקור לא בודקת רישיונות, חוץ מבתי עסק עם תג «מאומת». הפרטים שמסרנו נכונים, ואם משהו ישתנה, נעדכן את מהמקור.` · v2: `אני מצהיר/ה שהעסק פועל כדין, ושאם נדרשים לפעילותו רישיון או היתר — הם קיימים ובתוקף. אני מתחייב/ת שההצהרה תישאר נכונה כל עוד העסק מופיע במהמקור, ולעדכן את מהמקור אם משהו ישתנה.` · v1: `, ומצהירה שיש ברשותי את כל הרישיונות הנדרשים למכירת המוצרים לפי חוק רישוי עסקים.` |
| **i18n key** | `auth.register.producer.terms.declaration` (he+en) |
| **Location** | `frontend/app/[locale]/register/producer/RegisterProducerClient.jsx` (own checkbox, `declarationConfirmed`) |
| **Audit version** | `DECLARATION_VERSION = "2026-12-v5"` (`backend/app/constants.py`) — v1 launch text, v2 continuous commitment, v3 responsibility wording (MEH-3026), v4 = the same three elements, shorter (MEH-3721), v5 = when a licence is checked, said outright (MEH-4843) |
| **Status** | 🟡 **v3 — pending lawyer.** Sapir 21/11 (MEH-3026): businesses may join without a licence, so v2's «הם קיימים ובתוקף» could not be signed honestly. Open question for the lawyer: the food law's «מכירה» includes advertising/display. |
| **Why** | ADR-022 gate 2 / Brief Q1.3 — continuous commitment (not point-in-time) + Q1.4 audit trail. Own first-person checkbox per ADR-014 voice + stronger evidentiary value. |
| **MEH** | MEH-759 Chunk C (source ADR-022); MEH-3026 (v3) |

### /register/producer — Grower declaration (conditional: ירקות / פירות)
| Field | Value |
|---|---|
| **Current (he)** | `התוצרת שאציע דרך מהמקור היא תוצרת שגידלתי בחלקתי בלבד.` |
| **en** | `The produce I will offer through Mehamakor is produce that I grew on my own plot only.` — **en pending Sapir review** |
| **i18n key** | `auth.register.producer.terms.farmer_declaration` (he+en) |
| **Location** | `frontend/app/[locale]/register/producer/RegisterProducerClient.jsx` (conditional checkbox `farmerConfirmed`, shown + required only for categories ירקות / פירות) |
| **Status** | 🟡 **v2 — pending lawyer** (Sapir-locked wording, lawyer opinion outstanding) |
| **Why** | נספח א' / פס"ד קירשנר — "grown on my own plot only" is the legal line between license-exempt and license-required produce. Folds into the same `declaration_accepted` submission (no new API field). |
| **MEH** | MEH-759 Chunk C (source ADR-022) |

### /register/producer — Tagline (frame 03 STORY, "במשפט אחד")
| Field | Value |
|---|---|
| **Label (he)** | `במשפט אחד` |
| **Placeholder (he)** | `מה שהכי חשוב שידעו עליך` |
| **i18n keys** | `auth.register.producer.fields.tagline_label` / `.tagline_placeholder` |
| **Location** | `frontend/app/[locale]/register/producer/RegisterProducerClient.jsx` (STORY frame — `short_description` input, `maxLength={160}` + live N/160 char-count, above the long-story `description`) |
| **Status** | ✅ (MEH-860, PR #1226, 2026-06-18) |
| **Why** | NN/G microcontent brevity + BoldBrush headline-above-bio convention — a one-line "dek" above the long story. he.json ONLY (MEH-472 HE-mirror freeze; en stale). |
| **MEH** | MEH-860 (S7 Chunk D) |

### /register/producer — Story reassurance card (frame 03)
| Field | Value |
|---|---|
| **Title (he)** | `הסיפור שלכם הופך לעמוד העסק` |
| **Body (he)** | `כאן לקוחות פוגשים אתכם, עוד לפני המוצרים. לא תיאור מוצר. סיפור.` |
| **i18n keys** | `auth.register.producer.story_card.title` / `.body` |
| **Location** | `frontend/app/[locale]/register/producer/RegisterProducerClient.jsx` (STORY frame — copy-only card, brand tokens `bg-background border border-primary/20`, no preview/logic) |
| **Status** | ✅ (MEH-860, PR #1226, 2026-06-18) |
| **Why** | Frames the magazine thesis — the story becomes the producer's page. "עמוד עריכותי" rejected as internal jargon → "עמוד העסק" (explicit). he.json ONLY (MEH-472). |
| **MEH** | MEH-860 (S7 Chunk D) |

### Welcome email — Consumer
| Field | Value |
|---|---|
| **Subject** | `ברוכים הבאים למהמקור` |
| **Body** | `שלום {name},\n\nברוכה הבאה למהמקור\nעכשיו את יכולה לגלות בתי עסק מקומיים, כולם במקום אחד —\nכל האוכל האמיתי, במקום אחד.` |
| **Location** | `backend/app/services/auth_emails.py:send_welcome_email()` |
| **Status** | ✅ (MEH-287) |
| **MEH** | MEH-287 |

### Welcome email — Producer
| Field | Value |
|---|---|
| **Subject** | `ברוכים הבאים למהמקור` |
| **Key line** | `העסק נרשם. עכשיו משלימים את עמוד העסק בלוח הבקרה, וכשהוא מוכן שולחים אותו לבדיקה.` |
| **Location** | `backend/app/services/auth_emails.py:send_welcome_email()` |
| **Status** | ✅ (MEH-287) |
| **MEH** | MEH-287 |

### Welcome WhatsApp — Producer (direct API)
| Field | Value |
|---|---|
| **Message** | `ברוכה הבאה למהמקור\nהעסק '{name}' נרשם בהצלחה.\nהשלימי את הפרופיל כדי שלקוחות יוכלו למצוא אותך:\n{frontend_url}/producer/dashboard` |
| **Template (Meta)** | `producer_welcome_v1` (4 approved utility templates — see MEH-508 HANDOFF) |
| **Location** | `backend/app/services/auth_notifications.py:notify_producer_registered()` |
| **Status** | ✅ (MEH-287 + MEH-508) |
| **MEH** | MEH-287 (original), MEH-508 (Twilio → Meta Cloud API) |

### Admin notification — New producer
| Field | Value |
|---|---|
| **Message** | `בית עסק חדש: {name} - {city}\nלאישור: {frontend_url}/admin` |
| **Location** | `backend/app/services/auth_notifications.py:notify_admin_new_producer()` |
| **Status** | ✅ |

### Onboarding follow-ups (post-registration)
| Field | Value |
|---|---|
| **Current** | 🕐 **PENDING** |
| **Status** | 🕐 MEH-539 |

### Empty states (producer dashboard)
| Field | Value |
|---|---|
| **Current** | 🕐 **PENDING** |
| **Status** | 🕐 MEH-289 |

---

## Section 5 — Footer & CTAs

### Newsletter tagline (heading)
| Field | Value |
|---|---|
| **Current** | `אוכל טוב לא שומרים לעצמנו` |
| **i18n key** | `nav.footer.newsletter_heading` |
| **Status** | ✅ (Sapir kept it, 26/12/2026) |
| **Why** | Plays on the Hebrew idiom "לא שומרים לעצמנו" — food is social, not kept secret. Core brand voice. Pre-Linear. |

### Newsletter benefit line, field and button
| Field | Value |
|---|---|
| **Current** | `לפני החגים: בתי עסק מקומיים להזמין מהם`; inside the field `כתובת מייל`; button `להירשם` |
| **i18n key** | `nav.footer.newsletter_benefit`, `nav.footer.newsletter_label`, `nav.footer.newsletter_submit` |
| **Status** | ✅ (MEH-4467, Sapir on a card, 26/12/2026) |
| **Why** | Says what a subscriber gets, before the field. |

### Newsletter success message
| Field | Value |
|---|---|
| **Current** | `ברוכים הבאים למהמקור 🌱 נפגשות בתיבה` |
| **i18n key** | `nav.footer.newsletter_success` |
| **Status** | ✅ (MEH-535) |
| **Why** | "נפגשות בתיבה" (we'll meet in the inbox) is warm + personal. Feminine form consistent with brand voice. |
| **MEH** | MEH-535 |

### Footer brand tagline
| Field | Value |
|---|---|
| **Current** | — (removed from the footer, MEH-3200, 12/12/2026) |
| **i18n key** | `nav.footer.brand_tagline` (removed) |
| **Status** | ❌ retired from the site; the ADR-011 wording stays locked for presenting the site to businesses |
| **Why** | Sapir was not sure it belonged in the footer; on a phone it opened the folded «לבתי עסק» group before the links. |

### Footer CTA pitch (business owner)
| Field | Value |
|---|---|
| **Current** | `יש לכם עסק מזון מקומי?` (neutral plural, Sapir verbatim 08/11, MEH-2827 row 5; was `יש לך…`) |
| **Subpitch** | `הצטרפו לקהילה הראשונה של בתי עסק אמיתיים בישראל` |
| **i18n keys** | `nav.footer.cta_pitch` / `nav.footer.cta_subpitch` |
| **Status** | ✅ |

### Homepage bottom CTA
| Field | Value |
|---|---|
| **Heading** | `יש לכם עסק? בואו אלינו` |
| **Previous heading** | `יש לך עסק? בואו אלינו` (singular «לך» beside plural «בואו» / «תקבלו», against BRAND §9; neutral plural approved by Sapir verbatim 08/11, MEH-2824) |
| **Body (l1)** | `מהמקור הוא הבית של בתי עסק מקומיים בישראל — כל עסק נבחר אישית.` |
| **Body (l2)** | `תקבלו עמוד משלכם: תמונות, סיפור, וקו ישיר ללקוחות.` |
| **Body (l3)** | `חינם, בלי עמלות. נשמח להכיר.` |
| **Previous body** | `מהמקור הוא הבית של בתי עסק מקומיים בישראל. כל עסק כאן נבחר אישית. עמוד מלא, תמונות, סיפור — שלכם. נשמח להכיר.` (MEH-605 single-`body` → 3-line split) |
| **Button** | `פותחים חנות` — the shared closing band's one button, same key as /join (`join.cta`). Sapir 08/11, MEH-2824: one band, one button site-wide |
| **Previous button** | `הוסיפו את העסק שלכם` (`home.cta.button`, retired in MEH-2824) |
| **i18n keys** | `home.cta.heading` / `home.cta.body_l1` / `home.cta.body_l2` / `home.cta.body_l3` · button `join.cta` |
| **Also used on** | `/about/for-businesses` closing band — title `home.cta.heading` (same key, not a copy), button `join.cta`, no body (Sapir 08/11, MEH-2824) |
| **Status** | ✅ (variant B — MEH-980; ⏳ Sapir veto at merge) |
| **Why** | Variant B leads with what the business gets (own page, direct line to customers) and adds the free/no-commission reassurance. Keeps the "no partial category list" + no-"דירקטורי" rules from MEH-605. |
| **MEH** | MEH-605 → MEH-980 → MEH-2824 (heading, button, reuse on /about/for-businesses) |

### Footer made-with-love
| Field | Value |
|---|---|
| **Current** | `נעשה באהבה בישראל 🌿` |
| **i18n key** | `nav.footer.made_with_love` |
| **Status** | ✅ |

---

## Section 6 — Decision log

| Date | MEH | Changed | Before | After | Why |
|---|---|---|---|---|---|
| 2026-12-27 | MEH-4821 | The /join sticky bar has its own line (`join.sticky_line` new, he+en); `join.meta_line` stays on the closing band | «החנות בחינם · כ־3 דקות להרשמה · עולה לאוויר בדרך כלל תוך 3 ימי עסקים מהשליחה לבדיקה» | «כ־3 דקות להרשמה · עולה לאוויר בדרך כלל תוך 3 ימי עסקים מהשליחה לבדיקה» | The hero («החנות בחינם») and the third benefit («הכול חינם») were on screen together with the bar. Same words, only the repeated part left out |
| 2026-12-26 | MEH-4821 | Texts that repeat what is beside them (`events.list.subtitle`, `join.how.heading`, `join.how.step4_*` removed, `join.benefits.direct_text`), he+en | «סוף שבוע אחרי סוף שבוע, ישר מהמקור» · «איך זה עובד, בארבעה צעדים» · step 4 «לקוחות פונים ישירות» · «…הלקוחות נשארים שלכם.» | «שווקים, סדנאות וחוויות» (from the home line) · «איך זה עובד, בשלושה צעדים» · removed · «…הלקוחות נשארים שלכם, והתשלום ישירות אליכם.» | Sapir 26/12: «תחקור אם כדאי ואם כן תסיר». Step 4 repeated the benefit «פונים אליכם ישירות» higher on the page |
| 2026-12-24 | MEH-4574 | Mehamakor is never called young, new or small (`about_business.faq.revenue_model.a`, `about_business.faq.new_site`, `draft_preview.about.body`, he+en; the month email in `onboarding_followup.py`) | «פרויקט צעיר» · «האתר עוד חדש. …» · «אתר חדש שעוזר…» · «כשעוד היינו פרויקט קטן» · «ורק מבית עסק שמהמקור כבר מביאה לו תוצאות» | «אנחנו בונות את מהמקור כי אוכל מקומי צריך בית.» · «זה באמת יביא לי לקוחות?» · «אתר שעוזר…» · «בתי עסק כמוכם הם הסיבה שמהמקור קיימת.» | Sapir 24/12; Fable reviewed. The «only if it works for you» line went because the subscription is also paid in a month with no orders. |
| 2026-12-23 | MEH-4467 | No paid place «כרגע» instead of for good: `pricing.page.never_body`, `about_business.faq.revenue_model.a`, he+en | «מקום בראש הרשימה, תגים, אימות ופרסומות. כסף לא משנה מי מופיע ראשון.» · «לא ממכירת מקום בראש הרשימה.» | «תגים ואימות. כרגע אנחנו גם לא מוכרות פרסום או מקום בראש הרשימה. אם זה ישתנה, נכתוב «ממומן» ליד מי ששילם.» · «כרגע אין קידום בתשלום. אם יהיה, נכתוב «ממומן» ליד מי ששילם.» | Sapir 23/12: paid promotion may come later, so the site does not promise it never will; the meaning approved on a card, the wording by the Hebrew skills and a cold read |
| 2026-12-23 | MEH-4467 | The list order changes daily: a shopper question on /about (`shopper_faq.items.order`), the business answer (`about_business.faq.visibility.a`) and the first sort option (`producers.sort.daily`), he+en | visibility: «אין קידום בתשלום. אף עסק לא קונה מקום גבוה יותר. …» | «איך נקבע הסדר של בתי העסק ברשימה?» · «הסדר מתחלף כל יום, כדי שכל בית עסק יופיע לפעמים למעלה. כרגע אין קידום בתשלום. אם יהיה, נכתוב «ממומן» ליד מי ששילם.» · sort: «מתחלף כל יום» · visibility: «כרגע אין קידום בתשלום, ואף עסק לא קונה מקום גבוה יותר. הסדר ברשימה מתחלף כל יום, אז כל עסק מופיע לפעמים למעלה. …» | Sapir 23/12 approved the daily order for fairness, and said no paid promotion is true for now, not for ever. Claims are held by `SiteClaimsEnforced`. |
| 2026-12-23 | MEH-4407 (final word) | «חנות» instead of «אתר» (and of what was left of «עמוד») for what a business gets on Mehamakor, in every text an owner reads: `join.*`, `register.*`, `dashboard.producer.*`, `guides.*`, `about_business.*`, `pricing.*`, `business_features.*`, `claim.*`, `draft_preview.*`, `recommend.own.*`, the owner emails and the owner assistant (he+en). Also «לינק» → «קישור», «פרופיל» → «החנות», and «קונים» → «לקוחות» in the surprise bags | `נכין לכם אתר במהמקור` · `האתר שלכם` · `האתר עוד לא באוויר` | first offer `נפתח לכם חנות אונליין במהמקור`, everywhere else `החנות שלכם`; texts only for workshop hosts and market organizers `העמוד שלכם` | Sapir approved on 23/12 21:12 UTC («מאשרת סופית תשנה בכל המקומות שצריך»). «אתר» promises a separate site with its own domain, and what a business gets is a shop inside Mehamakor (ADR-049). The word lives in `scripts/checks/owner-word.json` |
| 2026-12-23 | MEH-4407 (follow-up) | «אתר» also in the business FAQ (`about_business.faq.*`, `join.faq.a_cost/a_integrations`), the price list (`pricing.page.*`, `pricing.preview.*`), the pages by type (`join_types.*`), their search text, and the email about a page we prepared (`draft_merge_emails.py`) (he+en) | `העמוד שלכם בחינם, בלי הגבלת זמן` · `פותחים עמוד` · `העמוד נשאר באתר` | `האתר שלכם בחינם, בלי הגבלת זמן` · `פותחים אתר` · `האתר שלכם נשאר באוויר` | Sapir approved every sentence on 23/12. Other emails and the guides keep «עמוד»: they send to the dashboard, which says «עמוד». |
| 2026-12-23 | MEH-4407 | «אתר» instead of «עמוד» wherever we tell a business owner what we build for them (Sapir: «זה לא עמוד זה אתר», «צריך לשמור על אחידות»): `join.draft.*`, `join.subhead`, `join.trust_hint`, `join.meta_line`, `join.how.step2_title`, `join.how.step3_title`, `join.video.*`, `join.compare.heading/col_page/note`, `join.features.heading`, `home.cta.body_l2/l3`, `recommend.own.*`, `presence_check.result.cta*`, `business_features.groups.page.*`, `business_features.items.draft_claim.*`, `draft_preview.*`, `claim.*`, `join.compare.rows.*.page`, `join.benefits.found_text`, `join.prepare.item_license`, `presence_check.result.fill.*` (part), `recommend.own.field_website_label`, the admin claim-link message, `seo.join.*`, `seo.claim.*`, `seo.draft_preview.*` (he+en) | `העמוד עצמו בחינם` / `לפתוח עמוד בחינם` | `האתר בחינם` / `לפתוח אתר בחינם`. Dashboard instructions, terms and privacy keep «עמוד»: there «האתר» is Mehamakor. |
| 2026-12-25 | MEH-3180 | The three steps at the top of /join/pricing say the price first (`launch_*`, `step2_*`, `step3_*`), and `early_*`, `fee_note`, `results_lead` are shorter; `fee_example` is gone. Why: Sapir asked for a text that is «לא מסובך ומבלבל» and approved the wording on a card. |
| 2026-12-14 | MEH-4467 | Shared FAQ answer «האתר עוד חדש. זה באמת יביא לי לקוחות?» shortened (`about_business.faq.new_site.a`, he+en) | three paragraphs: the page, the tools, our traffic work, ordering from ChatGPT, Claude and Gemini, «מי שמצטרף עכשיו הוא מהראשונים בתחום שלו» | «העמוד עובד מהיום הראשון: הסיפור, התמונות, המוצרים והמחירים במקום אחד, ולינק אחד לשלוח במקום לענות על אותן שאלות. אנחנו מספרות על כל עסק חדש ברשתות שלנו, והעמוד פתוח לחיפוש בגוגל ובצ'אטים כמו ChatGPT. בלוח הבקרה רואים כמה נכנסו לעמוד וכמה פנו אליכם.» | Sapir 09/12 found the long answer hard to read and approved this text word for word; it waited for #6144. Ordering from a chat stays in the «?» after «ChatGPT» (`chatgpt_how`) and the tool list. Guard: `BusinessFaqNewSite.test.jsx`. |
| 2026-12-13 | MEH-4406 (follow-up) | /join FAQ: four new questions (`join.faq.{q,a}_no_time`, `_orders`, `_leave`, `about_business.faq.license`), order cost · licence · no time · integrations · new site · orders · customers · leaving · Google; price, updates, home and branches moved to `about_business.faq.*`, `join.faq.*_revenue` dropped (the full FAQ has `revenue_model`); `about_business.faq.new_site.a` opens with the answering sentence; licence wording elsewhere (`about.consumer.values.safety.body`, `seo.experiences.description`, he+en) | no licence question · «בקטגוריות מסוימות נדרש רישיון ייצור בישראל, ושם נבקש אותו.» · «בתי עסק מקומיים מורשים» | «צריך רישיון כדי להצטרף?» «לא. עסק בלי רישיון מופיע באתר כרגיל. אם יש לכם רישיון או אישור פטור, נבדוק אותו ונוסיף לעמוד תג «מאומת».» · «בקטגוריות מסוימות החוק דורש רישיון ייצור. בית עסק שהציג לנו רישיון או אישור פטור, ובדקנו אותו, מקבל תג "מאומת".» · «בתי עסק מקומיים» | Research doc 7/12 («שאלות נפוצות לעמוד ההצטרפות», Drive): the questions that stop a signup, Etsy/Airbnb keep the signup list short. Sapir 13/12 «מאשרת הכל וגם את הפער», then the licence wording «לא חובה» (Sapir 06/12: no licence = listed without «מאומת»). `a_orders` names the channel neutrally (brand-lexicon whatsapp-only-channel). |
| 2026-12-12 | MEH-3200 | The ADR-011 tagline left the footer's «לבתי עסק» group (`nav.footer.brand_tagline` removed, he+en) | `מהמקור — הבית הראשון של העסק שלך. המקום שבו הסיפור מתחיל.` above the business links | the group is links only | Sapir 12/12 (phone screenshots): not sure it belongs in the footer. Wording unchanged and still locked (ADR-011); no site surface now. Guards: `adr011-tagline.test.js`, `FooterMobileAccordion.test.jsx`. |
| 2026-12-11 | MEH-3080 | Home trust copy says what is true (`home.hero.subtitle`, `holidays.chanuka.tagline`, he+en); footer brand line speaks to buyers (`nav.footer.brand_line` new, `nav.footer.brand_tagline` moved to the «לבתי עסק» group) | `ישר מהמקור אליכם. בתי עסק שכבר בדקנו בשבילכם.` · `כתית מעולה, ישר מבית הבד. בתי עסק שבדקנו בשבילכם.` · footer brand column: the ADR-011 tagline | `ישר מהמקור אליכם. את כל בתי העסק כאן בחרנו ואישרנו אחד אחד.` · `כתית מעולה, ישר מבית הבד.` (the approval clause dropped: during Hanukkah it repeated the hero) · footer brand column: `CANONICAL_SENTENCE` | Home research 11/12: «בדקנו בשבילכם» promises a check of the food that nobody makes (MEH-1692); what is true is that we chose and approved every business, one by one. English `nav.footer.brand_tagline` (it opens «For businesses») became the owner line: `Mehamakor: your business's first home online. Where the story begins.` The footer's brand column is read by buyers, and BRAND.md §1b gives a consumer surface the brand sentence. Owner delegated the wording to Claude (11/12). Guards: `HomeTrustBandCountGate.test.jsx`, `HolidayCopyMessages.test.js`, `adr011-tagline.test.js`. |
| 2026-12-03 | MEH-4136 (follow-up 2) | No promise that people find the business (`join.subhead`, `join.faq.a_google`, `draft_preview.about.body`, he+en) | `…במהמקור מוצאים דווקא אותם: עמוד עם התמונות והסיפור שלכם…` · `…ומוצאים דווקא בתי עסק קטנים, וכל עמוד בנוי כך שגם גוגל ימצא אותו…` · `…ואצלנו מוצאים דווקא אותם…` | `בגוגל עסקים קטנים נבלעים מתחת לגדולים. במהמקור מקבלים עמוד עם התמונות והסיפור שלכם, ומחפשים באתר לפי אזור ולפי סוג אוכל. הלקוחות פונים אליכם ישירות, בערוץ שתבחרו. בחינם.` · `…אצלנו מחפשים לפי אזור ולפי סוג אוכל, וכל עמוד בנוי כך שגוגל יוכל למצוא אותו…` · `אתר חדש שעוזר לאנשים למצוא אוכל מבתי עסק קטנים ומקומיים, לפי אזור ולפי סוג אוכל. לכל עסק יש עמוד עם התמונות והסיפור שלו. העמוד בחינם, והלקוחות פונים אליכם ישירות.` | Sapir 03/12: «אל תכתוב שמוצאים דווקא אותם כי זה לא משהו שאני יכולה להבטיח». Describe what is on the site, not an outcome. Approved word by word in the project thread. Guard: `RegistrationJourneyCopyLock.test.js`. `join.h1` and `join.benefits.found_title` still carry «ימצאו אתכם», pending Sapir. |
| 2026-12-03 | MEH-4136 (follow-up 3) | /join headline and «found» benefit say what the page does, not that customers will come (`join.h1`, `join.benefits.found_title`, `join.benefits.found_text`, he+en) | `אנשים מהאזור מחפשים אוכל כמו שלכם. כאן הם ימצאו אתכם.` · `ימצאו אתכם` · `לקוחות מהאזור מגיעים לעמוד שלכם מהמפה ומהחיפוש באתר.` | `אנשים מהאזור מחפשים אוכל כמו שלכם. כאן הם יכולים למצוא אתכם.` · `קל למצוא אתכם` · `העמוד שלכם מופיע במפה ובחיפוש באתר.` | Sapir 03/12 «תחקור מה הכי כדאי ותחליט»: delegated the choice. Same rule as follow-up 2 (no guaranteed result; FTC and LocalHarvest wording). The tool-group labels «שימצאו אתכם» (`business_features.groups.found.*`) stay: they name a goal in a parallel set (שיפנו אליכם, שיחזרו לקנות, שיסמכו עליכם), not a claim. Guard: `RegistrationJourneyCopyLock.test.js`. |
| 2026-12-02 | MEH-4136 (follow-up) | /join hero + Google FAQ, and a new «מה זה מהמקור?» box on the draft preview (`join.h1`, `join.subhead`, `join.faq.a_google`, `draft_preview.about.*`, `seo.draft_preview.*`) | `העסק שלכם. עמוד משלו.` · `עמוד עם התמונות והסיפור שלכם, ולקוחות מקומיים פונים אליכם ישירות, בערוץ שתבחרו.` · `גוגל טוב כדי שימצאו אתכם בחיפוש…` | `אנשים מהאזור מחפשים אוכל כמו שלכם. כאן הם ימצאו אתכם.` · `בגוגל עסקים קטנים נבלעים מתחת לגדולים. במהמקור מוצאים דווקא אותם: עמוד עם התמונות והסיפור שלכם, והלקוחות פונים אליכם ישירות, בערוץ שתבחרו. בחינם.` · `זה בנוסף לגוגל ולאינסטגרם, לא במקומם…` | Businesses answering the first outreach asked «מטעם מה ומי», «במה מדובר?», «מה היתרון על גוגל». The old hero said what the product is, not why it helps; the old Google answer contradicted outreach reply 10. Sapir approved the strings 02/12; «בערוץ שתבחרו» kept from the old subhead (channel-neutral rule, `RegistrationJourneyCopyLock.test.js`). |
| 2026-11-21 | MEH-3663 | Business signup copy for the 3-step form (#5121) — every signup duration (`auth.register.producer.subtitle`, `.preflight.duration`, `seo.join.og_description`, `join.meta_line`, `join.how.step1_text`, `about_business.faq.time.a`, sales `call_script`), `duration_hint`, `producer_name` placeholder, `steps.business.subtitle`, `submit_next_hint`, `license_what_is_it`, `license_pending_optin_hint` (he+en) | `כ-5 דקות` / `כ־5 דקות` / `5–10 דקות` · «נחזור אליכם בוואטסאפ» | `כ־3 דקות` everywhere · no channel named in `submit_next_hint` (the review outcome goes by email, `submission_confirmation.py`) · licence hints say «נוכל לבדוק», not a promise (badge is admin-granted, ADR-022) | The form is now 3 steps. Sapir approved Claude's wording after a review, 21/11 (thread). Rows below that quote `כ-5 דקות` are history. |
| 2026-11-18 | MEH-3424 | Which sentence goes where (ADR-043) — `SITE_DESCRIPTION` (`lib/constants.js`) on `seo.site.description` / `seo.home.description` (he), Organization JSON-LD `description`, `public/llms.txt` line 3, `public/manifest.json`; `CANONICAL_SENTENCE` on `seo.site.og_description` / `seo.site.twitter_description` (he) and JSON-LD `slogan` | meta description + JSON-LD + llms.txt: `אוכל מבתי עסק מקומיים שבחרנו אישית — קרוב לבית, בלי לחפש שעות.`; og/twitter: `מהמקור — הבית הראשון של העסק שלך. המקום שבו הסיפור מתחיל.`; manifest: `בתי עסק מקומיים מתחום המזון בישראל, כולם במקום אחד.` | descriptor: `במהמקור מוצאים אוכל מבתי עסק מקומיים קרוב לבית, במקום אחד.`; og/twitter: `אוכל מבתי עסק מקומיים שבחרנו אישית — קרוב לבית, בלי לחפש שעות.` | Machines get one answer to "what is this site"; a shared link speaks to the consumer who receives it instead of to business owners. Descriptor approved verbatim by Sapir 18/11; the other two sentences were already approved. Tagline stays on the footer. English: see the next row. |
| 2026-11-18 | MEH-3424 | English descriptor, privacy §1, email footer (ADR-043 amendment) — `en` `seo.site.description` / `seo.home.description` / `og_description` / `twitter_description`; `privacy.sections.who.body` (he, en); footer in `backend/app/routers/marketing.py`, `backend/app/services/delivery_waitlist.py` | en meta: `Real, fresh, healthy food from local businesses — all in one place.` / `Local food businesses, all in one place. Find real, fresh, and healthy food near you.`; en og/twitter: `Real food from local businesses — all in one place.`; privacy he: `…היא פלטפורמה המחברת בין בתי עסק שמייצרים אוכל בריא ומוצרי טיפוח טבעיים לבין קונות וקונים בישראל.`; footer: `מהמקור — בתי עסק מקומיים, כולם במקום אחד.` | en meta: `Mehamakor is where you find food from local businesses near you, all in one place.`; en og/twitter: `Food from local businesses we've personally chosen — close to you, without searching for hours.`; privacy he: `…הוא אתר שבו מוצאים אוכל ומוצרי טיפוח טבעיים מבתי עסק מקומיים בישראל, ופונים אליהם ישירות.`; privacy en: `…is where you find food and natural-care products from local businesses in Israel, and contact them directly.`; footer: `מהמקור — אוכל מבתי עסק מקומיים קרוב לבית, במקום אחד.` | Sapir approved the wording Claude chose (18/11 20:47Z). Privacy keeps natural-care products because the site lists them. |
| 2026-11-08 | MEH-2853 | Every search-result title (`seo.*.title` / `og_title` / `title_fallback` + the page-title keys `*.meta_title`, `process.meta.*`, `recipes.detail.meta_title_*`), he+en — see Section 18 | `{page} — מהמקור` / `{page} \| מהמקור` / `{page} · מהמקור` / no brand, typed into each string | `{page}` only; the layout template `%s \| מהמקור` adds the brand (en `%s \| Mehamakor`) | One pattern in Google, from one place. Suffix removed only — no words added or changed. Approved by Sapir 08/11. |
| 2026-11-08 | MEH-2841 | /join copy wave — `join.trust_hint`, `join.meta_line`, `join.subhead`, `join.closing.line` (he+en) + new `join.faq.{q,a}_price` and `join.faq.{q,a}_updates`; FAQ order 4 → 6 items | `חינם להצטרף` · `חינם · כ-5 דקות · …` · the two-«הסיפור שלכם» subhead · `עמוד אחד עם כל הפרטים…` | `חינם, בלי עמלות` · `חינם · בלי עמלות · …` · the shorter subhead · `קישור אחד עם כל מה שצריך לדעת עליכם…` | Businesses answer enquiries and do not register; «בלי עמלות» was buried in an FAQ answer and the price question had no answer at all. Commission is a known fear (ynet 03/2019: group-buy organisers take 10%–15%). «זה עוד מקום שצריך לעדכן» is a recurring objection in Topaz's calls. Sapir approved every string word-for-word 08/11. Full table in Section 9. |
| 2026-11-08 | MEH-2842 | Home hero subtitle — `home.hero.subtitle` (he only) | `ישר מהמקור הביתה. בתי עסק שכבר בדקנו בשבילך.` | `ישר מהמקור אליכם. בתי עסק שכבר בדקנו בשבילכם.` | `הביתה` came from the MEH-2661 neutral-address sweep (04/11) and reads oddly; Sapir approved this wording verbatim 08/11. Neutral plural per ADR-014. `en.json` untouched — `Straight from the source. Businesses we've already vetted for you.` is already neutral. **Side effect on MEH-1692:** that row below closed the hero/trust-band duplication from the band side only and recorded the hero as unchanged. The retired lead `בתי עסק שכבר בדקנו בשבילך` was a byte-exact substring of the old subtitle; with `בשבילכם` it no longer is, so it now renders **zero** times page-wide — which is what MEH-1692's own acceptance criterion asked for and could not reach while the hero was locked. `HomeTrustBandCountGate.test.jsx` updated from `toBe(1)` to `toBe(0)` accordingly. |
| 2026-10-25 | MEH-2313 | Canonical brand sentence — `CANONICAL_SENTENCE` (`lib/constants.js`) + `public/llms.txt` line 3 + `about.consumer.hero.subheading` (he+en); `seo.login.og_description` (he) | `אוכל מבתי עסק קטנים שבדקנו אישית — קרוב אלייך, בלי לחפש שעות.` / `Food from small businesses we've personally checked — …`; `…ולתמוך בעסקים קטנים מהסביבה שלך.` | `אוכל מבתי עסק מקומיים שבחרנו אישית — קרוב אלייך, בלי לחפש שעות.` / `Food from local businesses we've personally chosen — …`; `…ולתמוך בעסקים מהסביבה שלך.` | Not every business on the site is small. «בדקנו» read as a promise that the food was checked, which collides with the «מאומת» badge (a licence check only); «נבחר» matches «כל בית עסק נבחר אישית» (MEH-1692). Approved verbatim by Sapir 25/10. `about.consumer.story.p4` and `about.consumer.benefits.local.body` keep «קטנים» on purpose: they say some businesses are small, not all. |
| 2026-07-31 | MEH-1692 | Home trust band — `home.trust.lead` + new count key (threshold 25) | `home.trust.lead` = `בתי עסק שכבר בדקנו בשבילך` (single state, shown at any catalog depth) | below 25: `בלי מתווך באמצע · איסוף עצמי או משלוח, ישירות מבית העסק` · at/above 25: `{count} בתי עסק · כל אחד נבחר אישית` | Closes a **byte-exact** duplication: the old value was a verbatim substring of `home.hero.subtitle`, rendering the same sentence twice on one screen. Replaces compliance register ("נבדקו" — over-claims across `license` \| `exemption` \| `cosmetics`, MEH-762 / ADR-022) with a structural fact (no intermediary; pickup-or-delivery) below the threshold, and with editorial judgement ("נבחר אישית", value 1 of Brand Hub `04-mission-vision-values`, external) above it. Deliberately avoids an outcome promise ("cheaper") — Barn2Door's `no markups` precedent. Numbers-above-threshold follows CrowdFarming / LocalHarvest / Open Food Network, none of which leads on a verification claim. **`home.hero.subtitle` and `nav.trust_strip` are unchanged** — the duplication is closed from the trust-band side only; `Header.jsx` and `HomeHero.jsx` are out of scope. |
| 2026-06-05 | MEH-756 | /events S10 copy wave — 12 keys across `events.list.*`, `events.detail.*`, `dashboard.producer.quick_links.add_event.title`, `sweep_tail.event_new.submit`, `experiences.list.cross_link_events` (he+en) | mixed-voice set: `subtitle` `סדנאות, סיורים, ימים פתוחים וטעימות — ישר מהמקור`; feminine-singular `הוסיפי אירוע` / `הגישי חוויה` / `סנן לפי עיר` / `חפשי עיר...` / `טוענת אירועים...` / `טוענת חוויות...` / `טוענת את האירוע...` / `מחפשת… ראי את…`; masculine-imperative outliers `צור קשר עם בית העסק` / `הוסף אירוע` / `פרסם אירוע` | S10-aligned + ADR-014 neutralized: `subtitle` `מה קורה החודש — סוף שבוע אחרי סוף שבוע, ישר מהמקור` / `What's on this month — weekend after weekend, straight from the source` · `add_event` `הוסיפו אירוע` · `submit_experience` `הוסיפו חוויה` / `Add experience` (unified add verb) · `filter_city_label` `חיפוש לפי עיר` / `Search by city` · `filter_city_placeholder` `שם עיר או יישוב` / `City or town name` · `loading_events` `טוענים אירועים...` · `loading_experiences` `טוענים חוויות...` (ellipsis `...` preserved per file convention) · `events.detail.loading` `טוענים את האירוע...` · `events.detail.contact_producer` `יצירת קשר עם בית העסק` (noun phrase — drops masculine imperative) · `dashboard.producer.quick_links.add_event.title` `הוסיפו אירוע` · `sweep_tail.event_new.submit` `פרסמו אירוע` · `experiences.list.cross_link_events` `מחפשים גם אירועים בחוות? כל האירועים והחוויות ביחד ←` / `Also looking for farm events? All events and experiences together ←` (arrow `←` preserved) | ADR-014 HYBRID — UI chrome is gender-neutral. Aligns the /events surfaces to S10 design (MEH-134, Direction A "The Almanac") ahead of the visual port so it stays visual-only. Zero JSX. Zero copy-of-verification (not blocked by MEH-742). EN mirror updates only where HE meaning shifted (subtitle, submit_experience, filter_city_*, cross_link_events); other 7 EN strings already neutral. **Out of scope:** `events.list.empty_*` + eyebrow + per-tab H1 (JSX-dependent — land with MEH-134 port); rest of `sweep_tail.event_new.*` (~30 keys — needs separate extraction probe); `events.list.title` + tab keys + `events.categories.*` (untouched). |
| 2026-06-05 | MEH-752 | /login `auth.login.*` chrome neutralization — 10 keys (he+en) | feminine-singular set (`ברוכה הבאה`, `שמרי עסקים`, `דרגי`, `הוסיפי…`, `הזיני סיסמה`, `הציגי/הסתירי סיסמה`, `מתחברת...`, `נסי שוב`, `הצטרפי →`) + `welcome` was generic `Welcome` | neutralized + S9-aligned: `welcome` `טוב לראות אותך שוב` / `Good to see you again` · `value_save` `שמרו עסקים` · `value_rate` `כתבו ביקורות` / `Write reviews` · `value_publish` `הוסיפו את העסק שלך` (**supersedes MEH-751 row** — was `הוסיפי…` feminine, now neutral; EN unchanged `Add your business`) · `password_required` `הזינו סיסמה` · `password_show/hide` noun phrase `הצגת/הסתרת סיסמה` · `submitting` `רגע, נכנסים…` / `One moment, signing in…` · `generic_error` `…נסו שוב` · `register_cta` `הצטרפו →` (arrow preserved per Linear note — RTL forward convention in this file) | ADR-014 HYBRID — UI chrome is gender-neutral. Aligns /login to S9 design (MEH-131) ahead of the visual port so it stays visual-only. Zero JSX. Zero copy-of-verification (not blocked by MEH-742). EN mirror updates only where HE meaning shifted (welcome / value_rate / submitting); other EN strings were already neutral. |
| 2026-06-05 | MEH-752 | /login `auth.oauth.*` 3 keys (he+en) | `…נסי בעוד דקה` / `…נסי שוב` / `…היכנסי כדי לנהל אותו` | `…נסו בעוד דקה` / `…נסו שוב` / `…היכנסו כדי לנהל אותו` | Same ADR-014 sweep for the OAuth error/conflict strings that surface from `/login`. EN already neutral — no change. |
| 2026-06-05 | MEH-751 | /login `auth.login.value_publish` (he+en) | `פרסמי מטבח ביתי` / `Publish your home kitchen` | `הוסיפי את העסק שלך` / `Add your business` | DNA LOCK violation: "מטבח ביתי" = forbidden home-cook framing (legal-exposure family). Hotfix only; full feminine→neutral sweep of `auth.login.*` deferred to S9 copy wave (ADR-014). **🔁 Superseded 2026-06-05 by MEH-752 — HE value `הוסיפי…` → `הוסיפו…` (neutral plural); EN unchanged.** |
| 2026-06-05 | MEH-751 | /login `seo.login.og_description` (he+en) | `…ולתמוך ביצרניות איכותיות.` / `…support quality producers.` | `…ולתמוך בעסקים קטנים מהסביבה שלך.` / `…support small local businesses.` | Double LOCK violation: `יצרניות` (must be "בית עסק", not "יצרן") + `איכותיות` (balloon word, MEH-579 over-claim guard). |
| 2026-06-05 | MEH-750 | /about H1 + hero sub | `…עכשיו לא.` | `…עכשיו כבר לא` + NEW sub `אוכל מבתי עסק קטנים שבדקנו אישית — קרוב אלייך, בלי לחפש שעות.` | S8: drop terminal period on H1; add hero subheading rendered under H1. |
| 2026-06-05 | MEH-750 | /about Sapir story (greeting + p1–p5, −caption2) | old narrative + greeting `היי, אני ספיר.` | locked S8 narrative (word-of-mouth/whisper arc); greeting `היי, אני ספיר` (no period); `story.caption2` deleted | S8: stronger first-person narrative; greeting loses terminal period; 3rd caption dropped (kept caption1+caption3). |
| 2026-06-05 | MEH-750 | /about parallax quote | `…ומאיפה קונים — חשוב יותר` | `אוכל טוב — לא שומרים לעצמנו` | S8: old quote ranked source over food (nutritional contradiction); new line echoes brand idiom. |
| 2026-06-05 | MEH-750 | /about benefits (heading + titles + trust body) | titles `אוכל אמיתי קרוב אלייך`/`לסמוך…`/`לעזור…`; trust `רק בתי עסק מאומתים…` | NEW heading `למה מהמקור`; titles `קרוב אלייך`/`אפשר לסמוך`/`קהילה מקומית`; trust drops "מאומתים" | S8 copy wave; trust.body over-claim removal — swallows MEH-746 (MEH-742 gate + MEH-579). |
| 2026-06-05 | MEH-750 | /about testimonials | `מה אומרים עלינו` / `הסיפורים מגיעים בקרוב` | `הסיפורים שעוד ייכתבו כאן` / `המקום הזה שמור לסיפורים שלכן.` | S8: stop promising testimonial content that doesn't exist yet. |
| 2026-06-05 | MEH-750 | /about CTA heading + values.closing | `יש לך בית עסק? בואי אלינו.` + closing `אם זו את — בעלת עסק…` | `בנית עסק שמגיע לו בית? אנחנו רוצות להכיר.` (closing DELETED) | S8: merge duplicate business invites (closing+CTA were adjacent); neutral homograph `בנית` echoes tagline (ADR-011); drops gendered `בעלת עסק` exclusion (ADR-014 recruit-neutral). |
| 2026-06-05 | MEH-472 | Categories heading | `גלי לפי קטגוריה` | `גלו לפי קטגוריה` | ADR-014:80 ambiguous-surface fallback → UI rules (gender-neutral). Sapir adjudicated section headings to the UI side → feminine-singular `גלי` → plural `גלו`. EN heading is proper English (`Browse by category`), untouched. |
| 2026-05-16 | MEH-620 | Hero subtitle | `בתי עסק מקומיים, כולם במקום אחד.` | `ישר מהמקור אלייך. עסקים שכבר בדקנו בשבילך.` | MEH-522 winner κ — H1↔Sub arc closes ("לא ידעת איפה" → "אנחנו כבר בדקנו"). |
| 2026-05-16 | MEH-605 | Home CTA body | `...הצטרפו לדירקטורי הראשון בישראל לאוכל אמיתי.` | `אם יש לך עסק שמייצר אוכל אמיתי — נשמח להכיר. מהמקור הוא הבית של בעלות עסק קטנות בישראל. כל עסק נבחר אישית, ומקבל עמוד מלא עם תמונות וסיפור.` | Removes "דירקטורי" (marketplace word) + partial category list per Brand Hub v1.1 §8. |
| 2026-05-16 | MEH-606 | Categories subhead | `ישר מבית העסק — בלי מתווכים` | `כל קטגוריה — בית עסק אחר, סיפור אחר.` | Drops saturated formula (5/7 Israeli competitors use a variant per Sub 2 Anti-pattern 1). |
| 2026-05-16 | MEH-609 | HIW step 3 body | `אוכל אמיתי וטרי, ישר מהמקור — בלי מתווכים, בלי הנחות על האיכות` | `האוכל מגיע אלייך טרי. כל בית עסק כאן עומד מאחורי מה שהיא מציעה.` | Drops double-negative for positive outcome + founder-accountability framing. |
| 2026-05-10 | MEH-208/209 | /about paragraph 1 sub copy | `העסקים שתמיד היו — רק שעכשיו את רואה אותם.` | `כל מה שקרוב אלייך, במקום אחד.` | Old closer was arrhythmic + passive. New copy: direct, rhythm-preserving, non-boastful. |
| 2026-05-08 | MEH-521 | Stats strip visibility | Always visible | Hidden when < 5 approved producers; fallback text shown | Prevent "0 businesses" credibility gap during bootstrap phase. |
| 2026-05-09 | MEH-508 | Producer welcome WhatsApp | Twilio `producer_welcome_v1` template | Meta Cloud API direct `send_text()` call | Twilio → Meta Cloud API migration. Message content unchanged. |
| 2026-04-XX | MEH-287 | Producer welcome | Silent failure on Twilio misconfiguration | loud `logger.error` + `whatsapp_sent: false` in response | Observability: surface misconfiguration loudly, fail-open gracefully. |

---

## Pending decisions (track before next copy sweep)

| MEH | Topic | Notes |
|---|---|---|
| MEH-520 | Header banner CTA copy | PR #575 open |
| MEH-522–527 | Copy sweep (unknown scope) | Likely not started |
| MEH-534–540 | Copy sweep (unknown scope) | Likely not started |
| MEH-539 | Producer onboarding follow-up messages | Not merged |
| MEH-289 | Empty states (producer dashboard) | Not merged |

---

## Anti-patterns (do not use)

- ❌ `יצרן` / `יצרנית` — use "בית עסק" (ישות) / "בעלי עסקים" (גנרי) / "בעלת/בעל עסק" (ספציפיים), per ADR-024
- ❌ "marketplace" / "פלטפורמה" — we are a directory, not a marketplace  
- ❌ `שגיאה התרחשה` — use `משהו השתבש, נסו שוב`
- ❌ פנייה ממוגדרת לקורא/ת (ADR-037, 04/11/2026 — מחליף את חלוקת ADR-024): כל פנייה לקוראים ניטרלית (רבים / שם פעולה / סתמי). נקבה רק בגוף ראשון של ספיר ובאדמין. אסור: slash · פנייה זכרית ביחיד לקורא ("המשתמש שלך")
- ❌ `מוצרים` for food business pages — use `פריטים` or category-specific terms

---

## Customer-centric voice rule (MEH-579, May 14, 2026)

On narrative/warmth surfaces, feminine grammar is necessary but not sufficient. Every line of user-facing
UI copy must also pass the **subject test**: who is the grammatical subject?

| ❌ Founder-voice | ✅ Customer-voice |
|---|---|
| "אנחנו לא לוקחות עמלה" (subject: we) | "את לא משלמת לנו" (subject: you) |
| "אני בודקת תעודות" (subject: I) | "תהיי בסביבה של עסקים שעברו שיחה" (subject: you) |
| "הרשמה לוקחת 10 דקות" (subject: process) | "תוך 10 דקות יש לך דף חי" (subject: you) |

The rule: if the answer to a customer's question puts Mehamakor (we/I) as
the grammatical subject, rewrite to put the customer (את) as the subject.
The customer reads to learn what *she* gets, not what we do.

**Applies to:** FAQ pages, /about marketing copy, /register flow, error
messages, onboarding — anywhere a user reads about what Mehamakor offers
her.

**Does NOT apply to:** legal/privacy pages (must say "אנחנו אוספים"),
backoffice/admin tools (technical), first-person founder bio on /about
(intentional "I" voice), and **empty states** — per ADR-014 those follow
the plural / gender-neutral UI voice (גלו / שמרו), NOT the feminine
customer-subject ("she/את") rule. (MEH-872 reconcile — the prior
"empty states" entry in the Applies-to list conflicted with ADR-014.)

**Over-claim guard (also learned MEH-579):** Do not claim platform
authority that doesn't yet exist. ❌ "Verified by Mehamakor trust badge"
when there's no vetting infrastructure. ✅ "Pre-launch conversation with
every business" — what's actually true today.

**Anti-defensive framing:** Avoid answering questions customers don't ask.
"מה אם תיסגרו?" → reframe as "הלקוחות שיגיעו דרככם — שלכם או שלי?" The
answer is identical, but the question matches what's actually in her head.

---

<!-- MEH-872: the duplicate "Customer-centric voice rule" block (formerly here,
     "May 14 2026" no-comma copy) was deleted — it was a verbatim partial of the
     canonical block above. -->

## Anti-defensive framing (MEH-579, May 14 2026)

Avoid answering questions customers don't ask. Defensive framing tells the
reader something is at risk by raising the worry yourself.

Anti-pattern: "מה אם תיסגרו?" — this raises platform-shutdown anxiety
even if the customer hadn't thought about it. The answer sounds like a
promise that betrays its own fragility.

Better framing: "הלקוחות שיגיעו דרככם — שלכם או שלי?" — same answer,
but the question matches what's actually in her head: ownership of customer
relationships. The shutdown scenario is covered inside the answer, not
broadcast in the question.

Test: write the question as the reader would ask a friend over coffee.
If it sounds like a marketing department wrote it to address a corporate
concern, reframe.

## Over-claim guard + no-jargon rule (MEH-579, May 14 2026)

**Over-claim guard:** Do not claim platform authority, scale, or features
that don't yet exist. Pre-launch and early-stage platforms have very
little authority — pretending otherwise undermines trust the moment the
reader pokes at it.

| ❌ Over-claim | ✅ True today |
|---|---|
| "Verified by Mehamakor trust badge" | "שיחה אישית עם כל בית עסק לפני הרישום" |
| "אלפי לקוחות כבר מצאו אותך" | (omit — say nothing about customer base yet) |
| "Used by hundreds of businesses" | "אנחנו בpre-launch — את מהראשונות" |

Test before publishing any claim: "If a journalist or skeptical reader
followed up on this, would the evidence hold?" If no — rewrite or remove.

This guard is especially important for "trust" and "social proof" claims,
which are exactly where over-claim is most tempting and most damaging
when discovered.

**No-jargon rule:** No technical jargon in user-facing copy. The reader
should never have to know what an industry term means.

| ❌ Jargon | ✅ Plain Hebrew |
|---|---|
| "מתועדף ב-SEO" | "עולה בחיפושים" |
| "אלגוריתם שמדרג אותך" | "מי שמדרג אותך" |
| "פרופיל" (in business UI context) | "דף העסק שלך" |
| "מודרציה" | "אישור ידני" |
| "פלטפורמה" (when "אתר" works) | "אתר" |

**No over-specific examples:** Concrete examples must work across
producer types. "גבינות עזים תל אביב ב-9 בערב" locks out anyone not
selling cheese in Tel Aviv. Use "מישהי שמחפשת אוכל מקומי בגוגל" instead.

## Section 7 — ADR-022 two-tier copy (מאומת / מוצהר)

> Source: MEH-758 (gate 1) · ADR-022 (PR #949 `ea42821`) · strings locked
> 2026-06-06 (S11 FINAL, Sapir). Consumer language is **מאומת / מוצהר only** —
> `מורשה`/`מורשים` is an anti-pattern (BRAND.md §7). Keys created in this PR;
> badge UI consumes them in the S6/S534 port (not rendered yet).

### Registration success — tier trust line
| Field | Value |
|---|---|
| **Current (he)** | `אנחנו מאשרות כל בית עסק לפני שהוא עולה. תג «מאומת» מתווסף אחרי שבדקנו מסמך רישוי או פטור רשמי.` (shortened 23/12, MEH-4237; before it MEH-4321, 05/12) |
| **en** | `We approve every business before it goes live. A “Verified” badge is added after we check an official licensing or exemption document.` |
| **i18n key** | `auth.register.producer.success.tier_trust` |
| **Status** | 🕐 key-only — pending S7 register port (06A/06B) to render; Sapir closes after mobile smoke |
| **Why** | Replaces the pre-ADR-022 "checks every business" over-claim (which no longer existed verbatim in code). Per-tier honest framing: personal vetting for all; the מאומת badge is document-gated. Source MEH-758 / ADR-022 / S11-FINAL. |

### Verified badge tooltip — license
| Field | Value |
|---|---|
| **Current (he)** | `רישיון הוגש ונבדק בתאריך {date}` |
| **en** | `License submitted and reviewed on {date}` (⏳ en pending Sapir review) |
| **i18n key** | `producer.badge.verified_tooltip_license` |
| **Status** | 🕐 key-only — badge UI port consumes (`{date}` ICU param) |
| **Why** | Tier-1 מאומת evidence line; license variant. Source MEH-758 / ADR-022 / S11-FINAL. |

### Verified badge tooltip — exemption
| Field | Value |
|---|---|
| **Current (he)** | `אישור פטור הוגש ונבדק בתאריך {date}` |
| **en** | `Exemption approval submitted and reviewed on {date}` (⏳ en pending Sapir review) |
| **i18n key** | `producer.badge.verified_tooltip_exemption` |
| **Status** | 🕐 key-only — badge UI port consumes (`{date}` ICU param) |
| **Why** | Tier-1 מאומת evidence line; exemption variant (legally-exempt categories that still filed an official exemption/registration doc). Source MEH-758 / ADR-022 / S11-FINAL. |

### Declared-tier explainer (no badge)
| Field | Value |
|---|---|
| **Current (he)** | `אין תג 'מאומת'? זה לא אומר פחות. חלק מהקטגוריות פטורות מרישיון לפי החוק — אין מסמך להציג, פשוט כי הוא לא נדרש. העסק חתם על הצהרה מחייבת שהוא פועל כדין, ועבר את אותה בדיקה כמו כולם.` (MEH-4321: «היכרות אישית» → «בדיקה»; «ידנית» dropped per BRAND.md §7 redundant-check) |
| **en** | `No 'Verified' badge? It doesn't mean less. Some categories are legally exempt from licensing — there's no document to show, simply because none is required. The business signed a binding declaration that it operates lawfully, and went through the same personal introduction as everyone else.` (⏳ en pending Sapir review) |
| **i18n key** | `producer.badge.declared_explainer` |
| **Status** | 🗑️ **Retired — MEH-2710 (06/11/2026, Sapir).** Key deleted from he/en; the producer page shows nothing for the declared tier (a line about a badge the business lacks was noise, and a negative label). ADR-022 gate 1 is carried by `process.badge.absence_*` on /about/process. History: MEH-1170 — rendered as quiet **visible copy** on the producer-detail hero (`ProducerHeader.jsx`, declared tier only). Was briefly the tap-tooltip of an S12 "מוצהר" chip (MEH-76/#1051); that chip contradicted ADR-022 ("tier 2 = no badge") and was removed. The sibling keys `declared_label` / `aria_declared` were retired with the chip. |
| **Why** | template-05 research: absence of a badge needs a **positive** explanation, not silence (Yelp FAQ pattern; Saeedi et al. — relative effect is inherent, only mitigable). Affirms the מוצהר tier without negative labeling. Source MEH-758 / ADR-022 / S11-FINAL. |

### Gate 3 — /terms §5 two-tier (MEH-760)

> Legal surface — `מורשה`/`מורשים` anti-pattern does NOT apply here (ADR-022).
> All five strings: **v1 — pending lawyer (Brief Q1/Q3)**; a lawyer revision is a
> follow-up edit, launch is not blocked on it. en ⏳ pending Sapir review. Section
> heading `terms.sections.verified.title` = `5. אימות ושכבות הצגה` (was `5. עסקים מאומתים`).
> Operator block (`terms.sections.operator`, today ספיר שנפ, MEH-4467; טופז שנפ until 30/12/2026 / MEH-736) is byte-identical — untouched.

| Key | he | Status |
|---|---|---|
| `terms.sections.verified.intro` (5.1) | `כל בית עסק במהמקור עובר בדיקת קבלה ידנית … ואינה מהווה ערובה … לעמידת בית העסק בכל דין.` | 🕐 v1 — pending lawyer (Brief Q1/Q3) |
| `terms.sections.verified.verified_badge_title` (5.2 h) | `תג ״מאומת״` | 🕐 v1 — pending lawyer |
| `terms.sections.verified.verified_badge_body` (5.2) | `בית עסק שהציג … מסמך רישוי או אישור פטור רשמי … יסומן בתג ״מאומת״ … התג ניתן ללא תשלום.` | 🕐 v1 — pending lawyer |
| `terms.sections.verified.declared_title` (5.3 h) | `בית עסק ״מוצהר״` | 🕐 v1 — pending lawyer |
| `terms.sections.verified.declared_body` (5.3) | `בית עסק הפועל בקטגוריה הפטורה לפי דין … על יסוד הצהרה מחייבת … האחריות … על בית העסק בלבד.` | 🕐 v1 — pending lawyer |
| `terms.sections.verified.indemnity_title` (5.4 h) | `שיפוי` | 🕐 v1 — pending lawyer |
| `terms.sections.verified.indemnity_body` (5.4) | `בית עסק ישפה את מפעילת האתר בגין כל נזק, הוצאה (לרבות שכר טרחת עורך דין סביר) או דרישה … מבלי לגרוע מכל סעד אחר, למעט נזק שנגרם ברשלנותה. לפני שתדרוש תשלום, היא תודיע לו בהקדם … ותאפשר לו להתגונן.` (16/12/2026: שכר טרחה סביר, החרגת רשלנות, הודעה מראש) | 🕐 v1 — pending lawyer |
| `terms.sections.verified.no_supervision` (5.5) | `אין באמור בסעיף זה כדי להטיל על מפעילת האתר חובת פיקוח מתמשכת על בתי העסק.` | 🕐 v1 — pending lawyer |

**Why:** Brief §3 — the pre-ADR-022 §5 ("בדיקה ראשונית של קריטריוני הפלטפורמה") defined no
verification scope (Q3.1 over-broad representation) and didn't distinguish tiers (Q3.2).
v1 defines exact scope per tier (what IS / is NOT checked), a declaration-only disclaimer for
מוצהר, an indemnity clause (5.4) drafted narrowly to limit תנאי-מקפח exposure (חוק החוזים האחידים),
and a no-ongoing-supervision carve-out (5.5). Locked verbatim by Sapir 2026-06-06; lawyer opinion
outstanding. Source MEH-760 / ADR-022 / Brief Q1+Q3.

### Gate — /about/process page (MEH-534, S11 Direction D, 2026-06-10)

> Standalone editorial page `/about/process` ("תהליך הקבלה"). he = the S11
> copy-table draft locked by Sapir, ported **verbatim** into the `process.*`
> namespace. **en = ⏳ pending Sapir review** (design he-only; MEH-758
> precedent — every `process.*` en value is a draft translation). Tier words
> **מאומת / מוצהר only**. "בית עסק", never "יצרן". Voice ADR-014 hybrid
> (headings/CTA neutral plural; narrative feminine).

| Key | he | Status |
|---|---|---|
| `process.hero.h1` | `כל בית עסק כאן נבדק — לפני שהוא עולה.` | ✅ **LOCKED verbatim** (MEH-4321, 05/12; «בדיקה ידנית» swapped per BRAND.md §7 redundant-check; gold `<em>` on `לפני שהוא עולה`; stored with `<em>` rich-tag, visible text matches the lock char-for-char) |
| `process.closing.quote` | `אני רוצה לדעת ממי אני קונה. בניתי מקום שבו גם אתם יודעים.` | ✅ **LOCKED verbatim** |
| `process.closing.attrib` | `— ספיר` | ✅ **LOCKED verbatim** |
| `process.hero.sub` (the eyebrow was removed 24/12/2026, MEH-4467) | `לפני שעסק עולה לאתר…` | ⏳ draft (Sapir-as-drafted) |
| `process.steps.s1–3.*` + `badge_aside_*` | 3-step process (MEH-4321, Sapir 05/12: the visit step removed, there are no visits; marker «הבדיקה», s3 «עלייה לאתר — אחרי הבדיקה») + the "separate optional badge" aside | ⏳ draft (the last step MUST stay separate from badge) |
| `process.everyone.*` | `מה נבדק אצל כל בית עסק` + 3 cards (זהות · סיפור · שיחה) | ⏳ draft |
| `process.badge.oneliner` | `תג "מאומת" אומר דבר אחד… ואנחנו בדקנו אותו.` | ⏳ draft (gold `<em>` on closing clause) |
| `process.badge.absence_h3 / _body / _kicker` | `אין תג מאומת?` / explainer (MEH-4467: the heading no longer compares, the body names who is responsible for licences) / `התג מסמן מסמך נוסף — לא אמון נוסף.` | ⏳ draft — **3 separate keys, NOT collapsed** |
| `process.matrix.*` (groupA/B + 16 cats + caveat) | published criteria matrix by category | ⏳ draft (MEH-4467: honey is a row like the others; group B says the business checks what it needs; candles = `מוצהר`-only, no badge path) |
| `process.cta.*` | `יש לכם בית עסק שמגיע לו בית?` + `ספרו לנו על העסק` → `/register/producer` | ✅ h2 neutral plural, approved by Sapir verbatim 08/11 (MEH-2824; was `יש לך…`) · rest ⏳ draft |
| `process.tier.verified` / `.declared` | `מאומת` / `מוצהר` | ⏳ draft (tag labels, page-wide) |
| `process.crosslink_from_about` | `כך אנחנו מכירות כל בית עסק` (/about → /about/process link) | ⏳ draft |
| `nav.footer.process` | `תהליך הקבלה` (footer nav link — only non-`process.*` key added) | ⏳ draft |

**Reused (not recreated):** the illustrative badge tooltip uses the existing
`producer.badge.verified_tooltip_license` (`{date}` → literal `5.6.2026` here).

**Cross-ref (historical):** `process.badge.absence_body` used to mirror the tier-2
framing of `producer.badge.declared_explainer`, and the two were kept in sync. That key
was retired in MEH-2710 (06/11/2026), so /about/process is now the only tier-2
explanation surface and there is nothing left to sync with. Its old "exempt category"
wording was inaccurate for override businesses (lawyer brief, 06/11 addendum); it was
replaced in MEH-2746 with copy Sapir approved word for word on 06/11: "a badge appears
only when a document was shown and checked; without one, the business signed the
declaration and we did not check its documents."

## Brand phrasings

Canonical reusable brand phrases. When the same phrase appears across
multiple surfaces, lock it here so future copy edits stay consistent.

### `בלי לחפש שעות`
| Field | Value |
|---|---|
| **Canonical phrase** | `בלי לחפש שעות` |
| **Meaning** | "Without searching for hours" — captures the core value prop: everything in one place, no time wasted hunting for local food businesses. |
| **Status** | ✅ canonical |
| **Appears in** | `frontend/messages/he.json:534` (SEO/meta description) · `frontend/messages/he.json:2012` (/about page paragraph p5) |
| **Why** | Recurs as the closing beat across surfaces — pairs the "מקום אחד" (one place) promise with the time-saved payoff. Keep verbatim; do not paraphrase to "בלי לבזבז זמן" or similar. |

---

## Section 8 — Testimonials (intake guardrail)

> **Source:** Template 10 (`docs/templates/10-testimonial-intake.md`). Process rule for converting a real message into an on-site testimonial — not copy strings, a guardrail every testimonial must pass.

### Hard rules (every testimonial, no exceptions)

1. **Only what actually happened** — zero invented or rounded numbers/stats.
2. **Quote stays verbatim** — trim for length only (mark cuts `[…]`); never reword, never fix grammar.
3. **Speaker approval** on final wording + name/business/city before publish. No approval → not published (`DRAFT`).
4. **Licensed-business framing only** — never imply home-cooking.

### Voice — ADR-024 HYBRID (refines ADR-014)

| Part | Rule |
| -- | -- |
| The quote | Exempt — verbatim, no voice rules applied |
| Editorial framing | Neutral reader-address (ADR-037) · brand-we feminine/plural |
| UI chrome (button/link) | gerund/plural, never feminine |
| Attribution noun (ADR-024) | `בית העסק` (entity) · `בעלת עסק` (woman) · `בעל עסק` (man) — never `יצרן`/`יצרנית` |

**Forbidden in any testimonial surface:** `יצרן`/`יצרנית` · `שכנות מבשלות`/`מהמטבח של השכן` · `marketplace` · `מגזין`. **Zero emoji** in testimonial copy (Emoji LOCK v2).

### Status

🕐 Guardrail only — no testimonial copy locked yet. Each published testimonial gets its own row here (quote · attribution · i18n key · speaker-approval date) when it goes live.

---

## Section 9 — /join landing (MEH-995, positioning-FINAL)

> **Source:** MEH-995 §positioning-FINAL (locked in-ticket after 5 design rounds) + Sapir-approved drafts (session 2026-07-07). /join applies existing brand rules — no new brand decision (BRAND.md §8 untouched by design). All keys under `join.*` + `seo.join.*` (he + en twins, MEH-978/840).

### Hero
| Field | Value |
|---|---|
| **Eyebrow** | `לבתי עסק מקומיים` — aligned with the approved footer tagline; zero partial-category |
| **H1** | `העסק שלכם. עמוד משלו.` — why-first, editorial through what-you-get |
| **Subhead** | `עמוד עם התמונות והסיפור שלכם, כל עסק נבחר אישית, ופנייה ישירה אליכם, בוואטסאפ או בערוץ שתבחרו — לקוחות מקומיים פוגשים את הסיפור שלכם.` (MEH-2305: the primary contact button is owner-selectable among 7 channels, `frontend/lib/contact-method.js:13-22`, so "direct WhatsApp contact" was not true for every business) — carries the softened editorial line; the discovery variant ("לקוחות שמחפשים בדיוק מה שאתם מכינים") is **forbidden** (marketplace framing) |
| **CTA** | `פותחים חנות` → `/register/producer` — the page's single CTA |
| **Trust hint** | `חינם להצטרף` — NOT "חינם לעולם"; zero premium mention anywhere on the page (MEH-617 model undecided) |
| **i18n keys** | `join.eyebrow` · `join.h1` · `join.subhead` · `join.cta` · `join.trust_hint` |
| **Status** | ⏳ MEH-995 |

### How it works (3 steps)
| Step | Title | Body | Derived from |
|---|---|---|---|
| 01 | `נרשמים` | `טופס קצר על העסק ופרטי קשר. כ־3 דקות. את התמונות מעלים אחר כך, מלוח הבקרה.` | MEH-2185 duration lock · MEH-2305 (no photos in the form) |
| 02 | `בדיקה לפני עלייה` (MEH-4321) | `הצוות שלנו עובר על העסק והסיפור, ואם צריך יוצר קשר להיכרות קצרה.` (MEH-2305, 24.10 — no unconditional call promise) | MEH-994 after_body |
| 03 | `העמוד עולה` | `בלוח הבקרה מוסיפים תמונה, מוצר אחד ואימות טלפון, ולוחצים «שליחה לבדיקה». תוך עד 3 ימי עסקים העסק שלכם באתר.` (MEH-2799, #4123; was `תוך עד 3 ימי עסקים מהשליחה לבדיקה, העסק שלכם מופיע באתר.`) | MEH-2305 — the 3-business-day clock starts at «שליחה לבדיקה» |
| 04 (removed 26/12, MEH-4821) | `לקוחות פונים ישירות` | `כפתור WhatsApp בעמוד פותח שיחה ישירה אתכם. הקשר והתשלום — ביניכם ובין הלקוחות בלבד.` | MEH-1003 neutral no-fees copy (avoids forbidden "מתווכים") |

Keys: `join.how.*`. Link out: `לתהליך הקבלה המלא` → `/about/process`.

### Checklist / card / FAQ teaser
| Field | Value |
|---|---|
| **Checklist** | mirrors the MEH-994 pre-flight items verbatim (`join.prepare.*`) — keep the two surfaces in sync on any copy change |
| **Card title** | 🗑️ RETIRED in MEH-2799 (#4123) — the card duplicated step 2 and left the page with its keys. Was `כל בית עסק עובר היכרות אישית` (MEH-2305, was `…שיחה אישית`) — positive framing; definition-by-negation ("לא בירוקרטיה") is **forbidden** |
| **Card body** | `כל בית עסק במהמקור עובר היכרות אישית — זהות, סיפור, ולפעמים גם שיחה. כך כל עמוד באתר נשאר אמין ואישי.` — extends the approved `success.tier_trust` |
| **FAQ Q/A** | `כמה זה עולה?` → `חינם להצטרף ולהופיע. אין עמלות על עסקאות.` (MEH-2799, 07/11: «— לעולם» removed here and on /about/for-businesses — ADR-030 §5) — the no-fees promise lives HERE (Etsy pattern), never in the headline. Link: `לכל השאלות` → `/about/for-businesses` |
| **Status** | ⏳ MEH-995 |

### Testimonial slot — 🗑️ RETIRED in MEH-2799 (#4123): the slot and its keys left the page. Real social proof gets its own card when it exists (Section 8 guardrail applies)
The slot renders a self-describing placeholder (`join.testimonial.*`): `כאן תופיע עדות אמיתית של בעלת עסק — מילה במילה, באישורה.` + eyebrow `בקרוב — עדות ראשונה`. **Do NOT replace with invented business copy** — the real quote arrives via Template 10 verbatim intake (MEH-931) pre-launch and gets its own Section-8 row.

### /join v2 — the approved 07/11 design (MEH-2799) — ✅ #4123

> **Source:** the MEH-2799 handoff package, `SPEC.md` §4–§5 + `design/copy-in-order.txt` (Sapir approved the design 07/11: «מאשרת את העיצוב מהמם»). Hebrew is verbatim from those two files. The rows above in this section stay the record of what is **live** until PR 3 merges; they are then updated to the strings below and this block's status flips to ✅. Keys marked *(new)* are proposed names; PR 3's body carries the final key | old | new table. Pattern pointer: BRAND.md §6 row "Join page: feature groups …".
>
> **Channel-neutral rule (SPEC §5):** the contact button is never described as WhatsApp-only. WhatsApp is named only where it is literally WhatsApp (the prefill message, the WhatsApp group).

#### Sapir's word-for-word decisions (07/11)

| # | String | Where |
|---|---|---|
| 1 | `עסק לדוגמה` | ✅ approved — HTML corner label on every group clip and on both videos (not burned into the media) |
| 2 | `קניות קבוצתיות, סדנאות, מתכונים והטבות.` | ✅ approved — `business_features.groups.return.card_line_no_rescue` — the «שיחזרו לקנות» card line while the rescue-bags flag is off (it is off in production as of 07/11: `/rescue` → 404) |
| 3 | The English twins | `en.json` — plain translations; Sapir reviews them in #4123 |

#### Changed strings (existing keys)

| Key | Old | New |
|---|---|---|
| `business_features.items.product_wa.label` | `כפתור "שאלו על המוצר בוואטסאפ" בכל מוצר` | `כפתור "שאלו על המוצר" בכל מוצר, בערוץ שבחרתם` |
| `business_features.total_line` | `{count} כלים בשש קטגוריות. כולם בחינם.` | `{count} כלים, כולם בחינם. לחצו על כרטיס לכל הכלים שלו.` — `{count}` from `countVisibleBusinessFeatures()`, shown **once** under the features heading, never per panel. `note_line` keeps its key (registry test) and is not rendered. |
| `join.how.step3_text` | `תוך עד 3 ימי עסקים מהשליחה לבדיקה, העסק שלכם מופיע באתר.` | `בלוח הבקרה מוסיפים תמונה, מוצר אחד ואימות טלפון, ולוחצים «שליחה לבדיקה». תוך עד 3 ימי עסקים העסק שלכם באתר.` |
| `join.faq.a_cost` | `חינם להצטרף ולהופיע. אין עמלות על עסקאות — לעולם.` | `חינם להצטרף ולהופיע. אין עמלות על עסקאות.` — **Sapir, 07/11 (later the same day):** «— לעולם» removed. This reverses her earlier keep-it call; ADR-030 §5 was rewritten the same evening: «לעולם» is allowed only in the zero-fee promise and no surface is required to use it. |

#### New page strings (in page order)

| Proposed key | he |
|---|---|
| hero photo alt | `ארגזים של פירות וירקות טריים` — **not shipped**: `EditorialPhoto` deliberately carries no alt (decorative, MEH-2597), and the prop is outside #4123's scope. Follow-up if wanted. |
| `join.draft.title` *(new)* | `אין זמן למלא טפסים? נפתח לכם חנות אונליין במהמקור` |
| `join.draft.body` *(new)* | `שלחו לנו קישור לאינסטגרם, לגוגל מפות או לאתר שכבר יש לכם. נבנה לכם חנות אונליין עם המוצרים, בכתובת ⁦mehamakor.co.il/שם-העסק⁩, ותקבלו קישור אישי לבדוק, לתקן ולאשר. שום דבר לא מתפרסם בלי האישור שלכם.` |
| `join.draft.cta` *(new)* | `כתבו לנו` |
| `join.video.eyebrow` *(removed 24/12/2026, MEH-4467)* | `סרטון קצר` |
| `join.video.heading` *(new)* | `חנות של בית עסק, בטלפון` |
| `join.video.aria` *(new)* | `סרטון: ככה נראית חנות של בית עסק במהמקור` |
| `join.video.real_pages_link` *(MEH-4619, chosen 11/12)* | `לראות אתרים אמיתיים של בתי עסק` |
| `join.features.eyebrow` *(new)* | `מה מקבלים` |
| `join.features.heading` *(new)* | `ממלאים פרטים פעם אחת. האתר עובד בשבילכם.` |
| `join.features.shelf_aria` *(new)* | `החלקים` |
| `join.features.more` *(new)* | `כל {n} הכלים` — phone only; `{n}` = visible items in that group |
| `join.features.panel_hint` *(new)* | `הכלים בחלק הזה מוצגים למטה` |
| `join.features.pause` *(new)* | `עצירת הסרטון` |
| `join.features.play` *(new)* | `הפעלת הסרטון` |
| `join.features.sample_label` *(new)* | `עסק לדוגמה` — see approval item 1 |
| toggletip trigger | `מה זה?` — reuses `whats_this.trigger` (identical text) |
| `join.features.media_alt.page` *(new)* | `העמוד של מאפיית רוח השדה בטלפון` |
| `join.features.media_alt.found` *(new)* | `המפה באתר, ממוקדת על זכרון יעקב, עם הסיכה של בית העסק` |
| `join.features.media_alt.contact` *(new)* | `בדיקת משלוח לעיר ונקודות איסוף` |
| `join.features.media_alt.return` *(new)* | `עמוד קנייה קבוצתית` |
| `join.features.media_alt.trust` *(new)* | `ביקורות בעמוד בית העסק` |
| `join.features.media_alt.insights` *(new)* | `לוח הבקרה: גרף צפיות וערים מובילות` |
| `join.how.signup_video_aria` *(new; removed with the video by MEH-4024)* | `סרטון: ככה נרשמים` |
| `join.faq.heading` *(new)* | `מה שבתי עסק שואלים` |
| `join.faq.q_google` *(new)* | `במה זה שונה מגוגל ומאינסטגרם?` |
| `join.faq.a_google` *(new)* | `גוגל טוב כדי שימצאו אתכם בחיפוש, ושווה להמשיך להשתמש בו. כאן יש לכם עמוד משלכם בסגנון כתבה, כפתור פנייה בערוץ שבחרתם (בוואטסאפ גם עם הודעה מוכנה), וביקורות רק ממי שפנה אליכם. ואפשר לשים את הקישור לעמוד במהמקור גם בפרופיל שלכם בגוגל. את האינסטגרם ממשיכים כרגיל ומקשרים אליו מהעמוד, וכאן הלקוח רואה גם מחירים, אזורי משלוח ושעות בלי לשאול.` |
| `join.faq.q_revenue` *(new)* | `אם הכול חינם, איך אתם מרוויחים?` |
| `join.faq.a_revenue` *(new)* | `כרגע לא מרוויחים. בעתיד ההכנסה תגיע ממנוי משודרג שבתי עסק יבחרו בו מרצון. לא מעמלות ולא ממכירת מקום בראש הרשימה.` — first premium mention on /join; consistent with ADR-027/ADR-030 (premium = tools only, never ranking). The older "zero premium mention anywhere on the page" note in the Hero row above predates ADR-027. |
| `join.faq.q_customers` *(new)* | `מי מקבל את הלקוחות?` |
| `join.faq.a_customers` *(new)* | `אתם. כל פנייה מגיעה ישירות אליכם, והקשר נשאר שלכם גם אם תחליטו לעזוב.` |
| `join.closing.heading` *(new)* | `מוסיפים עכשיו את בתי העסק הראשונים` |
| `join.closing.line` *(new)* | `עמוד אחד עם כל הפרטים, והלקוח פונה ישירות אליכם.` |
| closing button | `פותחים חנות` — reuses `join.cta` |
| `join.meta_line` *(new)* | `חינם · כ-5 דקות · עולה תוך עד 3 ימי עסקים` — closing band (the sticky bar has `join.sticky_line` since 27/12, MEH-4821) |
| `join.closing.question` *(new)* | `שאלה לפני?` + link `כתבו לנו` (reuses `join.draft.cta`) |
| sticky bar button | `פותחים חנות` — reuses `join.cta` |

Unchanged and reused as-is: `join.eyebrow` · `join.h1` · `join.subhead` · `join.cta` · `join.trust_hint` · `join.how.*` (except step 3) · `join.prepare.*` · `join.faq.eyebrow` (removed 24/12/2026, MEH-4467) · `join.faq.q_cost` · `join.faq.all_link` · `business_features.groups.{g}.label` / `.lead`.

**Removed from the page and from he/en in #4123** (grep-before-delete: only `join/page.js` read them): `join.card.*` (the duplicate «כל בית עסק עובר היכרות אישית» card) · `join.testimonial.*` (already render-gated off, MEH-2419) · the per-panel total line.

#### Group cards — `business_features.groups.{g}.card_title` / `.card_line` *(new)*

| g | card_title | card_line |
|---|---|---|
| page | `חנות אונליין משלכם` | `תמונות, סיפור, מוצרים ומחירים. ואם אין זמן, נכין לכם את החנות.` |
| found | `שימצאו אתכם` | `במפה, בחיפוש לפי עיר ותזונה, ובגוגל.` |
| contact | `שיפנו אליכם` | `פנייה בלחיצה, בערוץ שבחרתם. בדיקת משלוח לעיר של הלקוח.` |
| return | `שיחזרו לקנות` | `קניות קבוצתיות, סדנאות, מתכונים, הטבות וסלי הפתעה.` · flag off → `card_line_no_rescue` (approval item 2) |
| trust | `שיסמכו עליכם` | `תג מאומת, ביקורות רק ממי שפנה אליכם, ואתם מגיבים.` |
| insights | `תדעו מה עובד` | `צפיות, לחיצות על כפתור הפנייה, ומאילו ערים מגיעים. הכול מהטלפון.` |

#### Tiles — `business_features.items.{id}.tile_title` / `.tile_line` *(new)*, 4 per group, in this order

| group | id | Phosphor icon | tile_title | tile_line |
|---|---|---|---|---|
| page | gallery_story | Image | `גלריה וסיפור` | `תמונות, "אודות" ו"מאחורי העסק"` |
| page | product_details | Tag | `מוצרים` | `עם מחיר, רכיבים ואלרגנים` |
| page | hours | Clock | `שעות` | `פתיחה, הזמנה וחגים` |
| page | draft_claim | PencilSimple | `אתר מוכן` | `אנחנו כותבים, אתם מאשרים` |
| found | vanity_link | LinkSimple | `קישור קצר` | `לאינסטגרם ולוואטסאפ` |
| found | discovery | MapPin | `במפה ובחיפוש` | `לפי עיר, תזונה ובדף הבית` |
| found | share_cards | ShareNetwork | `כרטיסים לשיתוף` | `לסטורי ולביקורות` |
| found | qr_code | QrCode | `קוד QR` | `להדפסה, לדלפק או לדוכן` |
| contact | primary_cta | ChatCircleText | `כפתור פנייה` | `וואטסאפ, טלפון או אתר, לפי הבחירה שלכם` |
| contact | wa_prefill | PaperPlaneTilt | `הודעה מוכנה` | `בוואטסאפ: "הגעתי דרך מהמקור"` |
| contact | delivery_checker | Truck | `בדיקת משלוח` | `"יש משלוח אליי?"` |
| contact | nav_buttons | NavigationArrow | `ניווט לאיסוף` | `Waze ו-Google Maps` |
| return | group_buys | UsersThree | `קניות קבוצתיות` | `כמה לקוחות מזמינים יחד, במחיר נמוך יותר` |
| return | events | CalendarBlank | `אירועים וסדנאות` | `עם הרשמה באתר` |
| return | recipes | CookingPot | `מתכונים` | `כל מתכון בעמוד משלו, שמקשר אליכם` |
| return | rescue_bags | ShoppingBagOpen | `סלי הפתעה` | `למה שנשאר בסוף היום, במחיר מוזל` — flag-gated: off → «שיחזרו לקנות» shows 3 tiles |
| trust | verified_badge | ShieldCheck | `תג מאומת` | `אחרי בדיקה ידנית של הרישיון` |
| trust | kashrut_verified | Certificate | `כשרות מאומתת` | `אחרי שהתעודה נבדקה` |
| trust | editor_pick | Medal | `בחירת העורכות` | `לא עומדת למכירה` |
| trust | reviews_contacted | Star | `ביקורות אמיתיות` | `רק ממי שפנה, ואתם מגיבים` |
| insights | views | Eye | `צפיות` | `ל-7 ימים, 30 יום או מההתחלה` |
| insights | contact_clicks | CursorClick | `לחיצות` | `וואטסאפ, טלפון ואתר` |
| insights | top_cities | MapPin | `ערים` | `מאיפה מגיעים המבקרים` |
| insights | demand_cities | TrendUp | `ביקוש חדש` | `ערים שעוד אין אליהן משלוח` |

### /join copy wave — 08/11 (MEH-2841)

> **Source:** Sapir approved every Hebrew string below word-for-word on 08/11. **Why this wave:** businesses answer enquiries and do not register. These changes move the two answers that matter most for them — there is no commission, and the price is theirs — to the top of the page, and add the objection that kept coming back in Topaz's calls («it's one more place to keep updated»). Commission is a known fear: per ynet (03/2019) group-buy organisers take 10%–15%. Neutral plural per ADR-014.

#### Changed strings (existing keys)

| Key | Old | New | Why |
|---|---|---|---|
| `join.trust_hint` | `חינם להצטרף` | `חינם, בלי עמלות` | «בלי עמלות» lived only in the answer to «כמה זה עולה?», far down the page. It now sits next to the button. |
| `join.meta_line` | `חינם · כ-5 דקות · עולה תוך עד 3 ימי עסקים` | `חינם · בלי עמלות · כ-5 דקות · עולה תוך עד 3 ימי עסקים` | Same reason. One key, two surfaces — the closing band and the sticky bar (no code change). |
| `join.subhead` | `עמוד עם התמונות והסיפור שלכם, כל עסק נבחר אישית, ופנייה ישירה אליכם, בוואטסאפ או בערוץ שתבחרו — לקוחות מקומיים פוגשים את הסיפור שלכם.` | `עמוד עם התמונות והסיפור שלכם, ולקוחות מקומיים פונים אליכם ישירות, בערוץ שתבחרו.` | «הסיפור שלכם» appeared twice in one sentence, and the line was long for a phone. Channel-neutral rule kept (SPEC §5): the channel is named, WhatsApp is not. |
| `join.closing.line` | `עמוד אחד עם כל הפרטים, והלקוח פונה ישירות אליכם.` | `קישור אחד עם כל מה שצריך לדעת עליכם: לביו באינסטגרם, לסטטוס בוואטסאפ, ולכל מי ששואל.` | Says what the page is *for* — somewhere to point people — instead of restating the subhead. WhatsApp and Instagram are named because they are literally those surfaces. |

#### New keys

| Key | he | Where |
|---|---|---|
| `join.faq.q_price` | `מי קובע את המחיר?` | FAQ, position 2 |
| `join.faq.a_price` | `אתם. המחיר בעמוד הוא שלכם, ואנחנו לא לוקחים אחוז מאף מכירה.` | |
| `join.faq.q_updates` | `זה עוד מקום שצריך לעדכן?` | FAQ, position 4 |
| `join.faq.a_updates` | `כמעט לא. אין באתר הזמנות ואין מלאי, אז כשמשהו נגמר הלקוחות פשוט שואלים אתכם. מעדכנים רק כשמשהו קבוע משתנה.` | |

**FAQ order is now** `["cost", "price", "google", "updates", "revenue", "customers"]` (`join/page.js`): cost and price first because they are the two questions that stop a registration, then discovery, then the update objection.

English twins land in `en.json` in the same PR (parity guard, MEH-978/840).

## Section 10 — /share "שתפו את מהמקור" (MEH-1160)

> **Source:** MEH-1160 in-ticket Hebrew copy draft (dispatched 13/07/2026), shipped as drafted — no rewording needed. Share only, zero donation/payment copy (MEH-1159 track is separate). All keys under `share_page.*` + `seo.share.*` (he + en twins, MEH-978/840). Voice per ADR-024: functional UI = gender-neutral plural; intro narrative = brand-we.

| Field | Value |
|---|---|
| **H1** | `שתפו את מהמקור` |
| **Intro** | `מהמקור גדל מפה לאוזן. כל שיתוף עוזר לעוד קוראת לגלות בתי עסק שנבדקו אישית — ולעוד בעלת עסק למצוא את הבית שלה.` |
| **WhatsApp** | `שתפו בוואטסאפ` |
| **Copy** | `העתיקו קישור` · Toast: `הקישור הועתק` |
| **Native** | `עוד דרכים לשתף` |
| **Email** | `שתפו במייל` · Subject: `מכירים את מהמקור?` |
| **Prefilled message (WA + email body)** | `הכירו את מהמקור, בתי עסק מקומיים לאוכל, כל אחד נבדק לפני שעלה. שווה הצצה: {url}` (MEH-4321, Sapir 05/12; was «כולם עברו היכרות אישית») — `{url}` = site root (`SITE_URL`). _MEH-1170: dropped "מגזין" (forbidden in UI surfaces) + "נבדקו אישית" over-claim → "עברו היכרות אישית" (ADR-022 / MEH-758 locked language)._ |
| **Footer link** | `שתפו את מהמקור` (`share_page.footer_link`) |
| **seo.share.title** | `שתפו את מהמקור` (MEH-4124, was `ספרו עלינו`; MEH-2853: the brand comes from the layout template — was `ספרו עלינו — מהמקור`) |
| **seo.share.description** | `עזרו לעוד אנשים לגלות בתי עסק מקומיים שנבדקו אישית — שתפו את מהמקור.` |
| **Status** | ✅ MEH-1160 |

## Section 11 — /about/why-local "למה מקומי?" (MEH-1289)

> **Source:** MEH-1289 locked copy (Sapir, 17/07/2026) — shipped verbatim, no rewording. Reader-facing editorial page (magazine prose, no bullets). All keys under `about_why_local.*` (he + en twins, MEH-978/840). Voice per ADR-024. Two external sources cited as live links; the "מחקר בריטי של New Economics Foundation" phrase links inline. No licensing/verification claims (legal-gated, MEH-1285 follow-up).

| Field | Value |
|---|---|
| **H1** | `למה מקומי?` |
| **Intro** | `"מקומי" זה דבר פשוט. אוכל שגדל, נאפה או נעשה קרוב לבית. בעונה שלו. מאנשים עם שם ופנים, לא ממערכות. הנה חמש סיבות טובות לבחור בו — ובסוף, איך מוצאים אותו.` |
| **H2 — טעם של עכשיו** | `יש הבדל בין עגבנייה שנקטפה הבוקר במושב הסמוך, לבין עגבנייה שנקטפה ירוקה כדי שתשרוד שבועיים בדרכים. אחת הבשילה בשמש, השנייה במחסן — ומרגישים את זה כבר בביס הראשון. ויש עוד סיבה, מפתיעה: הזן. רשתות שיווק מוכרות זנים שנבחרו כי הם שורדים משלוח ונראים טוב על המדף; מגדל מקומי בוחר זן בגלל הטעם. לפעמים זה פשוט לא אותו פרי.` |
| **H2 — הכסף נשאר קרוב** | `שקל שמוציאים אצל בית עסק מקומי ממשיך להסתובב באזור: הופך למשכורת, לקנייה אצל ספק מהמושב ליד, לערב בעסק אחר קרוב. שקל שהולך לרשת גדולה — רובו עוזב. מחקר בריטי של New Economics Foundation מצא שסלי ירקות מעסקים מקומיים השאירו לכלכלה המקומית בערך כפליים לעומת קנייה ברשתות.` — the phrase `מחקר בריטי של New Economics Foundation` links to `https://www.sustainweb.org/blogs/jul25-what-is-local-food/` (target=_blank rel=noopener). |
| **H2 — הוגנות למי שעושה את העבודה** | `בלי מתווכים ובלי עמלות, הכסף מגיע למי שגידל, אפה, בישל או יצר — לא למי שעמד באמצע.` |
| **H2 — לדעת מאיפה זה בא** | `לאוכל מקומי יש כתובת ויש שם. אפשר לשאול מי גידל, איך ומתי — ולקבל תשובה מבן אדם, לא ממדבקה. עם הזמן זה הופך להיכרות: מי שמוכר לכם כבר יודע מה אתם אוהבים, ויגיד לכם מתי זה חוזר. הידיעה הזאת היא סוג של שקט.` |
| **H2 — טוב לסביבה, טוב לכולנו** | `פחות קילומטרים בדרך, פחות אריזות, פחות ימים בקירור. ומשהו שקל לשכוח: אזור שיודע להאכיל את עצמו הוא אזור חזק יותר — בכל מצב.` |
| **H2 — איפה מתחילים** | `בשביל זה מהמקור קיים: מקום אחד שמרכז בתי עסק מקומיים — כל אחד נבחר ואושר ידנית, לכל אחד עמוד עם הסיפור שלו, והקשר איתו ישיר. בלי עמלות, בלי מתווכים.` |
| **CTA** | `גלו בתי עסק באזור שלכם` → `/producers` (locale-aware) |
| **Sources line** | `מקורות: Sustain UK — What is local food and why does it matter? (2025) · CollectiveCrop — Fresh-Picked vs Supermarket Produce (2026)` — both titles are live links: Sustain → `https://www.sustainweb.org/blogs/jul25-what-is-local-food/`; CollectiveCrop → `https://collectivecrop.com/guides/fresh-picked-vs-supermarket-produce-does-it-matter` |
| **Status** | ✅ MEH-1289 |

## Section 12 — Producer-page directory disclaimer, plain-language rewrite (MEH-1548)

> **Status: ✅ APPROVED — Sapir picked variant A (26/07). Shipped verbatim; see "Final locked copy" below.**
> Surface: `components/DirectoryDisclaimer.jsx`, mounted once at
> `app/[locale]/producer/[id]/components/ProducerSections.jsx:522` (producer detail page only;
> home-product surfaces were deferred under MEH-543). Renders as
> `[BRAND_NAME] + brand_is_prefix + directory_only + prices_set_by_businesses`.
>
> **Why:** QA 26/07 — "מה זאת אומרת מדריך??". The word "מדריך" is the legal positioning
> (an editorial guide, not a marketplace), but it is not everyday Hebrew, and if the founder
> re-reads it twice a consumer will not read it at all. The **substance does not change** —
> only the wording spreads out, with the full legal weight staying on `/terms`
> (layered disclosure).

### Current copy (verbatim, unchanged on staging)

| Field | Value |
|---|---|
| **he (rendered)** | `מהמקור הוא מדריך בלבד. האחריות על הפריטים והרישוי חלה על בית העסק בלבד. המחירים נקבעים על ידי בתי העסק.` |
| **en (rendered)** | `מהמקור presents business information only. The business bears full responsibility for items and licensing. Prices are set by the businesses themselves.` |
| **i18n keys** | `directory.disclaimer.brand_is_prefix` · `.directory_only` · `.prices_set_by_businesses` |

### Proposed variants — line 1 (pick ONE, or edit)

Every variant is derived from existing `/terms` wording; **no new legal claim is introduced**
and the declared verification scope is **not** widened (over-claim guard):
`terms.sections.service` ("מציגה מידע בלבד: היא אינה מוכרת מוצרים, אינה צד לעסקה… כל עסקה נעשית
ישירות בין המוכרת לקונה"), `terms.sections.responsibility` ("כל מוצר… באחריות המוכרת בלבד"),
`terms.sections.licensing` ("האחריות לציות חלה על המוכרת בלבד").

| # | he | en twin |
|---|---|---|
| **A** — closest to `/terms` §1 | `מהמקור מציגה בתי עסק — לא מוכרת ולא צד לעסקה. הקנייה נעשית ישירות מול בית העסק, והאחריות על המוצרים, על הרישוי ועל המחירים היא שלו.` | `Mehamakor lists businesses — it is not the seller and not a party to the sale. You buy directly from the business, which sets its prices and is responsible for its products and licensing.` |
| **B** — shortest | `מהמקור מציגה בתי עסק ואינה מוכרת. הקנייה, המחירים והאחריות על המוצרים ועל הרישוי — ישירות מול בית העסק.` | `Mehamakor lists businesses and does not sell. Purchases, prices, and responsibility for products and licensing sit with the business.` |
| **C** — reader-facing "you" (ADR-024 voice) | `אנחנו מציגות כאן בתי עסק, לא מוכרות. את קונה ישירות מבית העסק — הוא קובע את המחיר ואחראי על המוצרים ועל הרישוי.` | `We list businesses here — we don't sell. You buy directly from the business, which sets its prices and is responsible for its products and licensing.` |

### Proposed line 2 — link to the full terms (all variants)

| Field | Value |
|---|---|
| **he** | `לפרטים המלאים — תנאי השימוש` → `/terms` |
| **en** | `Full details — Terms of Use` → `/terms` |

### Final locked copy (variant A — approved 26/07, shipped)

| Field | Value |
|---|---|
| **he (rendered)** | `מהמקור מציגה בתי עסק — לא מוכרת ולא צד לעסקה. הקנייה נעשית ישירות מול בית העסק, והאחריות על המוצרים, על הרישוי ועל המחירים היא שלו.` + link `לפרטים המלאים — תנאי השימוש` → `/terms` |
| **en (rendered)** | `מהמקור lists businesses — it is not the seller and not a party to the sale. You buy directly from the business, which is responsible for its products, its licensing, and its prices.` + link `Full details — Terms of Use` → `/terms` |
| **i18n keys** | `directory.disclaimer.body` · `.terms_link` |
| **Status** | ✅ MEH-1548 |

`BRAND_NAME` is still rendered separately in semibold by the component, so each `body` value
starts mid-sentence — that is deliberate, not a truncation.

**Key structure changed 3 → 2.** `brand_is_prefix` / `directory_only` /
`prices_set_by_businesses` were retired: variant A carries the price clause inline
("ועל המחירים"), so a separate prices sentence would have repeated it. `DirectoryDisclaimer.jsx`
was the only consumer of all three (grep-verified), so nothing else needed touching.

### Notes on the decision

- All three candidates dropped "מדריך" and instead said plainly what the platform **does**
  ("מציגה בתי עסק"); A was chosen as the one that tracks `/terms` §1 most literally.
- The three facts the old line carried are all preserved: not the seller, responsibility for
  products + licensing sits with the business, and the business sets prices.
- **Still open:** this wording joins the agenda for the pending lawyer review of the
  terms/privacy documents before it is treated as finally settled legal copy. Approval here is
  a product/copy approval, not a legal sign-off.

---

## Section 13 — `/en` search-locale notice (MEH-1812)

Approved verbatim by Sapir on 2026-08-02. Recorded here **before** the component is
built — the card's DoD makes this Phase 1 and the banner Phase 2, so the brand book
precedes the code rather than documenting it after the fact.

### Notice — `/en` search surfaces

| Field | Value |
|---|---|
| **Current** | `Business and product names are in Hebrew. In English you can search for a town, or for words like honey or bread.` |
| **Until 23/12/2026** | `Business listings are in Hebrew — searching in English returns no results.` Changed with MEH-3637: a town typed in English («Haifa») is now found, and common food words were already read since MEH-4095, so the old sentence was no longer true. |
| **i18n key** | `en.json` only — key assigned in Phase 2 |
| **Status** | 🕐 Pending — watch MEH-1812 Phase 2 |
| **Why** | States the gap instead of working around it. Renders **before** the visitor types, so it is a warning rather than a zero-result post-mortem. |

### CTA — switch back to Hebrew

| Field | Value |
|---|---|
| **Current** | `Switch to Hebrew` |
| **i18n key** | `en.json` only — key assigned in Phase 2 |
| **Status** | 🕐 Pending — watch MEH-1812 Phase 2 |
| **Why** | One-click exit. Links to the `/he` equivalent of the **current** path, not the homepage — a visitor on a deep `/en` page lands on its `/he` twin. |

### Notes on the decision

- **The problem is measured, not assumed.** Every English query returned `0` across
  `/search`, `/producers?q=`, and city autocomplete, while the Hebrew controls returned
  results against the same endpoints. That control is what proves the endpoint is alive
  and the database populated — the zeros are a locale gap, not a broken search.
- **Transliteration was rejected for lack of raw material, not for effort.** Zero of 12
  business names, zero of 11 cities, and zero of 18 categories carry a single Latin
  character, and the repo ships no transliteration engine or Postgres extension to do it
  with. Even a perfect match would have rendered the Hebrew DB string under English
  section headings.
- **A rejected alternative worth keeping**, because its flaw is the instructive part:
  *"Search works in Hebrew"* is ambiguous. It can be read as "you may type Hebrew here"
  (true) or as "search works — just not for you". The locked wording names the gap, which
  is what turns a trap into a statement.
- **Consistent with `Hebrew First`** (brand value 7): the finding is not that the value is
  wrong but that `/en` already departs from it — a toggle exists with a search behind it
  that does not work. The notice makes that visible.
- **Not the complete fix, and recorded as such.** USWDS's guidance is that a full language
  selector over partially-translated content is the wrong component to begin with. This
  banner is the pragmatic correction; revisiting the selector itself is post-launch.

---

## Section 14 — Producer-page «שעות» section (MEH-2803)

One hours section on the business page, each set under its own label (Google
Business Profile «More hours» pattern). Replaces «מתי מקבלים הזמנות» + the
unlabelled store-hours card under «הגעה ומיקום», which read as the same fact
twice. Neutral Hebrew (BRAND.md §9) — no gendered verb.

| Key | he | en | Where it appears |
|---|---|---|---|
| `producer.detail.hours.heading` | `שעות` | `Hours` | Section heading, where «מתי מקבלים הזמנות» was |
| `producer.detail.hours.label_orders` | `מקבלים הזמנות` | `Taking orders` | Label over the order-window set |
| `producer.detail.hours.label_visit` | `פתוח למבקרים` | `Open to visitors` | Label over the store-hours set |
| `producer.detail.hours.label_both` | `הזמנות וביקור במקום` | `Orders and visits` | The ONE label when both sets parse and match day by day |

**Status:** ⏳ PR open — watch MEH-2803.

**Retired with it:** `producer.detail.order_window.schedule_subtitle`
(«הימים והשעות שבהם בית העסק מקבל הזמנות») — it restated the heading directly
above it.

---

## Section 15 — Location opening hours: picker note (MEH-2805)

The location's «שעות» field is a day-row picker (MEH-2805), not free text. A
value saved before the switch that the parser cannot read is shown verbatim
above the rows, and is not overwritten until the owner saves her own choice.

| Key | he | en | Where it appears |
|---|---|---|---|
| `settings.locations.form.hours_unreadable` | `השעות שנשמרו: {value} — כדאי לבחור אותן מחדש למטה` | `Saved hours: {value} — please pick them again below` | Owner dashboard → מיקומים → edit a location, above the day rows, only when the stored hours are unreadable |

Day names, «סגור» and the range controls reuse existing keys
(`opening_hours.weekdays.*`, `opening_hours.closed_day`,
`dashboard.producer.order_window.{from_label,to_label,add_range,remove_range,invalid_range,invalid_overlap}`).
The order-window day toggle copy («מקבלים הזמנות ביום זה» / «לא מקבלים הזמנות»)
is NOT reused — it is about orders, not opening hours.

**Status:** ⏳ PR open — watch MEH-2805.

**Retired with it:** `settings.locations.form.hours_placeholder`
(«למשל: ימים א׳–ה׳, 9:00–17:00») — it invited exactly the free-text format the
picker replaces, and is unused once the text field is gone. The admin
ProducerForm's own `opening_hours_placeholder` went the same way (MEH-4467):
that form uses this picker too.
## Section 16 — Home trust band: the sentence + a count line from 25; «כניסה חופשית» (MEH-2804)

The three-column fact row (`home.trust.col_*`, #4143) was rejected 07/11 and its
four keys are removed. The band is `home.trust.lead` at every count; from
`TRUST_COUNT_THRESHOLD` (25) one quiet line is added under it. Below 25 there is
no number (MEH-521). The count line reuses the MEH-524-approved wording.

| Key | he | en | Where it appears |
|---|---|---|---|
| `home.trust.lead` | `בלי מתווך באמצע · איסוף עצמי או משלוח, ישירות מבית העסק` | `No middleman in between · pickup or delivery, straight from the business` | Home trust band, always (unchanged) |
| `home.trust.count_line` | `<num>{count}</num> בתי עסק שהצטרפו עד היום` | `<num>{count}</num> businesses joined so far` | Home trust band, under the sentence, ≥ 25 only |

**«חינם» → «כניסה חופשית»** (en `Free entry`) for the event/experience price only:
`home.events.free`, `producer.detail.sections.events.free`, `events.list.free`,
`events.detail.free`, `experiences.detail.free`. **Unchanged:**
`group_buys.delivery.free`, `admin.experiences.free`, DeliveryBlock pickup — those
say a delivery or a listing costs nothing, not that entry is free.

**Status:** price token + «כניסה חופשית» ✅ merged in #4143 (`1a9464fd`); the band as above in the MEH-2804 follow-up PR #4148.

---

## Section 17 — Location hours: where they appear (MEH-2819)

The dashboard field standard asks every field for a «where it appears» line.
The location hours picker (MEH-2805) shows one, chosen by the location's kind,
because the hours really appear in a different place for each:

| Key | he | en | When |
|---|---|---|---|
| `settings.locations.form.hours_where_primary` | `מופיעות בעמוד העסק, בסקשן «שעות»` | `Shown on your business page, in the «Hours» section` | The primary location (`resolveStoreHours`) |
| `settings.locations.form.hours_where_pickup` | `מופיעות בעמוד העסק ליד הנקודה, תחת «איסוף עצמי»` | `Shown on your business page next to this point, under «Self pickup»` | A pickup point or market stall that is not primary (DeliveryBlock `PickupRow`) |
| `settings.locations.form.hours_where_map` | `מופיעות בעמוד העסק, בחלון של הנקודה במפה` | `Shown on your business page, in this point's map popup` | Any other non-primary point (MiniMap popup) |

Approved by Sapir 07/11 («תעשה מה שאתה חושב»). Neutral Hebrew — plural
passive («מופיעות»), no addressed verb.

**Status:** ✅ Merged to staging — PR #4144 (`85cfe44f`).

### MEH-2833 — status pages: «בתי עסק» (approved by Sapir verbatim 08/11)
| # | Key | Before | After | Status |
|---|---|---|---|---|
| 1 | `errors.not_found.discover` | `גלו עסקים במפה` | `גלו בתי עסק במפה` | ✅ PR 9 (#4201) |
| 2 | `errors.producer_not_found.discover` | `גלו עסקים במפה` | `גלו בתי עסק במפה` | ✅ PR 9 (#4201) |

### MEH-2827 — content pages, neutral plural (approved by Sapir verbatim 08/11)
| # | Key | Before | After | Status |
|---|---|---|---|---|
| 1 | `about.biz_strip_lead` | `בעלת עסק?` | `יש לכם עסק?` | ✅ PR 1 (#4169) |
| 2 | `about.consumer.cta.heading` | `בנית עסק שמגיע לו בית? אנחנו רוצות להכיר.` | `בניתם עסק שמגיע לו בית? אנחנו רוצות להכיר.` | ✅ PR 1 (#4169) |
| 3 | `about_why_local.changes_1` | `מבית העסק, ישר אליך.` | `מבית העסק, ישר אליכם.` | ✅ PR 2 (#4172) |
| 4 | `nav.footer.brand_tagline` + 4 `seo.*` descriptions + `SITE_DESCRIPTION` | `…של העסק שלך…` | `…של העסק שלכם…` | ⏳ **not applied** — the line is LOCKED by ADR-011 (also BRAND.md, CONTEXT.md, `lib/constants.js`, guarded by `adr011-tagline.test.js`). Changing it amends the ADR; waiting for Sapir's call |
| 5 | `nav.footer.cta_pitch` | `יש לך עסק מזון מקומי?` | `יש לכם עסק מזון מקומי?` | ✅ PR 3 |
| 6 | `about.consumer.badges_link.label` (new) | — | `לכל התגים באתר` (en `All badges on the site`) | ✅ PR 1 (#4169) |
| 7 | `account.sheet.biz_cta` | `יש לך בית עסק?` | `יש לכם בית עסק?` | ✅ PR 3 |
| 8 | `recommend.subtitle` | `ספרו לנו עליו. אנחנו בודקים כל המלצה, פונים לבית העסק ומצרפים רק בתי עסק עם רישיון.` | `ספרו לנו עליו. אנחנו בודקות כל המלצה, פונות לבית העסק, ומצרפות רק בתי עסק שפועלים כדין.` | ✅ PR 4 (`seo.recommend.description` / `og_description` still carry the old sentence — not in the approved table, open for Sapir) |

### MEH-2832 — one contact form: guides footer (approved by Sapir verbatim 08/11)
Every «כתבו לנו» leads to /contact (with ?topic=); no Instagram as a support channel (the site footer keeps Instagram as social).
| # | Key | Before | After | Status |
|---|---|---|---|---|
| 1 | `guides.index.footer_prefix` (`footer_suffix` removed) | `יש שאלה שמדריך לא ענה עליה? כתבו לי באינסטגרם @meha_makor.` | `יש שאלה שהמדריכים לא ענו עליה? <link>כתבו לנו</link>` — the link → `/contact?topic=business` | ✅ PR 2 |

### MEH-2827 PR 9 — «קבוצות רכישה» everywhere (approved by Sapir verbatim 08/11)
Brand rule: BRAND.md §7. Mechanical replacement in every he.json string and every Hebrew user-facing backend string: «קבוצת רכש» → «קבוצת רכישה», «קבוצת הרכש» → «קבוצת הרכישה», «קבוצות רכש» → «קבוצות רכישה», «קבוצות הרכש» → «קבוצות הרכישה» (incl. ל/ב/ה prefixes). Reworded rows:
| # | Key | Before | After | Status |
|---|---|---|---|---|
| 9 | `producer.detail.sections.group_buys.heading` | `רכישות קבוצתיות פתוחות` | `קבוצות רכישה פתוחות` | ✅ PR 9 |
| 10 | `seo.group_buy.title_fallback` | `רכישה קבוצתית — מהמקור` | `קבוצת רכישה — מהמקור` | ✅ PR 9 |
| 11 | `seo.group_buy.description_fallback` | `רכישות קבוצתיות מבתי עסק מקומיים.` | `קבוצות רכישה מבתי עסק מקומיים.` | ✅ PR 9 |
| 12 | `business_features.items.group_buys.label` + `.tile_title` | `קניות קבוצתיות` | `קבוצות רכישה` | ✅ PR 9 (launch tier ב׳) |
| 13 | `business_features.groups.return.card_line` + `card_line_no_rescue` | `קניות קבוצתיות, סדנאות…` | `קבוצות רכישה, סדנאות…` (rest unchanged) | ✅ PR 9 (launch tier ב׳) |
| 14 | `join.features.media_alt.return` | `עמוד קנייה קבוצתית` | `עמוד קבוצת רכישה` | ✅ PR 9 |
| 15 | `business_features.items.email_alerts.label` | `…או קנייה קבוצתית שהתמלאה` | `…או קבוצת רכישה שהתמלאה` | ✅ PR 9 |
| 16 | demo seed title (staging only) | `רכישה קבוצתית: שק קמח כוסמין מלא` | `קבוצת רכישה: שק קמח כוסמין מלא` | ✅ PR 9 |
| 17 | `producer.detail.sections.group_buys.show_all` (new) | — | `הצגת כל קבוצות הרכישה` | ✅ PR 7 |

## Section 18 — SEO: page titles (MEH-2853)

> **Rule (approved by Sapir 08/11):** every search-result title is «{שם הדף} | מהמקור» (en «{page} | Mehamakor»). The brand is added by ONE template — `title.template` in `frontend/app/[locale]/layout.js` (`%s | מהמקור`, en `%s | Mehamakor`). Title strings never carry the brand, never twice, never after «—» / «-» / «·». Guarded by `frontend/__tests__/title-pattern.test.js`.

| Case | How the title is built |
|---|---|
| **Home** | Its own full title, `seo.site.title` — `מהמקור — בתי עסק מקומיים בתחום המזון, כולם במקום אחד`. Not run through the template: it is the layout's `title.default`. |
| **Every other page** | Returns its plain title (`seo.<page>.title`, `<ns>.meta_title`, `process.meta.title`…); the template adds « \| מהמקור». No `title.absolute` — except the brand-only title («מהמקור» alone) of a missing / gone business or organizer, which has no page part to put in the template. |
| **Entity pages** (business, event, experience, group buy, organizer, recipe) | The entity name (recipe: `{recipeTitle} \| {producerName}`); the template adds the brand. Fallbacks (`seo.event/experience/group_buy.title_fallback`) have no brand either. |
| **og:title / twitter:title** | Next.js does not apply the layout template to these. A page that sets its own `openGraph` adds « \| <brand>» with `buildEntityTitle(title, locale)` (`lib/i18n-seo.js`); the `og_title` strings carry no brand. The layout's `openGraph` / `twitter` carry **no title**, so a page without its own gets og:title from its own templated `<title>` and twitter:title from og:title. The home card is unchanged: `seo.site.title` = `og_title` = `twitter_title`. |
| **Left as they were — for Sapir** | `seo.about.title` / `og_title` («החזון שלנו — על מהמקור» / «About Mehamakor — our vision and values»): the brand is inside the words, not a suffix, so /about keeps `title.absolute` until reworded. og titles whose words already name the brand («צרו קשר עם מהמקור», «כניסה למהמקור», «הרשמה למהמקור», «שחזור/איפוס סיסמה במהמקור», «אימות כתובת אימייל במהמקור», «המועדפים שלי במהמקור») keep no « \| מהמקור» ending, so the brand is not said twice. |
| **Over 65 characters** | `/events` — he 68, en 83. Reported, not reworded. |

### MEH-2847 — «בישול» → «בישול ואפייה» (approved by Sapir verbatim 08/11)
The experience category whose data key is «בישול» is labelled «בישול ואפייה», the term the business directories use («קורסים וסדנאות בישול ואפייה»), instead of adding a ninth, overlapping category. The data key «בישול» is unchanged, so no migration.
| # | Key | Before | After | Status |
|---|---|---|---|---|
| 1 | `events.experience_categories.cooking` (the chip on /experiences) + `experiences.categories.cooking` (the experience create/edit form select, and the experience page) | `בישול` (en `Cooking`) | `בישול ואפייה` (en `Cooking & baking`) | ✅ MEH-2847 PR |

### MEH-1508 — milk/egg allergy sentence on the vegan badges (approved by Sapir verbatim 09/11)
Self-declared "vegan" is a dietary claim, not an allergen-safety claim (UK guidance), so the two vegan badges tell an allergic visitor to check with the business — the same shape as the gluten line (`producer.detail.header.gluten_facility.shared`). The vegetarian badges do not get it: vegetarian food includes milk and eggs. Labels unchanged (MEH-2677: «טבעוני» / «צמחוני»); the filter chip's ⓘ (`subtext`, its aria-label) unchanged.
| # | Key | Before | After | Status |
|---|---|---|---|---|
| 1 | `badges.vegan.tooltip` | `לעסק יש מוצרים טבעוניים מסומנים בקטלוג.` | `לעסק יש מוצרים טבעוניים מסומנים בקטלוג. אם יש אלרגיה לחלב או לביצים, כדאי לוודא ישירות מול בית העסק.` | ✅ MEH-1508 PR |
| 2 | `badges.vegan_all.tooltip` | `לפי הצהרת בית העסק` | `לפי הצהרת בית העסק. אם יש אלרגיה לחלב או לביצים, כדאי לוודא ישירות מול בית העסק.` | ✅ MEH-1508 PR |
| 1 en | `badges.vegan.tooltip` | `The business has products marked vegan in its catalog.` | `The business has products marked vegan in its catalog. If you have a milk or egg allergy, please check directly with the business.` | ✅ MEH-1508 PR |
| 2 en | `badges.vegan_all.tooltip` | `As declared by the business` | `As declared by the business. If you have a milk or egg allergy, please check directly with the business.` | ✅ MEH-1508 PR |

Superseded 08/12/2026 by MEH-4451 (Sapir approved word for word): the closing sentence of both tooltips, and of `producer.detail.header.gluten_facility.shared`, is now «כדאי לשאול אותם ישירות.» (en "please ask them directly."), so «בית העסק» is not said twice in one tooltip.

### MEH-2858 — footer «גלו»: group buys and rescue bags (exact words in the card, existing product names — Sapir 09/11)
Each link shows only while its hub has at least one public item (`lib/use-hub-nav-gate.js`), after «חוויות», last in the group («אודות» moved to «עלינו» in PR 2).
| # | Key | Before | After | Status |
|---|---|---|---|---|
| 1 | `nav.footer.group_buys` (new) | — | `קבוצות רכישה` (en `Group buys`) | ✅ MEH-2858 PR |
| 2 | `nav.footer.rescue` (new) | — | `סלי הפתעה` (en `Surprise bags`) | ✅ MEH-2858 PR |
| 3 | `nav.footer.group_about_heading` (new, scope add 09/11) | — | `עלינו` (en `About us`) — third footer group: אודות · למה מקומי? · שתפו את מהמקור | ✅ MEH-2858 PR 2 |
| 4 | `nav.footer.nav_discover` (removed) | `גלו עסקים` (en `Discover businesses`) → `/` | — (the brand-column logo links home) | ✅ MEH-2858 PR 2 |

### MEH-2837 PR 2 — «וואטסאפ» in Hebrew everywhere (approved by Sapir verbatim 08/11)
Rule: BRAND.md §7. he.json only; en.json, keys and code unchanged. Left in Latin on purpose (product / legal names): `privacy.sections.third_parties.items.meta` (legal text, unchanged in full — «Meta (WhatsApp Cloud API) — שליחת הודעות WhatsApp תפעוליות…») and `guides.customer_messages.body.b51` («WhatsApp Business»).
| # | Key | Before | After | Status |
|---|---|---|---|---|
| 1 | `auth.register.producer.fields.phone_label` | `טלפון WhatsApp` | `טלפון וואטסאפ` | ✅ MEH-2837 PR 2 |
| 2 | `auth.register.producer.fields.phone_hint` | `נשלח לכם הודעת WhatsApp לאישור ולהשלמת הפרופיל` | `נשלח לכם הודעת וואטסאפ לאישור ולהשלמת הפרופיל` | ✅ MEH-2837 PR 2 |
| 3 | `auth.register.producer.submit_next_hint` | `…נחזור אליכם ב־WhatsApp.` | `…נחזור אליכם בוואטסאפ.` | ✅ MEH-2837 PR 2 |
| 4 | `auth.register.producer.success.whatsapp_warning` | `לא קיבלתם הודעת WhatsApp? …` | `לא קיבלתם הודעת וואטסאפ? … (rest unchanged)` | ✅ MEH-2837 PR 2 |
| 5 | `admin.producers.form.sections.availability_tooltip` | `…ולחצן WhatsApp מוסתר…` | `…ולחצן וואטסאפ מוסתר…` | ✅ MEH-2837 PR 2 |
| 6 | `admin.producers.form.fields.primary_contact_whatsapp` | `WhatsApp` | `וואטסאפ` | ✅ MEH-2837 PR 2 |
| 7 | `admin.outreach.actions.whatsapp` | `WhatsApp` | `וואטסאפ` | ✅ MEH-2837 PR 2 |
| 8 | `admin.outreach.modal_wa.title` | `הודעת WhatsApp אל {name}` | `הודעת וואטסאפ אל {name}` | ✅ MEH-2837 PR 2 |
| 9 | `admin.outreach.modal_wa.open` | `פתח ב-WhatsApp` | `פתח בוואטסאפ` | ✅ MEH-2837 PR 2 |
| 10 | `admin.help.topics.outreach.steps[3]` | `«WhatsApp» מכין הודעה…` | `«וואטסאפ» מכין הודעה…` | ✅ MEH-2837 PR 2 |
| 11 | `experiences.detail.whatsapp_cta` | `שליחת הודעה ב-WhatsApp` | `שליחת הודעה בוואטסאפ` | ✅ MEH-2837 PR 2 |
| 12 | `experiences.detail.waitlist_cta` | `לרשימת ההמתנה ב-WhatsApp` | `לרשימת ההמתנה בוואטסאפ` | ✅ MEH-2837 PR 2 |
| 13 | `reviews.wa_gate_message` | `לחצו על כפתור WhatsApp כדי ליצור קשר — ואז תוכלו לכתוב ביקורת` | `לחצו על כפתור וואטסאפ כדי ליצור קשר — ואז תוכלו לכתוב ביקורת` | ✅ MEH-2837 PR 2 |
| 14 | `reviews.login_prompt` | `<login>התחברו</login> וצרו קשר ב-WhatsApp כדי לכתוב ביקורת` | `<login>התחברו</login> וצרו קשר בוואטסאפ כדי לכתוב ביקורת` | ✅ MEH-2837 PR 2 |
| 15 | `sweep_tail.alert_prefs.row_whatsapp_opt_in` | `שלחו ב-WhatsApp` | `שלחו בוואטסאפ` | ✅ MEH-2837 PR 2 |
| 16 | `registration.form.whatsapp` | `WhatsApp` | `וואטסאפ` | ✅ MEH-2837 PR 2 |
| 17 | `registration.form.whatsapp_needs_mobile` | `כדי לבחור WhatsApp צריך מספר נייד בפרטי העסק` | `כדי לבחור וואטסאפ צריך מספר נייד בפרטי העסק` | ✅ MEH-2837 PR 2 |
| 18 | `registration.cta.whatsapp` | `הרשמה ב-WhatsApp` | `הרשמה בוואטסאפ` | ✅ MEH-2837 PR 2 |

---

## Section 19 — Pricing copy: one home (MEH-3166, ADR-042)

**Approved by Sapir 14/11/2026** («מאשרת הכל», on the proposal table). The revenue model changed (ADR-042), so every earlier row in this file that says «בלי עמלות», «אין עמלות על עסקאות» or «חינם לעולם» is **superseded by this section** — the rows stay as history.

From here on a sentence about fees, a subscription or "free forever" lives in one of two places, and `frontend/__tests__/PricingCopyGuard.test.js` fails on any other. The guard's vocabulary is those promises only: «חינם להצטרף» on its own is not flagged, because joining and the page stay free under ADR-042 §1.

- the `pricing.*` namespace (the price-list page `/join/pricing` and the short link labels), or
- a key listed in `PRICING_COPY_KEYS` in `frontend/lib/pricing-copy-keys.js`.
- A `pricing.page` sentence that mentions rescue bags has a `<key>_no_rescue` twin, listed in `RESCUE_COPY_KEYS`; the page shows the twin while rescue bags are off (MEH-3219).

Numbers are never written into the copy. They are ICU values (`{monthly}`, `{yearly}`, `{percent}`, `{bagFee}`, `{subPercent}`, `{subBagFee}`, `{breakEven}`, `{breakEvenFees}`, `{threshold}`, `{noticeDays}`, `{asOf}`, `{nowFee}`, `{monthAbove}`, `{monthAboveFee}`, `{monthAboveSubFee}`, `{minCharge}`, `{trialDays}`) supplied by `frontend/lib/pricing.js`, the same numbers as `docs/PRICING.md`.

| Key | he (live) |
|---|---|
| `join.trust_hint` | `חינם להצטרף` |
| `join.meta_line` | `חינם להצטרף · כ-5 דקות · עולה תוך עד 3 ימי עסקים` |
| `join.faq.a_cost` | `ההצטרפות והחנות חינם, וכרגע גם כל הכלים. בהמשך תהיה עמלה קטנה על הזמנות בתשלום דרך מהמקור, רק על מה שמעבר ל-{threshold} ₪ בחודש. אפשר יהיה גם לבחור מנוי של {monthly} ₪ לחודש, עם עמלה נמוכה יותר. נודיע {noticeDays} יום מראש.` |
| `join.faq.a_price` | `אתם. המחיר בעמוד הוא שלכם.` |
| `join.faq.a_revenue` | `כרגע לא מרוויחים. בהמשך ההכנסה תגיע ממנוי ומעמלה קטנה על הזמנות שהגיעו דרך האתר, ורק מבית עסק שכבר רואה תוצאות. לא ממכירת מקום בראש הרשימה, לא מפרסומות ולא ממכירת מידע.` |
| `about_business.faq.cost.a` | `החנות שלכם חינם. עמלה תחול רק על הזמנות בתשלום דרך מהמקור, ורק על מה שמעבר ל-{threshold} ₪ בחודש. לפני שמתחילים לגבות נודיע לכם {noticeDays} יום מראש, בכתב. כל הסכומים נמצאים בעמוד המחירון.` |
| `about_business.faq.revenue_model.a` | `כרגע לא מרוויחה. אנחנו בונות את מהמקור כי אוכל מקומי צריך בית. בהמשך ההכנסה תגיע מעמלה על הזמנות והרשמות בתשלום שהתקבלו דרך מהמקור, וממנוי למי שיבחר בו. כרגע אין קידום בתשלום. אם יהיה, נכתוב «ממומן» ליד מי ששילם.` |
| `terms_business.sections.pricing.free` | `ההצטרפות לאתר ועמוד בית העסק ניתנים בחינם. המחירים של הכלים בתשלום מפורסמים ב<pricinglink>עמוד המחירון</pricinglink>.` |
| `terms_business.sections.pricing.launch` | `בתקופת ההשקה לא נגבה תשלום מבתי העסק. חיוב של בית עסק יתחיל רק לאחר הודעה בכתב, {noticeDays} יום מראש, ורק אם בית העסק אישר את תנאי התשלום. העמוד יישאר באתר בחינם כל עוד בית העסק עומד בתנאי השימוש, גם אם לא יאשר את תנאי התשלום או יפסיק לקבל הזמנות בתשלום דרך האתר.` |
| `terms_business.sections.pricing.scope` | `העמלה חלה רק על הזמנות שנרשמו בכלים של האתר. קשר ישיר בין בית העסק ללקוחותיו, בוואטסאפ, בטלפון או במייל, אינו מחויב. התשלום של הלקוחות עובר ישירות לבית העסק. העמלה היא תשלום של בית העסק לאתר על השימוש בכלים, ואינה משנה את האמור בסעיף «מהות השירות» שבתנאי השימוש: האתר אינו צד לעסקה בין בית העסק ללקוחותיו.` |
| `terms_business.sections.pricing.dispute` | `אחת לחודש, לפני החיוב, יישלח לבית העסק סיכום של ההזמנות שנספרו. בית העסק רשאי להודיע, בתוך {disputeDays} יום מקבלת הסיכום, על הזמנה שלא התקיימה. הזמנה כזו לא תחויב עד שתיבדק, ואם לא התקיימה היא תוסר מהחיוב.` |
| `terms_business.sections.pricing.early` | `בית עסק שנרשם לאתר לפני תום תקופת ההשקה יקבל מסלול בעמלה מופחתת ובלי דמי מנוי, במשך {earlyMonths} החודשים הראשונים שבהם הוא מחויב. הוא אינו צריך לבחור מסלול, אבל גם אצלו החיוב מתחיל רק אחרי שאישר את תנאי התשלום. בתקופה זו ישלם את העמלה המופחתת שמשלמים מנויים, כפי שהיא מפורסמת בעמוד המחירון (כיום {subPercent}% מהזמנה בתשלום). חודש שבו העמלה נמוכה מ-{minCharge} ₪ לא נספר ב-{earlyMonths} החודשים של העמלה המופחתת. {noticeDays} יום לפני תום התקופה תישלח לבית העסק הודעה בכתב. ההנחה נמשכת עד תום תקופת ההודעה על סופה, גם אם {earlyMonths} החודשים הסתיימו קודם. לקראת סוף ההנחה בית העסק בוחר מסלול ומאשר אותו. אם לא בחר, לא יחויב, והאתר יפסיק לקבל עבורו הזמנות חדשות בתשלום עד שיבחר. תקופת ההשקה נמשכת עד שהאתר יתחיל לגבות תשלום מבתי עסק. מועד הסיום שלה יפורסם בעמוד המחירון {priceChangeDays} יום מראש.` |
| `terms_business.sections.pricing.change` | `על אף האמור בסעיף «שינויים בתנאים» שבתנאי השימוש, שינוי במחירון יפורסם בעמוד המחירון ויימסר בכתב לבתי העסק, וייכנס לתוקף רק {priceChangeDays} יום לאחר ההודעה. העלאת מחיר חלה על בית עסק רק אחרי שאישר אותה בחשבון שלו, בסימון שמתחיל ריק. בית עסק שלא אישר עד יום כניסת השינוי לתוקף לא יחויב מאותו יום בדמי מנוי ולא בעמלה על הזמנות חדשות, האתר יפסיק לקבל עבורו הזמנות חדשות בתשלום עד שיאשר, והעמוד יישאר באתר בחינם. הורדת מחיר לא דורשת אישור. מנוי שנתי ששולם מראש נשאר במחיר ובעמלה שהיו ביום התשלום, עד סוף התקופה. בית עסק שסיים מנוי שנתי כי לא אישר העלאת מחיר יקבל החזר יחסי על החודשים המלאים שלא נוצלו.` |
| `terms_business.sections.pricing.threshold` | `בכל חודש קלנדרי אין עמלה על {threshold} ₪ הראשונים של ההזמנות בתשלום שנרשמו בכלים של האתר. העמלה מחושבת רק על הסכום שמעל {threshold} ₪, לפי הסדר שבו ההזמנות נספרו באותו חודש. על סל הפתעה העמלה היא סכום קבוע, והיא חלה רק אם ההזמנות שנספרו לפניו באותו חודש כבר הגיעו ל-{threshold} ₪. הרשמה בחינם אינה נספרת.` |
| `terms_business.sections.pricing.nochoice` | `מסלול הוא האופן שבו עסק ממשיך באתר אחרי שהחיוב מתחיל. יש שלושה מסלולים: מנוי חודשי ומנוי שנתי, שבהם יש דמי מנוי ועמלה נמוכה יותר על הזמנות; ו«בלי מנוי», שבו יש עמלה על הזמנות ואין דמי מנוי. המחירים של כל מסלול מפורסמים בעמוד המחירון. בסעיף «מחירים ותשלום», «יום» הוא יום קלנדרי, וכל הודעה בכתב לעסק נשלחת במייל לכתובת של החשבון שלו באתר, ונחשבת כאילו התקבלה ביום השליחה. העסק אחראי לכך שהכתובת בחשבון תהיה מעודכנת. תקופת ההודעה היא {noticeDays} הימים שאחרי היום שבו נשלחה לבית העסק הודעה על תחילת התשלום או על סוף ההנחה בעמלה. בתקופה הזאת בית העסק בוחר מסלול בחשבון שלו באתר ומאשר את תנאי התשלום. «אישור תנאי התשלום» הוא סימון בחשבון של בית העסק שהוא מאשר את תנאי השימוש, כולל סעיף זה. האתר שומר את תאריך האישור, והמסלול חל מתום תקופת ההודעה. בית עסק שלא אישר את תנאי התשלום עד תום תקופת ההודעה לא יחויב, והאתר יפסיק לקבל עבורו הזמנות חדשות בתשלום. העמוד יישאר באתר, והקשר הישיר עם הלקוחות יימשך. הזמנות שהתקבלו לפני ההפסקה יתקיימו כרגיל. אפשר לאשר את תנאי התשלום גם מאוחר יותר: עם האישור האתר יחזור לקבל הזמנות בתשלום, והמסלול חל מאותו יום. הזמנה בתשלום «נספרת» ביום אחד בלבד: הזמנת מוצרים ביום שבו נמסרה ללקוח, סל הפתעה ביום שבו נאסף, הצטרפות לקבוצת רכישה ביום שבו בית העסק סימן שהקבוצה הושלמה, והרשמה בתשלום ביום ההרשמה, אם לא בוטלה. לא תיגבה עמלה על הזמנה שהלקוח שלח ביום שבו לא חל על בית העסק מסלול שאישר, גם אם היא נמסרה אחר כך, וגם לא על הזמנה שנספרה ביום כזה. הזמנות כאלה לא נספרות בסכום החודשי. «הזמנות בתשלום» בסעיף זה הן הזמנות מוצרים, הצטרפות לקבוצות רכישה, הרשמות בתשלום ושמירת סלי הפתעה, שנרשמו בכלים של האתר.` |
| `terms_business.sections.pricing.trial` | `בית עסק שנרשם לאתר לאחר תום תקופת ההשקה לא יחויב בעמלה ב-{trialDays} הימים הראשונים שלו באתר, ואינו נדרש למסור אמצעי תשלום בתקופה זו.` |
| `terms_business.sections.pricing.cancel` | `מנוי ניתן לביטול בכל עת. מנוי חודשי יישאר בתוקף עד תום החודש ששולם. בביטול מנוי שנתי יוחזר החלק מדמי המנוי שמתאים לחודשים המלאים שנותרו.` |
| `terms_business.sections.pricing.unpaid` | `על חיוב שלא שולם במועד שצוין בו תישלח לבית העסק תזכורת. אם החיוב לא יוסדר בתוך {unpaidDays} יום מיום שליחת התזכורת, העסק לא יוכל לפתוח באתר קבוצת רכישה חדשה או הרשמה חדשה בתשלום לאירוע, לסדנה או לחוויה, ולא לפרסם סל הפתעה חדש, עד להסדרתו, אבל ימשיך לקבל בקשות הזמנה מהעמוד. העמוד יישאר באתר, בהרשמות ובקבוצות רכישה שנפתחו קודם לכן אפשר יהיה להמשיך להירשם ולהצטרף, והזמנות שכבר נרשמו יתקיימו כרגיל. עסק שחולק על חיוב יכול לכתוב על כך לכתובת שבסעיף «יצירת קשר» לפני שהמועד להסדרה עובר. את החלק שאינו במחלוקת יש להסדיר עד תום {unpaidDays} הימים מהתזכורת. האתר ישיב בכתב על הסכום שבמחלוקת בתוך {unpaidDays} ימים מקבלת הפנייה, ועד התשובה הסכום לא ייחשב כחוב. אם יימצא שהסכום שגוי, הוא יתוקן או יבוטל. אם יימצא שהוא נכון, אפשר יהיה להסדיר אותו עד {unpaidDays} ימים אחרי התשובה, ופנייה נוספת על אותו חיוב לא תדחה את המועד. זכות זו באה בנוסף לזכות לדווח, לפני החיוב, על הזמנה שלא התקיימה (ראו את הפסקה על הסיכום החודשי).` |
| `terms_business.sections.pricing.vat` | `אם חל מע״מ על המחירים, הוא כבר כלול בהם.` |
| `pricing.page.early_title` | `מי שמצטרף עכשיו` |
| `pricing.page.early_body` | `לא צריך לבחור מסלול, רק לאשר את תנאי התשלום. על סל הפתעה העמלה היא {subBagFee} ₪. חודש שהעמלה בו נמוכה מ-{minCharge} ₪ לא נספר ב-{earlyMonths} החודשים. נודיע לכם {noticeDays} יום לפני שעמלת ה-{subPercent}% מסתיימת, ואז תבחרו איך להמשיך.` |
| `pricing.page.early_body_no_rescue` | `לא צריך לבחור מסלול, רק לאשר את תנאי התשלום. חודש שהעמלה בו נמוכה מ-{minCharge} ₪ לא נספר ב-{earlyMonths} החודשים. נודיע לכם {noticeDays} יום לפני שעמלת ה-{subPercent}% מסתיימת, ואז תבחרו איך להמשיך.` |
| `pricing.page.sub_note` | `או {yearly} ₪ לשנה. משלמים גם בחודש בלי הזמנות.` |
| `pricing.page.dispute_title` | `אם נספרה הזמנה שלא התקיימה` |
| `pricing.page.dispute_body` | `לפני כל חיוב נשלח סיכום של ההזמנות. יש {disputeDays} יום מקבלת הסיכום לכתוב לנו, ולא נחייב על ההזמנה עד שנבדוק.` |
| `pricing.page.change_title` | `אם המחירון משתנה` |
| `pricing.page.change_body` | `נודיע {priceChangeDays} יום מראש, בכתב. העלאת מחיר תחול עליכם רק אחרי שתאשרו אותה. אם לא תאשרו, לא נחייב אתכם, החנות תישאר בחינם, והזמנות חדשות בתשלום ייעצרו עד שתאשרו. מנוי שנתי שומר על המחיר ועל העמלה שלו עד החידוש.` |
| `pricing.page.trial_title` | `מצטרפים אחרי תקופת ההשקה?` |
| `pricing.page.trial_body` | `{trialDays} הימים הראשונים בלי עמלה ובלי כרטיס אשראי.` |
| `pricing.page.cancel_title` | `ביטול מנוי` |
| `pricing.page.cancel_body` | `אפשר לבטל בכל רגע. מנוי חודשי נשאר פעיל עד סוף החודש ששולם. במנוי שנתי מוחזר החלק מדמי המנוי שמתאים לחודשים המלאים שנותרו.` |
| `pricing.page.unpaid_title` | `אם חיוב לא שולם` |
| `pricing.page.unpaid_body` | `נשלח תזכורת, ויהיו לכם {unpaidDays} יום לשלם. אם לא שילמתם, אי אפשר לפתוח הרשמה בתשלום או קבוצת רכישה חדשה, או לפרסם סל הפתעה חדש, עד התשלום. החנות והזמנות המוצרים ממשיכים.` |
| `pricing.page.compare_body` | `אפליקציות משלוחים גובות עשרות אחוזים מכל הזמנה. כאן לא משלמים על פניות מלקוחות, והעמלה חלה רק על הזמנה שנרשמה בכלים של מהמקור.` |
| `pricing.page.vat` | `אם חל מע״מ על המחירים, הוא כבר כלול בהם.` |
| `pricing.page.sub_title` | `מנוי עמלה מופחתת` |
| `pricing.page.fee_note` | `למשל: על הזמנות ב-{monthAbove} ₪ בחודש משלמים {monthAboveFee} ₪, כי על {threshold} ₪ הראשונים אין עמלה.` |
| `pricing.page.results_lead` | `בסוף כל חודש סוכמים את ההזמנות בתשלום שקיבלתם דרך מהמקור. על {threshold} ₪ הראשונים אין עמלה. על מה שמעבר לזה יש עמלה, לפי המסלול שתבחרו. הזמנות בוואטסאפ, בטלפון או באתר אחר שלכם לא נספרות.` |
| `pricing.page.step2_body` | `רק על הזמנות בתשלום דרך מהמקור, ורק על מה שמעבר ל-{threshold} ₪ בחודש. בלי דמי מנוי. למשל: על הזמנות ב-{monthAbove} ₪ משלמים {monthAboveSubFee} ₪.` |
| `pricing.page.notice_body` | `נודיע {noticeDays} יום מראש, בכתב, ולא נחייב אתכם לפני שתאשרו את תנאי התשלום. אם לא תאשרו, החנות נשארת בחינם, ורק הזמנות חדשות בתשלום דרך מהמקור נעצרות עד שתאשרו.` |
| `pricing.page.counted_body` | `נספרים: הרשמה בתשלום שלא בוטלה, הזמנה בקבוצת רכישה שהושלמה, הזמנת מוצרים שנמסרה וסל הפתעה שנאסף. לא נספרים: ביטול, מוצרים או סל שהלקוח לא בא לקחת, הרשמה בחינם, ופנייה בוואטסאפ, בטלפון או במייל. לקוח שנרשם בתשלום ולא הגיע: ההרשמה נספרת, אלא אם תכתבו לנו שהיא לא התקיימה, אחרי שתקבלו את סיכום ההזמנות.` |
| `about_business.faq.difference.a` | `שם העסק הוא עוד שורה בפיד או ברשימת תוצאות. כאן כל עסק מקבל עמוד משלו עם הסיפור, התמונות והאנשים שמאחוריו — כמו כתבה על העסק, לא כמו מודעה. בלי אלגוריתם שמחליט מי יראה את העסק. ומאחורי האתר עומדת אני, ספיר — קוראת כל מייל אישית ועונה. ואם תרצו לרדת מהאתר, מסירות את העסק בלי שאלות.` |
| `about_why_local.fairness_body` | `בלי מתווכים: הכסף עובר ישירות למי שגידל, אפה, בישל או יצר.` |
| `about_why_local.start_body` | `בשביל זה מהמקור קיים: מקום אחד שמרכז בתי עסק מקומיים — כל אחד נבחר ואושר ידנית, לכל אחד עמוד עם הסיפור שלו, והקשר איתו ישיר, בלי מתווכים.` |
| `about_why_local.changes_3` | `המחיר שמופיע הוא של בית העסק, והתשלום עובר ישירות אליו.` |
| `auth.register.producer.subtitle` | `כ־5 דקות. חינם להצטרף. הלקוחות מגיעים ישירות אליכם` |
| `auth.register.producer.steps.business.free_hint` | `ההרשמה והעמוד בחינם. כל הכלים חינם בתקופת ההשקה.` |
| `home.cta.body_l3` | `חינם להצטרף. נשמח להכיר.` |
| `business_features.total_line` | `{count} כלים, כולם חינם בתקופת ההשקה. לחצו על כרטיס לכל הכלים שלו.` |

The full text of the price-list page is `pricing.page.*` in `messages/he.json` / `en.json`. The chat's answer to «האם האתר בחינם» is in `backend/app/routers/chat.py` and names no price.

## Section — «not a party» line at the commit button (MEH-3570)

One line under the rescue reserve button and the on-site sign-up button. The group-buy join card already carries `DirectoryDisclaimer` (MEH-3398), and the order sheet its own not-a-party sentence at the end of `seller_line` (MEH-3216; `platform_line` until MEH-3658), so neither gets this line.

| Key | Hebrew |
|---|---|
| `directory.not_a_party.named` | `העסקה היא מול {name}, לא מול מהמקור.` |
| `directory.not_a_party.unnamed` | `העסקה היא מול בית העסק, לא מול מהמקור.` |

## Section — /join: three benefits, the tool list on /join/tools (MEH-4024, approved by Sapir verbatim 29/11)

| Key | he |
|---|---|
| `join.benefits.found_title` | `קל למצוא אתכם` (03/12, MEH-4136 follow-up 3) |
| `join.benefits.found_text` | `העמוד שלכם מופיע במפה ובחיפוש באתר.` (03/12, MEH-4136 follow-up 3) |
| `join.benefits.found_pain` | `קשה ללקוחות חדשים למצוא אתכם?` (14/12, Sapir «מאשרת איזה טקסט שתחליט», MEH-4406) |
| `join.benefits.direct_pain` | `לקוחות לא יודעים איך להשיג אתכם?` (14/12, same) |
| `join.benefits.one_place_pain` | `מקבלים הזמנות בהודעות ומאבדים את הסדר?` (14/12, same) |
| `join.benefits.direct_title` | `פונים אליכם ישירות` |
| `join.benefits.direct_text` | `כפתור בחנות שלכם פותח שיחה איתכם, בוואטסאפ, בטלפון או בערוץ שבחרתם. הלקוחות נשארים שלכם, והתשלום ישירות אליכם.` |
| `join.benefits.one_place_title` | `הכול במקום אחד` |
| `join.benefits.one_place_text` | `הזמנות, משלוחים וביקורות מנוהלים מלוח בקרה אחד. בתקופת ההשקה הכול חינם.` |
| `seo.join_tools.title` / `.og_title` | `כל הכלים לבתי עסק` |
| `seo.join_tools.description` | `כל מה שבית עסק מקבל במהמקור: אתר משלו, מפה, הזמנות, משלוחים, ביקורות וסטטיסטיקה. בתקופת ההשקה הכול חינם, ואם אין זמן, נכין לכם את האתר.` |
| `seo.join_tools.og_description` | `מה בית עסק מקבל במהמקור, כלי אחר כלי.` |

Reused as-is: `join.features.eyebrow` / `.heading` (now on both pages), `pricing.page.tools_link` (the link to /join/tools), `pricing.page.back_link`, `join.cta`, `join.trust_hint`.

## Section — /mcp «חיבור בלחיצה אחת» (MEH-3200, approved by Sapir verbatim 13/12 and 21/12)

| Key | Text |
|---|---|
| `mcp_docs.install.title` | `חיבור בלחיצה אחת` |
| `mcp_docs.install.cursor` | `הוספה ל-Cursor` |
| `mcp_docs.install.vscode` | `הוספה ל-VS Code` |
| `mcp_docs.install.note` | `העורך נפתח עם הכתובת של השרת, ומבקש לאשר לפני שהוא מוסיף אותו.` |
| `mcp_docs.install.open` | `פתיחה ב-{name}` (one button per assistant in `lib/ai-assistants.json` that has a connectors screen: today Claude, ChatGPT) |
| `mcp_docs.install.chat_note` | `הכתובת מועתקת. במסך שנפתח לוחצים הוספה ומדביקים אותה.` |

## Section — «כתבו לנו»: one wording for reaching us (MEH-4821, approved by Sapir 01/01/2027)

Everywhere on the site that asks people to reach us says `כתבו לנו` (English: `Contact us`). In the owner dashboard it opens the contact window; on every other page it goes to /contact. The text lives in `nav.footer.contact`, the link in `frontend/components/ContactUsLink.jsx`, and `ContactUsWording.test.js` fails on another wording. Not touched: a text about reaching a business, and the legal pages.
