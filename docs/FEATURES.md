# מהמקור — Features

> Single source of truth for **what's shipped** and **what's planned**.
> Status reflects what's currently on `main`. For the planning view
> (priorities, sequencing, "after launch + 10 producers"), see
> [ROADMAP.md](./ROADMAP.md).

| Status | Meaning |
|---|---|
| ✅ | Shipped on `main`, live on mehamakor.co.il |
| 🚧 | In progress on `staging` or a `feature/*` branch |
| 📋 | Planned, not started |
| 💡 | Idea, no commitment |

The **Version** column tells you which release a feature belongs to (v1, v2,
v3). Status is binary (shipped or not); use the Version column to skim "what's
left in v1" vs "what's planned for v2".

---

## Every page on the site — route inventory (guarded, MEH-3175)

> **This table is enforced.** `scripts/checks/features-route-guard.sh` (run by
> `run-all.sh` in the required **Repo guards** job) fails when a `page.js` under
> `frontend/app/[locale]/` has no row here, or when a row names a route that no
> longer exists. A new page = a new row in the same PR. Why: between June and
> September 2026 about 3,700 commits landed and none touched this file — workflow
> rule 11 ("update every doc your code touched") never fires for a *new*
> feature, because a new feature touches no doc (MEH-3175). Routes are written
> without the `[locale]` prefix (`/he/…` and `/en/…` both serve them).

### Visitors — discovery

| Route | What it is |
|---|---|
| `/` | Home: hero (search lives in the header on every page, MEH-3080), categories, businesses near you, events / rescue / group-buy strips, mini-map |
| `/map` | Map of businesses: clusters, category filters, search-this-area, near me, list ↔ map sync |
| `/producers` | All businesses list with filters (6 category groups, delivery, diet, open now) |
| `/producers/[category]` | SEO landing page: one category across the country, from 5 businesses (MEH-4406) |
| `/producers/[category]/[region]` | SEO landing page: one category in one region |
| `/producers/region/[region]` | SEO landing page: businesses located in one region, from 5 (MEH-4406) |
| `/producers/diet/[dietSlug]` | SEO landing page: businesses by diet (vegan, gluten-free …) |
| `/producers/holiday/[holidaySlug]` | SEO landing page per holiday, same URL every year (MEH-4285) |
| `/producers/season` | «מה בעונה עכשיו»: in-season businesses, recipes, every holiday page, the owners' guide (MEH-4406) |
| `/[slug]` | Business page (canonical vanity URL): products, about, order/contact, delivery checker, reviews, events, recipes, mini-map |
| `/[slug]/recipes/[recipe_id]` | A business's recipe, with servings scaler and ingredient checklist |
| `/producer/[id]` | Business page by id (legacy entry; same component as `/[slug]`). A business with a slug answers a 308 to `/{slug}` (MEH-3708); `?preview=1` keeps the id page |
| `/p/[slug]` | Redirect stub to `/[slug]`, noindex |
| `/business-gone` | Shown (via middleware rewrite) for a deleted business URL |
| `/events` | Events hub tab: markets, farm days, workshops; date chips. With no events, or one or two and no filter, businesses to buy from on the spot follow (from 3 up) |
| `/events/[id]` | Event page: details, add to calendar (ICS), registration |
| `/experiences` | Community experiences / workshops hub tab. Empty: the owner's add button, then businesses to visit (these also follow one or two experiences) |
| `/experiences/[id]` | Experience page |
| `/rescue` | Surprise bags (food rescue) hub tab: reserve a bag, pickup window. No bags: the alert line, then businesses to visit |
| `/rescue/[offerId]` | One surprise bag: price vs worth, pickup window, map, what is usually inside, allergens, how pickup works, cancellation, reserve (MEH-3586) |
| `/group-buys` | Group buys hub tab: join a group, progress to target. No groups: the alert line, then «עכשיו בעונה» businesses |
| `/group-buys/[id]` | Group buy page |
| `/organizers/[slug]` | Public page of a markets / events organizer and their events |
| `/recommend` | «המליצו על בית עסק» — suggest a business (goes to the outreach pipeline) |
| `/surprise` | «הפתיעו אותי»: rounds of 12 cards to swipe (products, and what is open of surprise bags, group buys, events and experiences); right keeps, left passes, buttons and arrow keys do the same; «אהבתי» is kept in this browser; noindex |
| `/categories` | All categories in one grid, tiles with a business count (MEH-4615) |

### Visitors — account

