# «ללמוד מהאתרים הגדולים» — מרשם דפים

Workflow rule 37b ([.claude/rules/workflow.md](../../.claude/rules/workflow.md)):
every new page under `frontend/app/[locale]/` gets this full review before
code (smaller UI changes get the light check in the PR body, same rule).
This file says which pages have had it, where the decision lives, and what is
still open. As of 14/11/2026, 20:40Z (MEH-3110). Linear is the live status; this is
the index.

## Method

1. Screenshots at 375 + 1440 (staging with the protection-bypass headers of
   [testing.md](../../.claude/rules/testing.md), or a local production build).
2. Compare with the big sites that fit the page type — Airbnb, Wolt, Etsy,
   Yelp, Google Maps, Eventbrite — cite sources.
3. Each gap: a real rendered mock, the px it moves, the cost.
4. Recommendation per gap, "leave as is" included.
5. Pre-launch vs post-launch; post-launch items go to Linear.
6. Sapir picks; code after. Mock copy is draft until approved word for word.

## Done

| Page | Route | Outcome |
|---|---|---|
| Home | `/` | Categories one row on desktop (MEH-3061, PR #4424) |
| Map | `/map` | One chip row on phone (MEH-3062), names beside pins (MEH-3066) |
| Business page | `/p/[slug]`, `/[slug]`, `/producer/[id]` | MEH-3032, MEH-3033, MEH-3035, MEH-1337, MEH-3053 |
| All businesses | `/producers` | Phone filter row (MEH-3075, PR #4435) |
| Business signup | `/join`, `/register/producer` | Post-launch ideas in MEH-3080 |
| Business dashboard | `/producer/dashboard/**` | MEH-3106, MEH-3107, MEH-3108; post-launch MEH-3079 |
| Event page | `/events/[id]` | Own thread (14/11) |
| Hub tabs | `/events`, `/rescue`, `/group-buys`, `/experiences` | Shorter head, first item ~120px higher (MEH-3113, PR #4469) · «היום / מחר / סוף השבוע» chips (MEH-3118, PR #4474) · empty-state line + «לבתי העסק» on rescue and group buys, and a follower alert for rescue bags (MEH-3117, PR #4472). Post-launch: MEH-3111 |
| Login and register | `/login`, `/register`, `/forgot-password`, `/reset-password` | No pre-launch gap. A line above login when arriving from favorites (MEH-3120, PR #4475) |
| Category and diet landing | `/producers/[category]/[region]`, `/producers/diet/[dietSlug]` | No pre-launch gap; post-launch in MEH-3111 |
| Favorites | `/favorites` | A type with nothing saved gets no tab (MEH-3174, PR #4534). Checked signed in on staging. Post-launch: undo on unfavorite |
| Messages, settings | `/messages`, `/settings` | Checked signed in on staging, no pre-launch gap. Post-launch: self-serve email change, one alerts screen (MEH-3116) |
| Recipe | `/[slug]/recipes/[recipe_id]` | Servings scaler (MEH-3121, PR #4477) |
| Organizer | `/organizers/[slug]` | No pre-launch gap; post-launch in MEH-3116 |
| About family, contact, recommend | `/about/**`, `/contact`, `/recommend` | `/about/process` matrix as compact rows (MEH-3114, PR #4470); the rest post-launch in MEH-3116 |
| Transition pages | `/claim/**`, `/owner-invite/**`, `/registration/[token]`, `/verify-email`, `/business-gone`, `/newsletter/unsubscribe`, `/delivery-waitlist/**`, `/register/organizer` | «שלחו לי קישור חדש» on a claim link that no longer works (MEH-3122, PR #4481). Verify-email already has resend. No other gap |
| Account deleted | `/account-deleted` | MEH-3248. Airbnb ([help 240](https://www.airbnb.com/help/article/240)) and Etsy ([help 115015693707](https://help.etsy.com/hc/articles/115015693707)) say a deleted account cannot be reopened, and ask for the password before account changes; the page says the same (deleted, confirmation by email, no undo) and the delete asks for the password or a fresh Google/Apple sign-in ([Userflow on deletion UX](https://medium.com/userflow/user-friendly-ways-to-handle-account-deletion-3290133169c9)). One button home, noindex. No pre-launch gap. Screenshots `qa-artifacts/MEH-3248/` |
| Newsletter confirm | `/newsletter/confirm` | MEH-3300 (D13). Same shape as Mailchimp's double opt-in ([help: about double opt-in](https://mailchimp.com/help/about-double-opt-in/)): the email holds one button, the page confirms and says so. One difference on purpose: the page confirms only on a button click, because mail scanners open links. noindex. No pre-launch gap |
| Offer (business) | `/producer/dashboard/offer` | MEH-3785 (Sapir 24/11, «מאשרת הכל»). The offer moved out of the edit tab's «מוצרים ומחירים» group to its own page under «כלים» › «להציע ללקוחות», next to events, group buys and surprise bags. Shopify keeps discounts in their own admin section, apart from products ([Managing discounts](https://help.shopify.com/manual/discounts/managing-discount-codes)). The page holds the existing form unchanged, with a back link to «כלים». No pre-launch gap. Screenshots in the PR |
| Order status (buyer) | `/order/[id]` | MEH-3216 stage 5a. Shopify's order status page is the model: one page per order behind a private link, the status first, then pickup details and instructions ([Order status page](https://help.shopify.com/en/manual/orders/status-tracking), [Pickup in store](https://help.shopify.com/en/manual/fulfillment/setup/delivery-methods/pickup-in-store)); the Shop app adds a code staff check at the counter ([Shop: pickup orders](https://help.shop.app/el/shop/delivery-tracking/pickup-orders)). Ours: one approved headline per status, the hand-over line with the business's public address, a large pickup code, what to pay (no payment on the site), cancel until the cutoff, and the proposal's two buttons. noindex, no-referrer, token after `#`. Post-launch: a calendar file, a map link. Screenshots `qa-artifacts/MEH-3216/status-*` |
| Owner share materials | `/producer/dashboard/share` | MEH-3749. Etsy keeps the daily things on the dashboard and puts the rest one click away ([Etsy help: dashboard](https://help.etsy.com/hc/en-in/articles/360000343908-How-to-Use-Your-Dashboard-to-Manage-Your-Shop)); Shopify's admin is one level of navigation with no nested menus ([Shopify dev: navigation](https://shopify.dev/docs/apps/design/navigation)); Airbnb keeps rare tools under Menu ([Airbnb hosting tools](https://www.airbnb.com/resources/hosting-homes/a/new-hosting-tools-to-help-grow-your-business-738)). The QR card and «ערכת שיתוף» filled 5,174px of «כלים» at 390; they move here, one tile from «כלים». Sapir picked this over a closed card in «כלים» and over a sixth tab (23/11). No new copy. Post-launch: none |
| Story | `/stories/[slug]` | MEH-3994. Natoora keeps a standing Stories section where each piece follows one grower, tagged by kind, and a season planner naming grower, place and months ([Stories](https://natoora.com/en-GB/stories/nine-years-of-oscars-delica-pumpkins/), [In season](https://natoora.com/en-GB/in-season)); Etsy builds holiday pages around people ([Editors' Picks](https://www.etsy.com/mx/featured/holiday-how-to)); Wolt runs merchant stories ([Wolt blog](https://blog.wolt.com/page/3/)). Ours: one story per real business, ending on its card and page link; no date, no read time (BRAND.md §3). Shipped with no published story: the route builds nothing until Sapir's first story (a press, for חנוכה) lands. Post-launch: a stories index page |
| MCP docs | `/mcp` | MEH-2109. A developer page, not a shopper page, so the models are the documentation pages of companies with a public MCP server: Stripe ([docs.stripe.com/mcp](https://docs.stripe.com/mcp)), Notion ([common MCP clients](https://developers.notion.com/guides/mcp/common-mcp-clients.md)), Intercom ([MCP connectors](https://www.intercom.com/help/en/articles/11461635-add-mcp-connectors-for-popular-apps-or-custom-mcps)), Linear ([connect MCP servers](https://linear.app/docs/connect-mcp-servers)). All four give the server URL first, then per-client steps, then the tools and what data they touch. Ours does the same in the legal pages' shell, in Hebrew and English. No nav or footer link: it is reached from the connector directories, the agent catalogs and the sitemap. Post-launch: none. Screenshots in the PR |
| Holiday page | `/producers/holiday/[holidaySlug]` | MEH-4285. Google advises one URL for a recurring season, reused every year, so links and ranking carry over ([SEJ: one URL for seasonal content](https://www.searchenginejournal.com/google-recommends-using-one-url-for-all-seasonal-content/280445/), [SEJ: permanent Black Friday URLs](https://www.searchenginejournal.com/google-recommends-permanent-urls-for-black-friday-pages/386384/)); Etsy keeps standing editorial holiday pages ([Editors' Picks](https://www.etsy.com/featured)). Ours: the shelf's heading and tagline as H1 and intro, the next date of the holiday, the category's businesses, a link to the full category. Live all year; under 3 businesses it is noindex and out of the sitemap, at 0 an empty state. Entry: the homepage holiday shelf's link. Post-launch: none |
| Join by business type | `/join/for/[type]` | MEH-4619. Square, Shopify and Toast each keep one sign-up page per kind of food seller, in that seller's words, with the same sign-up button ([Square: bakery](https://squareup.com/us/en/restaurants/bakery), [Shopify: sell baked goods](https://www.shopify.com/sell/baked-goods), [Toast: cafe and bakery](https://pos.toasttab.com/restaurant-pos/cafe-bakery)). Ours: six types Sapir picked (21/12): what a page here gives that type, its own FAQ, the type's recently approved businesses, and the one /join form. Entry: a row of type links on /join and the sitemap. Post-launch: none |
| Workshop | `/experiences/[id]` | 30/12/2026, layout only, from the code and phone screenshots of 24/12, big sites from search summaries. Compared with [an Airbnb experience](https://www.airbnb.com/experiences/161021), [a Cozymeal class](https://www.cozymeal.com/cooking-class/61301/healthy-mediterranean-feast) and [Eventbrite's refund policy](https://www.eventbrite.com/help/en-us/articles/130304/how-to-set-a-refund-policy/). Missing on the page: the cancellation rule (shown only inside the sign-up form of a paid workshop, `components/RegistrationCta.jsx`), allergens and what is included (no fields), the business's rating, a «more» row at the end. Waits for Sapir's choice |
| Group buy | `/group-buys/[id]` | 30/12/2026, layout only, from the code and phone screenshots of 24/12, against our own bag and event pages only, no big site. Missing: the business's rating, a «more» row at the end. Waits for Sapir's choice |
| Surprise bag | `/rescue/[offerId]` | 30/12/2026, layout only, from the code and phone screenshots of 24/12, against our own event page and [Too Good To Go's terms](https://www.toogoodtogo.com/en-us/terms-and-conditions-using-the-app) (search summary). The most complete of the detail pages; missing only a «more» row at the end. Waits for Sapir's choice |
| Region | `/producers/region/[region]` | 30/12/2026, layout only, from the code. The map button opens the whole country; `/producers/[category]/[region]` keeps the category and drops the region. `/map` takes no region parameter. Waits for Sapir's choice |
| Cart, my orders | `/cart`, `/my-orders` | 30/12/2026, layout only, from the code and phone screenshots of 24/12, against the [Medusa starter](https://github.com/medusajs/nextjs-starter-medusa) (MIT). Cart: no gap. A my-orders row shows no total and no order number; after the pause on new order features |
| Help | `/help`, `/help/cancel` | 30/12/2026, layout only, from the code, against [help center examples](https://www.helpkit.so/learn/help-center-examples) (search summary). No gap found |
| Categories, shared favorites | `/categories`, `/producers/[category]`, `/favorites/shared/[token]` | 30/12/2026, layout only, from the code; categories against [Baymard on category pages](https://baymard.com/learn/ecommerce-category-page) (search summary), shared favorites against no other site. No gap found |

## Not yet reviewed

As of 30/12/2026, routes with no row above. A new page gets its row in the PR
that adds it (rule 37b).

- Joining: `/join/check`, `/join/compare`, `/join/group-buys`, `/join/orders`,
  `/join/pricing`, `/join/rescue`, `/join/tools`, `/staff-invite`.
- Opened from a link: `/c/[token]`, `/v/[token]`, `/draft-preview/[token]`,
  `/order/handover`, `/order-destinations/verify`, `/holiday-hours/confirm`,
  `/freshness/confirm`, `/oauth/authorize`, the `/unsubscribe` pages.
- `/producers/season` is changing in PR #8436; compare it once that lands.

**Out of scope:** `/terms`, `/terms/business`, `/privacy`, `/accessibility` (legal text) ·
`/admin/**` (Sapir only) · `/dev/components`.
