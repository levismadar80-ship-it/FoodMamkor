---
name: "screenshot-review"
description: "Review every screenshot before it reaches Sapir: measure the screen (overflow, tap targets, broken images, axe) and walk one checklist (states, widths, RTL, prices, times, consistency). Use whenever a task captures screenshots: QA, PR evidence, a gallery, a bug report."
---

# screenshot-review — one fixed check for every screenshot

Sapir chose this on 24/11/2026 (MEH-3816): every thread that captures a screen
runs the same two halves on it, and the gallery says what was checked.

- **Measured half** (a machine can do it): run `screenChecks` on the page you
  just captured.
- **Judged half** (needs eyes): open the PNG and walk the checklist below.

An empty measured half means the measurable part passed. It does not mean the
screen is right. Both halves run on every screenshot.

This is the light, per-screenshot step. A full design review of a PR is still
the `design-review` agent and `critique` / `polish` (workflow rule 43).

## 0. Take the list from the code, not from memory

A pass over more than one page or part starts from the checks tracker:
`python scripts/ops/check_tracker.py view` (pages, shared parts, windows, states;
[docs/checks/README.md](../../../docs/checks/README.md)). A page or part that
has no row gets one first. Mark each row after you looked, and end the report
with the line `Checked: N of M pages, not checked: <names, or none>`. A list you wrote yourself
does not count (Sapir 28/12/2026: a sweep missed 82 of 160 pages that way).

### Is there already a picture?

Before you capture a page of the site as it is on staging, run
`node scripts/qa/screens.mjs check --routes /a,/b`. A `CURRENT` line names a
picture that nothing has changed since: open that file, do not shoot the page
again. Capture only the `CAPTURE` lines (`discovery-sweep.mjs --stale` does the
public pages and saves them for the next thread; for staging itself add
`--base https://staging.mehamakor.co.il --commit <the commit it runs>`, or it
shoots `localhost:3000`). A page whose images come from another site is not
saved by the sweep: capture it yourself, then `screens.mjs save <folder>`. Not for a PR's own screens,
a state no address opens, or a screen behind login: those are captured as below.

After a capture, open only the pictures it printed as new or different.

## 1. Measure the screen you captured

In the same Playwright page, right after `page.screenshot(...)`, and only once
the screen is in a stable state (wait on the element or response that proves
it, never a fixed delay):

```js
import { screenChecks } from "<repo>/frontend/e2e/_screen-checks.mjs";
const r = await screenChecks(page, "390 list-3-items");
// r.problems: one line per problem. Read every line.
```

Run it with the Playwright that `frontend/node_modules` installs (the helper
imports `@axe-core/playwright` from there).

Staging needs the TLS cap and the bypass cookie of `.claude/rules/testing.md`
"Driving Playwright against staging"; a screen behind login uses the demo
accounts of the same section. Put the harness in a scratch directory, never in
a test glob (workflow rule 42).

A picture with an open line does not go to Sapir: fix what it names, sample data
included, or say beside the picture why it stays. On 29/12/2026 `axe link-name`
named a business link with no name, the picture went out anyway, and Sapir saw an
icon with nothing beside it.

What it measures, and how to read it:

| Line | Meaning | How to judge it |
|---|---|---|
| `Horizontal overflow` | the page scrolls sideways | Always a finding at phone width. |
| `Clipped by overflow:hidden` / `Modal exceeds viewport` / `Nav/tab bar cut off` / `Header/footer overlaps body` | something is cut or covered | A finding unless the clip is intended (Leaflet panes are already excluded). |
| `Tap target < 44px` / `< 32px` | a control smaller than the floor of docs/DESIGN.md "Interactive sizing minimums": 44 on a phone, 32 from 768px up | A finding. Already skipped: a link inside running text, the Leaflet attribution, a hit area widened by `::before`/`::after`, and the badge pills on a business card, which are held to 24px (DESIGN.md "Documented exceptions", MEH-4162). The three 34px sites DESIGN.md names (MEH-1687) are known: name them, don't re-report them. |
| `Still loading` | a "טוען…" message was on screen | Not a finding: you measured too early. Call `await waitForLoadedState(page)` (same file) before the screenshot; "network idle" is not enough (MEH-4778). Still there after 10 s: the screen is stuck, and that is a finding. |
| `Unintentional truncation` | text ends in a literal "..." | A finding unless the text really ends that way. |
| `Broken image` / `Image without alt` | an image did not load, or has no alt | A finding. In the sandbox, check first that the host was reachable. |
| `Search shown twice` | two search fields visible on one page | Always a finding (the 15/12 home page). |
| `Same label on two controls` / `Same heading twice` | the same words on two or three controls, or on two headings, in `<main>` | A finding unless one is a sticky copy of the other on purpose; say which. A label on every card of a list is not reported. |
| `Tab name repeated as heading` | a heading less than 140px under a tab row says the same words as a tab in it ("מוצרים" twice on a business page, 28/12) | A finding: keep the heading for screen readers only (`sr-only`). |
| `Layout shift` | CLS above 0.1 since the page loaded (Chromium only) | A finding: name what moved. |
| `Nothing to do in the first screen` | no control at all in the first screen | A finding on a page a visitor browses; read the screen. |
| `Numbers side by side not on one line` | two big numbers in one strip sit at different heights, mostly because one label is longer (the home strip of 23/12) | A finding: put the number before its label, or give the cells shared rows (`grid-rows-subgrid`). Labels that start at different heights over aligned numbers are not measured: look for them. |
| `Small button alone on a row, card after card` | on a phone, a small button takes a row of its own in two cards or more (the "הוספה" button of the search results, 24/12) | Look at the row above it. If there is room beside a price, a title or another button, it is a finding: move the button there. A row of its own is right for a reply link under a review, or where a mistaken tap would do harm. A card shown once, cards whose classes differ by state, a button beside a photo as tall as the card, a dialog and a desktop width are not measured: look for them. |
| `Main button alone, not full width on a phone` / `Button alone, not on the side of its text` | a button alone under a text: the filled one is narrower than its column on a phone, or it stands in the middle under text at the side (/events, 30/12) | A finding: `w-full sm:w-auto`, or start with start and centre with centre (DESIGN.md "A button alone"). Known: "להכיר את…" of "היכרות" on the home page is centred from 768px up at Sapir's request. |
| `Buttons one under the other, not one size` / `Two filled buttons in one card` | in one card, a button right under another differs from it in width or height, or two buttons with different words are both filled (the finished order page, 25/12: the two came from two components, which the code guard can't see) | A finding: one width and one height, and one filled button at most (docs/DESIGN.md, buttons in a row). Say so when the pair is two separate things on purpose. |
| `One name in a row of tabs or links looks different` | in a nav or a tab row, one name has its own text size, weight, colour, height or space beside the words ("צפייה בחנות" in the dashboard tabs, 26/12) | A finding unless it is meant to stand out: give it the class its neighbours use. The current tab, a boxed button, an icon alone, equal slots and rows outside a nav or a tablist are not measured: look for them. |
| `Heading pressed under the block above it` | a heading is nearer to the coloured or bordered block before it than to its own content ("עכשיו בעונה" 5px under the green band, 27/12) | A finding: give the block above its own space under it. A heading close to plain text above it is not measured: look for it. |
| `Empty strip between two bands of one colour` | nothing but the page's colour between two full-width blocks of the same colour (home page, 48px between the green bands, 29/12) | A finding: put a section between them, or let them touch. Look also when a section between two blocks can hide itself. |
| `Same business in two rows` / `Same line on every card` | one business in two rows of cards, or one line on all the small cards of a row (the empty cart, 29/12) | A finding: leave the business out of one row, and say the line once, in the heading. The page's own list of businesses and the town are not counted. A category on every full card under a heading that names it is not measured: look for it. |
| `Loose between two cards` | words or a control on the page's ground, with a card above and a card below and no heading of their own ("פרטי המוכר" on the order page, 29/12) | A finding: put it in the card of its subject, or give it a heading. A row of links to the parts of the page is fine. A part in the wrong card, or above the first or below the last, is not measured: look for it. |
| `Two message boxes one under the other` | two tinted notices touch, each shown by its own condition (the joining form, 30/12) | A finding: one `ui/Notice` with two `NoticeLine`s. Two boxes in different parents are not measured: look for them. |
| `Lone dot at the edge of a row` / `Line repeats the title above it` | a line break left " · " alone at the start or the end of a row; a card's line says only its title again (events, workshops and group buys, 31/12) | A finding: `ui/DotFacts` for the facts, `distinctFrom` (`lib/distinct-text.js`) for the line. A price alone on its row is not measured: look for it. |
| `axe <rule>` | critical or serious accessibility problem | A finding. `color-contrast` on BottomNav inactive labels, the dairy map card and the image-missing placeholder is known and deferred (MEH-919, MEH-815): name it, don't re-report it. |

## 2. Walk the checklist on the PNG

A page a visitor browses to find a business (home, map, lists, a business
page, events) also gets `docs/qa/discovery-page-checklist.md`; a whole-site
pass starts from `scripts/qa/discovery-sweep.mjs`, not from screenshots taken
by hand.

Open each image and look. For each line, it either passes, is a finding, or
is "not captured" (say which screenshot is missing).

1. **States.** Every list, filter or reveal on the screen: 0 items, 1 item,
   many items, each closed and open (CLAUDE.md, the 5-state rule: count the
   cells, not two lists). Plus loading and error where the screen has them.
2. **Widths.** A phone (390 or 375) and a desktop (1280 or 1440) shot.
   Nothing cut off, no sideways scroll, no overlapping text, no sticky bar
   covering content.
3. **Contrast and tap size.** Step 1 measures them. Also check by eye any text
   over a photo, which axe cannot measure.
4. **RTL.** Text and lists start on the right. Directional icons (arrows,
   chevrons, "back") point the right way. A price keeps ₪ and the number
   together on one line, in the order the rest of the site uses. Times are
   24-hour (18:00, never 6:00 PM). Dates read day/month.
5. **Consistency.** The same action uses the same word and the same button
   style as on other screens. "בית עסק", never "יצרן". Business-owner screens
   use neutral wording (docs/BRAND.md §9). No phrase forbidden by the brand
   rules.
6. **5-second test.** Look at the shot for five seconds, then write down the
   main action. If you can't name it, or there are two that compete, that is a
   finding.
7. **New Hebrew text.** Any copy that appears for the first time went through
   `hebrew-content-writer` and `clarify`, and matches the card's approved
   table word for word.
8. **Icons at their real size.** For every icon next to a word, cover the
   word and name what the icon shows at the size it is drawn (often 14–16px).
   If it reads as something else, that is a finding. On 15/12 the
   "הזמנה במהמקור" bag drew as a square box at 14px; every test passed and
   no reviewer was asked, because the question was not on this list. The same
   icon for two different words, or two icons for one word across screens, is
   a finding too.
9. **Look as a person, not as a tester.** On 28/12 an offer that filled four
   lines of a small card passed every line above, because nothing was cut;
   Sapir saw at once that it was too long. Answer in words, for the longest
   and the shortest content the screen can hold:
   - What do I see first, and is it the thing that matters most?
   - Is there too much text? A tag, a button or one fact of a card over two
     lines is a finding. Which line could go?
   - Is anything said twice?
   - Is there an odd gap, or something out of line with what is beside it?
   - Does text hide the photo?
   - Is there a line, a frame or a colour with no reason?
   - Is it clear what to press, and what will happen?
   - Does it look right with the fewest details and with the most?
   - Is it the same site on a phone, a tablet and a computer?
   - Would I order from here?

   For a new or changed design, the one who built it does not answer alone: a
   fresh reader (a Sonnet subagent given only the picture and these questions,
   not the code or what was meant) answers before the picture goes to Sapir.

## 3. Report

**Per screenshot, one caption line** for the gallery Sapir gets (project
memory "screenshots-drive-link": an Artifact gallery plus the Drive evidence
folder of `.claude/rules/testing.md` "QA screenshots live outside the repo"),
and for the PR body under `## Screenshot review`:

```
390 · רשימה עם 3 פריטים, פתוחה · נמדד: תקין · נבדק: מצבים, RTL, מחירים ושעות, פעולה ראשית "הזמנה"
```

When something failed, the line names it:

```
390 · רשימה ריקה · נמדד: כפתור "סינון" 30×30 · נבדק: אין צילום של מצב שגיאה
```

**Findings.** Before you report a problem as a bug: measure it in a stable
state, get at least 3 matching measurements, and keep a screenshot. Until then
call it "חשד, לא מאומת" (Sapir, 24/11/2026). If `frontend/e2e/_verify-finding.mjs`
exists (MEH-3814), run the finding through `verifyFinding`.

Write every Hebrew caption through `hebrew-content-writer`. Keep each one to a
single line.

## What this skill does not do

- It does not take the screenshots. The task does, at the sizes of workflow
  rule 38.
- It does not upload them. The Drive folder (testing.md) and the gallery
  (project memory) do that.
- It does not replace the rule-5a reviewer or a full design review.