| Route | What it is |
|---|---|
| `/login` | Log in: email + password, Google, Apple |
| `/register` | Visitor sign-up |
| `/forgot-password` | Request a password reset email |
| `/reset-password` | Set a new password from the email link |
| `/verify-email` | Email verification landing |
| `/account-deleted` | Landing after an account is deleted (MEH-3248) |
| `/favorites` | Saved businesses and items, with alert preferences (new events, group buys, rescue bags). Signed out: the businesses saved in this browser, moved to the account on sign-in (MEH-4785) |
| `/favorites/shared/[token]` | MEH-4783: the live, view-only list of businesses behind a shared favourites link; no sign-in, no owner name, noindex |
| `/cart` | MEH-4069 follow-up (14/12/2026): «העגלות שלי», every business cart saved in this browser, one card per business (the business's logo and name linking to its page, a bin that asks «לרוקן את העגלה של …?» before emptying it, each line's photo, price with its unit and an outlined − n + stepper, a «סה״כ» row, how much is missing to the business's minimum, a full-width «להמשך ההזמנה» to the business page with the order sheet open (`?order=open`, MEH-4821); 22/12/2026 design pass). Reached from the shopping-bag icon in the header on desktop (count badge), and on a phone from the round cart button at the end of the bottom bar (MEH-4821, 25/12); a business page has no bottom bar, so there the header keeps the icon on a phone too; the owner dashboard and the admin show the account there, not a cart; noindex With no cart: «צפית לאחרונה» (from 3 views in this browser) and the businesses that take orders on the site (23/12/2026) |
| `/my-group-buys` | MEH-3609 page; since MEH-3698 a redirect to `/my-orders`, where group buys are listed. Not in the menus |
| `/my-orders` | MEH-3525 · MEH-3698: one list of the signed-in buyer's product orders, group buys and surprise bags, «פעילות» then «קודמות»; each row shows the business's photo, what was ordered, business and date, a kind tag and a status pill (MEH-4066); each row opens that item's page. In the account menus only for someone with at least one |
| `/messages` | Redirect to the shopper FAQ on `/about#faq`; the site has no inbox (23/12/2026) |
| `/settings` | Profile, security, notifications, delete account |
| `/registration/[token]` | Cancel an event registration from the confirmation email (noindex) |
| `/newsletter/confirm` | Newsletter double opt-in: the link in the confirm email lands here (MEH-3300, #4636) |
| `/newsletter/unsubscribe` | Newsletter unsubscribe |
| `/delivery-waitlist/unsubscribe` | Leave a delivery-area waitlist |
| `/unsubscribe/weekly` | Stop the weekly owner summary email (MEH-3079) |
| `/unsubscribe/owner` | Stop one category of owner emails (tips, info reminders, review alerts, weekly summary) — notifications audit 10/12 |
| `/order-destinations/verify` | The email address a business added confirms it wants the business's new orders; a button click, never on open (MEH-4432) |
| `/unsubscribe/cart-reminders` | Stop the email about an order you didn't send (Refs MEH-4069) |
| `/unsubscribe/order-copies` | Stop a business's order copies to this inbox (MEH-4429) |
| `/freshness/confirm` | «כן, הכול נכון» landing from the monthly owner freshness email (MEH-3393) |
| `/holiday-hours/confirm` | Landing for the pre-holiday hours email: «פתוחים כרגיל» / «סגורים בחג» / stop the reminder (MEH-4568) |
| `/draft-preview/[token]` | Token link: an owner previews her draft business page and consents to publish (MEH-3377) |
| `/v/[token]` | Short token link (`mehamakor.co.il/v/<12 characters>`) to the same draft preview; the new form of `/draft-preview/[token]` (MEH-3896) |
| `/c/[token]` | Short token link (`mehamakor.co.il/c/<12 characters>`) to the owner-claim page; the new form of `/claim/[token]` (MEH-3896) |
| `/delivery-waitlist/host-confirm` | A pickup-point host confirms from the email link |

### Business owners

| Route | What it is |
|---|---|
| `/join` | Recruitment landing for business owners: three benefits, how it works, FAQ |
| `/join/tools` | The full list of business tools, moved off /join (MEH-4024); also the full Instagram/WhatsApp comparison and the sample product card, and under the tools list the two no-signup tools, the presence check and the price calculator (22/12, moved below the list 24/12) |
| `/join/pricing` | Pricing for business owners (ADR-042) |
| `/join/orders` | How a business takes orders through the site (MEH-3981) |
| `/join/rescue` | How a business sells surprise bags through the site (MEH-4316) |
| `/join/group-buys` | How a business opens a group buy through the site (MEH-4316) |
| `/join/check` | Free presence check for business owners: up to 14 questions by the kind of business (5 when not online yet), a score, what Mehamakor fills in (MEH-4407); linked from /join/tools, under the tools list and indexed since 22/12 |
| `/join/check/s/[score]` | The shared link of a presence-check result: the same check, with a preview image of the score (MEH-4407 v2, noindex) |
| `/register/producer` | Business sign-up wizard (manual admin approval after) |
| `/register/organizer` | Markets / events organizer sign-up (same wizard, kind=organizer) |
| `/claim` | Claim an existing business page (after the token step) |
| `/claim/[token]` | Claim link landing; moves the token to sessionStorage |
| `/oauth/authorize` | Owner MCP: the consent page where a business owner approves connecting Claude / ChatGPT to her page |
| `/order/[id]` | A buyer's on-site order: status (follows the business by itself while the order is open, and the logo's flower opens once right after sending, 23/12/2026), the time she asked for while pending (MEH-3960), who got the request while it is pending (contact name and owner photo, MEH-4859), hand-over time and place, pickup code, what to pay, cancel or accept a proposed change, «הוספה ליומן» once confirmed or ready (MEH-3616). The business name links to its page, with its contact button, and a confirmed pickup gets Waze / Google Maps to the address (MEH-3755). «להזמין שוב» once finished (MEH-3764: the items still on the menu go back in the cart on the business page, the rest are named). The link in every order message, token after `#t=`; noindex, no-referrer; 404 while `PRODUCT_ORDERS_ENABLED` is off (MEH-3216 stage 5a) |
| `/owner-invite` | Accept an invite to co-manage a business (after the token step) |
| `/owner-invite/[token]` | Owner-invite link landing |
| `/staff-invite` | Accept an invite to handle a business's orders (MEH-3526, after the token step) |
| `/staff-invite/[token]` | Order-staff invite link landing |
| `/producer/dashboard` | Dashboard home: status, next steps, availability, daily actions |
| `/producer/dashboard/edit` | Edit the business page (details, photos, products, locations, delivery, payment methods, hours) |
| `/producer/dashboard/preview` | See the page before approval |
| `/producer/dashboard/orders/preview` | «צפייה בטופס ההזמנה»: her business page in preview mode with her own order menu, so she sees the order form a buyer gets (slots, cancel line, minimum) even before ordering is on; sending makes a practice order with no WhatsApp code (MEH-3746, MEH-4882) |
| `/producer/dashboard/orders/practice` | «הזמנת ניסיון»: the order the owner sent from her own preview, on her side and on the customer's, up to «נמסרה» or a decline; nothing is saved and nothing is sent; a reload goes back to the form (MEH-4882) |
| `/producer/dashboard/orders/day` | The day sheet: one order day (`?d=YYYY-MM-DD`) with what to pack, the pickups by place and the deliveries in driving order with Waze and a call button; prints on its own. Entry: «כל ההזמנות של …» under «מה להכין» (MEH-4201) |
| `/producer/dashboard/orders/new` | «הוספת הזמנה»: a compact list of the products open for ordering with the same order form (MEH-3816; was the whole business page), where the owner adds an order she took by phone, WhatsApp or at the stall; it is sent to `POST /producers/me/product-orders/manual` with no code, born confirmed, and the site sends no message about it (MEH-4200) |
| `/producer/dashboard/insights` | Views, WhatsApp clicks, searches, cities, followers |
| `/producer/dashboard/orders` | «הזמנות» on-site orders: four lists and every action, each product's «פתוח להזמנה באתר» / «אזל כרגע» switches and «כמה אפשר להזמין ליום» (per size too; daily stock, 27/11), «מה להכין» above the lists for each pickup day of the coming week (confirmed apart from waiting, against the day's limit), «וואטסאפ ללקוח» on each card, ordering settings with one cap per slot, weekly hand-over hours (both folded once ordering is on with a window); a tab with a waiting-count. Exists only while the server has `PRODUCT_ORDERS_ENABLED` (its settings route 404 → no tab, page 404) (MEH-3316) |
| `/producer/dashboard/whats-new` | «מה חדש» release notes for business owners |
| `/producer/dashboard/followers` | Redirect stub to the insights followers section |
| `/producer/dashboard/reviews` | Read and reply to reviews; ask for reviews |
| `/producer/dashboard/tools` | «כלים» tab: tools grouped by task (offer to customers, reviews, bring in customers, content); «אירועים» and «הזדמנויות» open in place (MEH-3669); «שיתוף» is one tile to its own page (MEH-3749), in its own group «להביא לקוחות» (MEH-3787) |
| `/producer/dashboard/share` | «שיתוף»: three tabs, «קישור ו־QR» · «פוסטים מוכנים» · «ביקורות» (`?tab=` opens one, MEH-4467); approved business only, opened from «כלים» (MEH-3749) |
| `/producer/dashboard/qr-card` | Printable QR kit: A6 counter card, A4 poster, folded table sign, sheet of 12 stickers (MEH-3557) |
| `/producer/dashboard/billing` | «המסלול שלכם»: before a billing notice it says everything is free; while one runs the business chooses a track and approves the payment terms (a launch joiner only approves); after it, the track that runs, or, with no approval, that paid orders stopped and the form that opens them again. Opened from the home's «מה ממתין לטיפול» row and the notice email (MEH-3180) |
| `/producer/dashboard/offer` | «הטבה»: the business's one offer to customers, from «כלים» › «מבצעים והטבות» (MEH-3785; was a card in the edit tab) |
| `/producer/dashboard/punch-card` | «כרטיסייה ללקוחות»: a gift for a customer after a number of handed site orders, from «כלים» › «מבצעים והטבות» |
| `/producer/dashboard/google-profile` | «הפרופיל שלכם בגוגל»: Google Business Profile guide, owner self-link of the profile, live check that name, phone and website match (MEH-3641) |
| `/producer/dashboard/events` | Manage events |
| `/producer/dashboard/events/new` | Create an event |
| `/producer/dashboard/events/[id]/edit` | Edit an event |
| `/producer/dashboard/experiences` | Manage experiences |
| `/producer/dashboard/experiences/new` | Create an experience |
| `/producer/dashboard/experiences/[id]/edit` | Edit an experience |
| `/producer/dashboard/group-buys` | Manage group buys |
| `/producer/dashboard/recipes` | Manage recipes |
| `/producer/dashboard/recipes/[id]/edit` | Edit a recipe |
| `/producer/dashboard/rescue` | Manage surprise bags: offers, reservations, pickups |
| `/producer/dashboard/rescue/counter-card` | A5 card for the till: check the code, hand over the bag |
| `/producer/dashboard/rescue/schedule` | Weekly surprise-bag routine per pickup point, and the days to skip |
| `/join/for/[type]` | One /join page per type: cakes, bakery, farm, dairy and eggs, pantry, cooked to order, food workshops (MEH-4619) |
| `/order/handover` | One day's list for a pickup host or a driver, opened by the link the owner sends from the day sheet; no account, noindex, ends 24 hours after the last handover (MEH-4232) |
| `/join/compare` | What a business gains from a shop here (found in search, one link, a menu read from a photo), then selling without a site or with one compared with a shop, the full table behind a tap, and what it costs; linked from the compare block on /join and /join/tools (MEH-4574) |

