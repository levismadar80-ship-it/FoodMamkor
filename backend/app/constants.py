"""
Module:   constants
Purpose:  Shared cross-cutting constants used by multiple services / routers.
          Single source of truth for category-name lists and format regexes
          that the frontend reads from frontend/lib/server-constants.json,
          generated from here by scripts/shared_constants.py.
Touches:  none (pure data, no IO).
Does NOT: hold env vars (those live in app/config.py) or category IDs
          (LICENSE_REQUIRED_CATEGORIES is by NAME — IDs depend on seed
          ordering and would silently drift if the seed reorders).
Related:  app/services/license_validation.py:ensure_license_for_categories
          (consumer), frontend/lib/license-required-categories.js (reads the generated copy).
History:  MEH-530 (creation, 2026-05-15) — producer license-required
          categories + license format regex.
"""

# MEH-4443: digits in every pickup code a customer shows at the counter
# (product orders, rescue bags, group buys). The three generators, the request
# and response patterns (PICKUP_CODE_PATTERN) and the dashboard's code box read
# it. The columns are still CHAR(4) / String(4) with a CHECK of four digits, so
# a longer code also needs a migration.
PICKUP_CODE_DIGITS = 4
PICKUP_CODE_PATTERN = rf"^[0-9]{{{PICKUP_CODE_DIGITS}}}$"

# MEH-4821: «בדרך כלל תוך 3 ימי עסקים», our answer to a shop sent for review and
# to a message. A promise people keep, so nothing here times it; every text that
# says it is held to this number by scripts/checks/text-numbers-guard.sh.
REPLY_BUSINESS_DAYS = 3

# MEH-4467: a parcel's tracking number, as carriers print it. No dot and no
# colon, so no link can be written in it. The dashboard's field reads the same
# (frontend/lib/parcel.js; tests/fixtures/tracking_number_cases.json).
TRACKING_NUMBER_PATTERN = r"^[A-Za-z0-9][A-Za-z0-9 /-]{3,59}$"

# MEH-530: categories whose producers must declare a manufacturer license
# (`producer_license_number`) when registering or being created. Stored as
# Hebrew NAMES because category IDs are assigned by seed ordering — pinning
# by name survives seed reorders (verified against backend/seed_data.py:9-28
# baseline at MEH-530 creation date).
#
# DO NOT silently expand this tuple — each addition implies a regulatory
# claim (food-safety license required by משרד הבריאות). Add via Linear
# ticket only.
LICENSE_REQUIRED_CATEGORIES: tuple[str, ...] = (
    "לחמים ואפייה",
    "מותססים וכבושים",
    "מוצרים מוכנים",
    # MEH-927: "בשר ודגים" split into two rows. Both are animal-source food
    # (משרד הבריאות hard-licensing) → both license-required, same regime as
    # the original combined row. Regulatory claim approved under MEH-927.
    "בשר",
    "דגים",
    "חלב וגבינות",
    # MEH-529 additions — confirmed in seed_data.py at MEH-530 Phase 0:
    "שוקולד וממתקים בוטיק",
    "יין, בירה ומשקאות",
    # MEH-743: honey split off from "שמנים ודבש": it has its own law. The
    # 1977 order was replaced by the beekeeping and honey law (published
    # 23/02/2025) and an order under it (08/06/2026); which licences it asks
    # of a seller was not confirmed, so the site names none (MEH-4467).
    # Oil stays license-optional via the standalone "שמנים" row, a product
    # choice; the 5 tonnes in the business-licence rules are per day.
    "דבש",
)

# MEH-530: 7-10 digit license number per משרד הבריאות convention.
# Format check lives on the frontend only as a UX warning — backend
# intentionally does NOT enforce this regex so the manual-approval flow
# (Sapir reviewing legacy/atypical license values) keeps working. See
# the MEH-530 Linear description, "Format validation" paragraph, for the
# product decision behind warning-only enforcement. Mirrored verbatim by
# frontend/lib/license-required-categories.js.
PRODUCER_LICENSE_REGEX: str = r"^\d{7,10}$"

# MEH-530: column width on producers.producer_license_number is VARCHAR(20).
# Pydantic max_length on the 4 input schemas mirrors this — boundary defense
# so 200-char garbage produces a clean 422 instead of a Postgres 500.
PRODUCER_LICENSE_MAX_LENGTH: int = 20

