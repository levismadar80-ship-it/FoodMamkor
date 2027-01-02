# Directory: `frontend/components/`

## Purpose
React components of the Next.js 16 App Router frontend.
Hebrew RTL (`dir="rtl"` at the layout root). JavaScript with
JSDoc, no TypeScript.

## Canonical pattern
`frontend/components/Footer.jsx:1-40`, file header: MEH-XX history, structure
top→bottom, scope guarantees, any a11y/contrast deviation and why.
Mirror it on a non-trivial component. Sticky/scroll-aware: `Header.jsx`.

## Shared components — look here before writing one
A button, field, dialog, message, heading, toggle,
avatar, loading state or "back" link already has ONE owner below. Build from it
(`className` for layout only); never copy its classes into a new file. Import
by path (`@/components/ui/Dialog`), not from the `ui/index.js` barrel: Knip
fails an unused export there.
Last column: the guard for the owner or its look, sometimes partial (read its
header). Rules: `docs/DESIGN.md`.
`ComponentCatalogGuard.test.js` fails a `ui/` file missing here.
Raw HTML controls, headings and links outside `ui/`, raw colours in `style`, and
`ref=` on a component with no `forwardRef` are ESLint findings whose totals may
only go down (`npm run lint:ratchet`; the list: `.claude/rules/code-execution.md`).