### About, trust and legal

| Route | What it is |
|---|---|
| `/about` | About Mehamakor: story, values |
| `/about/process` | How a business gets onto the site (approval process) |
| `/about/badges` | What every badge means and who stands behind it |
| `/about/why-local` | Why buy local |
| `/about/for-businesses` | For businesses: why join |
| `/about/for-businesses/guides` | Guides index for owners |
| `/about/for-businesses/guides/business-story` | Guide: writing your story |
| `/about/for-businesses/guides/customer-messages` | Guide: answering customer messages |
| `/about/for-businesses/guides/product-photography` | Guide: product photos |
| `/about/for-businesses/guides/asking-for-reviews` | Guide: asking customers for reviews |
| `/about/for-businesses/guides/product-pricing` | Guide: pricing a product |
| `/about/for-businesses/guides/getting-found` | Guide: how customers find you (Google profile, link, QR, insights) |
| `/about/for-businesses/guides/delivery-days` | Guide: pickup points, delivery zones, hours per point, the day sheet, WhatsApp-only (MEH-4203) |
| `/about/for-businesses/guides/whatsapp-replies` | Guide: WhatsApp Business greeting, away message and quick replies, with ready texts (MEH-4405) |
| `/about/for-businesses/guides/events-workshops` | Guide: publishing a workshop or an event (event vs experience, fields, schedule shapes, review, cancelling a date) (MEH-4423) |
| `/about/for-businesses/guides/getting-paid` | Guide: how customers pay the business directly (payment card, pay-ahead link, marking paid, fees) (MEH-4423) |
| `/about/for-businesses/guides/self-check` | Guide: seven free checks of where a business shows up (Google, same details everywhere, reviews, AI answers, links) (Refs MEH-3429) |
| `/about/for-businesses/guides/seasonal-calendar` | Guide: holiday calendar for businesses |
| `/stories/[slug]` | A story about one business, ending on its card (MEH-3994); only published stories are built |
| `/contact` | Contact form |
| `/accessibility` | Accessibility statement (IS 5568) |
| `/privacy` | Privacy policy |
| `/terms` | Terms of use |
| `/mcp` | How to connect an AI assistant (Claude, ChatGPT, any MCP client) to the public MCP server, plus sections for the customer and business-owner servers (linked from the footer); the documentation URL the connector directories link to (MEH-2109) |
| `/help` | Help: questions of customers and of businesses in one place, with a search that also covers the owner guides |
| `/terms/business` | Terms for businesses (part of /terms): licensing, indemnity, customer details, pricing |
| `/help/cancel` | How to cancel an order, a sign-up, a group buy or a surprise bag; linked from the footer of every page |