# MEH-759 (ADR-022 gate 2, Chunk B): the version string stamped into
# producers.declaration_version when a business owner makes the binding
# tier-2 licensing declaration at registration. Brief Q1.4 — pairing a
# timestamp (declared_at) with the exact text version agreed to strengthens
# the platform's good-faith reliance defense and lets us prove WHICH wording
# each seller consented to if the lawyer-locked copy changes later.
# Bump this whenever the declaration text materially changes so existing
# rows stay attributable to the version signed. Must stay within the
# VARCHAR(10) producers.declaration_version column.
#   v1 ("2026-06-v1") — 2026-06-05 launch text ("…כל הרישיונות הנדרשים…
#     לפי חוק רישוי עסקים"). Stamped by Chunk B (PR #955); rows keep it.
#   v2 ("2026-06-v2") — MEH-759 Chunk C (ADR-022 gate 2): continuous-
#     commitment wording ("פועל כדין… ההצהרה תישאר נכונה כל עוד העסק
#     מופיע במהמקור…") + conditional farmer line. New wording = new version.
#   v3 ("2026-11-v3") — MEH-3026: businesses may join without a licence, so
#     the business no longer states its licences "exist and are valid"; it
#     takes responsibility for them, and is told Mehamakor checks licences
#     only for «מאומת» ("אנחנו אחראים לבדוק אילו רישיונות… ידוע לנו שמהמקור
#     לא בודקת רישיונות…"). Rows signed on v2 keep v2.
#   v4 ("2026-11-v4") — MEH-3721 (Sapir 22/11, shorter signup step): the same
#     three elements in fewer words ("…בודקת רישיונות רק לבתי עסק עם תג
#     «מאומת»…"). Rows signed on v3 keep v3.
#   v5 ("2026-12-v5") — MEH-4843: the licence sentence says what is checked (a
#     document the business presented, when it presented it) and that the badge
#     is given only after that; v4 named the badge before saying what it is. Same three elements. Rows
#     signed on v4 keep v4.
DECLARATION_VERSION: str = "2026-12-v5"

