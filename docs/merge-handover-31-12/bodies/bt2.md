

## Summary

**Read this first:** 44 finished PRs and nine branches that meet in the same files, as one commit, so they pass the queue and the browser run once. Each was reviewed and had its pictures opened in its own PR; the links are in the members.

- #8605: say how to cancel a packaged product, after the order too.
- #8430: tell an owner once, truthfully, and also on a repeat.
- #8434: repeat every unanswered request in the morning digest.
- #8451: one screen for what people write to us, with a reminder until answered.
- #8438: an email that waited is checked again before it leaves.
- #8454: remind a business that owes us changes, and an unfinished draft once more.
- #8500: an update posted at night or on Shabbat is announced in the morning.
- #8448: a waiting-list place nobody took goes to the next in line.
- #8211: retake 27 pictures of our screens.
- #8242: a WhatsApp when the order is sent, for a buyer with no account.
- #8406: the city window offers the known city first, without the big cities.
- #8492: no server test reaches a server outside the machine.
- #8506: a page that draws no frames prints its evidence in the job log.
- #8509: a filter tag's spoken name holds the words on it.
- #8542: the order window says how much is missing to the minimum, /about ends on its button.
- #8556: a header is measured against where the page starts, not its scroll.
- #8558: the release pictures say which version they show.
- #8606: the price per 100 grams of a product without sizes.
- #8612: the controls above the list hold still for a tap on the map.
- #8445: the second design pass of 29/12, page by page.
- #8255: shared parts and windows get rows, and «all checked» needs a count.
- #8460: a phone or email proved once is not asked for again.
- #8613: PRs a red staging put out of the queue are named and brought back.
- #8404: a sign-up to a past event or workshop opens the review form.
- #8383: what a business page states holds in the order.
- #8378: a story that tags the business goes up with each approved post.
- #8398: a business picks a design for its own Instagram story.
- #8388: tell the business when a workshop is below its minimum.
- #8504: a buyer who writes to our number is told where the business is.
- #8564: say a hint once per list, and check that it stays so.
- #8573: no results leads to the assistant, and is counted.
- #8575: a note to the business in the three sign-ups.
- #8578: a business name the AI approves is live at once.
- #8587: products from an owner's sheet go live after the AI check.
- #8594: one optional question at the end of two steps.
- #8603: mark an alcoholic drink by its name and show the legal warning.
- #8624: stopped weekly orders and unanswered staff invitations lose the person.
- #8635: four sentences on the site that did not match what it does.
- #8652: an email about a business's page is checked again before it leaves.
- #8653: known details are filled in, and a number belongs to the last account that proved it.
- #8654: the emails of sign-ups, bags and group buys say the price and what is over.
- #8655: every state and message of sign-ups, bags and group buys is checked.
- #8525: workshop page in one order, more from the business, and bag ratings.
- #8602: a push to staging tests its own backend, not Railway staging.
- Branches with no PR of their own: a review request after a workshop or an event (`9dcf52f275`), the red star is drawn by the field that is required (`c059cd13cb`), a sign-up link is confirmed by a press and not by a mail scanner (`be5ec1e35`), one approvals screen for the admin (`a784dc23fd`), the price per message pack (`2eb82f67ab`), three email parts (`25f32f48eb`, `0f0b0a9735`, `72a4b2a2ce`) and the cart reminder (`a644bdfc4c`).

What the join itself decided:

- **A workshop our team takes down.** One member told the people signed up that the page is down, another cancelled their places and told them so. Sapir chose the second on 31/12/2026 (a card in the project): the sign-ups are cancelled and one email says it. The first member's email is removed with its tests.
- An email that says a page is back is not queued while the email that said it was hidden still waits, and it is dropped if the page is no longer approved.
- The registers of requests, sign-ups, orders and emails now name the routes and emails that the other members added.
- A search that finds nothing hides the category row (#8573); a filter tapped on a search that did find leaves it in place, under the finger (#8612). Each alone passed; together the second broke, found by its own browser test.
- Opened on a local build, whole browser run on a computer and a phone: a filter tapped on a search that found businesses hid the category row (#8573 with #8612); the search's clear button and a pickup's note had no words (two keys dropped in the join); the closing button of /about and the button of an empty cart are as wide as a phone; the join bar's line goes under the button at 200% text; on /en/about a clamped text keeps its full stop at its end. Each was opened again after the fix.
- Six screens read a limit from the file that holds it after the split; a check fails when a screen asks for a limit that is in neither file.

## Members

- #8605 feat(orders): say how to cancel a packaged product, after the order too (MEH-4467) @c2d80dcea45c
- #8430 fix(joining): tell an owner once, truthfully, and also on a repeat (MEH-4467) @6b3217fedf6f
- #8434 feat(admin): repeat every unanswered request in the morning digest @ba9143d23e8f
- #8451 feat(admin): one screen for what people write to us, with a reminder until answered @8d303831fd4d
- #8438 fix(server): an email that waited is checked again before it leaves (MEH-4467) @4745fbf80008
- #8454 feat(joining): remind a business that owes us changes, and an unfinished draft once more (MEH-4467) @c1538b39d3ae
- #8500 feat(updates): an update posted at night or on Shabbat is announced in the morning (MEH-4467) @2fc0d1bd628f
- #8448 fix(server): a waiting-list place nobody took goes to the next in line (MEH-4467) @0deaede64fcc
- #8211 chore: retake 27 pictures of our screens @67b77dd44655
- #8242 feat(orders): a WhatsApp when the order is sent, for a buyer with no account (MEH-4467) @69f230e0c312
- #8406 feat(discovery): the city window offers the known city first, without the big cities (MEH-3080) @fde97a79de3e
- #8492 test: no server test reaches a server outside the machine (MEH-4467) @5f5a8e5fda63
- #8506 test(e2e): a page that draws no frames prints its evidence in the job log (MEH-4883) @220299eac1f4
- #8509 fix(a11y): a filter tag's spoken name holds the words on it (MEH-3080) @90069d266f18
- #8542 fix(ui): the order window says how much is missing to the minimum, /about ends on its button (MEH-4467) @8336763a0b0f
- #8556 fix(e2e): a header is measured against where the page starts, not its scroll @74fae7ea5bb6
- #8558 fix(release): the release pictures say which version they show (MEH-2441) @532028854f64
- #8606 feat(products): the price per 100 grams of a product without sizes (MEH-4467) @0e8c9e9c0d95
- #8612 fix(producers): the controls above the list hold still for a tap on the map (MEH-4467) @e7ff0220f3fd
- #8445 docs(checks): the second design pass of 29/12, page by page (MEH-4406) @bdb747d93fe7
- #8255 feat(checks): shared parts and windows get rows, and «all checked» needs a count @86173a6462b5
- #8460 fix(auth): a phone or email proved once is not asked for again (MEH-4467) @bd97cac5a474
- #8613 feat(tooling): PRs a red staging put out of the queue are named and brought back (MEH-4467) @4f830b6e8c7d
- #8404 feat(reviews): a sign-up to a past event or workshop opens the review form (MEH-4467) @9dcf52f275e0
- #8383 fix(orders): what a business page states holds in the order @739c5e176e95
- #8378 feat(social): a story that tags the business goes up with each approved post (MEH-4467) @38e8f1ad4eeb
- #8398 feat(share): a business picks a design for its own Instagram story (MEH-4467) @2021669b47e6
- #8388 feat(workshops): tell the business when a workshop is below its minimum (MEH-4467) @059e4f4ec968
- #8504 feat(orders): a buyer who writes to our number is told where the business is (MEH-4467) @4fbf2b97f79b
- #8564 fix: say a hint once per list, and check that it stays so (MEH-4237) @58296dbbf6bd
- #8573 feat(search): no results leads to the assistant, and is counted @db55f9b22b21
- #8575 feat(signup): a note to the business in the three sign-ups @b62fca927c92
- #8578 feat(MEH-1872): a business name the AI approves is live at once @8ae93b4c6fa2
- #8587 feat(MEH-4425): products from an owner's sheet go live after the AI check @cfb2a6b7cc94
- #8594 feat(feedback): one optional question at the end of two steps @d1232ef46cb7
- #8603 feat(products): mark an alcoholic drink by its name and show the legal warning @b79b416a30da
- #8624 feat(privacy): stopped weekly orders and unanswered staff invitations lose the person (MEH-4467) @e9c4453dcc2d
- #8635 fix(copy): four sentences on the site that did not match what it does @cf04336a4775
- #8652 fix(joining): an email about a business's page is checked again before it leaves (MEH-4467) @6b5640960e6b
- #8653 fix(accounts): known details are filled in, and a number belongs to the last account that proved it @5526f1efb0ac
- #8654 feat(server): the emails of sign-ups, bags and group buys say the price and what is over (MEH-4467) @8ab7338ce692
- #8655 test(server): every state and message of sign-ups, bags and group buys is checked (MEH-4467) @abc3a5b2c387
- #8525 feat(offers): workshop page in one order, more from the business, and bag ratings (MEH-4467) @7d6f7d2a1ad1
- #8602 ci(e2e): a push to staging tests its own backend, not Railway staging (MEH-4467) @26a49c55c829

## Type

- [x] Feature
- [x] Bug fix

## Bug fix

Fix proof: by hand: each member proved its own fix and names the tests that fail without it; those tests are in this branch and pass. For the join: 28 tests failed on it before its own fixes and pass now
Prevents: the tests named in each member; for the join, the two registers of emails and requests, and the check on limits read from the wrong file
Siblings: the join adds no fix of its own except the six screens above, found by reading every use of the shared limits. Each member's own search:
Pattern: see each member

- #8430: `_producer_rejected_(body|html)\((?!\n    name)(?:(?!may_resend)[\s\S]){0,220}?\n            \),` hit the old bug in backend/app/routers/admin_decisions.py; found 1, fixed 1, left 0. The other approve and reject doors of a business (toggle, publish with…
- #8438: `variant-hunt.py 'test_cause=test_cause, kind=("\w+"|kind)$'` hits the old bug in backend/app/services/group_buy_notifications.py; found 14, fixed 9, left 5: owner_invite and owner_detach (stay true, or never wait), experience_approved / changes / rejected…
- #8448: `grep -rn "offered_at\|notified_at" backend/app` hits all four waiting lists; found 2, fixed 2, left 0. The two were sign-ups and group buys. «A date opened» and «delivers to your town» mail everyone who waits, so no place can get stuck there
- #8406: the filter panel's city shortcuts (`LocationQuickActions.jsx`) already put the saved city first; left as they are.
- #8492: the full suite is the search: found 10, fixed 10, left 0
- #8506: one of a kind, the only place that writes this attachment.
- #8509: `accessibleLabel=` hit the old bug in frontend/app/[locale]/home/ActiveFilterChip.jsx; found 4, fixed 3, left 1: the delivery-days tag, whose name already holds the days it shows
- #8542: `buttonLook\([^)]*\)[^<]*(<Arrow[^>]*>\s*)?</Link>\s*<SectionHeading` hit the old bug in frontend/app/[locale]/about/AboutClient.jsx; found 1, fixed 1, left 0
- #8556: the other uses of a position in `_screen-checks.mjs` were not all read; this one is the only one that names a header or footer against the page
- #8558: searched `dpl-id|dplId` in `scripts`, `frontend/e2e` and `.github`; found 1, fixed 1, left 0
- #8612: looked at 18 of 18 screens with a filtered list (states after an action included: up to 9 controls tapped on each of home, producers with 6 filters, map, events, experiences, group buys, rescue, favorites, my orders and what's on, with every answer held 1.1…
- #8460: `\.phone_verified_at = (stamp|datetime|now|utc_now)` hit the old bug in backend/app/services/user_phone_verify.py; found 2, fixed 2, left 0. The wider search (does one person prove the same thing twice?) read all 17 places in `docs/proofs-kept.tsv`: 4 asked…
- #8613: read the other branches of `judge` in next-prs.py and the other picks of test_related.py; found 1 more gap (tests that read the whole repo and import nothing), fixed for the two lists of variables only, the other generated docs are regenerated from backend…
- #8383: `int\(row\.lead_time_hours\)` hit the old bug in backend/app/services/holiday_order_by.py; found 5, fixed 1, left 4: three are product_lead_days.py itself, which owns the rule, and product_order_repeat.py refuses a weekly repeat from 168 hours, so more days…
- #8564: looked at 38 of 38 screens (each a place in frontend/app and frontend/components where a sentence of five words or more from he.json is drawn inside a list, states after an action included), found 7, fixed 6, left 1: the usual time to check a recipe, which is…
- #8635: looked at 7 of 10 screens or groups of screens, read in full in Hebrew (terms, business terms, pricing, about, join, FAQ, guides; texts have no state after an action), found 6, fixed 4, left 2: two weak mismatches in about and privacy, no approved wording…
- #8652: `kind="(?:producer_approved|submission_received|page_hidden)",\n(?!\s+about=)` hit the old bug in backend/app/routers/producer_claim.py; found 4, fixed 4, left 0. The three decision emails sent through `_send_notification_email` were read by hand. Left:…
- #8653: looked at 22 of 22 screens (every file with a field for the person's own name, email or phone, read in the code), found 4, fixed 3, left 1: `OwnBusinessRequestClient.jsx`, handed to the thread on requests sent to us, not seen: address and card fields
- #8654: every state and event of sign-ups, bags and group buys was walked (the table is a test in the next PR); found 12, fixed 11, left 1: the evening-before email to the business is a new order feature and waits for the pause to end
- #8655: the product orders have the same three checks already; sign-ups, bags, group buys and the delivery waiting list were the four areas without them; found 4, fixed 4, left 0

## Mutation

Mutation: each member's own; #8613: by hand, «only staging» loosened to «staging among them»: the case of a PR with its own failing test turns red

## Reuse

Reuse: the shared toast, dialog, field and message parts, `ui/Notice`, `use-undo-delete`, `enqueue_email` and its check before leaving, the page sweep. New shared parts are named in the members with the search that found none to fit
Existing solution: named in each member; no new library
New tests: named in each member, with what they catch; for the join: sign-ups to a workshop that comes back, and a limit read from the wrong file
New library: n/a

## Real data

Read in the members; #8378 and #8398 were drawn with the public details of real businesses, long names and brackets included

## Big sites

#8573: Amazon sends a question from its search bar to its assistant (aboutamazon.com, Rufus), Instacart has «Ask Instacart» in the search bar, Shopify's guide to a no-results…; #8575: Shopify's cart has an order note a shop can turn on (help.shopify.com, «Add order notes»), and Eventbrite lets the organizer add questions to the order form, food…; #8594: asking one optional question when an account is closed, and one after a set-up step, is common practice in products; read from search summaries 30/12, not from the pages; #8654: Eventbrite emails both the guest and the organizer when she cancels, and says a refund comes from the organizer…; #8525: an Airbnb experience, a Cozymeal class and Eventbrite's refund policy, compared 30/12 from search summaries: what you do, what is included, what to bring, where,…

## Evidence

Screen order: named in each member that adds a part to a page; said twice: none added by the join
Screens: phone: 375 to 390 in each member; tablet: 768, admin lists become cards; computer: 1440, the approvals screen stands in two columns
Screenshot pages: / /producers /map /my-orders /producer/dashboard/edit /producer/dashboard/offer /producer/dashboard/orders /admin/approvals /terms /join/pricing
Screenshot state: /producer/dashboard/orders pretend /api/producers/me/product-orders/customer-messages with `{"messages":[{"kind":"received","channel":"whatsapp","text":"שלום, ההזמנה שלכם נשלחה אל בית העסק מאפיית רוח השדה ומחכה לאישור.\nנעדכן אתכם כאן כשתהיה תשובה.\nלכל פרטי ההזמנה: https://mehamakor.co.il/he/order/1234\nתודה, צוות מהמקור"},{"kind":"received","channel":"email","text":"ההזמנה שלכם נשלחה אל מאפיית רוח השדה ומחכה לאישור. נעדכן אתכם כשתהיה תשובה.\nתאריך: יום חמישי 31.12\nשעה: 10:00–12:00\nאופן קבלה: איסוף\nלתשלום: 120 ₪\nהתשלום נעשה ישירות מול בית העסק, לא דרך האתר.\nלפרטי ההזמנה: https://mehamakor.co.il/he/order/1234\n\nמהמקור לא המוכרת ולא צד לעסקה."},{"kind":"confirmed","channel":"whatsapp","text":"שלום, ההזמנה שלכם מבית העסק מאפיית רוח השדה אושרה.\nאופן קבלה: איסוף מהכתובת רחוב המייסדים 12, זכרון יעקב\nמועד: יום חמישי 31.12, בין השעות 10:00 ל-12:00\nסכום לתשלום: 120 ₪. התשלום נעשה ישירות מול בית העסק, לא דרך האתר.\nלכל פרטי ההזמנה: https://mehamakor.co.il/he/order/1234\nתודה, צוות מהמקור"},{"kind":"confirmed_email","channel":"email","text":"בית העסק אישר את ההזמנה.\nתאריך: יום חמישי 31.12\nשעה: 10:00–12:00\nאופן קבלה: איסוף\nכתובת לאיסוף: רחוב המייסדים 12, זכרון יעקב\nלתשלום: 120 ₪\nאפשר לבטל עד יום רביעי 30.12 10:00.\nלפרטי ההזמנה: https://mehamakor.co.il/he/order/1234\n\nהמוכר: מאפיית רוח השדה. מהמקור לא המוכרת ולא צד לעסקה."},{"kind":"ready","channel":"whatsapp","text":"שלום, ההזמנה שלכם מבית העסק מאפיית רוח השדה מוכנה.\nאופן קבלה: איסוף מהכתובת רחוב המייסדים 12, זכרון יעקב\nמועד: יום חמישי 31.12, בין השעות 10:00 ל-12:00\nלכל פרטי ההזמנה: https://mehamakor.co.il/he/order/1234\nתודה, צוות מהמקור"}]}` click [data-testid="orders-section-tab-messages"] click [data-testid="customer-messages"] button click [data-step="received"] button show [data-step="received"] button
Screenshot state: /producer/dashboard/offer pretend /api/producers/me/alert-reach with `{"new_product":12,"new_post":12,"new_post_now":12,"new_post_at":"2027-01-03T06:00:00Z","new_post_waiting":false}` pretend /api/producers/me/posts with `[{"id":"00000000-0000-4000-8000-000000000003","body":"חזרו העוגיות של החורף: תפוז ושוקולד","image_url":null,"created_at":"2026-12-13T09:00:00Z","expires_at":"2027-01-23T09:00:00Z","alerted":12,"ordered_after":6,"alert_at":null},{"id":"00000000-0000-4000-8000-000000000002","body":"סופגניות בהזמנה מראש","image_url":null,"created_at":"2026-12-12T09:00:00Z","expires_at":"2027-01-22T09:00:00Z","alerted":0,"ordered_after":null,"alert_at":null},{"id":"00000000-0000-4000-8000-000000000001","body":"תפריט חדש לשבת","image_url":null,"created_at":"2026-12-11T09:00:00Z","expires_at":"2027-01-21T09:00:00Z","alerted":1,"ordered_after":null,"alert_at":null}]` show [data-testid="alert-held-line"]
Screenshot state: /producers click :is([data-testid="header-search"],[data-testid="header-search-mobile"]):visible type "קינואה סגולה" into [data-testid="header-search-sheet"] [role="combobox"] click [data-testid="header-search-sheet"] [data-testid="hero-search-submit"] show [data-testid="producers-filter-empty"] [role="status"]
Visual review answer: «ההזמנות שלי» and «אלינו» on /help/cancel are links inside a running sentence. WCAG 2.5.5 and 2.5.8 exempt links in a sentence, our own tap check (_screen-checks.mjs) skips them too, and both links were there before this PR.
Visual review answer: the tab row and its green dot are the dashboard's shared navigation, which this diff does not touch (marked old on PR 8467). The bell line is `AlertReachLine`, answered there too: its wrapped lines start under the text and not under the icon on purpose. An update with no line about an alert is one where it is not known, see the summary.
Visual review answer: this PR changes only the first step, «ההזמנה נשלחה»: it adds the WhatsApp message and names the channel above each text; the picture shows it whole. The later steps and the footnote are unchanged; the whole card at 375, 768 and 1440 is in the Drive folder above. The tab row scrolls sideways by design and is not in this PR, nor are the repeated «הזמנות» and the menu item «כלים».
Visual review answer: (1) the saved-city button above the city field is the design: Sapir chose it on 29/12 from a mockup of this window (option A, «בלי הערים»). The button continues with the remembered city in one tap, the field is for another city; the main action is the one filled button, on the phone too (state 3), and the field under it is the way out for someone who wants another place, so the order «continue with your city, or choose another» is the approved order and not two competing paths;
Visual review answer: the change is the tag's `aria-label` only, which no picture can show; the state above draws the tag so that its look can be compared with staging, and the name itself is checked by the unit tests (HomeDeliveryDayFilter, MapManualOrigin, MapNearestSortTrigger, ProductPairs).
Visual review answer: the two photos under «מה אפשר לעשות כאן» load only when the reader scrolls to them (loading="lazy", not touched by this PR). Measured on staging at 390 wide: not loaded at the top, both 179 px wide after scrolling. The order window is now shot by the state line above.
Visual review answer: the terms link is older than this PR and stands inside a sentence of fine print, where a link may be as tall as its line (docs/DESIGN.md sizes are for buttons; axe and WCAG 2.5.8 exempt a link in running text). This PR changes OrderSheet.jsx by one import and one line, the missing sum.
Visual review answer: the send button's two-line text is the preview page's own («שליחה לא זמינה בתצוגה מקדימה»); a buyer sees «שליחת הבקשה» on one line. The X in the corner and «סגירה» beside the send button do the same thing on purpose, in the order window as it was before this PR.
Visual review answer: the free space under «ניקוי הכול» on the empty answer is the site's one empty state (the shared component, at its own height), as on every filtered list. This PR does not touch it, and nothing is missing below it: an answer with no businesses has nothing more to list
Visual review answer: «בשר ודגים» in the category row and in the empty answer are two different things: the row is where a category is picked and shows the picked one; the chip with the × in the empty answer says what can be taken off to get results. Naming the filters there was approved by the owner on 22/12, and this PR changes neither
Visual review answer: /producers is pictured by the line above, the empty answer after a tap on a category. The owner's day list cannot be pictured here: it shows its card only for a business with confirmed orders for one place, and staging has no such orders. Its before and after are in the page of the «Screenshots:» line, and the test «HandoverLinkCard stands from the start, with a place for the button until the answer» holds it
Visual review answer: the home page did not change; it is pictured only because no page could be told from the changed files
Visual review answer: the empty band between the header and the categories on a search with no result is the place of the tags row. It is kept on purpose: when the row left with the answer, everything under it jumped up 52 px and a tap on «מפה» hit nothing (#8593). The empty list names the same filters once, below.
Visual review answer: (joining form, «הצהרת הרישוי» and «החלפת חשבון») both are fixed here, with the same look: each now has a 44px tap area, invisible, so the letters still measure 20 and 23px. For «הצהרת הרישוי» the area lies behind the sentence. Measured in Chromium at 390: a tap up to 11px below its letters opens it, and a tap on the link above («תנאי השימוש») still goes to that link.
Visual review answer: changed after the readings: «כן, עדיין נכונה» stands in one row after «עריכה» and «מחיקה», each delivery zone has a line around it, and the video link is 44px high. By design: «אישור» and «דחייה» repeat because each card is one shop's video and is decided alone; the hints of a zone stand in the first zone only; «כן, עדיין נכונה» stands only on an answer not gone over for half a year.
Visual review answer: The phone map's empty state is not only that row. The sheet opens on its lowest stop on every visit, full or empty, so the map stays in view (MEH-2425); the row carries the reason and the filled way out, and one drag or a keyboard focus opens the same leaf icon, «לא נמצאו בתי עסק» and «נסו להזיז את המפה או לשנות מסננים» that a computer shows. The empty list is reachable by keyboard.
Visual review answer: The words «קינואה…» in the phone's header box: the box also holds the city and the filter button on a 390 px row, and the page's own heading and the chip right under it show «קינואה סגולה» whole, so what was searched is said twice on that screen. The header box is not in the changed files and is the same on staging.
Visual review answer: The one-line business names in the map's list: MapProducerCard.jsx is not in the changed files and staging shows the same. The card has three rows of fixed height so that all cards in the strip are one size, and the whole name is on the business page the card opens.
Visual review answer: The empty screens of the home page, group buys and surprise bags are in the gallery linked above and in unit tests, because three states is the limit.
Visual review answer: the match line, the waiting name and the help topic are now captured by the three state lines. «השם הוחלף» appears only after a save on the server, which this run never sends; it is in the own pictures (https://claude.ai/artifact/7P5yp4hb7podpvCin2TRxd). The «כלים» tab is in no file of this PR: the change in edit/page.js is one prop of the name card.
Visual review answer: the field has two rows on purpose: one short optional answer, and the box can be pulled taller. The delete button is pale on purpose until the email and the password are typed, as before this PR. The question has no example text on purpose: an example would suggest an answer. The open card is taller than one phone screen, so it is shown in two shots: state 1 is its top (heading, what is deleted), state 2 its end (question, buttons). Whatever is cut by a bar in one shot is whole in the other;
Visual review answer: The bottom bar over the delete button in state 1: that shot is scrolled to the top of the open card, and the bar floats over whatever is behind it on every page of the site; the card scrolls past it, and state 2 shows the same button whole and above the bar.
Visual review answer: The dashboard's tab row («כלים» with its dot): this PR adds one import and one conditional line under the numbers in page.js and does not touch the tabs or their styles, so the row is the same on staging. The new question shows only to a business that waits for approval, which the demo account is not; its pictures at 375 and 1440 are in the gallery linked on the Screenshots line.
Visual review answer: The question card is whole in both pictures of the dashboard of a business that waits for approval, 390 and 1280, as the reader's own finding says.
Visual review answer: The question card of a business that waits for approval: «לא עכשיו» is now a text button, as in the passkey offer on the same screen, so «שליחה» is the only filled one, and it is now full green from the start: pressed with nothing typed it leads to the field. No example text on purpose: an example would suggest an answer. No heading on purpose: the question itself is the card's first line, and a heading would only say it twice.
Screenshots: [CI pictures of this branch](https://github.com/levismadar80-ship-it/FoodMamkor/actions/workflows/pr-screenshots.yml?query=branch%3Afeature%2Fmeh-4467-next-2); the members' own: #8605 https://github.com/levismadar80-ship-it/FoodMamkor/actions/runs/52795786810/artifacts/18260057960; #8451 https://claude.ai/artifact/EvVon6LfLurJmTjPVwqc91; #8500 https://drive.google.com/drive/folders/14OH-qz0-At80MnXpd9cLzlosIjPYpvHf; #8242 https://drive.google.com/drive/folders/1Ce9iaxXbxMrgWX6e3ddGSL_GUNYDPyNG; #8406 https://github.com/levismadar80-ship-it/FoodMamkor/actions/runs/52623041801/artifacts/18187589788; #8509 https://github.com/levismadar80-ship-it/FoodMamkor/actions/runs/52702750576/artifacts/18220168934; #8542 https://claude.ai/artifact/Nsm1SLRSYB2MtTxqRNU2LV; #8606 https://github.com/levismadar80-ship-it/FoodMamkor/actions/runs/52788274478/artifacts/18257855276; #8612 https://claude.ai/artifact/9AeCZgs9nRJcX3N5JoncJE; #8460 https://github.com/levismadar80-ship-it/FoodMamkor/actions/runs/52696052383/artifacts/18217533668; #8383 https://github.com/levismadar80-ship-it/FoodMamkor/actions/workflows/pr-screenshots.yml?query=branch%3Afeature%2Fmeh-4467-page-terms-in-orders; #8378 https://drive.google.com/drive/folders/1OKJlDohNs9pd_XjpodAa5v29xJjFa8hm; #8398 https://drive.google.com/drive/folders/1OKJlDohNs9pd_XjpodAa5v29xJjFa8hm; #8564 https://claude.ai/artifact/QgyvU1pLs4o9g7tQmpEJAu; #8573 https://claude.ai/artifact/7D38k8Ha8ci9m5zcgj6f9S; #8575 https://claude.ai/artifact/XykH6fxLPm5G6TmDq8LQeJ; #8578 https://claude.ai/artifact/7P5yp4hb7podpvCin2TRxd; #8594 https://claude.ai/artifact/BE9fbspy9xvnk4hSg8NM22; #8603 https://claude.ai/artifact/PAMwkVgNDNTCuon6CeLJpe; #8525 https://claude.ai/artifact/9jn4ceGDnxuRvhLtVMUtTn
Own pictures: opened in each member's own PR
Screenshot review: see each member; the pictures of the join are read when CI has made them
Live site: this group removes nothing itself; what the check names left with the group before it. from #8503, GET /admin/billing/overview no longer returns `rows[].billing_state` and `notice_ends_on`; only the admin page read them, and it goes out with this. From #8359, the live site calls none of the removed addresses: its rescue screen already uses `no-show`, and the admin pages and the holiday addresses never had a screen
Self-check: on the join: all frontend unit tests in six parts, 25,994, with the last failures fixed and run again; 138 of 139 repo guards pass, and the last one (live-site-contract) asks for the `Live site:` line above; 3,514 server tests in the 133 files the join touches; about 5,690 browser tests on a local build, computer and phone, stopped by a two-hour limit near the end: what failed was looked at, its own faults fixed and run again, and the rest needs a login, real order shops or a backend this build does not have; lint and type ratchets pass
Copy approved: Sapir, in each member, with the message or card named there; the workshop decision above on a card, 31/12/2026; the rest is generic interface text (rule 22, Sapir 09/12)
Cookies: n/a — two things are kept on the device, both kinds the text already names: the note of a group buy until it is sent (a draft, only in that tab), and the mark that a business answered our question (seen once, not shown again)
Script: the importers of the split constants file were changed by one search and replace over the FORM_KEYS list, and every reference was then resolved by script (#8503, in the group before this one)
Screen order: /: hero, businesses, unsent cart, order again, what's on, favorites, featured, map, join call; /events: heading, search, dates, list; said twice: none; removed: none
Cold read: done in the members by fresh readers; the join adds no new sentence
Security review: #8451: one finding, fixed: a sender's address with «?bcc=» could add a recipient to the mail link; no others (admin-only routes, ids matched to their kind, no message text in logs); #8404: same pass, no finding on another person's address (verified email required) or on owner and staff, who are refused before this check.; #8504: the same review, on who can get the link; the only finding is the foreign number above, fixed with a test; the sign-up link by a fresh Opus reader before its last commit
Money review: #8383: a fresh Opus reviewer found the parcel to an excluded city, the city's own minimum ignored, three weak spots in the new check and a stale label in the dashboard; all fixed here with tests. Its second…; #8388: nothing is charged, returned or priced by this change; the delivery files in the diff belong to #8383 and were reviewed there
Migrations: one chain, single head e4a7c1f9b3d6. One of them changes one data row, approved by Sapir and linked in the file; the rest only add
Privacy: #8451: new rows for reports hold the text the visitor wrote, the business and the kind. The reply address is not stored: /privacy says it reaches us only by…; #8438: one new column, our own row id («registration:<id>»), no new detail about a person. Cleared with the address the moment the email is finished, and…; #8454: two dates about the handling of a business page, kept with the page and deleted with it; no new recipient and no new kind of data. The reminder goes…; #8242: nothing new is collected or kept, and no new recipient. The phone field already says «נשלח אליו קוד ועדכונים על ההזמנה בוואטסאפ», and the privacy…; #8460: collects nothing new and sends nothing outside. A number is kept on the account of the one person who proved it, as an order code already did; never…; #8404: updated — the sign-up line in `messages/{he,en}.json` says the email is also used to ask for a review after the date and to let her write one (Sapir,…; #8378: only what the business's public page shows (name, city, category, photo, Instagram handle), under the consent the post already needs («אפשר לפרסם את…; #8504: the link goes only to the phone the buyer proved when ordering; nothing new is stored, the row that is already kept for the message is marked as…; #8573: the policy already names search words kept without a person's details; nothing new is kept with a name or an address; #8575: the policy names the note in sign-ups, group buys and what stays after an account is deleted, when it is deleted, and that an email already sent to…; #8594: the policy says it in both languages: 30 days in the database, the copy in the email is not deleted by itself, and a reason for leaving has no name…; #8624: less data kept; no new data, recipient or purpose; #8635: the notice line above two forms changed; the privacy policy itself did not. What is collected, kept or sent is the same; #8653: collects nothing new and sends nothing outside. The person sees only her own account's phone, in her own form.; #8525: the policy's list of what people write says that a bag's rating, ticks and what was written of its contents are shown to the business without the name
Terms: #8635: `terms.sections.reviews.p1`, version v15
FAQ: n/a, no answer describes what changed
Guides: n/a, no guide step changed
Outreach: n/a, unchanged
Business types: walked in each member; the rest acts the same for all ten
Announced: each new thing shows in the place where it is needed; «מה חדש» is decided with the version that carries it
Tracked: two rows added, the caret button and the admin payments window; #8637 in the next group adds the other missing ones
Reviewer: each member's own; the joined orders, sign-in and billing code was read again by an Opus reader who did not write it: nothing blocks: quote and create agree on every sum, no order or email twice, no sign-in step can be skipped, one Alembic head. One finding, fixed here with a test: a page that asks for two weeks ahead got a reminder that counted back one week and named a day when the site no longer takes the order. Known and left: two shops with one name share the clean-up of an unsent answer in our own morning email
Guardrail change: #8605: `HelpCancelPage` and `RegistrationCta` expectations follow the added text; none removed. #8242: two tests were renamed because the rule changed (a guest now does hear «נשלחה», by WhatsApp), and the list of WhatsApp kinds with no email behind them gained `received`, with its reason. None was removed. #8378: `story_image` is added to the request-size list in `tests/test_meh3022_resource_caps.py`, because it is a base64 picture; its own limit is 4,000,000 characters in `SocialPostApproveIn`. `scripts/checks/raw-color-baseline.txt` grows by the printing inks, the posters' paints and the logo's petals, which are fixed colours in a… The required-note branch: `RequiredNote.test.jsx` goes with the part it tested; the star is held by `OptionalFields.test.jsx` — Sapir 30/12/2026 cmsg_012An1cYf6zVpChkmTfa5HWaUVxtxHeNjQjfonKJmXxcZi
Fable: not needed — Sapir 25/12/2026 replaced it by Opus; the sign-in and stored-data changes were read by a second model in their own PRs
CVE check: no library changes. #8460: account pre-hijacking and reset links (Microsoft MSRC 2022, Auth0 and Stytch docs), nothing applies: an address changed meanwhile is not verified. #8594: FastAPI, Starlette, Pydantic, SQLAlchemy and slowapi searched 30/12/2026, CVE-2026-156195 does not apply, no route here has the affected shape
Replaces: nothing — three pages get their skeleton for the first time, the other rules and decisions gain lines, and no decision changes
Removed tests: RequiredNote.test.jsx: the note it tested is gone from the forms (every optional field says so itself), and OptionalFields.test.js fails when an optional field has no such mark; it reads four more files than before
Skeleton: unchanged — no part of /order/[id] moved; /group-buys, /rescue and /experiences follow the skeletons this group brings
Skills: hebrew-content-writer, clarify (run in this session on the 252 new strings of the join: no mistake found, nothing changed); merge-train not run — this session's Skill tool does not offer it; its file was read and its steps for `## Members` were followed; the members' other skills ran in their own threads
Remaining: MEH-4467 is the project's shared card and stays open. The evening-before email and the question after a practice order wait for the end of the pause on order features

Refs MEH-4467, MEH-2359, MEH-4069, MEH-1872, MEH-4425, MEH-3080

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NkoF2X5eLHGCSHchuNQU15
