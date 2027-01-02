# Opening the site in another country — checklist

Everything that is Israel-specific today, and what has to happen to each before
the site runs in another country. Written 08/12/2026 for MEH-4443, after
Sapir asked for one file "so we don't forget anything". Keep it current: a PR
that adds something Israel-only adds a line here.

**How a new country runs** (MEH-4443, the Shopify Markets / Airbnb pattern): a
separate deployment with its own database and domain, on the same code. The
code reads the country's settings from one table, so most items below become
"fill in a row", not "change the code".

Counts are from the 08/12 audit; re-measure before relying on them.

---

## 1. Settings table — moved, or moving, behind `MARKET`

One row per country in `backend/app/market.py` (`MARKETS`) and
`frontend/lib/site-region.js` (`REGIONS`); `scripts/checks/market-hardcode-guard.sh`
stops a new literal. For a new country: add its row, set `MARKET_CODE` /
`SITE_REGION`, run the test suite.

| Setting | Status |
|---|---|
| Time zone (jobs, SQL day buckets, every date shown) | In the table (MEH-4444, PR #6078); ~250 backend and ~160 frontend uses still to move behind it |
| Currency code and symbol (₪) | In the table; ~110 code spots + 78 in `he.json` move with part B2 (`formatPrice` via `Intl`) |
| Phone country code and parsing | Server: libphonenumber (MEH-4449, PR #6086). Browser: part B2 (`normalizePhone`, form validators) |
| Place-search country (Nominatim, Google Places) | In the table |
| Locale (`he-IL`) | In the table; the UI language itself is item 3.1 |

### To add to the table (cheap, same pattern)

- [ ] **Work week and weekend.** "Business days" assume Sunday–Thursday with
      Friday–Saturday closed (~20 files, e.g. `frontend/lib/friday-mode.js`,
      `backend/app/utils/clock.py`). In the US the weekend is Saturday–Sunday.
- [ ] **Date format.** Day/month is written into format strings (~12 files);
      the US writes month/day. Format from the locale (`Intl.DateTimeFormat`)
      instead.
- [ ] **Map centre and bounds.** Fixed on Israel
      (`frontend/components/MapComponent.jsx`,
      `frontend/components/HomepageMiniMap.jsx`).
- [ ] **Site domain.** `mehamakor.co.il` is written in ~45 files (links,
      emails, SEO). Read it from settings.

## 2. Data — per country, filled in, not coded

- [ ] **Cities and regions.** 364 Israeli cities + regions
      (`backend/app/data/cities.py`, `backend/app/data/regions.py`). A new
      country needs its own list.
- [ ] **Addresses and postal codes.** The address form is Israeli (~18 files);
      the US needs ZIP and state.
- [ ] **Holidays and calendar.** Hebrew calendar, Shabbat and holiday
      campaigns (`backend/app/services/holiday_campaigns.py`,
      `backend/app/routers/holiday_mode.py`). Replace with the country's
      holidays, or switch off.
- [ ] **Categories and seed content** that are Israeli by nature (kashrut
      levels, local produce names).

## 3. Product decisions — before opening, not in code first

- [ ] **3.1 Language.** The UI is Hebrew, RTL; `en.json` exists but is not a
      full English site.
      - **A new language on the site's screens (27/12/2026):** its texts
        (`frontend/messages/<code>.json`, one line in
        `frontend/i18n/messages.js`) and one entry in
        `frontend/i18n/languages.js`. The addresses, dates, page direction,
        search tags and the language buttons read that table;
        `frontend/__tests__/AddALanguage.test.jsx` proves it with a made-up
        language, and `language-table/no-two-languages` (eslint) reports code
        that asks "is it English?".
      - **Files that cannot read the table:** `frontend/public/robots.txt`,
        the manifest and preview picture in `frontend/public/`,
        `frontend/public/sw.js` (the offline page), the patterns in
        `frontend/next.config.js` and `frontend/middleware.js`, and
        `frontend/lib/agent-links.cjs`. The same test fails until each has the
        new language; the offline page alone is not checked.
      - **Backend:** `backend/app/services/indexnow.py` and `google_profile.py`
        (addresses), and the business owner's assistant (`schemas/owner_chat.py`),
        which answers in Hebrew or English.
- [ ] **3.2 Kashrut.** Badges, certificate reading
      (`backend/app/services/kashrut_cert_reader.py`) and the dairy/meat
      fields. Keep, change or hide per country.
- [ ] **3.3 The "מאומת" (verified) badge.** It rests on an Israeli licence
      (Ministry of Health). Decide what is checked elsewhere.
- [ ] **3.4 AI instructions.** Moderation, the site assistant and the
      certificate reader are written in Hebrew and assume Israeli law and
      terms (~14 files).
- [ ] **3.5 Who joins.** ADR-040 and `docs/business-types.md` describe Israeli
      business shapes; check they fit.

## 4. Law and money — outside the code

- [ ] **Legal pages.** Privacy, terms and accessibility
      (`frontend/app/[locale]/privacy/page.js`,
      `frontend/app/[locale]/terms/page.js`,
      `frontend/app/[locale]/accessibility/page.js`) follow Israeli law
      (Privacy Protection Law + Amendment 13, IS 5568, Consumer Protection
      Law). A new country needs its own (e.g. US: CCPA / state laws, ADA).
- [ ] **Tax.** VAT and "עוסק פטור" logic (`backend/app/pricing.py`). Sales tax
      in the US works per state.
- [ ] **Legal entity, bank account, payment provider** for fees on baskets,
      group buys, events and workshops.
- [ ] **WhatsApp templates.** Approved by Meta in Hebrew. Meta's model is
      one template name with one approved translation per language, so the
      names stay and each new language is a translation of each template.
      Steps: set `whatsapp_language` in `backend/app/market.py`, add that
      language's dict to `META_BODIES_BY_LANGUAGE` in
      `backend/app/services/whatsapp_template_bodies.py` (its currency sign
      and domain are part of that copy), submit every translation in
      WhatsApp Manager, and check each URL button's base domain there.
      `tests/test_whatsapp_template_lint.py` fails a market language that
      lacks an order template. Since 9/12/2026 the file holds the Hebrew
      text of every template that has a class, copied from WhatsApp Manager
      (the authentication template `producer_otp_v1` is Meta's own text: a
      new language picks it in WhatsApp Manager, nothing to write). Two names
      carry the language (`vacation_response_he_v3`, `favorite_alert_he_v1`)
      and need a language-free name for a new language.
- [ ] **Another language for buyers, in the same country (27/12/2026).** The
      emails and WhatsApp of an order need texts only: a texts file, one entry
      in `backend/app/data/site_languages.py`, and the language's dict in
      `whatsapp_template_bodies.py`. `tests/test_a_new_language.py` adds a
      made-up language that way and reads every message. The site's screens
      need `frontend/messages/<code>.json`, `frontend/i18n/routing.js`, a
      language menu instead of the two-way switch (`LanguageToggle.jsx`), and
      the places that ask "is it `en`?": 44 in 36 files on 27/12 (`grep -rnE
      "locale *[!=]== *[\"'](en|he)" frontend/{app,components,lib}`).
- [ ] **Email sender domain, support hours, outreach send hours** (outreach
      starts at 09:00 Israel time).
- [ ] **Accounts:** Google Business Profile, Meta / Instagram, analytics, ads
      accounts per country.

## 5. Database

- [ ] **Naive timestamps.** 127 `DateTime` columns are naive (read as Israel
      time in places); 51 are `timestamptz`. Part C of MEH-4443 converts them
      (Alembic, table by table, Fable review before merge). Do this before a
      second time zone exists.
- [ ] Money is integer agorot (minor units), already portable.

---

Later extension (not needed for one country per deployment): a time zone per
city and a currency per business, as Wolt does.
