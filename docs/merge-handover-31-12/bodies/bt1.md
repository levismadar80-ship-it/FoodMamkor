

## Summary

**Read this first:** 28 finished PRs and two billing branches that meet in the same files, as one commit, so they pass the queue and the browser run once. Each was reviewed and had its pictures opened in its own PR; the links are in the members.

- #8503: the debts task: errors that were caught in silence, forms, billing gaps and the checks (charging stays off).
- #8535: owners and people who signed up hear what the team changed.
- #8473: of two admin decisions at once, the second is refused.
- #8588: a browser test's own read waits when the server turns it away.
- #8359: the admin sees, changes and stops the coming holiday emails.
- #8429: the map stands between the two green bands on the home page.
- #8409: a business once on the cart page.
- #8431: a check for a part that hangs loose between two cards.
- #8436: what to buy for the nearest holiday.
- #8577: the featured business of the home page is one block.
- #8455: eight silent changes now send one email.
- #8472: every fix names its type of bug; an orders row on /join/compare.
- #8439: the business picked on the map opens whole in the list.
- #8527: the nightly iPhone run finishes.
- #8528: the leading product is the first row.
- #8589: products sorted and filtered by price.
- #8540: eight display fixes.
- #8417: the products without a photo, in one list.
- #8640: the price of several products at once.
- #8513: the bottom bar's mark follows the finger.
- #8428: the outlined button is beige.
- #8549: a sentence said once on group buys.
- #8616: two notices and a number get their own icons.
- #8631: message boxes from one part.
- #8462: one place for every button.
- #8541: one drawn symbol for each meaning.
- #8529: three repeats removed.
- #8433: dark titles, plain sign-in fields.
- Two branches with no PR of their own: a payment taken back starts the days of the debt again, a reminder never leaves on the morning of a bill, a forgiven debt is not given back as money (`22d87244e4`), and a table of every state of a bill with random sequences (`417808cc88`).

What the join itself decided: where two members moved the same code, the newer place stays and the other's change is carried there. The test `test_an_edit_does_not_change_a_campaign_approved_meanwhile` is gone because #8359 removed its route. The new measurements run in the shared page sweep (`flows/_page-looks.ts`). Found by the first CI run and fixed here: the pickup line in «היכרות» was cream text on the cream panel (one member made the panel light, the line kept the old colour); the docked home search stood 8px off the other pages' at 1024px; the footer brought the forms' limits file to every page for one number; browser tests now follow the ⋮ menu of a location, the drawn arrows and ticks, and the lead product as first row. The holiday emails screen reads its two limits from the two files that hold them. The second run found one more fault that depends on the day: on a phone's map «near me» pushed the map down and ordered the list again in one frame, a layout shift of 0.905; the list now follows a frame later (0.056, `useOriginAfterPaint`).

## Members

- #8503 fix: errors, forms, billing gaps and checks, each fixed at its cause (MEH-4467) @debe85c8b364
- #8535 fix(notify): owners and sign-ups hear what the team changed (MEH-4467) @17a4110f9fb8
- #8473 fix: of two admin decisions at once, the second one is refused (MEH-4467) @db89c9ce4380
- #8588 test(e2e): a test's own read waits when the server turns it away (MEH-4467) @ac890b1cd902
- #8359 feat(admin): see, change and stop the coming holiday emails (MEH-4210) @689ceef86195
- #8429 fix(home): the map stands between the two green bands (MEH-2441) @31b6172c8f31
- #8409 fix(cart): a business once on the page, and nothing repeated on its cards (MEH-4467) @371bb0787084
- #8431 test(screens): find a part that hangs loose between two cards (MEH-4467) @ba8b2d178699
- #8436 design(season): what to buy for the nearest holiday, and an arrow in a circle (MEH-4406) @37f26c802711
- #8577 feat(home): the featured business is one block, photo and sand panel (MEH-2441) @0b3554f5fda2
- #8455 feat(emails): changes that happened in silence now tell the person they are about (MEH-4467) @4e91b4c25844
- #8472 feat(process): every fix says its type of bug, and an orders row on the comparison page (MEH-4467) @2550d34c1859
- #8439 fix(map): the business picked on the map opens whole in the list (MEH-4467) @f1299ea700e8
- #8527 fix(e2e,ui): the nightly iPhone run finishes, and a text box is whole on screen (MEH-4467) @f75b9eff3870
- #8528 feat(shop): the leading product is the first row, and one look for every label (MEH-4467) @5a3341818de8
- #8589 feat(shop,search): sort and filter products by price, from the one filter button (MEH-4467) @4829e9e12205
- #8540 fix(ui): eight design fixes on home, shop, order window, map and join (MEH-4467) @50e7a4cca2e1
- #8417 feat(dashboard): the products without a photo, in one list (Refs MEH-4467) @8d907e5dbb49
- #8640 feat(dashboard): change the price of several products at once (MEH-4467) @1ca87e1b24fe
- #8513 feat(nav): the bottom bar's mark comes to the finger and follows it (MEH-4467) @1a2d402931ff
- #8428 feat(design): the outlined button is beige, with no drawn edge (MEH-4467) @a8d54c612fb4
- #8549 fix(group-buys): say it once, and check every page for a sentence said twice (MEH-4467) @4006afd163a8
- #8616 fix(dashboard): the favourites number and two joining-form notices get their own icons, not a leaf (MEH-4467) @49229e2fda3f
- #8631 fix(ui): message boxes come from one shared part, and a check keeps it so (MEH-4467) @564c8ab1bd22
- #8462 feat(ui): one place for every button across the site (MEH-4467) @5eb5966e6277
- #8541 fix(icons): one drawn symbol for each meaning, none typed @06ff1ceefdab
- #8529 fix(pages): three things a page said twice are said once (MEH-4467) @e44c1d40be51
- #8433 design: dark titles, plain sign-in fields, no line beside an arrow (MEH-4406) @32b5354d9d88

