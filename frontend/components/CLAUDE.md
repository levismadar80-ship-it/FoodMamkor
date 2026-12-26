# Directory: `frontend/components/`

## Purpose
Reusable React components for the Next.js 16 App Router frontend.
Hebrew RTL (`dir="rtl"` is set at the layout root). JavaScript with
JSDoc — no TypeScript.

## Canonical pattern
`frontend/components/Footer.jsx:1-40` — file-header docstring documenting
MEH-XX history, structure top→bottom, scope guarantees, and any
intentional a11y/contrast deviation with rationale. Mirror this header
shape on any new non-trivial component. For sticky/scroll-aware
behavior see `frontend/components/Header.jsx`.

## Shared components — look here before writing one
Search before you create: a button, field, dialog, message, heading, toggle,
avatar, loading state or "back" link already has ONE owner below. Build from it
(`className` for layout only); never copy its classes into a new file. Import
by path (`@/components/ui/Dialog`), not from the `ui/index.js` barrel: an
export nobody imports there fails the Knip dead-code ratchet.
The last column is the guard that pins the owner or its look; some cover only
part (noted in the row) — read the guard's header. Full rules: `docs/DESIGN.md`.
`ComponentCatalogGuard.test.js` fails when a `ui/` file is missing from this table.
A raw `<button>`, `<select>`, `<textarea>`, `<table>`, checkbox, radio, `<h1>`–`<h3>` or `<a>`
outside `ui/` is an ESLint warning (`design-system/no-html-*`, local plugin
`eslint-rules/design-system.mjs`, MEH-3829), and so is a field named only by its
placeholder or read-only / always-disabled, and a colour in `style` that is not a CSS
variable or `COLOR.*` (`no-raw-color-style`, MEH-4474). With the jsx-a11y recommended set,
their totals are gated by `npm run lint:ratchet`: they may only go down.
`ref=` on a component of this repo whose module never calls `forwardRef` is
`react-runtime/ref-needs-forward-ref` (`eslint-rules/react-runtime.mjs`, MEH-4133),
gated the same way at 0: under React 19 the ref replaces the component's own.