# MEH-1995: the version string stamped into users.terms_version when a user
# ticks the terms checkbox at registration. Same reasoning as
# DECLARATION_VERSION directly above — a timestamp alone proves *that* someone
# agreed, not *to what*. Pairing it with the exact wording version is what
# makes the record evidence rather than a bare assertion, and it is what lets
# us answer "which text did she accept?" after the terms are edited.
#
# This is the Amendment-13 exposure made concrete (MEH-1981): the statutory
# damages provision allows a claim without proof of damage, and the defence
# against "no terms were ever shown to me" is a row in the database.
#
# Bump this whenever the terms text materially changes, so existing rows stay
# attributable to the version actually accepted. Must stay within the
# VARCHAR(10) users.terms_version column.
#   v1 ("2026-08-v1") — the terms/privacy wording live at MEH-1995 (2026-08-09).
#   v2 ("2026-09-v2") — MEH-2080: the checkbox now also carries the 18+
#      self-declaration («אני מעל גיל 18 ומסכימה …»), and acceptance became
#      mandatory on both email registration paths (422 when absent).
#   v3 ("2026-11-v3") — MEH-3026: section 2 no longer says the business holds
#      every required licence; it says the business is responsible for finding
#      out what it needs, and that a business without «מאומת» was not checked.
#   v4 ("2026-12-v4") — MEH-4432: section 4 adds that a business which sends
#      its orders to extra addresses answers for who receives them and how
#      the customer details are kept there (MEH-4424).
#   v5 ("2026-12-v5") — MEH-4437: sections 12–14 on orders, group buys and
#      registrations, reviews, and ordering through an AI assistant.
#   v6 ("2026-12-v6") — MEH-4467 (Sapir 15/12): §11 «nochoice» / «unpaid» name
#      what a closed business cannot open (a paid registration, a group buy)
#      instead of «all paid tools close»: product orders are not closed
#      (capabilities.PAID_TOOL_ROUTES["product_orders"] is empty). §12.2 says an
#      order binds once approved, by the business or automatically
#      (product_order_create._may_auto_confirm). No re-consent: like v3–v5, the
#      new string is stamped on the next acceptance only.
#      Also v6, same release (MEH-4467, Sapir 15/12 «כן תכין»): §1 says the site
#      passes requests and approves automatically in the business's name instead
#      of «מציגה מידע בלבד / אינה מתווכת»; §11 «nochoice» first defines a track, the
#      notice period and how written notice is given; «unpaid» gains
#      UNPAID_SETTLE_DAYS (below) and a good-faith dispute; §12.2 says an
#      automatic approval happens on sending. Not a v7: v6 was never released.
#   v7 ("2026-12-v7") — MEH-4159: §5 says what the organic and olive-oil badges
#      mean (a document was checked, not the produce) and when they come down.
#      Also in v7 — MEH-3180: §11 «nochoice» has three tracks. «Page only» is
#      gone (Sapir 24/12: same cost, fewer tools). Nobody is charged before
#      approving the payment terms with a tick in the account; without it the
#      page stays free and new paid orders stop (Sapir 24/12, evening). «change»:
#      a price increase needs a new approval. §11 «threshold», «small»,
#      «refunded», «several_pages» and «early»: the commission is only on what
#      is above the free amount, and the rest of Sapir's rules of 25/12. Not a v8: v7 was never
#      released. No re-consent: like v3–v6, stamped on the next acceptance only.
#      Also in v7 — MEH-4467 (Sapir 25/12): §12.2 says a business may let its
#      weekly orders be approved automatically after it approved one, and when
#      such an order waits all the same (product_order_repeat). No re-consent:
#      like v3–v6, stamped on the next acceptance only.
#   v8 ("2026-12-v8") — MEH-4815 (Sapir 25/12): the terms became two pages.
#      /terms keeps what applies to everyone; /terms/business («תנאים לבתי
#      עסק», part of /terms) holds what was §2 licensing, the §5 indemnity,
#      the §4 sentences on a business's duty over customer details and §11
#      pricing, word for word except cross-references and numbering. The
#      business sign-up and owner-invite consent now link both pages. No
#      re-consent: no obligation changed; stamped on the next acceptance only.
#   v9 ("2026-12-v9") — MEH-4843: business terms §3 and §4 in clearer words, same
#      numbers and deadlines. New in §4: a page-only or unpaid business cannot
#      publish a new surprise bag either (capabilities.PAID_TOOL_ROUTES already
#      closed it; see SWITCH_ON_BLOCKERS "terms-bag-closing-not-accepted"). Terms
#      §4 «declared» describes the declaration signed since v3 of
#      DECLARATION_VERSION, not the older «operates lawfully» one. No re-consent; stamped on the next
#      acceptance only. Its «threshold» and «nochoice» sentences were replaced
#      by v10 before any release.
#   v10 ("2026-12v10", no second hyphen: users.terms_version is VARCHAR(10)) — MEH-3180: business terms §4 is v7's text of the payment
#      clauses (Sapir 24–25/12: an approval before any charge, commission only
#      above the free amount) in v8's place, with v9's clearer «cancel»,
#      «unpaid» and «vat» and its surprise bag. A string of its own because v7
#      and v9 each named a different text. No re-consent; stamped on the next
#      acceptance only.
#   v11 ("2026-12v11") — MEH-4467 (legal questions answered from the sources,
#      docs/legal/README.md; wording shown to Sapir): §4 what the kashrut badge
#      means; §6.5 the photographer and the people in a photo; §8 the place of
#      jurisdiction is set by law (an exclusive court is presumed unfair,
#      Standard Contracts Law s.4(9)); §10.6 cancelling a paid sign-up; §10.8
#      returning food; §10.9 surprise bags. No re-consent: they explain, or give
#      the user more.
#   v12 ("2026-12v12") — MEH-4467: §3 names workshops and events and says who
#      answers for what, without a release from bodily injury (void under the
#      Standard Contracts Law s.5(b)); §5 the report button; §7 notice before a
#      material change; §10.6 the four-month cancellation right; §14 rules
#      of conduct; the business terms §1 workshops and events. No re-consent; stamped on the next
#      acceptance only.
#   v13 ("2026-12v13") — MEH-2109: §12 also covers signing up and reserving a
#      surprise bag through an AI assistant (texts checked by Opus; Sapir
#      26/12 delegated the approval). No re-consent; stamped on the next
#      acceptance only.
#   v14 ("2026-12v14") — refs MEH-2109 (Sapir 27/12): business terms §3, what a business
#      may do with customer details it lets its AI assistant see. No re-consent;
#      stamped on the next acceptance only.
#   v15 ("2026-12v15") — MEH-4467: the operator named in the terms and the privacy
#      page is Sapir Schnapp (Sapir, 30/12/2026). No duty or right changed. No
#      re-consent; stamped on the next acceptance only.
#   v16 ("2026-12v16") — MEH-4467 (Sapir 30/12): §11.1 also names the review link a
#      business sends, which the site has accepted all along. No re-consent;
#      stamped on the next acceptance only.
#   v17 ("2026-12v17") — MEH-4821 (Sapir approved the wording 31/12): §10.10-10.11, the
#      pause on ordering and on joining group buys after two no-shows
#      (product_order_no_show.py, group_buy_no_show.py); §5 names the pages
#      that carry a report button. No re-consent; stamped on the next
#      acceptance only.
#   v18 ("2026-12v18") — MEH-4821 (Sapir approved the wording 01/01/2027): §11.1 also
#      names whoever signed up on the site for an event or workshop that took
#      place, as reviews.py _contact_proof accepts already. No re-consent;
#      stamped on the next acceptance only.
TERMS_VERSION: str = "2026-12v18"