76 older PRs, listed after the 28 above, bring no code to this diff: their content is on staging already, from earlier trains. Each added line, file and name was compared with staging and its history. Sapir approved closing them on 31/12/2026, on a card in the merge thread.

- #8052 refactor(api): drop six inputs that no screen sends (MEH-4856) @0d79257386d4
- #8008 fix: one order that cannot expire does not hold back the rest (MEH-4467) @fc8ae88e4c29
- #8297 fix(mcp): connection steps match the current Claude and ChatGPT screens @d00d26f31e44
- #8253 fix(cards): a name that starts in English stands on the page's side (MEH-4467) @ab0647e5bbc9
- #8239 feat(events): subscribe a calendar to the events of a town (MEH-4467) @247597c6efb6
- #8234 feat(business page): delivery fee by the name, price per unit, small photos, whole product photo (MEH-4467) @c0334ab5938b
- #8192 feat: events and opportunities each get a tab in the phone bottom bar, the map moves beside the search (MEH-4467) @d1d6edc450a1
- #8162 fix(home): drop the accent lines in the «היכרות» band (MEH-2441) @a1a1527a044b
- #8159 fix(push): signing out of all devices ends order notifications on them (MEH-4650) @2f7684ba0533
- #8156 fix(email): stop emails that are no longer right, send the missing ones @51ff76750d46
- #8143 fix(email): a retried queued email is not sent twice @322f0749efd5
- #8135 refactor(i18n): the site's languages are one table, so another language is one entry (MEH-4467) @529e4641f452
- #8123 fix(en): pickup and delivery days are named in English on /en (MEH-4467) @8acb5e21a87e
- #8094 fix(products): a catalog sync also sends the back in stock emails @b24fe80a4f15
- #8075 feat(help): «בעיה בהזמנה?» at the top of the help page @b486bb8ea40b
- #8062 fix(upload): staging never deletes a photo the live site shows (MEH-4878) @74e679683b8e
- #8056 refactor(api): drop the order-destination routes no admin screen uses (MEH-4856) @dc3698ad8dbe
- #8043 fix(order): an order is refused when its price changed since the form showed it @4eca4f70f1f5
- #8042 fix(catalog): a sync keeps the sold-out mark the owner set @3baa5a377702
- #8006 ci: three tiny checks run inside Repo guards, not on runners of their own (MEH-4885) @3f1e03ea419a
- #8004 feat(admin): the town beside a search that found nothing (MEH-4872) @e5198771f2ba
- #7990 feat(holiday): say until when to order on the holiday page cards (MEH-4870) @309bb85e223a
- #7987 feat(orders): a private thank-you after the order was handed over (MEH-4867) @828b68acf75b
- #7979 feat(mcp): Google Antigravity can connect and sign in (MEH-2109) @e8df91b4bd51
- #7976 feat(MEH-4821): drop texts that repeat what is right beside them @ea840ed8af85
- #7977 ci(libraries): licences and known holes checked on every new library (MEH-4467) @3aa435dcea39
- #8243 feat(MEH-4467): products start on a phone's first screen @9708ce6754d4
- #8263 feat(business-page): say once when the final price is set (MEH-4467) @38e9378e902e
- #8195 feat(filters): the filter panel as rows, a new order and five more filters (MEH-4467) @5fc0ee42461e
- #8190 feat: the four events pages share one layout, filters and help line; pickup-hours filter for surprise bags (MEH-4467) @0914315d841b
- #8185 fix(orders): old unmarked orders no longer block buyers, and no-show words fit a delivery (Refs MEH-4467) @d75d3dd4c24f
- #8180 fix(catalog): a deleted sheet row ends a hand restock; an unread stock word keeps the product @fcd09b3da364
- #8168 fix(links): an emailed link dies when the business leaves its owner (MEH-3256) @61443ecf0769
- #8166 feat(products): five questions fill in what a unit costs (MEH-4896) @1d052943d73c
- #8155 fix(products): import reads more prices and names, search marks sold out @68a3934b975c
- #8153 fix(cart): sold-out products are not counted, and she is told @d252498a0a6c
- #8152 feat(dashboard): after a description is saved, offer to move its facts into their fields @cd50b514a106
- #8124 fix(home): a visitor who left on «קרוב אליי» no longer sees the list jump (MEH-3887) @0b0f92c743ab
- #8122 fix(admin-mcp): a preview shows what the save will really keep (MEH-4467) @9d39ae8b21d1
- #8118 fix(orders): a business that stops taking orders says so, and a product priced only by its sizes can be ordered (MEH-4467) @e7b1fe1673ec
- #8117 feat(orders): WhatsApp order messages in English for buyers from the English site (MEH-4467) @02a25245d0a8
- #8116 feat(ux): say up front how long a long read takes, and count parts and photos (MEH-4316) @76139d79d8ec
- #8115 fix(copy): shorter windows, and a check that counts a whole window's words @c6d618ac096a
- #8110 fix(ui): the rules of «How to unslop your UI», and five places that broke them (MEH-4467) @35616882dea7
- #8106 feat(ux): say when loading is slow, and shorter sign-up lines (MEH-4316) @3a1f6da4ed06
- #8088 fix(orders,events): the hand-over hour, caps below the goal and the reminder of a moved date (MEH-4467) @dc50e14fe605
- #8077 feat(staging): the weekly reset copies the published businesses, with made-up contacts (MEH-4878) @77542d99326c
- #8073 feat(reports): anyone can report a business, food safety first @d1a3c24ec593
- #8061 feat(orders): pickup instructions and a check-your-order line on the order page @214d4c7cbf0b
- #8058 feat(orders): allergy line and delivery details in the order sheet (Refs MEH-4467) @7fdea409927a
- #8057 fix(orders): send pickup instructions in the order emails (MEH-3593) @3abd4f4c3826
- #8055 feat(qa): one always-current gallery of every page (MEH-4467) @0b49aa13db0a
- #8039 feat(orders): «מתאים גם», products the business offers beside one @b246d3f914f6
- #8038 fix(rescue): a bag price with agorot is published, and an empty one is asked for @2f9720f2b0d7
- #8035 feat(orders): a trial push to the owner's own device, under the push switch (Refs MEH-4882) @a7043e3749fe
- #8034 feat(discovery): city, search and filters stay pinned on a computer as on a phone (MEH-4821) @7e631d885e79
- #8033 feat(orders): a product's smallest order and step (agents included) @3864f3b97b1b
- #8030 feat(orders): the owner sends herself a practice order and sees both sides (MEH-4882) @59b55eaf7831
- #8029 feat(products): season dates, a first and a last day a product is sold (MEH-4881) @e31214e76ae5
- #8028 feat(dashboard): one import button and a row menu on the products list (MEH-4821) @9374e6d76028
- #8027 feat(dashboard): one button per card on group buys, events, workshops and surprise bags (MEH-4821) @d6e3168b876f
- #8026 feat(dashboard): the share page is a checklist, with one main QR button (MEH-4821) @00cf69580b16
- #8009 fix: a comma in a price is not a price a hundred times higher (MEH-4467) @1357bbee2ede
- #8000 feat(owners): a business sees its workshop or event as customers do (MEH-4316) @7d6efb6c0ccd
- #7998 fix(filters): «סינון» on events opens with the town's own choices, and every panel is watched (MEH-4239) @19af29b72979
- #7974 fix(layout): the header and the page share one column on desktop (MEH-4821) @91eaf4e45b4b
- #8157 feat(products): optional cost per option (MEH-4896) @48fc47d9c55f
- #8151 feat(mcp): prep list, month summary, payments and phone orders for the owner's assistant (MEH-2109) @2079fba3a233
- #8148 feat(join): list the missing business tools and guard the list (MEH-4896) @3bd502bdc2e4
- #8142 feat(cart): how many units are missing for a discount, and when a sale ends (MEH-4896) @0f5fd6e00b37
- #8138 feat(products): percent sale until a date for products priced per option (MEH-4896) @f4bd20572a35
- #8113 feat(mcp): customers' names reach an AI app only when the business switched it on (MEH-2109) @02ae8791934e
- #8103 feat(orders): a punch card for repeat customers (agents included) @86d2f897434b
- #8099 feat(mcp): the owner's assistant adds, changes and deletes a place @d8eca5e8f701
- #8258 feat(photos): photos of people are stored in our own R2 bucket (MEH-4837, MEH-4839) @fa083c5c24e4
- #8299 fix: sixteen reviewed fixes for prices, hours, names, sign-ins and hand-overs (MEH-4467) @b3cf6a65d259