### Admin (`/admin`, admin role only)

| Route | What it is |
|---|---|
| `/admin` | «מה מחכה לטיפול»: how many decisions wait, the most urgent one, «להתחיל», and a row for each kind |
| `/admin/approvals` | Everything that waits for a decision, one item on the screen at a time, from the most urgent: approve, reject, ask for a fix, skip, undo. `?kind=` starts with one kind (MEH-2359) |
| `/admin/billing` | Billing: per-business results against the ADR-042 threshold (MEH-3180); a list of what is worth a look, shown once billing notices open |
| `/admin/audit-log` | Admin audit log: who changed what in the admin area (MEH-3306, #4771) |
| `/admin/emails` | Sent emails of the last 30 days: what, to whom, when, whether each arrived, and send again (MEH-3404); a second tab with the coming holiday emails: text, time, recipients, edit, cancel (MEH-4210) |
| `/admin/copy` | Site copy: every string in `he.json` by group, with the screens that read it, search and a screen filter; read only (MEH-3672) |
| `/admin/ai-visibility` | AI-visibility test: start a run of customer questions in Gemini and Claude for up to 10 businesses, follow its status and the month's calls against the hard limits |
| `/admin/producers` | Businesses: search, approve, request changes, edit |
| `/admin/producers/new` | Add a business by hand |
| `/admin/producers/[id]/edit` | Edit a business |
| `/admin/name-change-requests` | Business name changes the AI did not approve, or of a business with a checked document |
| `/admin/requests` | What people wrote to us and waits for an answer by hand, with «נענה» (MEH-4467) |
| `/admin/testimonials` | Customer-praise screenshots waiting for approval (MEH-4271) |
| `/admin/videos` | Videos sent before 30/12/2026 that wait for approval; new ones show at once (MEH-339) |
| `/admin/category-requests` | New category requests |
| `/admin/kashrut` | Kashrut certificate review |
| `/admin/reviews` | Review moderation |
| `/admin/recipes` | Recipe moderation |
| `/admin/experiences` | Experience moderation |
| `/admin/group-buys` | Group buys overview |
| `/admin/reports` | User reports, flagged and hidden content |
| `/admin/outreach` | Lead pipeline (incl. community suggestions) |
| `/admin/whatsapp-failures` | Undelivered outbound WhatsApp messages; outside production also the messages the guard blocked, with their content (MEH-3402) |
| `/admin/users` | Users |
| `/admin/content` | Category editor |
| `/admin/analytics` | Site analytics |
| `/admin/social-posts` | Posts queued for Mehamakor's Instagram and Facebook, one per newly approved business that agreed; mark published / failed / skipped (MEH-3327) |
| `/admin/settings` | Settings |
| `/admin/help` | «איך עושים…» — searchable admin how-to |

### Developer only

| Route | What it is |
|---|---|
| `/dev/components` | Component gallery; 404 in production |
| `/dev/viewport` | iPhone viewport readout for the bottom-nav drift (MEH-4347); 404 on the production deployment |
| `/dev/viewport-home` | Home page with the same readout floated over it (MEH-4347); 404 on the production deployment |

---

## v1 — MVP (live)

### Discovery & browse

| Status | Version | Feature | Where |
|---|---|---|---|
| ✅ | v1 | Homepage hero (Ken Burns background); its search pill moved to the header sheet in MEH-3080 | `frontend/app/[locale]/page.js` |
| ✅ | v1 | Category grid with hand-drawn line-art icons (6 categories) | `frontend/components/icons/CategoryIcons.jsx` |
| ✅ | v1 | Marquee strip between sections (paused on hover, reduced-motion safe) | `frontend/app/[locale]/page.js` |
| ✅ | v1 | Large card on a phone: swiped photos are products with name and price; the delivery minimum shows in the delivery line, on a card whose business has one minimum everywhere it delivers | `frontend/components/CardPhotoSwipe.jsx`, `CardFulfillmentLine.jsx`, `GET /search/card-products` |
| ✅ | v1 | Producers grid with skeleton loaders | `frontend/components/ProducerCard.jsx`, `Skeleton.jsx` |
| ✅ | v1 | Map (`/map`) — Leaflet + clustering + category-colored markers | `frontend/app/[locale]/map/MapClient.jsx`, `MapComponent.jsx` |
| ✅ | v1 | "חפשי באזור זה" (search-this-area) — Airbnb pattern, committed bounds | `MapClient.jsx` |
| ✅ | v1 | "קרוב אלי" (geolocation) — single re-used marker, no leak | `MapComponent.jsx` |
| ✅ | v1 | Map ↔ list hover sync (bidirectional) | `MapClient.jsx` |
| ✅ | v1 | Mobile bottom-sheet for selected producer | `MapClient.jsx` |
| ✅ | v1 | Category legend = filter (toggleable), one row per group since MEH-3076 | `map/components/MapPane.jsx` |
| ✅ | v1 | Producer detail page with sticky contact sidebar | `frontend/app/[locale]/[slug]/page.js`, `producer/[id]/ProducerDetail.jsx` |
| ✅ | v1 | Producer detail — mobile column order fixed (name above fold), inline mobile CTA, IO StickyContactBar | `producer/[id]/ProducerDetail.jsx` |
| ✅ | v1 | Producer detail — short_description subtitle + contact_name micro-line | `producer/[id]/ProducerDetail.jsx` |
| ✅ | v1 | Producer detail — highlights strip (grass_fed/organic/delivery/kosher chips) | `producer/[id]/ProducerDetail.jsx` |
| ✅ | v1 | Producer detail — vacation banner + sidebar dim + sticky bar vacation state (no dim when the business takes site orders and has a return date; the order sheet says it is on vacation, MEH-4467) | `producer/[id]/ProducerDetail.jsx` |
| ✅ | v1 | ImageGallery compact placeholder (emoji+initials, h-120px) | `frontend/components/ImageGallery.jsx` |
| ✅ | v1 | Producer reviews + star ratings (1 review per user, upsert) | `frontend/components/ReviewsSection.jsx` |
| ✅ | v1.5.1 | Report a review — ⋮ on each review card (public page + owner dashboard), reason list, email to admin, no automatic action (MEH-3260) | `frontend/components/ReviewReportMenu.jsx` |
| ✅ | v1.5.32 | Report a recipe, experience, event or group buy — small link at the end of each page (signed-in), one report per visitor per item, admin list names the item (MEH-4182) | `frontend/components/ReportButton.jsx` |
| ✅ | v1 | Image gallery with keyboard nav + 44px touch targets | `frontend/components/ImageGallery.jsx` |
| ✅ | v1 | Slug-based producer URLs (`/cow-farm-name`) | `frontend/app/[locale]/[slug]/page.js` |
| ❌ | v1 | "מהמטבח של השכן" — `/neighbor` page, removed (MEH-793; backend MEH-796) | — |
| ✅ | v1 | Events: list, filter, detail (`/events`, `/events/:id`) | `frontend/app/[locale]/events/` |
| ✅ | v1 | Upcoming events preview on homepage (3 cards) | `frontend/app/[locale]/page.js` |
| ✅ | v1 | Community experiences: list, submit, detail (`/experiences`, `/experiences/new`, `/experiences/:id`) | `frontend/app/[locale]/experiences/` |
| ✅ | v1 | Unified browse tab bar on `/events` (אירועים בחוות / חוויות וסדנאות) | `frontend/app/[locale]/events/EventsClient.jsx` |
| ✅ | v1 | About page (`/about`) with founder story + values + contact form | `frontend/app/[locale]/about/AboutClient.jsx` |

### Auth & accounts

| Status | Version | Feature | Where |
|---|---|---|---|
| ✅ | v1 | Email + password registration with feminine-voice validation | `frontend/app/[locale]/register/page.js` |
| ✅ | v1 | Multi-step producer registration (3 steps) | `frontend/app/[locale]/register/producer/page.js` |
| ✅ | v1 | Google OAuth | `frontend/components/GoogleAuthButton.jsx` |
| ✅ | v1 | Apple OAuth | `frontend/components/AppleAuthButton.jsx` |
| ✅ | v1 | JWT auth (15-minute access token + 14-day refresh, secret from env, never default — `.claude/rules/security.md`) | `backend/app/auth.py` |
| ✅ | v1 | DELETE /users/me (App Store compliance) | `backend/app/routers/auth.py` |
| ✅ | v1 | Welcome email (consumer + producer flavors, fail-open) | `backend/app/routers/auth.py` |

### Producer-only

| Status | Version | Feature | Where |
|---|---|---|---|
| ✅ | v1 | Producer dashboard (`/producer/dashboard`) — availability + favorites + quick links | `frontend/app/[locale]/producer/dashboard/page.js` |
| ✅ | v1 | Toggle "available today" | `backend/app/routers/producer_me.py` |
| ✅ | v1 | Add event from dashboard | `frontend/app/[locale]/producer/dashboard/events/new/page.js` |
| ✅ | v1.5.1 | «מה חדש» for business owners (MEH-3200): a top card on the dashboard home while the newest release is unseen, a fixed row above «צריכים עזרה?», and an archive page (the three newest updates with a title and a link to the tool, the rest folded by month and grouped by area; the card shows three lines and a link to all, MEH-4467); plus a one-time welcome card for a business ≤ 30 days old (its «שאלה?» line opens the shared support sheet — WhatsApp · email · form, `frontend/components/SupportContactSheet.jsx`, MEH-3720). Part 2: a «חדש» pill on a new «כלים» tile + a dot on the tab for 14 days, and once-only first-moment cards (first review / WhatsApp click / 100 views / first follower). Seen state in localStorage | `frontend/lib/whats-new.js`, `frontend/components/producer/WhatsNew*.jsx`, `frontend/app/[locale]/producer/dashboard/whats-new/page.js` |
| ❌ | v1 | Follow / unfollow producers — button removed (MEH-1363), endpoints removed (MEH-2370); interest is a favorite. `producer_followers` table dropped (MEH-2392) | — |

### Home cooks (`/neighbor`)

❌ Removed. The page went in MEH-793; the API was unmounted in MEH-1406; the rows, the code and the tables are being removed by MEH-796 (MEH-3645 rows, MEH-3646 code, then a table drop).

### Moderation and forms

| Status | Version | Feature | Where |
|---|---|---|---|
| ✅ | v1 | Experiences moderation: Claude Haiku pre-check + admin approval gate | `backend/app/services/experience_moderation.py`, `backend/app/routers/admin_experiences.py` |
| ✅ | v1 | Approved-business edit check (MEH-3261): changed description / tagline / owner story and product name / description / ingredients / storage («אחסון ותוקף», MEH-3444) / cereal and nut detail (MEH-3442) go through the AI check (REJECTED → 422, nothing saved; fail-open saves); an admin email only when the AI FLAGGED the text (MEH-3995) | `backend/app/services/approved_edit_moderation.py`, `backend/app/routers/producer_me.py` |
| ✅ | v1 | `/admin/experiences` queue with tabs, approve / request-changes / reject + feedback modal | `frontend/app/[locale]/admin/experiences/page.js` |
| ✅ | v1 | Address autocomplete via Nominatim (street + house number) | `frontend/components/AddressSearch.jsx` |

### AI features

| Status | Version | Feature | Where |
|---|---|---|---|
| ✅ | v1 | AI Q&A chat widget (Hebrew, claude-haiku-5-5 via `AI_FAST_MODEL`, desktop + mobile — mobile icon-only and always shown above the BottomNav (hid on scroll-down under MEH-2499 until 4/11/2026, MEH-2664)) | `backend/app/routers/chat.py`, `frontend/components/ChatWidget.jsx` |
| ✅ | v1 | Upload a menu → product rows (MEH-3430): the owner photographs her menu or uploads a PDF, an Excel file, a CSV or a Google Sheets link on the products card (MEH-4821; `frontend/components/ListSources.jsx`, shared with sign-up), Opus 5.5 reads it (`AI_MENU_MODEL`), she checks and publishes. No key → 503 and she adds by hand. Also from screenshots of a Wolt store or a whole WhatsApp catalog (MEH-4590): products already on the page are offered as an update, delivery rows go to the delivery card | `backend/app/routers/menu_import.py`, `frontend/components/MenuImport.jsx` |
| ✅ | v1 | Import products from a sheet (MEH-4425): after products were imported from a Google Sheet, the products card offers to connect it (MEH-4821; no row of its own); new items go live once the AI approves them (a doubt waits for the admin), products from the list get price and stock, a missing one is marked sold out. Updates on «עדכון עכשיו» or a new file (no nightly run yet) | `backend/app/routers/catalog_connections.py`, `frontend/components/CatalogSync.jsx` |
| ✅ | v1 | Fill the page from free text (MEH-3483): «ספרו לנו על העסק» at the top of the edit hub (and the admin edit page). The owner writes about her business; Claude drafts description, categories, delivery cities, hours and contact details from the text only; she ticks what to keep and it saves through the normal edit routes. No key → 503 and she fills by hand | `backend/app/routers/page_fill.py`, `frontend/components/PageFillPanel.jsx` |
| 📋 | v2 | AI search agent — natural-language search ("בשר grass-fed בחיפה") | [ROADMAP.md](./ROADMAP.md) |
| 📋 | v2 | Migrate chat widget to `claude-agent-sdk` with tool use | [ROADMAP.md](./ROADMAP.md) |
| 📋 | v2 | Migrate moderation pipeline to agent loop with follow-up tools | [ROADMAP.md](./ROADMAP.md) |

### Admin (`/admin`)

| Status | Version | Feature | Where |
|---|---|---|---|
| ✅ | v1 | Dashboard with 4 stat cards | `frontend/app/[locale]/admin/page.js` |
| ✅ | v1 | Producers management — search, approve, edit (ambassador toggle removed MEH-2509) | `frontend/app/[locale]/admin/producers/` |
| ✅ | v1 | Users management | `frontend/app/[locale]/admin/users/` |
| ✅ | v1 | Reports — user reports, most urgent first | `frontend/app/[locale]/admin/reports/` |
| ✅ | v1 | Category editor | `frontend/app/[locale]/admin/content/` |
| ✅ | v1 | Analytics | `frontend/app/[locale]/admin/analytics/` |
| ✅ | v1 | Settings | `frontend/app/[locale]/admin/settings/` |
| ✅ | v1.5 | MEH-3182: Billing, read-only (`/admin/billing`): businesses over the results threshold, what each would pay, billing off in launch; MEH-3189: income this year against the exempt-dealer ceiling, warning at 70% and 90%; monthly CSV export (`frontend/lib/admin-billing-export.js`, `frontend/components/admin/BillingCsvButton.jsx`) | `frontend/app/[locale]/admin/billing/page.js`, `backend/app/services/billing_summary.py` |
| ✅ | v1 | Admin seed via `ADMIN_EMAIL` + `ADMIN_PASSWORD` env vars | `backend/seed_data.py` |
| 🚧 | v1 | MEH-51: Kashrut badge review queue (`/admin/kashrut`) — approve/reject with notes | `frontend/app/[locale]/admin/kashrut/page.js`, `backend/app/routers/admin_kashrut.py` |
| 🚧 | v1 | MEH-51: 5-tier Trust Ladder — real-time computed, TrustBadge.jsx + KashrutBadgeStrip.jsx | `backend/app/services/trust_tier.py`, `frontend/components/TrustBadge.jsx` |
| 🚧 | v1 | MEH-51: Phone verification via WhatsApp OTP (step 4 of producer registration) | `backend/app/routers/producer_me_review.py`, `frontend/app/[locale]/register/producer/page.js` |
| 🚧 | v2 | MEH-3216: on-site ordering («בקשת הזמנה») — server stages only so far, dark behind `PRODUCT_ORDERS_ENABLED`: order tables + status rules + business settings (MEH-3218), weekly hand-over windows + order menu (MEH-3262), the order itself: phone code, sending, buyer status by token, business actions (MEH-3263), messages to business and buyer + the expiry timer, Shabbat-aware (MEH-3296). No screen yet | `backend/app/routers/product_orders.py`, `product_order_offer.py`, `product_order_buyer.py`, `product_order_business.py`, `backend/app/services/product_order_state.py`, `product_order_slots.py`, `product_order_create.py`, `product_order_actions.py` |

Detail: [ADMIN.md](./ADMIN.md)

### Analytics (feature/producer-analytics, April 2026)

Shipped as one atomic PR. No new JS dependencies — charts are inline
SVG following the admin dashboard precedent. Privacy-minimized: IPs are
SHA-256 hashed with a secret salt (the JWT secret), raw IP is never
stored.

| Status | Version | Feature | Where |
|---|---|---|---|
| ✅ | v1 | `producer_page_views` + `producer_whatsapp_clicks` models + auto-migration | `backend/app/models/models.py`, `backend/app/main.py::_migrate_columns` |
| ✅ | v1 | View tracking on `GET /producers/{id}` — best-effort, bot UA filter, SHA-256 IP hash, city from authed viewer, referrer allowlist | `backend/app/services/analytics.py::track_producer_view`, `backend/app/routers/producers.py::get_producer` |
| ✅ | v1 | `POST /producers/{id}/whatsapp-click` — anonymous, rate-limited 10/min per IP | `backend/app/routers/producers.py::record_whatsapp_click` |
| ✅ | v1 | Fire-and-forget `navigator.sendBeacon` from the WhatsApp CTA (producer detail page, through `pingWhatsAppBeacon`) | `frontend/app/[locale]/producer/[id]/ProducerDetail.jsx`, `frontend/lib/contact-tracking.js` |
| ✅ | v1 | `?from=search` / `?from=home` referrer threading through `ProducerCard` (homepage grid, "newest" strip, /map) | `frontend/components/ProducerCard.jsx`, `frontend/app/[locale]/page.js`, `frontend/app/[locale]/map/MapClient.jsx` |
| ✅ | v1 | `GET /producers/me/analytics` — 7d/30d/total windows for views/search/whatsapp, follower delta, avg rating, home products count, 30-day zero-filled views_by_day, top 5 cities | `backend/app/routers/producer_me_analytics.py::producer_analytics` |
| ✅ | v1 | Producer dashboard (`/producer/dashboard`) — 6 stat cards + inline SVG line chart + inline SVG horizontal bar chart + 3 quick links + availability hero | `frontend/app/[locale]/producer/dashboard/page.js` |
| ✅ | v1 | Admin dashboard extension — 4 secondary stat cards (weekly deltas + events + experiences) + DAU 30d line chart + top 10 cities + server health panel | `frontend/app/[locale]/admin/page.js`, `backend/app/routers/admin_extra.py::get_dashboard` |
| ✅ | v1 | `pending_moderation_count` badge on admin sidebar — sums pending producers + open reports + flagged home products + pending experiences + pending kashrut requests | `frontend/app/[locale]/admin/layout.js` |
| ✅ | v1 | `users.last_active_at` + throttled (5 min) bump inside `get_current_user` — feeds the DAU chart | `backend/app/auth.py`, `backend/app/models/models.py::User.last_active_at` |
| ✅ | v1 | Sliding-window request metrics (per-process, 1-hour deque) for admin `server_health` panel | `backend/app/services/analytics.py::record_request / server_health`, `backend/app/main.py::record_request_metrics` middleware |
| ✅ | v1 | 22 TDD pytest cases covering tracking, endpoints, windows, aggregations, moderation sum | `tests/test_analytics.py` |

### Cross-cutting infra

| Status | Version | Feature | Where |
|---|---|---|---|
| ✅ | v1 | PWA: manifest with map and favorites shortcuts, install row in the account menu, offline page (MEH-4793) | `frontend/public/manifest.json` (/en: `frontend/public/manifest-en.json`, MEH-4380), `frontend/components/InstallPrompt.jsx`, `frontend/public/sw.js` (push + offline page, registered by `frontend/components/ServiceWorkerRegister.jsx`), `frontend/public/offline.html`, `frontend/public/offline-en.html` |
| ✅ | v1 | Responsive bottom navigation: home, map and account in a floating pill, and the cart in a circle of its own beside it (MEH-4821, MEH-4467), the same on every page. «הזדמנויות» (events, experiences, group buys, surprise bags) joins after the map by itself once three businesses have something open, and stays (`opportunities_tab_shown` in `backend/app/services/offer_supply.py`). Above each list of businesses: `BusinessListBar.jsx`, with two cards in a row or one large card | `frontend/components/BottomNav.jsx` · `frontend/components/BottomNavCart.jsx` |
| ✅ | v1 | Toast system (`role="status" aria-live="polite"`) | `frontend/lib/toast.js`, `Toaster.jsx` |
| ✅ | v1 | Cookie banner | `frontend/components/CookieBanner.jsx` |
| ✅ | v1 | Open Graph + Twitter metadata on all pages | `frontend/app/[locale]/layout.js` + each `page.js` |
| ✅ | v1 | Microsoft Clarity analytics (opt-in via env var) | `frontend/app/[locale]/layout.js` |
| ✅ | v1 | Sentry error monitoring scaffolding (opt-in via env var) | `frontend/sentry.*.config.js` |
| ✅ | v1 | Cloudinary `f_auto,q_auto` injection on all images | `frontend/lib/cloudinary.js` |
| ✅ | v1 | Print stylesheet | `frontend/app/globals.css` |
| ✅ | v1 | RTL Hebrew throughout, feminine voice (locked micro-copy in [DESIGN.md](./DESIGN.md)) | — |
| ✅ | v1 | All images have alt text + lazy loading | — |
| ✅ | v1 | `prefers-reduced-motion` honored across Ken Burns / marquee / cursor / counter | — |

### Legal compliance (Israel, April 2026)

Shipped in PR #23 + #24 + #31 as the legally-required surface for an Israeli
directory platform. All four pages are linked from the Footer's שקיפות ואמון
column and use staging's `SECTIONS`-array layout with `font-headline` + `site-text` tokens.

| Status | Version | Feature | Where |
|---|---|---|---|
| ✅ | v1 | `/privacy` — Privacy Policy aligned with חוק הגנת הפרטיות amendment 13 (2025); data categories, third parties (Cloudinary/Google/Anthropic/Twilio/Vercel/Railway), user rights, cookies, 18+, contact | `frontend/app/[locale]/privacy/page.js` |
| ✅ | v1 | `/terms` — Terms of Use: directory-only platform; seller licensing responsibility under חוק רישוי עסקים התשכ״ח–1968; 18+ requirement; violation reporting; Israeli governing law + Tel Aviv jurisdiction | `frontend/app/[locale]/terms/page.js` |
| ✅ | v1 | `/terms/business` — Terms for businesses, part of `/terms` (MEH-4815): licensing responsibility, indemnity, customer-details duty, prices and payment; linked from the business sign-up and owner-invite consent, the dashboard footer and order settings | `frontend/app/[locale]/terms/business/page.js` |
| ✅ | v1 | `/contact` — WhatsApp row above the email row, same copy as the dashboard support sheet (MEH-3720); public contact form with SMTP delivery to `CONTACT_EMAIL` (falls back to `ADMIN_EMAIL`), fail-open to `contact_messages` DB row, 3-business-day SLA copy | `frontend/app/[locale]/contact/page.js`, `backend/app/routers/marketing.py::submit_contact` |
| ✅ | v1 | `/accessibility` — Israeli Standard ת״י 5568 AA / WCAG 2.1 AA statement with an accessibility coordinator email | `frontend/app/[locale]/accessibility/page.js` |
| ✅ | v1 | `DirectoryDisclaimer` — shared "פלטפורמת דירקטורי בלבד. האחריות על המוצרים ורישוי המוכר חלה על המוכר בלבד." note, rendered on every producer detail page and inline on every `HomeProductCard` | `frontend/components/DirectoryDisclaimer.jsx` |
| ✅ | v1 | Cookie banner — two-button ("אני מסכימה" / "רק הכרחיים") consent dialog, persists to `localStorage.cookies_accepted`, SSR-safe (no flash for returning users) | `frontend/components/CookieBanner.jsx` |
| ✅ | v1 | Producer registration required checkboxes — declaration of business-licensing compliance under חוק רישוי עסקים התשכ״ח–1968 + explicit terms+privacy consent, submit disabled until both are checked | `frontend/app/[locale]/register/producer/page.js` |
| ✅ | v1 | Consumer registration terms+privacy checkbox — links both `/terms` and `/privacy` | `frontend/app/[locale]/register/page.js` |

### Marketing & growth

| Status | Version | Feature | Where |
|---|---|---|---|
| ✅ | v1 | Newsletter signup (footer) — POST /newsletter, rate-limited 5/hour per IP + 3/hour per email; double opt-in via POST /newsletter/confirm from /newsletter/confirm (MEH-3300) | `backend/app/routers/marketing.py` |
| ✅ | v1 | Contact form — standalone `/contact` page (migrated out of `/about`), POST /contact persists to `contact_messages` + sends SMTP email to CONTACT_EMAIL, fail-open if SMTP unconfigured, rate-limited 5/hour per IP, 12 pytest cases | `frontend/app/[locale]/contact/page.js`, `backend/app/routers/marketing.py::submit_contact`, `tests/test_api.py::TestContact` |
| ✅ | v1 | Share button on every producer page (viral loop) | `frontend/components/ShareButton.jsx` |
| ✅ | v1 | Social proof line on the homepage: the `/stats` counts as a quiet strip, shown only at 5+ (`showStatsCounter`); it replaced the animated `AnimatedCounter` bar | `frontend/app/[locale]/home/HomeClient.jsx` |
| ✅ | v1 | Sitemap.xml (auto-generated, includes producer slugs) | `frontend/app/sitemap.js` |
| ✅ | v1 | robots.txt | `frontend/public/robots.txt` |

---

## v1 — open work (still ahead of launch)

> 🚧 **Branch protection on GitHub UI still pending.** The `main` and `staging`
> protection rules documented in [DEPLOYMENT.md](./DEPLOYMENT.md) §C are
> step-by-step manual setup — they cannot be configured via the codebase. Until
> they're added in the GitHub UI, the `feature/* → staging → main` workflow is
> documented but not enforced. **Do this before launch.**

| Status | Version | Feature | Notes |
|---|---|---|---|
| 🚧 | v1 | GitHub branch protection rules (`main`, `staging`) | Manual UI setup — see [DEPLOYMENT.md](./DEPLOYMENT.md) §C |
| 🚧 | v1 | «המליצו על בית עסק» — community business suggestions (`/recommend` → `outreach_leads` with `source="community"`, admin badge + «שליחת תודה») | MEH-2633. Publishes nothing: the business still registers itself and passes manual approval + the licence check. PII retention is MEH-2638 |
| 🚧 | v1 | Real Lighthouse run against production domain | Sandbox can't run Chrome — must run from a dev machine. See [TESTING.md](./TESTING.md) |
| 🚧 | v1 | Railway `staging` environment + Vercel `staging.mehamakor.co.il` domain | Manual UI setup — see [DEPLOYMENT.md](./DEPLOYMENT.md) §A + §B |
| 📋 | v1 | User testing (5 consumers + 3 producers per [LAUNCH_CHECKLIST.md](./archive/LAUNCH_CHECKLIST.md)) | Manual, not in scope for code |
| 📋 | v1 | Real producer image of ספיר for `/about` | Currently a `<Leaf>` placeholder |
| 📋 | v1 | Sentry DSN hooked up in production | Scaffolding ready, just needs the env var |
| 📋 | v1 | `whatsapp_clicks_week` real tracking on producer dashboard | Hardcoded to `0` — needs `producer_whatsapp_clicks` table |
| 📋 | v1 | Smart cross-field search (name + category + city + product) | Currently the hero search routes the query as `delivery_city`, hack-tier |
| ✅ | v1 | Producer page extras: opening hours, mini-map, share button | Shipped (verified in code 14/11: `opening_hours`, `MiniMap.jsx`, `ShareButton.jsx`). The «→ חזרה» back link was removed on 15/12/2026 (Sapir, MEH-3080); «חזרה למפה» stays. The same day the trail «בית › קטגוריה» came back on a computer only (`Breadcrumb.jsx`, the business name for screen readers only). "Similar businesses" not built |
| 📋 | v1 | Calendar view for `/events` (currently grid only) | — |

---

## v2 — Post-launch

Priority: **after v1 launch + 10 real producers onboarded.** See
[ROADMAP.md](./ROADMAP.md) for the full v2 list.

| Status | Version | Feature | Notes |
|---|---|---|---|
| 📋 | v2 | Claude Agent SDK migration — 3 agents (support chat, search, moderation) | [ROADMAP.md](./ROADMAP.md) → "v2 — Claude Agent SDK Integration" |
| 📋 | v2 | Push notifications (Twilio + FCM) | No foundation yet — `producer_followers` was dropped in MEH-2392; favorites are the interest record |
| 📋 | v2 | React Native app | — |
| 📋 | v2 | Bilingual (EN/HE toggle, i18next) | — |
| ❌ | — | ~~Recipes section (user submissions → admin approval)~~ | Removed in MEH-587 (chunk 0/4); namespace cleared for producer-recipes feature (chunks 1-4) |
| 📋 | v2 | "אחרים שמרו" social proof on producer cards | — |
| 📋 | v2 | Volunteer ambassadors (`role: ambassador`) | — |
| 📋 | v2 | CSA — weekly veg-box subscriptions | — |
| 📋 | v2 | Coupon codes for producers | — |
| 📋 | v2 | Public API for producers | — |
| 📋 | v2 | Price comparison | — |
| 📋 | v2 | Verified-business reviews | — |

---

## v3 — Speculative

See [ROADMAP.md](./ROADMAP.md) → `## v3+ — רעיונות`.

| Status | Version | Feature |
|---|---|---|
| 💡 | v3 | Virtual market day |
| 💡 | v3 | Neighborhood / regional sub-communities |
| 💡 | v3 | Restaurant + chef partnerships |
| 💡 | v3 | Expansion outside Israel |

---

## How to update this file

When you ship a feature: flip the status from 📋/🚧 to ✅, link the code path,
and add a one-line entry in [docs/CHANGELOG.md](./CHANGELOG.md). When you
move a v2 item into v1, also check that [ROADMAP.md](./ROADMAP.md) reflects
the new state.