# Business terms §4 «unpaid» (MEH-4467, proposed 15/12 for Sapir's review): days from
# the reminder about an unpaid charge until opening new paid bookings closes;
# also the days to answer a good-faith dispute, and to settle after the answer.
# Here and not in pricing.PRICE_LISTS: price list 1 is frozen, and this is a
# deadline, not a price. Etsy restricts a shop for 5 days of nonpayment, then
# suspends it (help.etsy.com/hc/en-us/articles/115015777048, read 15/12/2026);
# 14 matches pricing dispute_days, the window a business already has. Nothing
# reads it yet: the reminder is the switch blocker «terms11-unpaid-reminder».
UNPAID_SETTLE_DAYS: int = 14

# MEH-759 Chunk C (ADR-022 gate 2): the agricultural categories that add the
# conditional GROWER line to the licensing declaration («תוצרת שגידלתי בחלקתי
# בלבד»). Hebrew NAMES for the same reason as LICENSE_REQUIRED_CATEGORIES
# above — ids are seed-ordering-dependent — and must match
# backend/seed_data.py.
#
# MEH-2974 is what gave this list a BACKEND reader: the owner-invite lookup
# has to tell the acceptance page whether to render the grower box, and that
# page has no category list of its own to reason from. Until then the only
# copy lived in frontend/lib/farmer-declaration.js, which registration and the
# owner-claim page both import.
#
# This module is the one owner: the frontend reads this list (and
# LICENSE_REQUIRED_CATEGORIES) from frontend/lib/server-constants.json, which
# scripts/shared_constants.py generates from here (03/12/2026).
#
# DO NOT add a category here without the same regulatory thought the license
#        list demands — the grower line is a binding declaration about who
#        grew the produce, and MEH-2923 owns its server-side ENFORCEMENT.
FARMER_DECLARATION_CATEGORIES: tuple[str, ...] = ("ירקות", "פירות")

# MEH-2923: the grower declaration's OWN version, stamped into
# producers.farmer_declaration_version beside farmer_declared_at. Kept apart
# from DECLARATION_VERSION on purpose: that one says which licensing wording
# was agreed to, and a grower line the server never checked must not ride on
# it. New grower wording = new version string here.
FARMER_DECLARATION_VERSION: str = "2026-11-v1"

# MEH-1471: allowed keys for producers.referral_source ("מאיפה שמעת עלינו?" —
# self-reported attribution captured at the final registration step). English
# keys are stored in the DB; the Hebrew labels are rendered from i18n
# (frontend/messages/*.json → auth.register.producer.fields.referral_source.*).
# Fixed order mirrors the dropdown. Validated at the API boundary
# (ProducerRegister._validate_referral_source → 422 on an unknown value); there
# is NO DB CHECK/enum, matching the app-layer enforcement of availability_state /
# verification_doc_type. "prefer_not_to_say" is a first-class choice so the field
# can be a required dropdown without forcing a channel disclosure.
#
# DO NOT reorder or rename a key without updating the i18n label mirrors
#        (he.json/en.json auth.register.producer.fields.referral_source.options)
#        AND the REFERRAL_SOURCE_KEYS array in RegisterProducerClient.jsx — the
#        DB stores these exact strings.
REFERRAL_SOURCE_KEYS: tuple[str, ...] = (
    "business_referral",
    "friends_family",
    "instagram",
    "facebook",
    "google",
    "whatsapp_group",
    # Outreach attribution: the business was contacted directly by
    # Mehamakor (founder outreach calls). Distinct from "other" so launch-day
    # outreach can be counted without parsing free text.
    "direct_outreach",
    "other",
    "prefer_not_to_say",
)