| Need | Owner | Guard |
|---|---|---|
| Filled / outlined / destructive action; spinner over the label in one width (`loading`), text of its own (`loadingText`), check + «נשמר» (`saved` + `savedText`) | `ui/Button.jsx` | `ButtonPrimitiveGuard`, `ActionShapeGuard` (pill shape) |
| Text field: labelled (`md`), compact (`size="sm"`/`"xs"`), in a row (`inline`) | `ui/Input.jsx` | `HandWrittenRatchet` (no new raw text field), `FieldLookGuard` (look) |
| Screen whose fields hold someone else’s details: request no browser autofill with the standard off hint | `ui/autofill-scope.jsx` `<AutofillScope>` (once per screen; browser support varies) | `AdminAutofillScope` |
| Current / repeat password with the eye toggle (a NEW password with the strength list: `PasswordInput.jsx`) | `ui/PasswordField.jsx` | `HandWrittenRatchet` |
| The save button of an owner's edit card | `app/[locale]/producer/dashboard/edit/cards/CardSaveButton.jsx` | — |
| Dropdown · multi-line text, same label + error wiring; `tone="tinted"` for the owner's edit cards | `ui/Select.jsx`, `ui/Textarea.jsx` | `FieldLookGuard` (look) |
| Borderless «מיון» text + chevron over a native select (list headers: /producers, /map) | `ui/SortSelect.jsx` | — |
| Field look + label shell behind those three (don't use directly in a page) | `ui/field.jsx` | — |
| Business card photo + action layer (heart over the photo, one contrast source) | `ui/BusinessCardMedia.jsx` | `BusinessActionIcons` |
| The business heart outline / filled glyph on cards | `ui/BusinessHeartGlyph.jsx` | `FavoritesBellLabel`, `TapTargets44` |
| Photo slot of a list row for offers (cover or thumbnail size) | `ui/OfferListMedia.jsx` | — |
| The look of a chip in a discovery bar (category, service, city, «סינון») | `ui/discovery-chip.js` | — |
| The box of a discovery card (business, group buy, offer): white on cream, 20px radius, no border; not the /map card | `ui/cardSurface.js` | — |
| Centred modal (focus trap: `hooks/useDialogFocus.js`) | `ui/Dialog.jsx` | `DialogContractGuard` + ESLint `structural/dialog-contract` |
| Send row at the bottom of a form Dialog: sticky, static below 500px of height (a phone sideways; e2e spec 57-order-journey checks it in landscape) or when the row is over half the panel (enlarged text) | `ui/DialogFooter.jsx` | — |
| Two or more actions under a panel or form, all one width: full width one under the other on a phone, equal columns (the widest label sets them) from `sm` — the default for action pairs, dialogs included, «ביטול» last and outlined (`ButtonRowGuard.test.js`); not a list row's own tools, nor the event / experience / recipe forms (`SubmitCancelRow`) (MEH-4606) | `ui/ActionRow.jsx` | `ActionRow` |
| The submit + cancel pair of the event, experience and recipe forms, side by side on a phone too (MEH-4467) | `SubmitCancelRow.jsx` | — |
| A card that is one row until tapped (the row says the state now), opened also by a `#hash` link; native `<details>` — the dashboard home's availability and customer questions | `ui/FoldCard.jsx` | `DashboardHomeOrder` |
| What a form turns into once it was sent (title, one line, details, way on; same edge and button width as the form, takes focus). A page opened from a mail link is `StatusPage.jsx` (MEH-4467) | `ui/DoneMessage.jsx` | `DoneMessageGuard` |
| Error / «נשמר» message inside a page or form | `ui/InlineMessage.jsx` | `InlineMessageGuard` |
| A send or save button that is never grey because a field is empty: the press names each gap and focuses the first (MEH-4467) | `lib/use-missing-fields.js` | `ButtonSaysWhatIsMissing` |
| A field that saves on change: «נשמר» for 3 s, or the error (with `lib/use-instant-profile-save.js`) | `ui/InstantSaveStatus.jsx` | `KashrutKitchenField` |
| Green «this is a preview» strip with the eye, above a page shown as someone else sees it | `ui/PreviewBanner.jsx` | — |
| One question before an action that cannot be taken back: title, what happens, the action then «ביטול», open until it settles (MEH-4467) | `lib/use-ask-first.jsx` | `AskFirst` |
| «ביטול» in the toast after a delete: the row goes at once, the request leaves when the toast closes (MEH-4467) | `lib/use-undo-rows.js` for a list of rows, `lib/use-undo-delete.js` for anything else | `ProductDeleteUndo`, `OwnerListsUndo` |
| Transient toast (`showToast.*`) | `lib/toast.js`, `Toaster.jsx` | — |
| A section's h2 | `ui/SectionHeading.jsx` | `HomeSectionHeadingGuard` (home page only) |
| On/off toggle | `ui/Switch.jsx` | `SwitchGuard` |
| A button that is only an icon (close «×», kebab ⋮, +/−): `label` required, 44px hit area via `.tap-area`, the look stays the caller's `className` | `ui/IconButton.jsx` | ESLint `design-system/no-html-button` (ratchet) |
| «Can customers come to you?» box + «מתי אפשר להגיע?» (fixed hours / by arrangement) only when ticked — /join, the owner's delivery card, the admin create form | `PlaceWhenField.jsx` | — |
| Tabs inside one page as a pill row (the selected one filled), APG keyboard via `hooks/useTabsKeyboard.js`; the page owns the state and the panels — /settings, the owner orders page | `ui/PillTabs.jsx` | — |
| One choice among a few as pill buttons (ARIA radio: one tab stop, arrow keys), optional group headings — order sheet pickup/delivery and slots, /join «fixed hours or by arrangement»; `layout="strip"` = one row of compact two-line tiles (the order sheet's days, MEH-4600) | `ui/PillChoice.jsx` | — |
| One choice among a few, each with a line of explanation: bordered radio rows inside a `<fieldset>`, all of them staying on screen (the billing track) | `ui/RadioCard.jsx` | — |
| Days of the week as chips, Sunday first, on the shared mask (a product's days, a bag routine's days) | `ui/WeekdayChips.jsx` | — |
| One choice from a list of longer options (a saved place, how people sign up), folded to the picked one and opened by a tap; native radios inside, the fields an option needs stay with the host (MEH-4467) | `ui/ChoiceDisclosure.jsx` | `EventFormSavedLocations` |
| A titled part of a long owner form (one page, a few parts, everything on screen) (MEH-4467) | `ui/FormSection.jsx` | `ExperienceFormSections` |
| Several picks from a short closed list as toggle chips (aria-pressed) in one labelled group; the host field holds the value and any cap — the owner's «סגנון מטבח» (MEH-4368) | `ui/ToggleChips.jsx` | — |
| A button whose look is all the caller's (a row, a card, a custom chip, a text link): `type` defaults to "button", `tapArea` adds the 44px hit area; a pill is `ui/Button`, an icon is `ui/IconButton` (codemod `scripts/codemods/button.mjs`) | `ui/Pressable.jsx` | ESLint `design-system/no-html-button` (ratchet) |
| Checkbox with its label — the whole row is the 44px hit area (32px from md); `radio` for one pick in a group (MEH-4572) | `ui/Checkbox.jsx` | ESLint `design-system/no-html-checkbox` (ratchet) |
| Person's photo or initial — the signed-in person, and an owner's / host's initial on public pages (`tone="soft"`); `decorative` inside a control already named for the person | `ui/Avatar.jsx` | `AvatarGuard` |
| A page's h1, sized by kind (`tool` / `page` / `hero`), inked by `tone` (`default` / `primary` / `onDark`) — never `<Heading level={1}>` or a hand-sized h1 | `ui/PageTitle.jsx` | `PageTitleRatchet` |
| Top of a dashboard page: back link → title + one action → description → links | `ui/PageHeader.jsx` | `PageTitleRatchet` |
| The site's one search: a full-screen sheet on a phone, a panel from md, opened from the header on every page (not /producers, which has its own field) | `HeaderSearchSheet.jsx` (holds `HeroSearch.jsx`) | `HomeHeroSearchZone` |
| Whole shell of a dashboard page: width by template (list · form · settings · day · overview) + PageHeader | `ui/DashboardPage.jsx` | ESLint `design-system/dashboard-page-template` |
| "Back to X" link (dashboard); `variant="overlay"`: an arrow on a photo's start corner, bare below lg («חזרה למפה» on the business page, 22/12) | `ui/BackLink.jsx` | `BackLinkGuard` |
| 44×44 hit area on a small control without moving the layout (`::before`) | `.tap-area` in `app/globals.css` | `TapArea44` |
| «הצגת עוד» on a list that grows in place | `ui/ShowMore.jsx` | `ShowMoreGuard` |
| Data in rows and columns: `columns` (the names), a `<tbody>` as children, `compact` for long lists on a phone, `framed={false}` inside a box; cells need no spacing, line or hover classes | `ui/DataTable.jsx` | `design-system/no-html-table`, `AdminTablesStackGuard` |
| Steps that happen in order, on one vertical line with a dot each (an order's messages, what happens after approving); `side` dashes a step that happens only sometimes | `ui/Timeline.jsx` | — |
| Two options compared topic by topic (us and what a business already has), with a mark on the stronger side | `ui/ComparisonTable.jsx` | — |
| Card rating «★ 4.8 (12)» | `ui/RatingCompact.jsx` | `RatingCompactGuard` |
| Old / regular price, struck through, beside the paid one | `ui/StruckPrice.jsx` | `StruckPriceOneOwnerGuard` |
| A fact with its details behind a tap on a phone, open from lg: icon, h3 title, one line, whole-row toggle; no `children` = no toggle — the business page's delivery / pickup / hours / directions (MEH-4467) | `ui/InfoDisclosureRow.jsx` | `BusinessInfo` |
| Detail one tap away on the /join pages: a green text row with a caret over a native `<details>` | `join/MoreDetails.jsx` | `JoinStepNumerals`, `JoinFeatures` |
| Fact line with its icon (business page) | `ui/FactLine.jsx` | `FactLineIconGuard` |
| Time-limited offer card (group buy, surprise bag): title + where, price + struck price (a bag's worth in words), gold saving, beige status band | `ui/OfferCard.jsx` | `OfferCardOneOwnerGuard` |
| Progress in the logo's seeds (group-buy joins, bags left today); `label={null}` when the count is written beside it | `ui/SeedProgressMark.jsx` | — |
| Empty list / no results | `ui/EmptyState.jsx` | — |
| Businesses to go on to from an empty page | `EmptyPageBusinesses.jsx` (`kind`: order, season or visit) | — |
| A row of small business cards (rail on phones, `layout="grid"` from md) | `ProducerStrip.jsx` | — |
| A list whose request failed: the message and «נסו שוב» where the list would be (never an empty state) | `ui/ListLoadError.jsx` (`inline` inside a card or a form; admin: `admin/AdminLoadError.jsx`) | `ProducersClientLoadError`, `FailedListIsNotEmpty` |
| A whole page whose one thing (an event, a business, a link) could not be read: «did not load» with a retry. Only a server «no» (`isRefusal`, `lib/errors.js`) shows not-found | `LoadFailedPage.jsx` | `FailedLoadIsNotMissing`, `structural/failed-is-not-missing` |
| An owner's list before its first answer: loading rows, or the message above when the read failed | `ui/ListFirstLoad.jsx` | `FailedListIsNotEmpty` |
| Rich click-opened bubble · sheet on phone | `ui/Popover.jsx` | — |
| How much is missing to a business's minimum order, with a bar that fills | `public/MinOrderProgress.jsx` | `CartMinimumUndo` |
| A sum in a sentence whose digits roll when it changes; plain text for a screen reader | `ui/RollingAmount.jsx` | `RollingAmount` |
| Short hover/tap/keyboard explainer on a non-focusable pill; the wrapper is the Tab stop (not the older `InfoTooltip.jsx`) | `ui/Tooltip.jsx` | `HandWrittenRatchet` |
| A form field's label with a «?» that opens its explanation inline under it (dashboard forms, MEH-3740) | `FieldHelpLabel.jsx` | — |
| «fill this form from text» box over a dashboard form (one engine, `form` = the field map) | `FormFillBox.jsx` | — |
| Icon button on a photo (heart, share) | `ui/overlay-icon-button.js` | — |
| Icon + word in equal columns on a plain card, not a photo (the /map picked card's Waze, Google, WhatsApp / call, heart) | `ACTION_TILE`, `ACTION_TILE_FACE`, `ACTION_TILE_LABEL` in `ui/overlay-icon-button.js` | — |
| «להמשיך עם Google» — our own Google button, every Google sign-in (MEH-3690) | `ui/GoogleButton.jsx` | — |
| «הוספה ליומן» for one timed slot (order / bag / group-buy pickup) | `ui/AddToCalendarButton.jsx` | — |
| «לתשלום» to the business's own prepay link (new tab, host printed under it) — a bag and a group buy (MEH-3895) | `ui/PrepayButton.jsx` (the pill look comes from `ui/button-look.js`) | `Prepay` |
| Cancelled, and the buyer may already have paid: whom to ask about the money — an order, a bag and a group buy | `ui/RefundNote.jsx` (the caller decides when; the email twin is `services/prepay_copy.py` `buyer_refund_line`) | `OrderStatusPage`, `RescueOfferReserveFlow`, `GroupBuyCommitSummary` |
| A clock time on a 24-hour clock (hour + minute selects; `<input type="time">` shows AM/PM on an English iPhone) — every time field, `optional` for one she may leave blank | `ui/TimeOfDaySelect.jsx` | `DesignSystemLintRules` (eslint `design-system/no-html-time`, MEH-3955) |
| A calendar date («YYYY-MM-DD», a native `<input type="date">` shows the phone's own format): a field-like button that opens a month calendar in the page's language (React DayPicker) in `ui/Dialog` — every owner/admin date field | `ui/DateField.jsx` (its month grid, loaded on first open: `ui/DateCalendar.jsx`) | `DateField`, eslint `design-system/no-html-date` |
| A date and a 24-hour time in one field (the value of a `datetime-local`) | `ui/DateTimeField.jsx` | `DesignSystemLintRules` |
| Styled text link · pill · h1–h4 · card shell | `ui/Link.jsx`, `ui/Badge.jsx`, `ui/Heading.jsx`, `ui/Card.jsx` | `CardRadiusGuard` (radius only) |
| Link from an outside fact to its source (new tab, screen-reader hint; URLs in `lib/outside-sources.js`) | `ui/SourceLink.jsx` | `OutsideSources` |
| A link that leaves the site (another site, `mailto:`, `tel:`, wa.me, Waze); `newTab` sets target + rel; no look of its own | `ui/ExternalLink.jsx` (codemod `scripts/codemods/external-link.mjs`) | `ExternalLink`, eslint `design-system/no-html-anchor` |
| Our mailbox shown as text (contact, legal pages, sign-up): breaks only before «@», never inside a word; never `break-all` | `ui/EmailAddress.jsx` | `EmailAddress`, `scripts/checks/text-wrap-guard.sh` |
| Loading bar / box · the seeds that light up in a button that works · a detail page's frame while it loads (`SkeletonEventDetail`, `SkeletonDetail`) · rows of text (`SkeletonRows`) · a dashboard page (`SkeletonDashboardPage`) · a page of unknown shape (`BrandLoader`); never a visible line of loading text | `Skeleton.jsx` (`SkeletonBlock`), `BrandLoader.jsx`, `ButtonSpinner.jsx` | `LoadingGuard`, `LoadingTextGuard` |
| Copy a link | `lib/clipboard.js`; the button with «הועתק» and the failure line: `ui/CopyButton.jsx` | `ClipboardGuard`, ESLint `structural/clipboard-owner`, `McpServerUrl.test.jsx` |
| Inside of a copy button: copy icon, then a check that pops in with «הועתק» (the caller owns `copied`) | `ui/CopyLabel.jsx` | `CopyLabel` |
| «שליחה בוואטסאפ» + «העתקת ההודעה» under a ready message a business sends to her customers («מה יש השבוע», «הימים הקרובים») or to one number (`phone`: a customer, or the confirm link for someone on her team) | `ShareMessageActions.jsx` | — |
| Masthead of an entity page | `EntityCover.jsx` | `EntityRegistryGuard` (imports only) |
| A page's contact channels (primary button + named circles; a business that takes site orders leads with «להזמנה» and its contact as a round icon, MEH-4001) — business and organizer pages | `app/[locale]/producer/[id]/components/ContactCard.jsx` (no ready-made questions in it — MEH-3460) | `ContactCardOneOwnerGuard` (look), `ContactChannelsOneOwner` (hrefs) |
| Head of a «מה קורה» hub tab | `HubShell.jsx` | `HubShellGuard` |
| «שאלות נפוצות» under a hub list, with FAQPage JSON-LD | `HubFaq.jsx` (questions per list: `lib/hub-faq.js`) | `HubFaq` |
| One question that opens to its answer (native `<details>`, no JSON-LD), on every question list; always inside its `FaqList` (one box, a line between questions); `asHeading` on a page whose sections are h2 | `FaqRow.jsx` | `HubFaq`; ESLint `design-system/no-html-details` |
| One closed row that opens on a tap (native `<details>`): `look="list"` between lines, `"card"` a box, `"inline"` inside a card | `ui/DisclosureRow.jsx` | `DisclosureRow` |
| A link to that «שאלות נפוצות», above the list or on an offer page | `HubFaqLink.jsx` | `HubFaqLink` |
| Print a date | `lib/format-date.js` | `DateFormatGuard` + ESLint `structural/date-format-owner` |
| Where a page sits on the site: the trail «בית › …» on a computer (the current page is for screen readers only; nothing on a phone, no «→ חזרה» button since 15/12) | `Breadcrumb.jsx` | `Breadcrumb` |
| Horizontal chip row | `ChipScrollRow.jsx` | — |
| An applied filter the visitor can remove (city, search text, a refinement): one tint pill in a 44px target | `AppliedFilterPill.jsx` | — |
| The «סינון» button and the map link of a discovery toolbar (home, lists, map) | `DiscoveryFilterButton.jsx`, `DiscoveryMapLink.jsx`, `DiscoveryActionPill.jsx` | — |
| The city of an earlier visit offered in a city button («חיפה?», one tap applies it): text and `useSavedCityOffer` | `SavedCityOffer.jsx` | — |
| City and «near me» inside the location sheet | `DiscoveryLocationFilters.jsx`, `LocationQuickActions.jsx` | — |
| «מתי?» in the filter panel; its removable tag and the «בתיאום מראש» heading | `OrderDateRow.jsx`; `WhenFilter.jsx` | — |
| One titled group inside a filter sheet | `FilterSheetSection.jsx` | — |
| One on/off choice inside a filter sheet (never a switch), with an ⓘ that opens its explanation in place when it has one | `FilterOption.jsx` | `SwitchGuard` |
| Search inside one kind of offer (events, group buys) | `OfferScopedSearch.jsx` | — |
| The favourite heart on a card | `CardHeart.jsx` | — |
| The full category list as a dialog | `CategoryDirectoryDialog.jsx` | — |
| Body scroll lock shared by every sheet and modal (counted, so two open sheets release once) | `lib/scroll-lock.js` | — |
| City / address field | `CitySearch.jsx` · `AddressSearch.jsx` | ESLint `no-restricted-syntax` |
| The four popular-city buttons in a city picker (the shared city window, home «שינוי עיר») | `PopularCityChips.jsx` | `PopularCityChips` |
| Up to N photos as 64px tiles with a «+» tile, uploaded one by one (`kind`, `max`, `hint`): a review, the «הכינו לי אתר» request | `ReviewPhotoPicker.jsx` | — |
| A business's contact channel fields (Instagram, site, WhatsApp updates, email, Facebook, TikTok, order form) — the dashboard's «ערוצי קשר» and the «הכינו לי אתר» form (`fields` picks a subset; `after` puts a caller's row under one field) | `ContactChannelFields.jsx` | — |
| Consent to a post about the business on Mehamakor's Instagram and Facebook: the optional box (register, claim), the owner's switch (dashboard), the admin's switch | `SocialConsentCheckbox.jsx` · `SocialConsentToggle.jsx` · `admin/AdminSocialConsentToggle.jsx` | `SocialConsent` |
| Several cities as chips (delivery areas, region chips, paste a whole list — MEH-3867) | `CitiesAutocomplete.jsx` (+ `cities-paste.js`) | `CitiesAutocompletePaste` |
| The site logo in the page's language (seeds + «מהמקור» in Rubik on /he, seeds + «Mehamakor» on /en; live text) — header, error page | `brand/LogoLockup.jsx` | `LogoLockupLocale` |
| Background of a react-leaflet map: our own quiet tiles, OpenStreetMap when they do not load (/map uses `lib/basemap.js` directly) | `BasemapTiles.jsx` | `basemap`, `scripts/checks/one-owner-per-job.sh` |
| Image with branded fallback | `ImageWithFallback.jsx` | — |
| A product's photo (square, or the `ratio` you pass), or its initial on a light tint when there is no photo or it fails (product row and product photo on a business page, order-sheet line) | `ui/ProductThumb.jsx` | — |
| Landing for an email «unsubscribe» link (POST on mount, retry, token stripped) | `EmailLinkUnsubscribe.jsx` | `EmailLinkUnsubscribe` |
| Admin line about another business with the same phone / email / site / social (link, status, owner, why) — the create form's duplicate list and the edit page's matches panel | `admin/AdminMatchLine.jsx` | — |
| Admin panel that mints + copies a signed 14-day link for a draft | `admin/AdminLinkPanel.jsx` | `AdminClaimLink` (+ `scripts/checks/clone-ratchet.sh` for copies) |
| AI suggestion button + editable preview that hands text to a field (product description, review reply) | `AiTextSuggest.jsx` | — |
| Offer page blocks, one look for a group buy and a rescue bag: pickup time under the title · «איפה ומתי» with the map · allergens · how it works (MEH-3597, MEH-3610) | `offer-detail/PickupLine.jsx` · `offer-detail/WhereSection.jsx` · `offer-detail/AllergenSection.jsx` · `offer-detail/HowSteps.jsx` | `GroupBuyBagParity` |

`Link`, `Badge`, `Heading`, `Card` have no product call sites yet (only
`app/[locale]/dev/components`, the dev-only gallery). Prefer them over new
copies, but check the look against the page you are matching.

**When none fits:** extend the owner with a prop before writing a sibling.
Copying 8+ lines from another file fails `scripts/checks/clone-ratchet.sh` (MEH-3464). A
genuinely new primitive goes in `ui/` with the `Module / Purpose / Does NOT`
header, a row here, and a guard when a hand-written copy would be easy to write.
Before writing an accessible primitive by hand (menu, combobox, dialog, date
picker, listbox), check React Aria first (Apache-2.0, RTL-aware, he-IL strings, unstyled);
for how a discovery screen should behave, Open Food Network is the first
open-source reference, ideas only (AGPL-3.0, no code copied). Workflow rule 45.

**Rule of two (MEH-3612).** When a second feature needs to show a concept another
feature already shows (allergens, a pickup time, a price with the regular price
struck through), move that display to `ui/` with a row here **in the same PR**,
and make both features use it. Don't copy it and don't write it again in your own
words. `clone-ratchet` catches only near-verbatim copies, so a rewrite in different
words passes it; `scripts/checks/one-owner-per-job.sh` (15/12) catches it for the
jobs listed in `scripts/checks/one-owner-per-job.json` (site search, location, map
markers, overlays, copy, upload, …) by the API each job needs. A new shared job gets a
row there. Industry practice is to extract on the third use; here a feature's
display is usually written inside its own file, where nobody searching `ui/` finds
it, so two uses is the trigger. Known copies to fold the next time one of them is
touched (21/11):
- Allergens: `public/ProductFacts.jsx:38` (reads `lib/allergens.js`) and
  `offer-detail/AllergenSection.jsx:42` (its own `allergen_${code}` lookup).
- Price with the regular price struck through: `rescue/RescueRowPrice.jsx` (one
  item in the bag list and on the map; a bag's worth is words), `HomeWhatsOn.jsx:533`, and
  the group-buy pages
  (`app/[locale]/group-buys/[id]/GroupBuyDetailClient.jsx:293`,
  `app/[locale]/group-buys/GroupBuysClient.jsx:105`).
- Pickup time line: `rescue/BagRow.jsx:80`, `rescue/RescueSection.jsx:163` and
  `app/[locale]/map/components/MapRescueRow.jsx`.

**Say what you checked.** A PR that adds a file under `frontend/components`,
`frontend/lib`, `frontend/hooks` or `backend/app/services` carries
`Reuse: <what it reused or extended>` or `Reuse: none fit — <what was searched>`
(this table, `python3 scripts/code_index.py <words>`). `scripts/checks/reuse-line-guard.sh` warns
when the line is missing.

## Conventions specific to this dir
- **Text limits come from the server, counted the way it counts** (MEH-4443).
  A free-text field takes its cap from `lib/server-constants.json`
  (`SHARED.field_max.<Schema>.<field>`, or a named scalar such as
  `product_group_name_max`), never a number of its own, and spreads
  `serverTextLimit(max)` from `lib/server-text-limit.js` instead of
  `maxLength`: the server counts code points, HTML counts UTF-16 units. It
  trims only the text an edit added, never text already there.
  `scripts/checks/maxlength-literal-ratchet.sh` counts the `maxLength`
  literals left; it does not see a number hidden in a constant.
- **Imports**: `useAuth` from `@/lib/auth-context`, `api` from `@/lib/api`.
  Translations via `useTranslations` / `useLocale` from `next-intl` — the
  only i18n mechanism (see Gotchas). A page gets only the namespaces it reads
  (MEH-4088): `CORE_NAMESPACES` plus its folder's `ROUTE_NAMESPACES` entry in
  `lib/client-messages.js`. A new route folder needs a one-line `layout.js`
  (`export default routeMessagesLayout("<folder>")`) and an entry there;
  `__tests__/RouteMessagesScope.test.jsx` names what is missing. The
  namespaces in `CORE_SUBTREES` (same file, `producer` among them) reach the
  root only in part (MEH-4519): a route that reads other keys of one lists it too.
- **Tab rows — three kinds, pick by what a tab does** (Sapir 06/12, MEH-4375).
  Opens another page → a row of links with an underline and `aria-current`
  (`app/[locale]/producer/dashboard/DashboardLayoutClient.jsx`,
  `ListingHubTabs.jsx`). Scrolls to a part of the same long page, hiding
  nothing → `SectionAnchorNav.jsx` (the business page, the orders guide /join/orders, the admin business edit page, the long business guides). Shows one panel of
  the page and hides the rest → `ui/PillTabs.jsx` (`/settings`, the orders
  page), WAI-ARIA tablist. Never a fourth kind, and never one component that
  does all three: their behaviour and their ARIA differ. A tab row under
  another tab row is the pill kind, so the two levels look different.
- **Icons**: `@phosphor-icons/react` exclusively — never Heroicons or
  lucide.
- **RTL**: never use `left-*` / `right-*` / `ml-*` / `mr-*` /
  `pl-*` / `pr-*`. Use logical equivalents (`start-*`, `end-*`, `ms-*`,
  `me-*`, `ps-*`, `pe-*`). Exceptions are documented in
  `.claude/rules/rtl.md` (eye-toggle inside `dir="ltr"`, horizontal
  center idiom, map controls).
- **Cloudinary**: image URLs flow through `lib/cloudinary.js` —
  `f_auto,q_auto` injected centrally (`.claude/rules/frontend.md`). Our own
  stored photos come back as `img.mehamakor.co.il` R2 copies when a copy of
  that shape and width exists (MEH-4190); never build either URL by hand.
- **Toasts** (MEH-685): `showToast.success | error | info(message, { icon?,
  duration?, action? })` from `@/lib/toast`. Default icon per type is rendered
  by `Toaster.jsx`; pass `icon` to override (bespoke surfaces). There is no
  bare `showToast(message, type)` — the positional form was removed.

## Gotchas
- **Central components require `/adversarial-review`** even on a green
  build — e.g. `MapClient.jsx`, `ProducerCard.jsx`
  listed in `.claude/central-components.json` (workflow rule 20).
- **One i18n mechanism** (MEH-3139): `next-intl` only. The old
  `lib/language-context.js` (`useLanguage()`) and `lib/i18n-key-map.js` are
  deleted; `OneI18nMechanismGuard.test.js` fails if either comes back.
- **Zod before consuming an API response** (workflow rule 19) — `safeParse()`
  via `lib/schemas.js` (producer feeds, request side) or `lib/api-responses.js`
  (every other response, taken from the generated `lib/generated/api.zod.js`
  — never a hand-written field list, MEH-1748). Covers
  the home grid, `/map` and `/favorites`, and each routes failure to its own
  error state — the `showToast.info(error.issues[0].message)` form is
  **request-side only** (`LocationsEditor.jsx:105`). Full rule:
  [.claude/rules/frontend.md](../../.claude/rules/frontend.md).
- **RTL hook + allowlist** (`.claude/hooks/check-rtl.sh`): physical
  classes are blocked unless within ±1 line of an `rtl-ok` marker, or
  the file is path-exempted in `.claude/hooks/rtl-allowlist.txt`.

## Cross-refs
- `.claude/central-components.json` — review-frequency tier list.
- `.claude/rules/rtl.md` + `.claude/rules/frontend.md` — full rules.
- `frontend/lib/auth-context.js`, `frontend/lib/api.js`,
  `frontend/messages/he.json` (translation keys).
