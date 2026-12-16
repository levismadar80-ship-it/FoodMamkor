# Components built twice: audit and guard (15/12/2026)

Asked by Sapir on 15/12 after the home page showed two search boxes and no check
caught it. The home-search pair is being merged in its own thread and is not
repeated here.

## Why no check caught it

| Check | What it compares | Why it missed |
|---|---|---|
| `clone-ratchet.sh` (MEH-3464) | 8+ identical lines | The second search was written in other words |
| `duplicate-name-guard.sh` (MEH-3715) | function names | Different component names |
| Rule-5a reviewer, «does it exist under another name» | a person's memory of the catalog | No list of jobs to check against |
| axe, VRT | the rendered page | axe's `landmark-unique` only fires on two `role="search"` landmarks; VRT compares pixels to the last baseline, which already had both |

None of them knew that «search businesses» is one job.

## How others prevent it (sources)

- **Ban the raw building block outside its owner.** Biome's `noRestrictedElements` and ESLint's `no-restricted-syntax`
  are built for this: a design system allows a raw element only inside its own
  component. This repo already does it for raw buttons, headings and fields
  (MEH-3829).
  ([Biome](https://biomejs.dev/linter/rules/no-restricted-elements),
  [ESLint](https://eslint.org/docs/rules/no-restricted-syntax))
- **Find semantic clones by what the code does, not how it is written.** Research calls
  these semantic clones: the same function with different syntax, which text
  tools miss. DesignEvo (2026) tracks a repo's design system across commits and
  names «implemented independently using similar structures» as the drift to
  catch. ([NSF](https://par.nsf.gov/servlets/purl/10438972),
  [arXiv](https://arxiv.org/pdf/2611.32020))
- **Usage analytics** (Omlet, Figma design-system analytics) measure where shared
  components are used. They report adoption and do not block a new copy.
  ([Zeplin on Omlet](https://blog.zeplin.io/optimizely-harmony-session-2023))
- **Check the rendered page.** `expect(page.getByRole('search')).toHaveCount(1)`,
  or axe's [`landmark-unique`](https://dequeuniversity.com/rules/axe/4.9/landmark-unique).

## What was built here

1. **Code layer: `scripts/checks/one-owner-per-job.sh`.** Each job is keyed
   on the one API or endpoint a copy cannot avoid. For example, a second «near
   me» must call `navigator.geolocation`, and a second site search must call
   `/search` or push `/producers?q=`. Only the owner may carry that signal. The
   copies that exist today are frozen in `known` and only shrink. A new copy
   fails CI with the file, the line and the owner to use. 13 jobs, 1336 files
   scanned. A call wrapped over two or three lines still matches; a trailing
   comment that names the API does not. If an owner stops matching its own
   signal, the job is unguarded and the guard goes red. Blind spot: a copy
   written in a spelling no signal names (the review tried about 40; each
   signal now carries the variants it found). An ESLint rule
   (`one-owner/no-second-owner`) reads the same list and shows the same
   finding in the editor.
2. **Page layer: `discoveryChecks`** (PR #6608, not yet merged on 15/12). It flags a search field shown twice
   on one screen, the same label on two controls, and the same heading twice.
   This catches the home case even when both copies are the same component.

## What else is built twice (Sonnet audit, spot-checked by grep)

Each row is a job with more than one implementation. The owner column is where the
copies should fold into. **Frozen** means the guard already lists it.

| Job | Copies | Owner | Frozen |
|---|---|---|---|
| Device location («near me») | `lib/use-home-page.js`, `ProducersClient.jsx`, `map/MapClient.jsx`, `MapComponent.jsx` | `lib/locate-city.js` (add a `getDeviceFix()`) | yes |
| City picker modal | Both city pickers reuse the existing `PopularCityChips.jsx`; the larger picker shells remain separate | `PopularCityChips.jsx` (popular-city chips) | yes (popular-cities) |
| Type-ahead engine (debounce, arrow keys, `aria-activedescendant`) | `HeroSearch.jsx`, `CitySearch.jsx`, `CitiesAutocomplete.jsx`, `AddressSearch.jsx` | a shared `useCombobox` hook | 4 of 4 (`AddressSearch` via `role="combobox"`) |
| Favorite toggle | `ProducerCard.jsx` (CardHeart), `ProducerUpdatesButton.jsx`, `lib/auth-context.js`, `SaveButton.jsx`, `AlertPrefsPanel.jsx` | `FavoriteButton.jsx` / a `useToggleFavorite` | yes |
| Dialog shell (overlay, Esc, focus) | `LocationModal`, `LoginPromptModal`, `SupportContactSheet`, `ProductsSection` ×2, `RegistrationOverlays`, `ProducerHeader` | `ui/Dialog.jsx` | yes (modal-overlay) |
| Page scroll lock | 8 files besides `ui/Dialog.jsx` | `ui/Dialog.jsx` / a `useBodyScrollLock` hook | yes |
| «הועתק» state after copy | 10 files (2 more, `ReviewCardCanvas` and `StoryCardCanvas`, found when the signal widened to `set*Copied*`); `ui/CopyButton` has one caller | `ui/CopyButton.jsx` | yes |
| Map marker and tile URL | `HomepageMiniMap.jsx`, `MiniMap.jsx` | `MapComponent.jsx` / `lib/marker-glyph.js` | yes |
| Haversine distance | `lib/map-chips.js` | `lib/distance.js` | yes |
| One-time code field | 6 files | `PhoneVerifyCard.jsx` (passkey fields may be a different job) | yes |
| Image upload with busy/error | 19 files | a `useImageUpload` hook (`useGalleryUpload` is admin only) | yes |
| Empty state (green disc, title, hint) | `ProducersClient` ×2, `HomeProducersGrid`, `FavoritesClient` ×2, `EventsClient`, `MapCardList` | `ui/EmptyState.jsx` | no: no single API to key on |
| Compact business tile | `FridayDeliveryStrip`, `HomeStaticBlocks`, HeroSearch's thumb; two on home | one strip tile | no |
| Removable filter chip | `ProducersClient`, `FilterChipsBar`, `ActiveFilterChip` | one `DismissibleChip` | no |
| Tabs keyboard | `OrdersBoard.jsx` re-codes it | `ui/PillTabs` + `useTabsKeyboard` | no |
| Star rating | `ReviewsSection`, `GoogleRatingLine`, `ReviewInviteCard`, `RescueReview` | `StarRow` | no |
| Phone digits | `RegistrationCta`, `lib/contact-method.js`, `lib/page-fill.js` bypass `lib/phone.js` | `lib/phone.js` | no |
| Days left on a group buy | `GroupBuysClient`, `ProducerActivities` | `lib/group-buy-progress.js` | no |
| Dead | `WhatsAppShareButton.jsx` has no importer | delete | n/a |

These looked alike but are fine:
- Share (only `lib/share-link.js`), WhatsApp links (only `lib/utils.js`).
- Clipboard, price, date and hours: each has one owner.
- `wa-greeting.js` versus `whatsapp-greeting.js`: a buyer's message and an owner's message.
- The /producers search box: documented as separate in `frontend/components/CLAUDE.md`.

The rows marked «no» have no single API to key on, so a grep guard would
misfire. They are left to the rule-5a reviewer and to the folds below.

## Fold plan

Fold a copy when it is next touched. Then delete its `known` line (the guard
warns when a frozen copy no longer does the job). The biggest wins, in order:

1. The device-location helper (5 copies, each with its own error toasts).
2. City picker: the popular-city chips now share `PopularCityChips.jsx`; a future shell consolidation can be reviewed separately.
3. The `useCombobox` hook, after the home-search merge.
4. The favorite toggle.
5. Dialog plus scroll lock.