# The channels a business may pick as its main contact button
# (producers.primary_contact_method, MEH-17 / MEH-296). The ORDER is the
# fallback order of the button: when the chosen channel has no data, the first
# channel in this order that has data is used (frontend/lib/contact-method.js
# getResolvedMethod, services/chat_business_extras.py contact_channel). The
# frontend reads this tuple from frontend/lib/server-constants.json (03/12/2026).
# DO NOT add a channel here without its href in contact-method.js contactHref
#        and its label under contact_cta.<key> in messages/{he,en}.json.
CONTACT_METHODS: tuple[str, ...] = (
    "whatsapp",
    "phone",
    "website",
    "email",
    "instagram",
    "facebook",
    "external_order",
    "reservation",  # MEH-4564
)


# MEH-4478 (Sapir 10/12): what a visitor finds at a place of the business, as
# Google Business Profile lists place attributes. A closed list, in display
# order; the owner ticks them per location (producer_locations.place_features).
# The frontend reads it from frontend/lib/server-constants.json; each key's
# label is place_features.<key> in messages/{he,en}.json.
PLACE_FEATURES: tuple[str, ...] = (
    "dine_in",
    "takeaway",
    "outdoor_seating",
    "kid_friendly",
    "dogs_allowed",
    "accessible_entrance",
    "accessible_parking",
    "accessible_restroom",
)


# MEH-2210 — how many times a REJECTED business may send itself back to the
# review queue (POST /producers/me/request-review from status "rejected").
# Server-side, in addition to the 3/hour rate limit (MEH-1236). After the cap
# the CTA is replaced by "צרו קשר" and the endpoint answers 409. The count is
# history (Producer.resubmission_count) — approve does not reset it. Sapir's
# ruling 29/08 on the card: 3.
MAX_PRODUCER_RESUBMISSIONS: int = 3

# MEH-1657: locked axis — an Event is a ONE-TIME thing on a date; a guided
# activity people sign up for is an Experience. The "workshop" and "tour"
# categories were removed (6 -> 4) because they name exactly the Experience
# side of that axis, and offering them as Event categories is what made owners
# guess which surface to publish on. The Experience category set is separate
# (frontend/lib/event-categories.js EXPERIENCE_CATEGORIES) and still carries
# both words — deliberately. Hebrew wire values are intentionally absent from
# this comment so the absence assertion in the card greps clean.
# (wire value, label key under events.categories in messages). Order = the
# order of the form's options and the filter chips; the frontend reads this
# tuple from frontend/lib/server-constants.json (03/12/2026).
EVENT_CATEGORIES: tuple[tuple[str, str], ...] = (
    ("שוק", "market"),
    ("קטיף", "harvest"),
    ("טעימות", "tasting"),
    ("אחר", "other"),
)
EVENT_CATEGORY_KEYS = {key for key, _ in EVENT_CATEGORIES}

# The 401 text for a sign-in that is broken or over. The site never shows it:
# lib/errors.js reads it from server-constants.json and says its own line.
SIGN_IN_OVER_DETAIL = "אסימון לא תקין"

# Every value of producers.status (docs/STATE_MACHINES.md). MEH-4821: the admin
# MCP and the site (frontend/lib/server-lists.js) read it here.
PRODUCER_STATUSES: tuple[str, ...] = (
    "draft",
    "pending",
    "approved",
    "rejected",
    "inactive",
)

# MEH-4821: groups of statuses that several screens and jobs ask about. Every
# status of a group buy is live or ended (tests/test_meh4821_status_groups.py).
GROUP_BUY_LIVE_STATUSES = ("open", "funded")
GROUP_BUY_ENDED_STATUSES = ("fulfilled", "cancelled")
# The goal was reached.
GROUP_BUY_REACHED_STATUSES = ("funded", "fulfilled")
# A sign-up that holds a place or waits for one.
SIGNUP_ACTIVE_STATUSES = ("registered", "waitlisted")
