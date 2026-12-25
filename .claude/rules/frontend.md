---
paths:
  - "frontend/**/*.jsx"
  - "frontend/**/*.js"
  - "frontend/**/*.ts"
  - "frontend/**/*.tsx"
  - "frontend/**/*.css"
  - "frontend/**/*.html"
  - "frontend/**/*.scss"
---

# Frontend rules

Next.js + Tailwind + Framer + Leaflet patterns. RTL-specific guidance
lives in its own file — see [.claude/rules/rtl.md](./rtl.md).

---

## Stack

Next.js 16 (App Router) + Tailwind + Framer Motion + Leaflet. JavaScript
(not TypeScript); JSDoc for typed params where it matters.

**Next 16 is newer than most training data.** Before using a Next API you have
not used in this repo (routing, caching, `proxy`, metadata, image config), read
its guide under `frontend/node_modules/next/dist/docs/` and heed deprecation
notices. The same note lives in `frontend/AGENTS.md`, but that file is written
by `next dev` and gitignored, so a fresh clone does not have it.

---

## Shared components — search before you create

Before writing a button, field, dialog, message, heading, toggle, avatar,
loading state or back link, read the table in
[frontend/components/CLAUDE.md](../../frontend/components/CLAUDE.md) «Shared
components» and build from its owner. Extend the owner with a prop before
writing a sibling.

---

## Shared helpers — search `frontend/lib` before you write one

Formatting, links and validation each have ONE owner. Import it; a second
`toLocaleDateString`, `wa.me/` builder or phone regex is the bug. When none
fits, extend the owner. `SharedHelpersTableGuard.test.js` fails when a file or
export named here no longer exists. A WhatsApp URL built outside `utils.js` fails
`scripts/checks/whatsapp-link-owner-guard.sh` (MEH-3603). A function name
defined in more files than `duplicate-name-baseline.txt` allows fails
`scripts/checks/duplicate-name-guard.sh` (MEH-3715).
A second copy of a job that already has an owner (geolocation, city chips,
combobox, favorite toggle…) fails `scripts/checks/one-owner-per-job.sh`; its
registry `one-owner-per-job.json` lists each job and the copies frozen today.