## Type

- [x] Feature
- [x] Bug fix

## Bug fix

Fix proof: by hand: each member proved its own fix, and names the tests that fail without it (#8503: 20 server tests; #8429: 2; #8409: 10; #8439: 3; #8527: 3; #8540: 15; #8541: 71; the billing branch: 4); those tests are in this branch and pass
Fix proof: `HomeWhatsOn.test.jsx` «an answer with a new row, the reader below the strip» fails without the change (1 failed, 49 passed) and passes with it: a late answer no longer adds a row above someone reading the foot of the home page, which moved the focused link 464px on Safari (flows/88)
Fix proof: `e2e-never-ran.test.mjs`: on a real report of specs 90 and 103 the old script named 218 night tests as never run, the new one names none; a skip for any other reason is still named
Prevents: the tests named in each member, plus the page measurements for an empty strip, a repeated card, a loose part and a sentence said twice, and the lint rule `no-html-notice-box`
Siblings: the join adds no fix of its own. Each member's own search:
Pattern: see each member

- #8503: `except Exception[^\n]*:\n\s+(pass|return None|continue)\b` hit the old bug in backend/app/auth.py; found 4, fixed 4, left 0
- #8535: `add_task\(\s*notify_kashrut_(approved|rejected)|if not is_cert` hit the old bug in backend/app/routers/admin_kashrut.py; found 6, fixed 1, left 5: two are the kashrut emails themselves, three choose which expiry date a certificate keeps and send nothing
- #8473: `(req|row|report|lead|campaign|recipe|ex) = <a read with no lock>` over backend/app/routers (scripts/pr/variant-hunt.py) hit the old bug in admin_holiday_campaigns.py; found 23, fixed 5, left 18: ten are plain reads or an owner's own edit; three load the row a
- #8588: about sixty direct reads in `e2e/flows`, covered in one place
- #8429: looked at 80 of 162 screens (public pages on staging at 393 and 1440, scripts off; states after an action included: none were opened), found 2, fixed 2, left 0, not seen: business pages, account, owner and admin screens, and states that appear only with script
- #8409: looked at 144 of 145 screens (guest, buyer, owner, admin; 390 and 1280): the cart rows, the cart and visit cards, and home favorites against recent are fixed here; found 5, fixed 3, left 2: #8411 takes out both (the category under a heading that names it, «מאו
- #8577: searched `HomeFeaturedProducer|HomeFeaturedProducts` in `frontend`; found 1, fixed 1, left 0
- #8439: `<\w+[^<>]*(?:flex-1|sticky)[^"<>]*overflow-y-auto` without `data-own-scroll|role="log"` hit the old bug in frontend/app/[locale]/admin/AdminLayoutClient.jsx; found 6, fixed 3, left 3: FilterSheet, RegistrationOverlays and ProductSheet stand inside a dialog, w
- #8527: read every `scrollBy` in frontend/e2e and every test of `83-card-photo-to-page`; found 6, fixed 6, left 0
- #8540: `join\(" · "\)\}?\s*$|join\(" · "\)\}</p>` hit the old bug in frontend/app/[locale]/producer/[id]/components/ProductPhotoGrid.jsx; found 4, fixed 4, left 0
- #8513: looked at 4 of 4 screens with a row of tabs that follows the address (bottom bar, owner dashboard, admin list, hub tabs; states after an action included), found 1, fixed 1, left 0, not seen: none
- #8549: looked at 109 of 162 screens (as they load, without states after an action), found 4, fixed 1, left 3: on purpose, listed above, not seen: the admin's pages, windows, states after an action, sentences under 20 letters or with a value inside
- #8616: looked at 15 of 15 screens that draw the leaf, found 4, fixed 3, left 1: the title on /about/process is fixed in #8411, not seen: none. The other eleven are no fault: an empty result or a missing photo, where the leaf stands alone, two success messages, the ho
- #8631: looked at 53 of 53 screens and parts with a tinted box, found 53, fixed 24, left 29: cards and panels with buttons, fields or a picture, which are not a plain message; they are in the lint baseline, so no new one gets in, not seen: none
- #8541: looked at 162 of 162 screens (in the code: every message in both languages and every icon import, states after an action included), found 8, fixed 6, left 2: two buttons that #8433 changes, and «נשמר ✓» on admin screens, not seen: the dashboard, admin and sign
- #8529: looked at 29 of 162 screens (as they load, without states after an action), found 3, fixed 3, left 0, not seen: the dashboard, admin and signed-in pages, the remaining public pages, and states after an action

## Mutation

```
SCOPE: what changed since f1efc703d in the money-and-permissions set
SCOPE: app/auth.py: x__maybe_bump_last_active (23 mutants)
SCOPE: app/limits.py: the whole file (12 mutants)
SCOPE: app/pricing.py: the whole file (161 mutants)
SCOPE: app/services/capabilities.py: x__terms_not_approved, x__waits_for_approval, x_require_paid_tool, x_stopped_businesses (80 mutants)
SCOPE: app/services/billing_summary.py: the whole file (520 mutants)
SCOPE: app/services/billing_ledger.py: the whole file (869 mutants)
SCOPE: 1665 of 2728 mutants
mutation drive: ran 1665, left 0
file | mutants | killed | survived | no tests | timeout | score
app/auth.py | 23 | 19 | 4 | 0 | 0 | 82.6%
app/limits.py | 12 | 12 | 0 | 0 | 0 | 100.0%
app/pricing.py | 161 | 119 | 18 | 24 | 0 | 73.9%
app/services/billing_ledger.py | 869 | 431 | 340 | 98 | 0 | 49.6%
app/services/billing_summary.py | 520 | 486 | 34 | 0 | 0 | 93.5%
app/services/capabilities.py | 80 | 46 | 34 | 0 | 0 | 57.5%
TOTAL | 1665 | 1113 | 552 survivors (incl. no-tests)
```

453 new survivors in this run; being closed in patch 17. The tool runs only the test files listed in `backend/pyproject.toml`, which is closed to threads, and the billing test files of this PR are not in that list; they are now run against the 453. Measured on 432780482 against f1efc703d; the six files did not change since. The higher percentages above are from runs that did include those files.


## Reuse

Reuse: the shared toast, dialog, field and load-error parts, `buttonLook()`, `ui/PageHeader`, `ProducerCard`, `FilterSheet`, `enqueue_email`, the page sweep. New shared parts are named in the members with the search that found none to fit
Existing solution: Playwright's own projects, mutmut and Starlette's form limits, already in the repo; Framework7 (MIT) was read for the bar's movement, no code copied
New tests: named in each member, with what they catch
New library: n/a

## Real data

Read in the members: #8417 (14 of 26 products of a real shop without a photo), #8528, #8540, #8409 (three businesses that take orders), #8436; billing has no real rows, it is off

## Big sites

compared in #8428 (18 design systems), #8462, #8436 (Airbnb, Apple) and #8589; n/a for the fixes

## Evidence

Screen order: /: hero, list, what's on, green band, map, join call; shop: leading product, products with a photo, without one, show all; said twice: the sticky sign-up button of a workshop, on purpose; removed: the floating assistant button
Screens: phone: 375 to 390, main buttons fill the width and the bar's mark follows the finger; tablet: 768, admin tables become cards; computer: 1440, the order button stands in the side column
Screenshot pages: / /producers /map /cart /producers/season /join/compare /ruach-hasadeh /producer/dashboard /producer/dashboard/edit /admin/billing
Screenshot state: /draft-preview/sample pretend /api/producer-preview/sample with `{"id":"00000000-0000-4000-8000-000000000001","name":"מאפייה לדוגמה","description":"בית עסק לדוגמה.","city":"חיפה","status":"approved","kind":"producer","plan":"free","slug":"sample-bakery","takes_site_orders":true,"images":["/images/join/sample-bread.webp"],"categories":[],"products":[{"id":"00000000-0000-4000-8000-000000000100","name":"לחם מחמצת כפרי","description":null,"price_min":28,"price_max":28,"price_unit":"unit","image_url":"/images/join/sample-bread.webp","in_stock":true},{"id":"00000000-0000-4000-8000-000000000101","name":"חלה קלועה לשבת","description":null,"price_min":24,"price_max":24,"price_unit":"unit","image_url":"/images/join/sample-challah.webp","in_stock":true},{"id":"00000000-0000-4000-8000-000000000102","name":"פוקאצ׳ה עם זיתים ורוזמרין","description":null,"price_min":32,"price_max":32,"price_unit":"unit","image_url":null,"in_stock":true},{"id":"00000000-0000-4000-8000-000000000103","name":"לחם כוסמין מלא","description":null,"price_min":30,"price_max":30,"price_unit":"unit","image_url":"/images/join/sample-bread.webp","in_stock":true},{"id":"00000000-0000-4000-8000-000000000104","name":"עוגיות שקדים","description":null,"price_min":25,"price_max":25,"price_unit":"unit","image_url":"/images/join/sample-challah.webp","in_stock":true},{"id":"00000000-0000-4000-8000-000000000105","name":"לחמניות כוסמין","description":null,"price_min":22,"price_max":22,"price_unit":"unit","image_url":null,"in_stock":true},{"id":"00000000-0000-4000-8000-000000000106","name":"גרנולה עם אגוזים","description":null,"price_min":38,"price_max":38,"price_unit":"unit","image_url":null,"in_stock":true},{"id":"00000000-0000-4000-8000-000000000107","name":"לחם שיפון","description":null,"price_min":34,"price_max":34,"price_unit":"unit","image_url":"/images/join/no-such-photo.webp","in_stock":true}],"product_groups":[],"popular_product_ids":[],"locations":[],"delivery_areas":[],"offers_pickup":true,"availability_state":"accepting_orders","trust_tier":2,"top_product_id":"00000000-0000-4000-8000-000000000100","top_product_name":"לחם מחמצת כפרי"}` pretend /api/producers/00000000-0000-4000-8000-000000000001/order-menu with `{"producer_id":"00000000-0000-4000-8000-000000000001","min_order_agorot":null,"cancel_cutoff_hours":24,"lead_time_hours":48,"time_mode":"slots","auto_confirm":false,"products":[{"id":"00000000-0000-4000-8000-000000000100","name":"לחם מחמצת כפרי","image_url":"/images/join/sample-bread.webp","price_min_agorot":2800,"price_max_agorot":2800,"price_unit":"unit","price_is_estimate":false,"in_stock":true,"contains_alcohol":false,"sale":null,"multi_buy":null,"qty_discounts":null,"available_weekdays":null,"lead_days":null,"available_from":null,"available_until":null,"min_order_qty":null,"order_qty_step":null,"pairs_with":[],"serve_hours":null,"variants":[],"option_groups":[],"ships":false},{"id":"00000000-0000-4000-8000-000000000101","name":"חלה קלועה לשבת","image_url":"/images/join/sample-challah.webp","price_min_agorot":2400,"price_max_agorot":2400,"price_unit":"unit","price_is_estimate":false,"in_stock":true,"contains_alcohol":false,"sale":null,"multi_buy":null,"qty_discounts":null,"available_weekdays":null,"lead_days":null,"available_from":null,"available_until":null,"min_order_qty":null,"order_qty_step":null,"pairs_with":[],"serve_hours":null,"variants":[],"option_groups":[],"ships":false},{"id":"00000000-0000-4000-8000-000000000102","name":"פוקאצ׳ה עם זיתים ורוזמרין","image_url":null,"price_min_agorot":3200,"price_max_agorot":3200,"price_unit":"unit","price_is_estimate":false,"in_stock":true,"contains_alcohol":false,"sale":null,"multi_buy":null,"qty_discounts":null,"available_weekdays":null,"lead_days":null,"available_from":null,"available_until":null,"min_order_qty":null,"order_qty_step":null,"pairs_with":[],"serve_hours":null,"variants":[],"option_groups":[],"ships":false},{"id":"00000000-0000-4000-8000-000000000103","name":"לחם כוסמין מלא","image_url":"/images/join/sample-bread.webp","price_min_agorot":3000,"price_max_agorot":3000,"price_unit":"unit","price_is_estimate":false,"in_stock":true,"contains_alcohol":false,"sale":null,"multi_buy":null,"qty_discounts":null,"available_weekdays":null,"lead_days":null,"available_from":null,"available_until":null,"min_order_qty":null,"order_qty_step":null,"pairs_with":[],"serve_hours":null,"variants":[{"regular_agorot":null,"id":"00000000-0000-4000-8000-000000000230","name":"קטן","price_agorot":3000,"price_is_estimate":false,"in_stock":true},{"regular_agorot":null,"id":"00000000-0000-4000-8000-000000000231","name":"גדול","price_agorot":4200,"price_is_estimate":false,"in_stock":true}],"option_groups":[],"ships":false},{"id":"00000000-0000-4000-8000-000000000104","name":"עוגיות שקדים","image_url":"/images/join/sample-challah.webp","price_min_agorot":2500,"price_max_agorot":2500,"price_unit":"unit","price_is_estimate":false,"in_stock":true,"contains_alcohol":false,"sale":null,"multi_buy":null,"qty_discounts":null,"available_weekdays":null,"lead_days":null,"available_from":null,"available_until":null,"min_order_qty":null,"order_qty_step":null,"pairs_with":[],"serve_hours":null,"variants":[],"option_groups":[],"ships":false},{"id":"00000000-0000-4000-8000-000000000105","name":"לחמניות כוסמין","image_url":null,"price_min_agorot":2200,"price_max_agorot":2200,"price_unit":"unit","price_is_estimate":false,"in_stock":true,"contains_alcohol":false,"sale":null,"multi_buy":null,"qty_discounts":null,"available_weekdays":null,"lead_days":null,"available_from":null,"available_until":null,"min_order_qty":null,"order_qty_step":null,"pairs_with":[],"serve_hours":null,"variants":[{"regular_agorot":null,"id":"00000000-0000-4000-8000-000000000250","name":"קטן","price_agorot":2200,"price_is_estimate":false,"in_stock":true},{"regular_agorot":null,"id":"00000000-0000-4000-8000-000000000251","name":"גדול","price_agorot":3400,"price_is_estimate":false,"in_stock":true}],"option_groups":[],"ships":false},{"id":"00000000-0000-4000-8000-000000000106","name":"גרנולה עם אגוזים","image_url":null,"price_min_agorot":3800,"price_max_agorot":3800,"price_unit":"unit","price_is_estimate":false,"in_stock":false,"contains_alcohol":false,"sale":null,"multi_buy":null,"qty_discounts":null,"available_weekdays":null,"lead_days":null,"available_from":null,"available_until":null,"min_order_qty":null,"order_qty_step":null,"pairs_with":[],"serve_hours":null,"variants":[],"option_groups":[],"ships":false},{"id":"00000000-0000-4000-8000-000000000107","name":"לחם שיפון","image_url":"/images/join/no-such-photo.webp","price_min_agorot":3400,"price_max_agorot":3400,"price_unit":"unit","price_is_estimate":false,"in_stock":true,"contains_alcohol":false,"sale":null,"multi_buy":null,"qty_discounts":null,"available_weekdays":null,"lead_days":null,"available_from":null,"available_until":null,"min_order_qty":null,"order_qty_step":null,"pairs_with":[],"serve_hours":null,"variants":[],"option_groups":[],"ships":false}],"slots":[{"start":"2027-01-03T07:00:00Z","end":"2027-01-03T09:00:00Z","fulfilment":"delivery","alcohol_ok":true,"location_id":null,"zone_name":null},{"start":"2027-01-03T07:00:00Z","end":"2027-01-03T09:00:00Z","fulfilment":"pickup","alcohol_ok":true,"location_id":null,"zone_name":null}],"full_slots":[],"stock":[],"pickup_points":[],"pickup_needs_place":false,"shipping":null,"resting_until":null}` show [data-testid="signature-product-trigger"]
Screenshot state: /registration/sample-link pretend /api/registrations/sample-link with `{"kind":"experience","item_id":"85ce2f15-965b-4a6a-914d-71c3b2773a44","title":"סדנת לחם מחמצת","event_date":"2027-02-12","status":"registered","waitlist_offered":false}`
Screenshot state: /join/compare click [data-tab-value="site"] click [data-testid="join-compare-site-table"] summary show [data-testid="join-compare-site-table"] tbody tr:nth-child(2)
Visual review answer: (not-captured, the holiday's businesses on /producers/season and the home row «עכשיו בעונה») No `Screenshot state:` line can open these: both pages read the businesses on the server, and staging has fewer than the 3 businesses each row needs, so only a name and date, or no row, is right. The rows are in the pictures below at 390, 768 and 1440, built with the live site's businesses, and `SeasonHubPage.test.jsx` and `HomeSeasonalNow.test.jsx` hold them.
Visual review answer: the third card of a row on a phone is cut by the edge of the screen on purpose: the row swipes sideways and the cut card is the sign of it, as on home. The card itself gives a name two lines. Older than this PR.
Visual review answer: the button of an empty /cart was fixed: with no row of businesses above it, it is as wide as the screen on a phone. It has two labels because it opens two lists: with more businesses that take orders than the row shows, that list; without, all businesses. The space under it on a phone is the rest of the screen.
Visual review answer: «להכיר את …» in the middle of the «היכרות» panel: the site owner chose it on 30/12/2026, at every width (note in HomeStaticBlocks.jsx, line 273). The second card of «מה קורה אצל בתי העסק» is cut by the edge on purpose: the row swipes.
Visual review answer: the town cut beside a rating on a home card, and a grey-green blur on a card, are older: the first is `CardWords.jsx`, the second the preview under a photo until it arrives (`ProducerCard.jsx`). Neither file is in this diff.
Visual review answer: Pesach has no arrow because it has no page to open; Sapir chose this on 29/12/2026.
Visual review answer: the thin strip above the bottom bar on `map-state1-phone-390.jpg` is the top of the next business in a list that scrolls. The picked business («שמן ההר», fifth of six) stands whole above it with 16px of room, and that room is where the next row begins to show. It says there is more to scroll to, as in every list here; the sixth row is whole when the list is scrolled to its end, which `map-02.spec.ts` checks.
Visual review answer: «שמן ההר» looks different on purpose: it is the picked business, and the picked row has its own background and mark. It has no picture because the pretended businesses in this state carry no images; the row beside it is drawn by the same component. This PR changes neither.
Visual review answer: the row that was cut above the bottom bar was a real fault and is fixed in the last commit (the list keeps 16px of room around the picked row and at its end). The five names that end with «…» are older: this PR changes no width, clamp or text of a card.
Visual review answer: text that shows above the sticky names of the comparison table is older than this PR. The names stick under the floating search bar, and every page's content shows in the gap around that bar. This PR does not touch the rule or the bar.
Visual review answer: `draft-preview__sample-state1-phone-390.jpg`: the floating «להזמנה» bar and the cookie window lie over product rows only because the picture stops in mid-scroll on a first visit. The page keeps room at its end, so every row can be read above the bar, and the cookie window goes once it is answered. Both stood there before this PR.
Visual review answer: the floating «להזמנה» bar on the phone covers a row only in the middle of a scroll, and stood there before this PR. No «+» on /ruach-hasadeh: that shop takes no orders on the site
Visual review answer: in the product editor, «סגירה» has no outline on purpose: with one it was read as the same action as «הוספת תמונה». The one filled button is «הוספת מוצר», older than this PR
Visual review answer: The mark under a finger can't be in a CI shot: the `drag` and `click` steps let go before the picture is taken (`pr-screenshots.mjs`, `mouse.up()`), and the mark shows only while a finger is down. It is checked with a real touch in `BottomNav.test.jsx` and `74-home-nav-no-shift.spec.ts`, and captures of it were read in #8513. At rest the bar looks as it does on staging.
Visual review answer: Card titles ending in «…» (home, map, phone) are long demo names and are cut the same way on staging. This PR does not change `ProducerCard.jsx`.
Visual review answer: The bar floats over what scrolls under it on purpose (note at the top of `BottomNav.jsx`), and the page keeps room at its end.
Visual review answer: the main changes are now in the CI pictures: the event and workshop pages, the red cancel page (its answer is a sample), the save row after typing in the event form, and the ⋮ menu of a location with delete in it. The page that stops holiday reminders opens only with a personal link that has a query, which a state line cannot hold; its red button is in the gallery on the `Screenshots:` line.
Visual review answer: the logo is larger than the links beside it by design, and this PR's diff of Header.jsx does not touch it.
Visual review answer: the second sign-up button on the workshop page is an effect of the full-page picture. The bar shows only while the card's own button is outside the screen (`useInView` on that button, in RegistrationCta.jsx, a file this PR does not touch). On a phone 844 px high the card's button starts below the first screen, so a person sees one of the two; the full-page picture draws both, and freezes the bar over the card.
Visual review answer: an open ⋮ menu lies over what is under it until it is closed, on every ⋮ menu of this site and in other known apps. Putting delete there, away from the move arrows, is the site owner's decision. Nothing is lost by what it covers for a moment: pressing delete opens a window that names the location, and only the button there deletes it.
Visual review answer: the dot beside «כלים» marks a new tool and stands beside the word, so the word sits a little to the side of its icon. It was so before.
Visual review answer: the strip and the grid show two different businesses. «דמו QA — מטבח דיאטה (מצב לא ידוע)» (demo-diet-unknown) is in the strip and «דמו QA — מטבח עם קו משותף» (demo-diet-shared) is in the grid; the demo data gives both the same picture and a name that starts alike. The town cut on one card is older than this PR.
Visual review answer: draft card, which step belongs to which title: every step carries its own sign and its own title. An open step is one box, and its empty circle and title («אימות מספר הווטסאפ») are the first line inside that box, so it is not under the ticked row «מוצר ראשון או סדנה» above it. A full green tick is a done step, an empty circle a missing one (StepMark.jsx). A done step is one short row, by design, so what is left stands out. «N מתוך M» counts this card's steps.
Visual review answer: draft card, width and spaces on a computer: older than this PR, not changed here. The card is as wide as the dashboard column, like the cards around it. The button is in its step's box, right under the step's words and on the same start edge, in Hebrew the right; the rest of the row is empty because the words are short. Classes: `mt-4 space-y-1`, `p-4 my-2`, `mt-3`, the same on staging. This PR changed only the signs and the stage name.
Visual review answer: /rescue layout shift: fixed at the cause in this PR since 28ef43100. The shift was older than this PR: the list was read only in the browser. The server now reads the bags and the businesses of the empty page, as /group-buys does. Same page with a late answer, before and after: 0.218 and 0.000 at 1280, 0.186 and 0.001 at 390. Three tests of RescueListFilters.test.jsx (no bags, one, many) fail with the old list.
Visual review answer: home page, first card's title: a business the nightly tests left on staging, whose name ends in a long random code («e2e-my968r8o…»). A card title takes two lines at most, by design; no real name is that long, and this PR changes no business card.
Visual review answer: map card titles: older than this PR, and by design a title is one line on the small map card (MapProducerCard.jsx:190). In the map's files this PR changes a comment (MapClient.jsx), two timers and a sync effect, no card and no style of a card.
Visual review answer: city name on the /producers cards: older than this PR. The city line is in CardWords.jsx:79, which it does not change; the one card rule it touches in globals.css is about the words line, not the city.
Visual review answer: home page map still on «טעינת מפה…»: most likely shot before staging answered (the capture logged content still loading after 10 s). flows/58 opens this same map, waits for its pins and passes in the full run of this PR. This PR changes no pin and no map tile of the home page. When the read fails, it shows a message with «נסו שוב» instead of an empty map.
Visual review answer: green block in «היכרות»: the designed stand-in for a photo that did not load in the capture: a plain dark-green plate instead of a broken-image mark (HomeStaticBlocks.jsx, `home-featured-plate`). The photo exists: asked for from staging at 22:12Z it came back whole at six widths. This PR changes no image code. The light strip under it is the space every home section leaves below itself, added on purpose on 27/12.
Visual review answer: «מהמקור» at the top of /producers, larger than the menu beside it: it is the logo (LogoLockup, 111 by 42), not a menu entry, and a logo is larger than the menu by design. This PR does not change it or its size.
Visual review answer: draft card, two open steps with «להשלמה» and «שלחו קוד אימות»: older than this PR and the same on staging today; this PR changed only the signs beside the steps. The main action is one: the first missing step, tinted, with the only filled button. The WhatsApp step stays open below with an outlined button, because it depends on no other step and an owner was once left with no button to press (MEH-3886). «להשלים עם העוזרת» does the same steps by chat; it is a text link, not a step.
Visual review answer: home page map, pins close together on the coast: older than this PR and the same on staging. The small map is a preview that shows every business as its own pin, without grouping, by design (HomepageMiniMap.jsx, «Does NOT: Cluster»); a tap opens /map, which groups close pins. This PR changes no pin, size or place on it: only a message with «נסו שוב» when the list fails to load.
Visual review answer: the map list and its cards are not in this PR (no map file is in the diff; in globals.css only the two zoom buttons change). A long business name on a map card ends in «…» on staging today too; the card is a preview and the business page shows the full name.
Visual review answer: the 20px «מהמקור» at the start of the header is the site's logo, not a tab; the header is not in this PR.
Visual review answer: (not-captured, `/claim` signed in, «החלפת חשבון») The only change is the class `tap-area`: an unseen `::after` that makes the link 44px tall to a finger, with the same words, colour and place. The screen needs a live personal claim link: it reads by `POST /producer-claim/preview`, which `pretend` does not answer, and CI opens `/claim` signed out, so no `Screenshot state:` line reaches it. It was opened signed in with a sample answer at 390 and 1280, measured at 44px, and read.
Visual review answer: the other pages that changed got one kind of change (a title's colour, or no line beside an arrow). Each was opened at 390 and 1280 and read; the before and after pictures are in the gallery on the `Screenshots:` line.
Visual review answer: each card shows its own email once: the subject and the text that will be sent. «בעמוד החג ריכזנו…» is in both cards because both holidays start from one template; Sapir edits each. A card that waits for businesses shows its text too, so it can be fixed before the day.
Visual review answer: the Purim card has «עריכה» and «ביטול השליחה» under its text. They were below the edge of the phone picture; the first state now scrolls to that card, so both buttons are in it.
Visual review answer: the subject field was fixed: it now has two rows, so on a phone the whole subject is read while editing; a line break typed there becomes a space.
Visual review answer: the empty space under «נשלחו» came from sample data with one sent email. The sample now has four sent holidays, as after a year of use, and the list fills the screen.
Visual review answer: reading from the right, the date box comes first and the hour box second, to its left. So «the hour stands to the left of the date» is the correct Hebrew order, not a reversed one. Inside the box, 10:00 reads left to right like every clock time. It is the shared DateTimeField of the site's other forms; this PR does not change it.
Screenshots: [CI pictures of this branch](https://github.com/levismadar80-ship-it/FoodMamkor/actions/workflows/pr-screenshots.yml?query=branch%3Afeature%2Fmeh-4467-next-1); the galleries of the members are linked in their own PRs
Own pictures: opened in each member's own PR
Screenshot review: see each member; the pictures of the join are read when CI has made them
Live site: from #8503, GET /admin/billing/overview no longer returns `rows[].billing_state` and `notice_ends_on`; only the admin page read them, and it goes out with this. From #8359, the live site calls none of the removed addresses: its rescue screen already uses `no-show`, and the admin pages and the holiday addresses never had a screen
Self-check: on the join: all frontend unit tests, 25,471 passed in six parts; 105 server test files passed before the last sync with staging, which brought only server and browser-test fixes; 138 of 139 repo guards pass, and the last one (live-site-contract) asks for the `Live site:` line above; lint, type and formatting ratchets pass
Copy approved: Sapir, in each member: 29/12 and 30/12/2026, with the message or card named there; the rest is generic interface text (rule 22, Sapir 09/12). Wordings about charging, the terms and the privacy text are not approved and are not here
Cold read: done in the members by fresh readers; no string changed in the join
Security review: done in #8503 (an Opus reader on sign-in, claim, invitation and upload limits), #8535, #8473 and #8455: no findings that open anything. One low finding from before: the business's own rescue routes answer 403 and not 404 for a stranger's order id
Money review: #8503, Opus, two rounds, 13 findings fixed and a third reader on the move; the payment branch, a second model that read the code, two small findings open until billing is switched on
Migrations: four, only added columns and tables, one chain. No row is rewritten
Privacy: no new kind of data is kept or sent; each email goes to the person's own address
Terms: n/a, unchanged
FAQ: n/a, no answer describes what changed
Guides: n/a, no guide step changed
Outreach: n/a, unchanged
Business types: walked T1 to T10 in #8503 (billing), #8455, #8417 and #8640; the rest acts the same for all ten
Announced: #8640 goes in «מה חדש» of the version that carries it; the emails and the photo list announce themselves; the rest are fixes
Tracked: n/a, parts of pages and not whole pages
Reviewer: each member's own: #8503 (a reader per part), #8359 (Sonnet, two passes), #8455 (Sonnet), #8640 (rule 5a, prices). The joined billing and holiday emails were read again by an Opus reader who did not write them (money rule 5a): nothing blocks, no charge taken twice or lost, one Alembic head, no double send. One finding, fixed here with a test: a reminder of an old bill could leave on the morning a later month's bill was sent (charging is off and both texts are not approved, so nobody got one). The removed campaign-approval test's guarantee is held by `test_two_writers_at_once_leave_one_row` and `test_loses_to_a_run_that_claimed_first`
Guardrail change: #8503: `GroupBuyNoteLetterContract.test.js` goes, there is one letter count now, held by LetterCountContract.test.js; the charge_due cases go with their code; `test_the_admin_sees_who_was_notified` moved to test_meh3180_notice_reach.py. #8359: tests of the removed addresses go with them. #8472: rule 50 is reworded and gains a line. #8528: three guards lose an exemption. #8462: rtl.md loses the row of a launcher that no longer exists — Sapir 30/12/2026 cmsg_012An1cYf6zVpChkmTfa5HWaGxNmkCrfZoe1swwcbysi7u
Fable: not needed — Sapir 25/12/2026 replaced it by Opus; an Opus reader read the upload and sign-in changes in #8503
CVE check: from #8503: no library added or changed. python-multipart 0.0.36 and PyJWT 2.15.1 are newer than the fixed versions found; two Starlette advisories are fixed in 1.11.1 and 1.11.2, no route here has the affected shape, and the upgrade goes in a dependency PR
Replaces: nothing — rule 50 is worded more clearly and gains one line, rtl.md loses a row of a part that no longer exists, ADR-023 and ADR-046 get what Sapir decided on 29/12/2026
Removed tests: GroupBuyNoteLetterContract.test.js: its count lives in one place now, and LetterCountContract.test.js fails when the two sides differ; `37-outreach-prefill` FINDING-7 pinned a known fault («filled in for you» on a dead link), the fault is fixed and the test now asks for the opposite; the charge_due cases went with their code
Cookies: n/a, nothing new is kept on the device
Script: the importers of the split constants file were changed by one search and replace over the FORM_KEYS list, and every reference was then resolved by script (#8503)
Skeleton: unchanged — the only page with a skeleton is /order/[id], and no part of it moved
Skills: hebrew-content-writer, clarify (run in this session on the 249 new strings of the join: no mistake found, nothing changed); merge-train not run — this session's Skill tool does not offer it; its file was read and its steps for `## Members` were followed; the members' other skills ran in their own threads
Remaining: Storybook and the same-look check, the rest of the billing gaps, a round on real phones. MEH-3180 stays open for the wordings, the terms and the payment company

Refs MEH-4467, MEH-3180, MEH-4406, MEH-2441, MEH-4210

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NkoF2X5eLHGCSHchuNQU15


Over the limit of 30 open PRs: This group lands 28 waiting PRs in one CI run and closes 76 older ones on landing: it is how the count comes under 30


---
_Generated by [Claude Code](https://claude.ai/code)_