| Need | Owner | Guard |
|---|---|---|
| Filled / outlined / destructive action; spinner over the label in one width (`loading`), text of its own (`loadingText`), check + "נשמר" (`saved` + `savedText`) | `ui/Button.jsx` | `ButtonPrimitiveGuard`, `ActionShapeGuard` (pill) |
| Print, download, copy, share, calendar, refresh, back; add; edit or delete a row | `ui/ActionButton.jsx` (`ActionButton`, `AddButton`, `RowAction`) | `ActionButtonOwner` |
| A field with its button inside; no second field or tick box | `ui/FieldAction.jsx` | `FieldAction` |
| Text field: labelled (`md`), compact (`size="sm"`/`"xs"`), in a row (`inline`); price: ₪ in `startAdornment` | `ui/Input.jsx` | `PriceFieldCurrencyGuard`, `HandWrittenRatchet` (no new raw text field), `FieldLookGuard` (look) |
| Screen whose fields hold someone else's details: request no browser autofill with the standard off hint | `ui/autofill-scope.jsx` `<AutofillScope>` (once per screen) | `AdminAutofillScope` |
| Email, phone, current/repeated password (NEW one: `PasswordInput.jsx`) | `ui/EmailField.jsx`, `ui/PhoneField.jsx`, `ui/PasswordField.jsx` | `FieldTypeOwner` |
| Save button of an owner's edit card | `dashboard/edit/cards/CardSaveButton.jsx` | — |
| Dropdown · multi-line text (counts near its limit); `tone="tinted"` for the owner's edit cards | `ui/Select.jsx`, `ui/Textarea.jsx`, `ui/TextCount.jsx` | `FieldLookGuard` (look) |
| "מיון" beside a list's view button | `DiscoverySort.jsx` (`ui/SortSelect.jsx`) | `ListPages` |
| Field look + label shell behind those three (don't use directly in a page) | `ui/field.jsx` | — |
| Business card photo + action layer (heart over the photo) | `ui/BusinessCardMedia.jsx` | `BusinessActionIcons` |
| Heart glyph on cards | `ui/BusinessHeartGlyph.jsx` | `FavoritesBellLabel`, `TapTargets44` |
| Offer list row (bags, group buys) · photo slot · heading between rows | `ui/OfferRow.jsx`, `ui/OfferListMedia.jsx`, `ui/ListDivider.jsx` | — |
| Discovery bar chip, its pinned row | `ui/discovery-chip.js` | — |
| Sticky side column | `ui/side-card.js` | — |
| Box of a discovery card (business, group buy, offer); not on /map | `ui/cardSurface.js` | — |
| Window; on a phone `mobileSheet` | `ui/Dialog.jsx` | `DialogContractGuard` + ESLint `structural/dialog-contract` |
| Look of a box that opens over the page | `ui/floating-panel.js` | `FloatingPanelGuard` |
| Phone frame alone, 5 windows | `ui/phone-sheet.jsx` | `DialogContractGuard` |
| Row that opens a screen, its list | `ui/MenuRow.jsx` | `MenuRowGuard` |
| Small square tile | `ui/tile-look.js` | — |
| Top of a window (title, X); `centered` for a short one | `ui/WindowHead.jsx` | `HandPlacedClose` |
| Send row of a form Dialog: sticky, static on a low screen or over half the panel | `ui/DialogFooter.jsx` | — |
| 2+ actions under a panel or form, all one width: stacked at full width on a phone, equal columns (the widest label) from `sm` — the default for action pairs, dialogs included, "ביטול" last and outlined (`ButtonRowGuard.test.js`); not a list row's own tools, nor `SubmitCancelRow` | `ui/ActionRow.jsx` | `ActionRow` |
| Submit + cancel pair of the event, experience and recipe forms, side by side on a phone | `SubmitCancelRow.jsx` | — |
| Row taken off an unsaved list | `ui/RemovedRow.jsx` | `ButtonPlacement` |
| A card that is one row until tapped, opened also by a `#hash` link; native `<details>`, the dashboard home's availability and questions | `ui/FoldCard.jsx` | `DashboardHomeOrder` |
| What a sent form turns into (title, line, details, way on; the form's width, takes focus). A page opened from a mail link is `StatusPage.jsx` | `ui/DoneMessage.jsx` | `DoneMessageGuard` |
| Error / "נשמר" message inside a page or form | `ui/InlineMessage.jsx` | `InlineMessageGuard` |
| Red * · "(לא חובה)" | `required` on the field · `ui/OptionalMark.jsx` | `OptionalFields` |
| "Cancelled" / "already over" line on an event, workshop or group-buy page | `ui/OffNotice.jsx` | — |
| A send or save button that is never grey over an empty field: the press names each gap, focuses the first | `lib/use-missing-fields.js` | `ButtonSaysWhatIsMissing` |
| A field that saves on change: "נשמר" 3 s, or the error (with `lib/use-instant-profile-save.js`) | `ui/InstantSaveStatus.jsx` | `KashrutKitchenField` |
| Tinted box about the screen (two facts: one) · preview strip | `ui/Notice.jsx` · `ui/PreviewBanner.jsx` | ESLint `no-html-notice-box` |
| Words with a drawn ←, → or ✓ beside them | `ui/MarkedText.jsx` | `TypedMarks` |
| One question before an action that cannot be taken back: title, what happens, the action, "חזרה" | `ui/use-ask-first.jsx` | `AskFirst` |
| "ביטול" in the toast after a delete: the row goes at once, the request leaves when the toast closes | `lib/use-undo-rows.js` for a list of rows, `lib/use-undo-delete.js` for anything else | `ProductDeleteUndo`, `OwnerListsUndo` |
| Lazy code of a window: a failed download is said, the next press retries | `ui/window-chunk.jsx` | `WindowChunk` |
| Transient toast (`showToast.*`) | `lib/toast.js`, `Toaster.jsx` | — |
| A section's h2 | `ui/SectionHeading.jsx` | `HomeSectionHeadingGuard` (home page only) |
| On/off toggle | `ui/Switch.jsx` | `SwitchGuard` |
| Icon-only button (close "×", kebab ⋮, +/−): `label` required, 44px hit area via `.tap-area`, the look stays the caller's `className` | `ui/IconButton.jsx` | ESLint `design-system/no-html-button` (ratchet) |
| "Can customers come to you?" box + "מתי אפשר להגיע?" (fixed hours / by arrangement) only when ticked — /join, the owner's delivery card, the admin create form | `PlaceWhenField.jsx` | — |
| Tabs inside one page as a pill row (the selected one filled), APG keyboard via `hooks/useTabsKeyboard.js`; the page owns the state and the panels — /settings, the owner orders page | `ui/PillTabs.jsx` | — |
| One choice among a few as pill buttons (ARIA radio: one tab stop, arrow keys), optional group headings — order sheet pickup/delivery and slots; `layout="strip"` = a row of two-line tiles (its days); `"pictures"` = images | `ui/PillChoice.jsx` | — |
| One choice among a few, each with a line of explanation: bordered radio rows inside a `<fieldset>`, all of them staying on screen (the billing track) | `ui/RadioCard.jsx` | — |
| Days of the week as chips, Sunday first, on the shared mask (a product's days, a bag routine's days) | `ui/WeekdayChips.jsx` | — |
| One choice from a list of longer options (a saved place), folded to the picked one and opened by a tap; native radios inside, the fields an option needs stay with the host | `ui/ChoiceDisclosure.jsx` | `EventFormSavedLocations` |
| A titled part of a long owner form (one page, a few parts, everything on screen) | `ui/FormSection.jsx` | `ExperienceFormSections` |
| Several picks from a short closed list as toggle chips; the host field holds the value and any cap | `ui/ToggleChips.jsx` | — |
| A button whose look is all the caller's (a row, a card, a chip, a text link): `type` defaults to "button", `tapArea` adds the 44px hit area; a pill is `ui/Button`, an icon is `ui/IconButton` (codemod `scripts/codemods/button.mjs`) | `ui/Pressable.jsx` | ESLint `design-system/no-html-button` (ratchet) |
| Checkbox with its label, the whole row is the 44px hit area (32px from md); `radio` for one pick in a group | `ui/Checkbox.jsx` | ESLint `design-system/no-html-checkbox` (ratchet) |
| Person's photo or initial, the signed-in person, an owner's / host's on public pages (`tone="soft"`); `decorative` inside a control already named for the person | `ui/Avatar.jsx` (`ui/AvatarPhoto.jsx`) | `AvatarGuard` |
| A page's h1, sized by kind (`tool` / `page` / `hero`), inked by `tone` (`default` / `primary` / `onDark`), never `<Heading level={1}>` or a hand-sized h1 | `ui/PageTitle.jsx` | `PageTitleRatchet` |
| Top of a dashboard page: back link → title + one action → description → links | `ui/PageHeader.jsx` | `PageTitleRatchet` |
| The site's one search: a full-screen sheet on a phone, a panel from md, opened from the header | `HeaderSearchSheet.jsx` (holds `HeroSearch.jsx`) | `HomeHeroSearchZone` |
| Whole shell of a dashboard page: width by template (list · form · settings · day · overview) + PageHeader | `ui/DashboardPage.jsx` | ESLint `design-system/dashboard-page-template` |
| "Back to X" link (`onClick`: button); `variant="overlay"`: an arrow on a photo's start corner, bare below lg ("חזרה למפה" on the business page) | `ui/BackLink.jsx` | `BackLinkGuard` |
| 44×44 hit area on a small control without moving the layout (`::before`) | `.tap-area` in `app/globals.css` | `TapArea44` |
| "הצגת עוד" on a list that grows in place | `ui/ShowMore.jsx` | `ShowMoreGuard` |
| Data in rows and columns: `columns` (the names), a `<tbody>` as children, `compact` for long lists on a phone, `framed={false}` inside a box; cells need no spacing, line or hover classes | `ui/DataTable.jsx` | `design-system/no-html-table`, `AdminTablesStackGuard` |
| Steps in order on one vertical line, a dot each (an order's messages, after approving); `side` dashes a step that happens only sometimes | `ui/Timeline.jsx` | — |
| Two options compared by topic, a mark on the stronger side | `ui/ComparisonTable.jsx` | — |
| Two price plans side by side | `ui/PlanTable.jsx` | — |
| A real step's number (1, 2, 3) in a green circle; form parts in any order get a heading. Steps in plain sentences: `offer-detail/HowSteps.jsx` | `ui/StepNumber.jsx` | ESLint `design-system/no-html-step-number` |
| Card rating "★ 4.8 (12)"; by a name | `ui/RatingCompact.jsx`, `ui/BusinessRating.jsx` | `RatingCompactGuard` |
| A price as text: product `formatPrice`, agorot `formatAgorot`, order sum `orderSumText` | `lib/utils.js`, `lib/money.js`, `lib/product-orders.js` | ESLint `design-system/no-hand-price` (ratchet), `market-hardcode-guard.sh` (a typed ₪) |
| Old price, struck through, beside the paid one | `ui/StruckPrice.jsx` | `StruckPriceOneOwnerGuard` |
| A fact with its details behind a tap on a phone, open from lg: icon, h3 title, one line, whole-row toggle; no `children` = no toggle — the business page's delivery / pickup / hours / directions | `ui/InfoDisclosureRow.jsx` | `BusinessInfo` |
| Detail one tap away on the /join pages: a green text row with a caret over a native `<details>` | `join/MoreDetails.jsx` | `JoinStepNumerals`, `JoinFeatures` |
| The state of one thing in a word (approved, waiting, failed), as a coloured pill: pass a `tone`, never a colour | `ui/StatePill.jsx` (colours: `lib/dashboard-status-classes.js`) | ESLint `design-system/no-html-status-pill` |
| Fact line with its icon (business page) | `ui/FactLine.jsx` | `FactLineIconGuard` |
| " · " facts that wrap | `ui/DotFacts.jsx` | `DotFacts` |
| Time-limited offer card (group buy, surprise bag): title + where, price + struck price (a bag's worth in words), gold saving, beige status band | `ui/OfferCard.jsx` | `OfferCardOneOwnerGuard` |
| Progress in the logo's seeds (group-buy joins, bags left today); `label={null}` when the count is written beside it | `ui/SeedProgressMark.jsx` | — |
| Empty list / no results | `ui/EmptyState.jsx` | — |
| Businesses to go on to from an empty page | `EmptyPageBusinesses.jsx` (`kind`: order, season or visit) | — |
| A row of cards, one line at any width · small business cards | `ui/CardRail.jsx` · `ProducerStrip.jsx` | — |
| A list whose request failed: the message and "נסו שוב" where the list would be (never an empty state) | `ui/ListLoadError.jsx` (`inline` inside a card or a form; admin: `admin/AdminLoadError.jsx`) | `ProducersClientLoadError`, `FailedListIsNotEmpty` |
| A whole page whose one thing could not be read: "did not load" with a retry. Only a server "no" (`isRefusal`, `lib/errors.js`) shows not-found | `LoadFailedPage.jsx` | `FailedLoadIsNotMissing`, `structural/failed-is-not-missing` |
| An owner's list before its first answer: loading rows, or the message above when the read failed | `ui/ListFirstLoad.jsx` | `FailedListIsNotEmpty` |
| Rich click-opened bubble · sheet on phone | `ui/Popover.jsx` | — |
| How much is missing to the minimum order or free delivery, with a bar | `public/MinOrderProgress.jsx` | `CartMinimumUndo` |
| A progress bar | `ui/ProgressBar.jsx` | `ProgressBar`, `one-owner-per-job.sh` |
| A sum in a sentence whose digits roll when it changes; plain text for a screen reader | `ui/RollingAmount.jsx` | `RollingAmount` |
| A product's mark | `public/MostOrderedMark.jsx`, `public/LeadMark.jsx` | `ProductPhotoGrid` |
| Short hover/tap/keyboard explainer on a non-focusable pill; the wrapper is the Tab stop (not the older `InfoTooltip.jsx`) | `ui/Tooltip.jsx` | `HandWrittenRatchet` |
| A form field's label with a "?" that opens its explanation inline under it (dashboard forms) | `FieldHelpLabel.jsx` | — |
| "fill this form from text" box over a dashboard form (one engine, `form` = the field map) | `FormFillBox.jsx` | — |
| Icon button on a photo (heart, share) | `ui/overlay-icon-button.js` | — |
| Icon + word in equal columns on a plain card, not a photo (the /map picked card) | `ACTION_TILE`, `ACTION_TILE_FACE`, `ACTION_TILE_LABEL` in `ui/overlay-icon-button.js` | — |
| "להמשיך עם Google", our own Google button, every Google sign-in | `ui/GoogleButton.jsx` | — |
| "הוספה ליומן" for one timed slot (order / bag / group-buy pickup) | `ui/AddToCalendarButton.jsx` | — |
| "שיתוף פרטי האיסוף" | `ui/ShareCodeButton.jsx` | — |
| "מעבר לתשלום" to the business's own prepay link (new tab, host printed under it), a bag and a group buy | `ui/PrepayButton.jsx` (the pill look comes from `ui/button-look.js`) | `Prepay` |
| Cancelled, and the buyer may already have paid: whom to ask about the money | `ui/RefundNote.jsx` (the caller decides when; the email twin is `services/prepay_copy.py` `buyer_refund_line`) | `OrderStatusPage`, `RescueOfferReserveFlow`, `GroupBuyCommitSummary` |
| A clock time on a 24-hour clock (hour + minute selects), every time field, `optional` for one she may leave blank | `ui/TimeOfDaySelect.jsx` | `DesignSystemLintRules` (eslint `design-system/no-html-time`) |
| A calendar date ("YYYY-MM-DD"), every owner/admin date field: a button that opens a month calendar (React DayPicker) in `ui/Dialog` | `ui/DateField.jsx` (month grid: `ui/DateCalendar.jsx`) | `DateField`, eslint `design-system/no-html-date` |
| Type the six digits we sent | `ui/OneTimeCodeInput.jsx` | `OneTimeCodeInput` |
| A date and a 24-hour time in one field (the value of a `datetime-local`) | `ui/DateTimeField.jsx` | `DesignSystemLintRules` |
| White box around one subject; `tone="highlight"` = the one to act on. Not a business or product card (`ui/cardSurface.js`) or a list row | `ui/Card.jsx` (codemod `scripts/codemods/card.mjs`) | eslint `design-system/no-html-card`, `CardRadiusGuard` |
| Title of a card or form step: `size` 3 = 18px, 4 = 16px (small card), 5 = 14px (group label) | `ui/Heading.jsx` | eslint `design-system/no-html-heading`, `SectionHeadingRatchet` |
| Styled text link · pill | `ui/Link.jsx`, `ui/Badge.jsx` | — |
| Link from an outside fact to its source (URLs in `lib/outside-sources.js`) | `ui/SourceLink.jsx` | `OutsideSources` |
| A link that leaves the site (another site, `mailto:`, `tel:`, wa.me, Waze); `newTab` sets target + rel and says it | `ui/ExternalLink.jsx`, `ui/NewWindowHint.jsx` | `ExternalLink`, eslint `design-system/no-html-anchor` |
| Our mailbox shown as text (contact, legal pages, sign-up): breaks only before "@", never inside a word; never `break-all` | `ui/EmailAddress.jsx` | `EmailAddress`, `scripts/checks/text-wrap-guard.sh` |
| Loading bar / box · the seeds that light up in a button that works · a detail page (`SkeletonEventDetail`, `SkeletonDetail`) · rows of text (`SkeletonRows`) · a dashboard page (`SkeletonDashboardPage`) | `Skeleton.jsx` (`SkeletonBlock`), `BrandLoader.jsx`, `ui/ButtonSpinner.jsx`, `ui/SlowLoadingWatch.jsx`, `ui/LongWaitNote.jsx` | `LoadingGuard`, `LoadingTextGuard`, `LongWaitNote` |
| Copy a link | `lib/clipboard.js`; the button and its failure line: `ui/CopyButton.jsx`; link + icon: `ui/CopyLine.jsx`; own layout: `lib/use-copied.js` | `ClipboardGuard`, ESLint `structural/clipboard-owner`, `McpServerUrl.test.jsx` |
| Inside of a copy button: copy icon, then "הועתק" (the caller owns `copied`) | `ui/CopyLabel.jsx` | `CopyLabel` |
| A button named in text: bold | `ui/UiNames.jsx` | `UiNames` |
| "שליחה בוואטסאפ" + "העתקת ההודעה" under a ready message to customers or one number (`phone`) | `ShareMessageActions.jsx` | — |
| Page about one thing: photo | `EntityCover.jsx` | `EntityRegistryGuard` (imports only) |
| · its card: title, business, price | `business/EntityHead.jsx`; `business/EntityTicket.jsx` | `EntityCard` |
| "ניווט" (Waze, Google Maps) · button with short window | `NavigateButton.jsx` · `WindowButton.jsx` | `EntityCard` |
| "כתבו לנו" on a public page, to /contact (`useContactUs` gives { href, label }); in the owner dashboard: `dashboard/ContactUsButton.jsx`, a window | `ContactUsLink.jsx` | `ContactUsWording` |
| End of a hub list: "add yours" | `HostAddCta.jsx` | — |
| A page's contact channels (primary button + named circles; a business that takes site orders leads with "להזמנה" and its contact as a round icon) — business and organizer pages | `app/[locale]/producer/[id]/components/ContactCard.jsx` (no ready-made questions in it) | `ContactCardOneOwnerGuard` (look), `ContactChannelsOneOwner` (hrefs) |
| Head of a "מה קורה" hub tab | `HubShell.jsx` | `HubShellGuard` |
| "שאלות נפוצות" under a hub list, with FAQPage JSON-LD | `HubFaq.jsx` (questions per list: `lib/hub-faq.js`) | `HubFaq` |
| One question that opens to its answer (native `<details>`, no JSON-LD), on every question list; always inside its `FaqList` (one box, a line between questions); `asHeading` on a page whose sections are h2 | `FaqRow.jsx` | `HubFaq`; ESLint `design-system/no-html-details` |
| One closed row that opens on a tap (native `<details>`): `look="list"` between lines, `"card"` a box, `"inline"` in a card, `"strip"` centred, `"row"` icon first | `ui/DisclosureRow.jsx` | `DisclosureRow` |
| Caret (`trailingIcon`) of a text button that opens a part under it | `ui/OpenCaret.jsx` | — |
| Link to it, under hub tabs | `HubFaqLink.jsx` | `HubFaqLink` |
| Print a date | `lib/format-date.js` | `DateFormatGuard` + ESLint `structural/date-format-owner` |
| Where a page sits on the site: the trail "בית › …" on a computer (the current page is for screen readers only; nothing on a phone, no "→ חזרה" button) | `Breadcrumb.jsx` | `Breadcrumb` |
| Horizontal chip row | `ChipScrollRow.jsx` | — |
| An applied filter the visitor can remove (city, search text, a refinement): one tint pill in a 44px target | `AppliedFilterPill.jsx` | — |
| City, search, "סינון" in one box: lists and map | `DiscoverySearchBar.jsx`, `DiscoveryFilterButton.jsx`, `DiscoveryMapLink.jsx`, `ui/DiscoveryActionPill.jsx` | `HomeHeroSearchZone` |
| Ratings per number of stars, 5★ first | `ui/RatingDistribution.jsx` | — |
| The phone's floating white shape | `ui/FloatingShadow.jsx` | — |
| The city of an earlier visit offered in a city button (window; "חיפה", one tap applies it) | `LocationQuickActions.jsx` | — |
| City and "near me" inside the location sheet | `DiscoveryLocationFilters.jsx`, `LocationQuickActions.jsx` | — |
| "מתי?" in the filter panel; its removable tag and the "בתיאום מראש" heading | `OrderDateRow.jsx`; `WhenFilter.jsx` | — |
| One titled group inside a filter sheet | `FilterSheetSection.jsx` | — |
| One on/off choice inside a filter sheet (never a switch), with an ⓘ that opens its explanation in place when it has one | `FilterOption.jsx` | `SwitchGuard` |
| Search inside one kind of offer (events, group buys) | `OfferScopedSearch.jsx` | — |
| Heart on a card | `CardHeart.jsx` | — |
| Category list dialog | `CategoryDirectoryDialog.jsx` | — |
| Body scroll lock shared by every sheet and modal (counted, so two open sheets release once) | `lib/scroll-lock.js` | — |
| City / address field; another field with suggestions gets its arrows and screen-reader wiring from `lib/use-combobox.js` | `CitySearch.jsx` · `AddressSearch.jsx` | ESLint `no-restricted-syntax`, `one-owner-per-job` (`combobox`) |
| Popular-city buttons in a city picker | `PopularCityChips.jsx` | `PopularCityChips` |
| Up to N photos as 64px tiles with a "+" tile, uploaded one by one (`kind`, `max`, `hint`): a review, the "הכינו לי אתר" request | `ReviewPhotoPicker.jsx` | — |
| A business's contact channel fields (Instagram, site, WhatsApp updates, email, Facebook, TikTok, order form) (`fields` picks a subset; `after` puts a caller's row under one) | `ContactChannelFields.jsx` | — |
| Consent to a post about the business on Mehamakor's Instagram and Facebook: box, owner's switch, admin's switch | `SocialConsentCheckbox.jsx` · `SocialConsentToggle.jsx` · `admin/AdminSocialConsentToggle.jsx` | `SocialConsent` |
| Several cities as chips (paste a whole list too) | `CitiesAutocomplete.jsx` (+ `cities-paste.js`) | `CitiesAutocompletePaste` |
| The site logo in the page's language (seeds + "מהמקור" in Rubik on /he, seeds + "Mehamakor" on /en; live text) — header, error page | `brand/LogoLockup.jsx` | `LogoLockupLocale` |
| Background of a react-leaflet map: our own quiet tiles, OpenStreetMap when they do not load (/map uses `lib/basemap.js` directly) | `BasemapTiles.jsx` | `basemap`, `scripts/checks/one-owner-per-job.sh` |
| Image with branded fallback | `ImageWithFallback.jsx` | — |
| A product's photo (square, or the `ratio` you pass), or its initial on a light tint when there is no photo or it fails (product row and product photo on a business page, order-sheet line) | `ui/ProductThumb.jsx` | — |
| Landing for an email "unsubscribe" link (POST on mount, retry, token stripped) | `EmailLinkUnsubscribe.jsx` | `EmailLinkUnsubscribe` |
| Admin line about another business with the same phone / email / site / social (create and edit) | `admin/AdminMatchLine.jsx` | — |
| Admin panel that mints + copies a signed 14-day link for a draft | `admin/AdminLinkPanel.jsx` | `AdminClaimLink` (+ `scripts/checks/clone-ratchet.sh` for copies) |
| AI suggestion button + editable preview that hands text to a field | `AiTextSuggest.jsx` | — |
| Offer page blocks (group buy, bag): pickup time · "איפה ומתי", map · allergens · steps | `offer-detail/PickupLine.jsx` · `offer-detail/WhereSection.jsx` · `offer-detail/AllergenSection.jsx` · `offer-detail/HowSteps.jsx` · `offer-detail/MoreFromBusiness.jsx` | `GroupBuyBagParity` |

**When none fits:** extend the owner with a prop before writing a sibling.
Copying 8+ lines from another file fails `scripts/checks/clone-ratchet.sh`. A
genuinely new primitive goes in `ui/` with the `Module / Purpose / Does NOT`
header, a row here, and a guard when a hand-written copy would be easy to write.
Before writing an accessible primitive by hand (menu, combobox, dialog, date
picker, listbox), check React Aria first (Apache-2.0, RTL-aware, he-IL strings, unstyled);
for how a discovery screen should behave, Open Food Network is the first
open-source reference, ideas only (AGPL-3.0, no code copied). Workflow rule 45.

**Rule of two (MEH-3612).** When a second feature needs to show a concept another
feature already shows (allergens, a pickup time, a struck-through price), move
that display to `ui/` with a row here **in the same PR**, and make both features
use it. Don't copy it and don't write it again in your own words. Same job,
not same look. `scripts/checks/one-owner-per-job.sh` holds the
jobs listed in `one-owner-per-job.json`; a new shared job gets a row there. Known
copies to fold the next time one of them is touched:
[notes](../../docs/rules-notes/frontend-components.md).

**Say what you checked.** A PR that adds a file under `frontend/components`,
`frontend/lib`, `frontend/hooks` or `backend/app/services` carries
`Reuse: <what it reused or extended>` or `Reuse: none fit — <what was searched>`
(this table, `python3 scripts/code_index.py <words>`). `scripts/checks/reuse-line-guard.sh` warns
when the line is missing.

## Conventions specific to this dir
- **Text limits come from the server, counted the way it counts**.
  A free-text field takes its cap from `lib/server-form-constants.json`
  (`SHARED.field_max.<Schema>.<field>`, or a named scalar such as
  `product_group_name_max`), never a number of its own, and spreads
  `serverTextLimit(max)` from `lib/server-text-limit.js` instead of
  `maxLength`. It
  trims only the text an edit added, never text already there.
  `scripts/checks/maxlength-literal-ratchet.sh` counts the `maxLength`
  literals left; it does not see a number hidden in a constant.
- **Imports**: `useAuth` from `@/lib/auth-context`, `api` from `@/lib/api`.
  Translations via `useTranslations` / `useLocale` from `next-intl` — the
  only i18n mechanism (see Gotchas). A page gets only the namespaces it reads:
  `CORE_NAMESPACES` plus its folder's `ROUTE_NAMESPACES` entry in
  `lib/client-messages.js`. A new route folder needs a one-line `layout.js`
  (`export default routeMessagesLayout("<folder>")`) and an entry there;
  `__tests__/RouteMessagesScope.test.jsx` names what is missing. The
  namespaces in `CORE_SUBTREES` (same file, `producer` among them) reach the
  root only in part: a route that reads other keys of one lists it too.
- **Tab rows — three kinds, pick by what a tab does**.
  Opens another page → a row of links with an underline and `aria-current`
  (`app/[locale]/producer/dashboard/DashboardLayoutClient.jsx`,
  `ListingHubTabs.jsx`). Scrolls to a part of the same long page, hiding
  nothing → `SectionAnchorNav.jsx` (the business page, the orders guide /join/orders, the long business guides). Shows one panel of
  the page and hides the rest → `ui/PillTabs.jsx` (`/settings`, the orders
  page, the admin business edit page), WAI-ARIA tablist. Never a fourth kind, and never one component that
  does all three. A tab row under
  another tab row is the pill kind.
- **Icons**: `@phosphor-icons/react` exclusively — never Heroicons or
  lucide.
- **RTL**: never use `left-*` / `right-*` / `ml-*` / `mr-*` /
  `pl-*` / `pr-*`. Use logical equivalents (`start-*`, `end-*`, `ms-*`,
  `me-*`, `ps-*`, `pe-*`). Exceptions are documented in
  `.claude/rules/rtl.md`.
- **Cloudinary**: image URLs flow through `lib/cloudinary.js` —
  `f_auto,q_auto` injected centrally (`.claude/rules/frontend.md`). Never build
  a Cloudinary or `img.mehamakor.co.il` URL by hand.
- **Toasts**: `showToast.success | error | info(message, { icon?,
  duration?, action? })` from `@/lib/toast`. Default icon per type is rendered
  by `Toaster.jsx`; pass `icon` to override (bespoke surfaces). There is no
  bare `showToast(message, type)`.

## Gotchas
- **Central components are RED tier** (testing.md "Rule 5a") — e.g.
  `MapClient.jsx`, `ProducerCard.jsx`, listed in
  `.claude/central-components.json`.
- **One i18n mechanism**: `next-intl` only (`OneI18nMechanismGuard.test.js`).
- **Zod before consuming an API response** (workflow rule 19): `safeParse()` via
  `lib/schemas.js` (producer feeds, request side) or `lib/api-responses.js`
  (every other response), never a hand-written field list. Each surface routes
  failure to its own error state. Full rule:
  [.claude/rules/frontend.md](../../.claude/rules/frontend.md).
- **RTL hook + allowlist** (`.claude/hooks/check-rtl.sh`): physical
  classes are blocked unless within ±1 line of an `rtl-ok` marker, or
  the file is path-exempted in `.claude/hooks/rtl-allowlist.txt`.

## Cross-refs
- `frontend/messages/he.json` (translation keys).