| Need | Owner (`frontend/lib/`) | Exports |
|---|---|---|
| Print a date | `format-date.js` | `formatDate`, `formatEventDate` |
| Build an Intl formatter (date, number, list, collator) | `intl-cache.js` | `dateTimeFormat`, `numberFormat`, `listFormat`, `collator` |
| "Today" in Israel time · in another region's zone (MEH-4351) | `israel-date.js` | `israelToday`, `calendarDayIn` |
| "Today" drawn in a component (hydration-safe, MEH-3861) | `use-israel-today.js` | `useIsraelToday` (default export), `useNow` ("now" in a component body, MEH-3987) |
| Price, price range | `utils.js` | `formatPrice`, `formatPriceRange` |
| Agorot ↔ shekels (API prices are agorot) | `money.js` | `formatAgorot`, `agorotToShekels`, `shekelsToAgorot` |
| Phone: read any notation (market rules, MEH-4465) · normalise · validate | `phone.js` · `utils.js` · `validators.js` | `marketNational`, `nationalFor` · `normalizePhone` · `validateIsraeliPhone` |
| Email / password rules | `validators.js` | `validateEmail`, `passwordRules` |
| WhatsApp link | `utils.js` | `getWhatsAppHref`, `getWhatsAppChatHref` (no prefilled text) |
| A business's contact button (href, label) | `contact-method.js` | `getPrimaryContactHref`, `getPrimaryContactLabel` |
| Phone call link (`tel:`) | `contact-method.js` | `telHref` |
| The icon of a contact channel (business page, map card, the owner's fields) | `channel-icons.js` | `CHANNEL_ICONS` |
| Opening hours: parse, open-now | `hours.js` | `parseHours`, `computeStatus` |
| Distance in km | `distance.js` | `haversineKm`, `approxKm` |
| The device's location (one fix; denied / timeout / unsupported) · its city | `locate-city.js` | `getDeviceFix`, `locateCity` |
| Street + city on one line (no city printed twice) | `address-line.js` | `addressLine` |
| Share / copy a link | `share-link.js` · `clipboard.js` | `shareOrCopy` · `copyText` |
| API error → Hebrew message / toast | `errors.js` | `errorMessage` (reads error.api.CODE via `defaultCodeResolver`, MEH-1943), `detailToMessage`, `showErrorToast`; under a form: `formErrorMessage` |
| Toast (how long it stays is set by its kind: error 6 s, with a link or button 8 s; never shorten it, docs/DESIGN.md «In-place messages») | `toast.js` | `showToast` |
| Delete (undo beats a question; ask only when it reaches other people or cannot be held back; docs/DESIGN.md «Ask before what cannot be taken back») | `use-undo-rows.js`, `use-undo-delete.js`, `use-ask-first.jsx` | `useUndoRows` |
| Login link that returns here · safe redirect target · where a sign-in lands, in the reader's language (links and `router.push` come from `@/i18n/navigation`: ESLint `structural/locale-router`, MEH-4467) | `safe-redirect.js` | `loginHrefBackHere`, `safeInternalRedirect`, `landingPath` |
| Image URL / ratio | `cloudinary.js` | `optimizeCloudinary`, `IMAGE_RATIOS` |
| Read from the API in a client component (MEH-3536) | `use-api.js` | `useApi`, `useUserApi`, `invalidateApi` |
| A browser-only value in a component: mounted yet, a media query, localStorage, "now" once on mount, the query string a form prefills from (MEH-4467; never `useEffect(() => setX(read()), [])`) | `use-client-store.js` | `useHydrated`, `useMediaQuery`, `useStoredValue`, `notifyClientStore`, `useMountMoment`, `useUrlSearch` |
| One read per key (retry counter, id) with the plain `api` client, no state reset in an effect (MEH-4467) | `use-keyed-read.js` | `useKeyedRead` |
| Editable state seeded from a prop, re-seeded when the stored value changes (MEH-4467) | `use-seeded-state.js` | `useSeededState` |
| What a person typed in a window or form that can close before it is sent (every `<Dialog>` with a text field; docs/DESIGN.md «Typed text is never lost») | `use-kept-draft.js` | `useKeptDraft` |
| A signed-in list screen's read: rows, first-load flag, error, reload after a write (MEH-4467) | `use-admin-list.js` | `useAdminList` |
| Fetch in a server component | `server-fetch.js` | `serverFetch` |
| Steps of one screen held in React state (a wizard, a quiz): each step a `?step=` history entry, so the phone's own Back returns a step (Sapir 22/12) | `use-history-step.js` | `useHistoryStep` |
| A scroll or a map flight from code: glides, or jumps for a visitor who asked for less motion (ESLint `structural/reduced-motion-scroll`) (MEH-4467) | `reduced-motion.js` | `scrollBehavior`, `prefersReducedMotion` |
| A sheet or dialog the phone's Back closes (one history entry on the same address; never `history.back()` on close, Sapir 22/12) | `use-back-closes.js` | `useBackCloses` (default export); `useBackClosesBelow` for a panel that covers the page only below a width |
| A sideways swipe between photos, in the page's direction (/he: finger right = next) (MEH-4467) | `use-photo-swipe.js` | `usePhotoSwipe` (default export) |
| A phone sheet that follows the finger on its handle and closes on a pull or a flick down · what a release meant (flick or slow drag, also `MapBottomSheet`) (MEH-4467) | `use-drag-to-close.js` · `drag-release.js` | `useDragToClose` (default export) · `releaseVelocity`, `flickDirection` |

A read that failed shows `components/ui/ListLoadError.jsx`, always with `onRetry`, and `inline` inside a card (DESIGN.md «A load error offers «נסו שוב»»).

---

## A server limit or list is read, never copied (03/12/2026)

A number or list the server enforces (a cap, a max length, the categories that
need a licence, the statuses an order can be paid in) comes from
`frontend/lib/server-constants.json`, which `scripts/shared_constants.py`
writes from the backend module that owns it. Don't type the value again in a
component. A new one: add a line to the script, run it, import
`@/lib/server-constants.json`. `tests/test_shared_constants.py` fails on a
stale file and `scripts/checks/server-constants-guard.sh` on a hand-edited
one. Page names a business can't take go the other way, frontend → backend
(`scripts/site_route_names.py`).

---

## Cloudinary

All image URLs go through `lib/cloudinary.js`. The helper injects
`f_auto,q_auto` automatically — never hardcode transform params in
component code. If a component needs a custom transform, extend the
helper, don't bypass it.

---

## Zod validation before consuming an API response (Rule 19)

Two sides, different failure handling. Both are Rule 19; the snippet below
covers only one of them.

**Response side — validate the payload before consuming it.** Not map-only:
producer feeds reach three surfaces and all three parse — the home grid
(`lib/use-home-page.js:463`, `:477`, `:634`), `/map`
(`app/[locale]/map/state/useProducersFeed.js:101`, `:164`), and `/favorites`
(`app/[locale]/favorites/FavoritesClient.jsx:140`). The grid and `/map` import
`lib/schemas.js`: the runtime feeds parse with `ProducersFeedSchema`, which
drops and logs one broken business instead of emptying the list (MEH-3198,
27/11 prod incident); the strict `ProducersResponseSchema` is for e2e
fixtures and tests. `__tests__/HandwrittenSchemaNullParity.test.js` fails when
a hand-written schema rejects a null or absent value the generated contract
allows;
every other response schema comes from `lib/api-responses.js`, which takes
them from the GENERATED `lib/generated/api.zod.js` (MEH-1748). That file
declares no field of its own — only generated schemas, a `pick` of one, or a
generated one with an extra screen-level `check` —
and `__tests__/ApiResponsesNoFieldLists.test.js` fails if a hand-written field
list or the old `lib/api-schemas.js` comes back. A new response schema is a
re-export from the generated file, never a `z.object`.

Each caller routes failure to **its own** error state; there is no shared
handler and none of them uses the toast snippet below. `/map` empties the
list and toasts a localized string (`useProducersFeed.js:36-39`); `/favorites`
parses **per row** and drops only the bad row, reserving the error state for
a non-array payload (`FavoritesClient.jsx:130-143`). Its row schema is the
generated FavoriteOut, whose nested producer is the whole ProducerListOut, so
nothing ProducerCard renders can be stripped (the `.loose()` of MEH-1713 is no
longer needed and is gone).

**Test fixtures follow the contract.** A unit test that feeds one of these
schemas builds its payload with `__tests__/helpers/contract-row.js`
(`contractRow`, `uuidFor`, `favoriteRow`), so ids are UUIDs and required
fields are present — the same shape the backend sends.

**Request side — validate params before the call.** `safeParse()` before any
`api.get` / `api.post` or Leaflet mutation. On failure:

```js
showToast.info(error.issues[0].message);
return;
```

Live at `LocationsEditor.jsx:105` — the only site using this form. Never
pass `NaN`, `null`, `0`, or values `> 50` to the API or to map functions.

---

## RTL

All RTL rules, logical properties, and exceptions:
[.claude/rules/rtl.md](./rtl.md).

---

## CSS on third-party-managed DOM needs a browser probe (MEH-1619)

Any CSS rule on DOM a library owns (`.leaflet-*`, `.mehamakor-*` markers,
markercluster internals) carries a **computed-style probe from a real browser**
in the PR evidence, sampled in the state the rule targets (markers:
**un-clustered** — at default zoom the marker selector matches nothing).
Two silent failures no static tool sees:

1. **The library writes the same property inline**, and inline beats a class.
   Leaflet and markercluster write `transform`, `opacity`, `zIndex`, size,
   position, `display` — never `filter` on a live path, which is why a marker
   fade rides `filter: opacity()`. `frontend/__tests__/leaflet-inline-writers.test.js`
   (MEH-1637) re-derives this from `node_modules` on every run.
2. **The selector matches nothing** because the library's class names drifted.

Deleting such a rule also needs a **pixel** before/after at 375 + 1440
(`frontend/e2e/qa-meh1619-visual-noop.mjs`), not a file hash. **Never add a new
`!important`** to beat an inline style; move to a property the library never
touches. Evidence: [docs/audits/silent-failure-audit.md](../../docs/audits/silent-failure-audit.md).

---

## Sub-class B′ — a prop that deletes the thing another prop configures (MEH-1633)

Two props, each valid, jointly contradictory: `<MapContainer
attributionControl={false}>` next to `<TileLayer attribution='…' />` renders
**no** attribution (an ODbL breach that risks tile-blocking the domain), while
a grep for the string reports health. For any prop that supplies a value to a
library, ask **what renders it, and is that thing still switched on?**
(`*Control={false}`, `show*={false}`, `disable*`, `render*={null}`). Evidence:
count the rendered element (`.leaflet-control-attribution` exactly `1`).
`scripts/checks/map-attribution-guard.sh` (Repo guards) reds
`attributionControl={false}` under `frontend/`.

---

## Map z-index tokens

The ledger is [rtl.md](./rtl.md) «Map z-index tokens», checked by
`frontend/__tests__/ZTokenLedgerSync.test.js`. No arbitrary z-index on `/map`.

---

## One control, one element — phone and desktop (MEH-2776)

Prefer ONE element per control that adapts with responsive classes. A second
copy per screen size (`hidden lg:…` + `lg:hidden`) drifts: a fix lands in one
copy and the other keeps the old look. MEH-2506 moved «מרחק מ…» on the phone
only; the desktop chip stayed until MEH-2769.

- Where two copies already exist (`/map` shells, Header, event/experience
  detail, rescue card), build both from one function and change both together.
- A fix that touches one copy only says why in the PR, and asks Sapir when the
  reason is not a locked decision.
- `/map` is guarded by the MEH-2776 case in `map-02.spec.ts`: it fails when a
  control sits in a different container per shell, or exists in one shell
  without a reason in `SHELL_ONLY`. Add a reason there; don't loosen it.
  Blind spot: the phone's region wrappers (`SHELL_WRAPPERS`) count as the
  shell, so a move between two of them is not caught.
- **Discovery pages are checked phone and desktop side by side (Sapir
  15/12).** Every change to `/`, `/producers`, `/map`, `/events`,
  `/experiences` or `/group-buys`, also at 768 and 1024. Same controls and
  words on every width, only the place changes; whatever is not on the
  desktop row is inside «סינון»; no action shown twice.

---

## A route change goes through the router — never `history.pushState` (MEH-3463)

Two routes that are one screen (tabs) share a **layout** that renders the
screen once (`app/[locale]/(whats-on)/layout.js`); the page files carry only
the route and its metadata, and the tab is read from `usePathname()`. Switch
with `router.push(path, { scroll: false })` or `<Link>`. Writing another route
with `history.pushState` leaves Next holding one URL with the other page's
tree — on 20/11 that put half the hub on «אירועים» and half on «חוויות» in
production. `pushState` is for a new **query on the same path** only, and each
such file is listed with its reason in
`frontend/__tests__/NoHandWrittenRouteChangeGuard.test.js`, which fails on any
other caller.

---

## A page is kept alive on Back — its effects run more than once (MEH-3987)

`cacheComponents` keeps up to three routes mounted and hidden (React
Activity). On Back the page is shown again with its DOM, scroll position and
state; its effects were cleaned up when it was hidden and run again now. A
component under `app/[locale]/**/page` must be right on that second run:

- **An entry reveal is `components/FadeInSection.jsx`** (two CSS classes),
  never a framer element with `initial={{…}}` or `whileInView`: framer puts
  the element back in its `initial` pose every time its effects run again.
  `scripts/checks/kept-page-motion-guard.sh` fails those two.
- **A library that destroys its instance in an effect cleanup and keeps the
  handle in state** (react-leaflet's `MapContainer`) is wrapped in
  `components/RemountWhenShown.jsx`. Never wrap a form in it. A file that
  builds a map imports `lib/leaflet-zoom-teardown.js`: Leaflet 1.9.4 ends a
  zoom from a 250 ms timer that reads the removed pane after the map is gone
  («e._leaflet_pos», MEH-4300; its test fails a file that does not).
- **A form that shows a «sent» message in its place uses
  `useResetAfterSend`** (`lib/use-reset-after-send.js`): without it the next
  visit opens on the old message, with no field. Kept on purpose: a step she
  comes back to (a code, «check your inbox») and a standing status (on a
  delivery waitlist, registered to an event).
- **"Now" in a component body is `useNow()` or `useIsraelToday()`**
  (`lib/use-israel-today.js`), never `new Date()` / `Date.now()`: a client
  component that reads the clock while a page is prerendered is left out of
  the server HTML with everything in its Suspense boundary.
  `59-page-content-in-server-html.spec.ts` reads the raw HTML for it.
- **No route `loading.js` under `app/[locale]`** (MEH-2109). With a fallback
  above it, React sends a finished page as a `<div hidden id="S:N">` segment
  behind the loader, so a reader without JavaScript (AI assistants, link
  previews) gets only the loader. Navigation feedback is
  `components/NavigationProgress.jsx`; spec 59 fails when a page's heading sits
  in a hidden segment. A loader inside a client component is fine.
- **A loader carries `data-route-loader`; what follows the page carries
  `data-after-page`** (MEH-3878 · MEH-4111/4112). While a shown loader is on
  screen, `globals.css` hides the site footer and every `[data-after-page]`,
  so nothing below a loading page is drawn and then pushed. A loader inside a
  hidden kept-alive page does not count (`51-footer-waits-for-page.spec.ts`).
- **Signing out drops every kept page** (`components/ForgetOnSignOut.jsx`, 23/12:
  /login still held the last person's password). A component in the layout that
  holds something personal goes inside it too, as the chat does; a module that
  keeps it in a variable registers `onSignOut` (`lib/sign-out-cleanup.js`).
  The same runs in every other open tab (`lib/auth-context.js`, MEH-4467).
- **A component in the layout** (BottomNav, ChatWidget, Header) is not hidden
  with the page, and must not read the next page's scroll or DOM as its own.
- `frontend/e2e/flows/58-back-keeps-the-list.spec.ts` follows one card frame
  by frame after Back. To measure by hand: `bash scripts/local-frontend.sh`
  (a fresh build on :3108; it fails loudly if an old server keeps the port).

## A page that waits for data before its first line fails the build (MEH-4085)

Next checks every route that has no `export const instant = false`. A new page
passes when it calls `setRequestLocale(locale)` before its first translation
and reads the query string, cookies or uncached data inside `<Suspense>`.
Add the marker only when that is not possible, or when the page reads the API
at build time (only a 200 is cached, so an API hiccup would break the deploy).
A Client Component page cannot export it: put it in a `layout.js` beside it.

---

## After UI changes

- Cover the new behaviour with an automated test; only a real-device-only
  check goes to [docs/RELEASE_CHECKLIST.md](../../docs/RELEASE_CHECKLIST.md)
  (workflow rule 10, MEH-2796).
- Before merging a PR that changes visible UI, capture and read the phone +
  desktop screenshots (sizes: workflow rule 38; rule 23). There is no human
  mobile pass.

---

## Launch tier (/join tool list) — MEH-2830
`frontend/lib/business-features.js` feeds the tool list on /join (MEH-2791).
Its test catches a tool that was **removed**, not one that was **added and
never listed** — so every PR that adds or changes something a **business** can
use states its tier in the PR body:

- **א׳ new tool** → add an entry to `frontend/lib/business-features.js`, with
  the he/en copy from the issue's approved table. No tile unless the issue says
  so (max 4 tiles per group — Sapir decides).
- **ב׳ change to an existing tool** → update that entry's copy / `codeRef`. A new `codeRef` file with the same copy fails `tool-copy-sync-guard.sh` (MEH-3643); a tool going live owes a line in `docs/release/whats-new-pending.md` (`whats-new-pending-guard.sh`).
- **ג׳ internal** (bug, design, perf) → no registry change; CHANGELOG only.

If the issue states no tier and the PR touches a business-facing tool →
**STOP and ask.** No registry copy without word-by-word approval in the issue.

---

## Dashboard placement (/producer/dashboard) — MEH-2885
Every tool lives where its frequency says: daily → the dashboard home, weekly →
a tab, one-time → «כלים» or «עריכה» (audit:
`docs/audits/2026-11-dashboard-placement.md`). Two parts:

- **Enforced:** `frontend/__tests__/DashboardPlacementGuard.test.js` (its
  header says what it counts). A new dashboard page gets its place in
  `frontend/lib/business-features.js` in the same PR: `dashboard: { home, href }`
  for a tool's landing page, `DASHBOARD_SUBPAGES` for a form or print view, or
  `DASHBOARD_PAGES_WITHOUT_ENTRY` with the reason.
- **Reviewed:** a card for any PR that touches `/producer/dashboard` carries the
  «מיקום בלוח הבקרה» block (template 06): tool · frequency · where · entry
  (href) · taps from home at 390 · inbound links · empty state. The fresh
  reviewer (rule 5a) checks the block against what was built, and the PR body
  says where each changed surface landed.

---

## Rules 37 and 44 (moved from workflow.md, MEH-4736)

Workflow rules that apply before UI code; numbers unchanged.

37. **Placement research before code for every new UI feature (MEH-2725).**
    A new block, row, button or banner gets a short placement study before the
    first edit: (1) who sees it and what she came to do at that moment; (2) a
    375 screenshot of the screen today; (3) 2–4 candidate positions rendered for
    real, including "don't add it"; (4) for each, where it lands in px and what
    it pushes down; (5) what comparable sites do, with sources; (6) earlier
    decisions on the same screen (e.g. MEH-912); (7) a recommendation. Sapir
    picks, then code. A PR that adds a part to an existing screen lists the
    whole screen's order in its body, `Screen order:` (docs/DESIGN.md
    «Screen order», 23/12). Post-launch, add a PostHog click event on the feature.
    Precedent: MEH-2724 built under the hero before the study was asked for.

    ### 37b — big-sites check before code: every page, block, behaviour (Sapir 14/11, MEH-3110)

    Sapir never has to ask «how do the big sites do it». **Scope:** every new
    page, new block, new behaviour (form prefill, a sticky bar, a filter) and
    every UI change that changes a pattern. **Exempt:** a bug fix that restores
    intended behaviour, copy-only, internal work — say so in one line.
    - **New page** (a new `page.*` under `frontend/app/[locale]/`, admin and
      `dev/` excluded) → full review: (1) phone + desktop screenshots; (2) the
      closest big sites (Airbnb · Wolt · Etsy · Yelp · Google Maps ·
      Eventbrite, or whichever fits), with sources; (3) each gap with a real
      rendered mock, the px it moves, what it costs; (4) a recommendation per
      gap, "leave as is" included; (5) pre-launch vs post-launch, post-launch →
      Linear. Record it in
      [docs/audits/2026-11-big-sites-page-reviews.md](../../docs/audits/2026-11-big-sites-page-reviews.md).
    - **Anything else in scope** → light check before code: 2–4 big sites
      with sources, what each does, a recommendation. Written into the Linear
      card and the PR body under `## Big sites`.
    - **Decision:** one option is clearly the industry standard, needs no new
      copy and no placement choice → CC builds it and reports. Otherwise
      Sapir picks (rule 37 for placement, rule 22 for copy).
    - **PR body:** `## Big sites` with the findings, or
      `Big sites: n/a — <reason>`. `scripts/checks/big-sites-guard.sh`
      (Repo guards, blocking) fails a PR touching
      `frontend/app` or `frontend/components` (tests excluded) without either.

44. **Three first-frame questions before code that changes a public page
    (Sapir 30/11, MEH-4064).** For every part the card adds or changes on a
    page a visitor can open (a link, a chip, a row, a number, a card), the
    card answers, in template 06's «הפריים הראשון» table: (1) what she sees in
    the first second, before the data arrives; (2) what she sees when she
    comes Back to the page; (3) where the datum comes from (the server with
    the page, the browser after load, browser storage). What the server knows
    is sent with the page; what only the browser knows gets a reserved slot at
    its final size; a read the browser makes after load says why the server
    cannot send it. `frontend/e2e/flows/57-first-frame-controls.spec.ts` holds
    the checkable part: on the pages in its `PAGES` list and one business page, a
    link in the header, nav or footer or a filter chip that arrives or leaves
    after the first frame fails it; its `KNOWN` list only shrinks. Text and
    numbers that change in place, Back (until MEH-3987 ships its test) and
    (3) no machine checks, so the rule-5a reviewer reads the table against
    the diff.
    A card with no such part says so in one line.
