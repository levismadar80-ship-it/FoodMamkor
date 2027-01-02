---
version: alpha
name: Mehamakor
description: >-
  Mehamakor (מהמקור) — an editorial directory of local Israeli food
  businesses. The visual identity is warm, restrained, and magazine-like:
  cream over pure white, deep forest green as the single brand accent, and
  Hebrew-first RTL typography. Tokens are the normative source of truth;
  the prose explains why each value exists and how to apply it.
colors:
  primary: "#2e6853"
  primary-dark: "#2E4A2E"
  background: "#FBF8F2"
  background-alt: "#EDE4D2"
  button-quiet: "#FFFFFF"
  button-edge: "#D3CBBC"
  surface: "#FFFFFF"
  text: "#1C1A17"
  muted: "#545048"
  fg-muted: "#4B4840"
  accent: "#785A12"
  gold-deep: "#654B0D"
  honey: "#C8821E"
  gold-on-dark: "#E7C88A"
  border: "#E5DFD3"
  control: "#7C7567"
  green-50: "#EAF3DE"
  green-100: "#C8DCB3"
  green-300: "#6FA284"
  green-500: "#2E6853"
  green-700: "#2E4A2E"
  green-900: "#143228"
  surface-card: "#FFFEFB"
  surface-floating: "#FFFEFB"
  action-primary: "#2E6853"
  action-primary-hover: "#2E4A2E"
  state-selected: "#2E4A2E"
  error: "#B3261E"
  error-on-dark: "#FCA5A5"
  danger-50: "#FEF2F2"
  danger-100: "#FEE2E2"
  danger-200: "#FECACA"
  danger-300: "#FCA5A5"
  danger-400: "#F87171"
  danger-500: "#EF4444"
  danger-600: "#BB2020"
  danger-700: "#A31B1B"
  danger-800: "#8C1919"
  danger-900: "#7F1D1D"
  warning-50: "#FFFBEB"
  warning-100: "#FEF3C7"
  warning-200: "#FDE68A"
  warning-300: "#FCD34D"
  warning-400: "#FBBF24"
  warning-500: "#F59E0B"
  warning-600: "#D97706"
  warning-700: "#9A4608"
  warning-800: "#82390C"
  warning-900: "#6B300D"
# Dark mode (MEH-4348, card MEH-4349). Not part of the DESIGN.md schema, so `design.md export`
# ignores both maps and tailwind.tokens.json is unchanged; frontend reads them
# itself. colorsDark = the token's dark value as a FILL (bg-*, from-*, to-*, via-*),
# and as text/border too unless colorsDarkInk names a different value. A token
# absent from colorsDark keeps its light value in dark mode.
colorsDark:
  primary: "#337259"
  background: "#1A1815"
  background-alt: "#221F1B"
  button-quiet: "#3D3831"
  button-edge: "#4F493F"
  surface: "#26231F"
  text: "#3A352E"
  muted: "#BCB6AA"
  fg-muted: "#C4BEB2"
  gold-on-dark: "#8A713F"
  border: "#3D3831"
  control: "#8F8779"
  green-50: "#1F2E26"
  green-100: "#21322A"
  # The fill of the contact button, under `primary-dark` ink: 5.66:1, pressed 4.53:1.
  green-300: "#44705A"
  green-500: "#337259"
  green-700: "#2E6853"
  surface-card: "#26231F"
  surface-floating: "#2E2A25"
  action-primary: "#337259"
  action-primary-hover: "#285C49"
  state-selected: "#2E6853"
  danger-50: "#2B1616"
  danger-100: "#3B1C1C"
  danger-200: "#552323"
  warning-50: "#2A2212"
  warning-100: "#3A2D14"
  warning-200: "#5A4416"
colorsDarkInk:
  # green-50 / green-100 as ink are the on-scrim and footer text (`text-green-50`
  # over a photo scrim or bg-primary-dark): that ground stays dark green, so the
  # ink stays light while the fill turns into a dark tint (MEH-4353).
  green-50: "#EAF3DE"
  green-100: "#C8DCB3"
  green-300: "#6FA284"
  # `text-background` / `text-surface` are the cream and white text on a green
  # band, a photo scrim or a map pin: they stay light too. A border or ring in
  # `background` is a cut-out on the page and follows the fill instead
  # (frontend/theme-colors.js).
  background: "#FFFFFF"
  surface: "#FFFFFF"
  primary: "#7FAE93"
  primary-dark: "#8CC4A5"
  text: "#ECE6DA"
  accent: "#D4AD5A"
  gold-deep: "#E7C88A"
  gold-on-dark: "#E7C88A"
  honey: "#E0A44A"
  green-500: "#7FAE93"
  green-700: "#8CC4A5"
  action-primary: "#7FAE93"
  action-primary-hover: "#8CC4A5"
  state-selected: "#8CC4A5"
  error: "#FCA5A5"
  danger-500: "#F87171"
  danger-600: "#FA8B8B"
  danger-700: "#FCA5A5"
  danger-800: "#FECACA"
  danger-900: "#FEE2E2"
  warning-600: "#FBBF24"
  warning-700: "#FCD34D"
  warning-800: "#FDE68A"
  warning-900: "#FEF3C7"
typography:
  2xs:
    fontSize: 11px
    lineHeight: 16px
  headline-display:
    fontFamily: '"Frank Ruhl Libre", "David Libre", Georgia, serif'
    fontSize: 48px
    fontWeight: 700
    lineHeight: 1.2
  headline-lg:
    fontFamily: '"Frank Ruhl Libre", "David Libre", Georgia, serif'
    fontSize: 32px
    fontWeight: 700
    lineHeight: 1.25
  headline-md:
    fontFamily: '"Frank Ruhl Libre", "David Libre", Georgia, serif'
    fontSize: 24px
    fontWeight: 700
    lineHeight: 1.3
  body-lg:
    fontFamily: '"DM Sans", "Heebo", sans-serif'
    fontSize: 18px
    fontWeight: 400
    lineHeight: 1.6
  body-md:
    fontFamily: '"DM Sans", "Heebo", sans-serif'
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.6
  body-sm:
    fontFamily: '"DM Sans", "Heebo", sans-serif'
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.5
  label-md:
    fontFamily: '"DM Sans", "Heebo", sans-serif'
    fontSize: 16px
    fontWeight: 600
    lineHeight: 1.4
  label-sm:
    fontFamily: '"DM Sans", "Heebo", sans-serif'
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.4
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  "2xl": 32px
  "3xl": 48px
  "4xl": 64px
  "5xl": 96px
  "6xl": 128px
  gutter: 16px
  touch: 44px
rounded:
  sm: 8px
  md: 12px
  lg: 16px
  xl: 20px
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.surface}"
    rounded: "{rounded.sm}"
    padding: 12px
    typography: "{typography.label-md}"
  button-primary-hover:
    backgroundColor: "{colors.primary-dark}"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.lg}"
    padding: 24px
  card-caption:
    textColor: "{colors.muted}"
    typography: "{typography.body-sm}"
  card-skeleton:
    backgroundColor: "{colors.background}"
    textColor: "{colors.fg-muted}"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.sm}"
    padding: 12px
  input-divider:
    backgroundColor: "{colors.border}"
  price-tag:
    textColor: "{colors.text}"
    typography: "{typography.label-md}"
---

# Mehamakor — DESIGN.md

> Canonical design-system source of truth, in the [Google DESIGN.md](https://github.com/google-labs-code/design.md)
> format. The YAML front matter above is normative; this prose explains the
> rationale. Generated Tailwind tokens are exported to
> `frontend/tailwind.tokens.json` (see References). Truth Hierarchy: ADRs win
> over this file — where an ADR and a token disagree, the ADR is correct and
> this file is the drift.

## Overview

Mehamakor is **edited like a magazine** (a marketplace is the goal, ADR-047) — an editorial directory of
local Israeli food businesses (`בתי עסק`). The UI should feel like a
warm print publication: generous whitespace, calm hierarchy, no SaaS-dashboard
chrome. The emotional target is *trust and craft*, not *transact now*.

The whole system rests on two anchors: a **warm cream page surface**
(`background #FBF8F2`, never pure white) and a **single deep-forest-green
accent** (`primary #2e6853`). Everything else is restraint — one accent color,
two type families, a small spacing scale. The restraint is itself the brand
signal: a curated, edited feel rather than a feature-dense product.

Hebrew is the primary script and the layout is **RTL-first**. Latin text is the
exception (quotes, loan words), not the baseline.

## Colors

The UI palette is deliberately small: **one action green** — expressed as a
systematic 6-stop tint scale (`green-50`…`green-900`) for badges, hovers and
depth — plus one warm gold accent, a cream background, and a tight set of
neutrals. The logo's other colours enter only as **decoration in the seed
shape** — see *Seed layer* below (MEH-2833); they are never UI colours. State is expressed
first with opacity and `fg-muted` (*Elevation & Depth*); red and amber exist only as
`error` (ADR-026) and the `danger` / `warning` scales (ADR-038), for errors, status
surfaces and destructive buttons (*State colours: two families, nothing more*).

**Category colours (map pins, category chips, the /map legend) are six, one per
group** (MEH-3076, Sapir 21/11 "צבע לקבוצה"): meat & fish `#b85f4d` · fruit &
vegetables primary `#2e6853` · dairy & eggs `#4283a5` ·
bread `#785A12` (accent) · pantry `#c8821e` (honey, glyph tint `#A8681A`) ·
care & home `#6c3256` (meat, dairy and care toned to the earthy family 26/12). The glyph, not the colour, tells two categories of one
group apart. Owner: `lib/category-registry.js` `CATEGORY_GROUP_STYLES`.

- **Primary (`#2e6853`):** Deep forest green. The single brand accent —
  primary CTAs, the logo, links, "available today" affordances. Also serves
  the `success` role; we do not maintain a separate success green.
- **Primary-dark (`#2E4A2E`):** Hover/active state for primary, hero overlays,
  footer ground. Darker, never brighter — the brand greens go deeper on
  interaction, they don't light up.
- **Background (`#FBF8F2`, [ADR-050](./decisions/ADR-050-lighter-page-background.md)):** Light warm cream. The universal page surface. **Never
  pure white as a page background** — pure white reads as "app", cream reads as
  "magazine". This is a hard brand LOCK (BRAND.md §3).
- **Background-alt (`#EDE4D2`):** A subtle warm step down from `background`, for
  **editorial tonal separation** — alternating adjacent section blocks by tone
  instead of by horizontal rules (e.g. the `/about` criteria block, MEH-135).
  This is a *layout/surface* token, **not** a per-state background — the ADR-019
  prohibition on darker/lighter background tokens applies to component *states*
  (selected/loading/vacation), which still use opacity on cream. Both tones keep
  AA: `text`/`fg-muted` pass ≥ 4.5:1 on `background-alt` as well as `background`.
- **Button-quiet (`#FFFFFF`) and button-edge (`#D3CBBC`):** The fill and the thin
  line of the quiet button (`.quiet-fill`, "The quiet button" below). The line is
  what shows the button on cream (1.52:1) and on white (1.61:1). `button-edge` is
  also the dashed frame that waits for a photo or for one more row.
- **Surface (`#FFFFFF`):** Pure white, allowed **only** for content that sits
  on top of the cream page — cards, modals, inputs. Never the page itself.
- **Text (`#1C1A17`):** Warm near-black for body copy and headings. Not
  `#000000` — a warm ink, consistent with the cream warmth.
- **Muted (`#545048`):** Warm gray for secondary text, captions, helper copy
  and placeholders. 7.1:1 on cream, 6.3:1 on `background-alt`.
- **Fg-muted (`#4B4840`):** The single de-emphasis foreground (the `--fg-muted`
  of ADR-019). Used for state de-emphasis (disabled, loading, vacation) instead
  of introducing new state colors. Slightly deeper than `muted` for stronger
  recede without a color shift.
- **Accent (`#785A12`):** Warm gold (darkened from `#8B6914` for WCAG AA
  small-text on cream — MEH-917, and again on 24/12/2026 for our own target,
  "Contrast targets": 5.7:1 on cream; on `background-alt` use `gold-deep`). Used **sparingly** — small labels, borders,
  "premium" highlights, pull-quotes. Never a price (Sapir 24/12/2026). A second voice, never a second brand color.
- **Gold-on-dark (`#E7C88A`):** The gold voice for **dark green surfaces only**
  (`green-900` sheets/footers), where `accent` fails contrast (≈1.6:1 on
  `green-900`'s family). Same role as `accent`, lighter expression — numerals,
  small glyph accents on dark panels (MEH-730; its first consumer, the account
  sheet, moved to the light `surface-card` in MEH-4306 and uses `gold-deep`
  there; still used by the separators and focus ring on the `bg-primary`
  closing bands, MEH-2439). Never use it on cream/white — there it's the drift, `accent` is the
  token.
- **Border (`#E5DFD3`):** Warm hairline for card borders and dividers on cream.
  Low-contrast by design; structure should be felt, not drawn. Decoration only:
  at 1.2–1.3:1 it does not show where a field is.
  A line with no colour class (`border-t`, `divide-y`) takes it too, day and night.
- **Control (`#7C7567`):** the edge of anything a person types into or picks from
  (`border-control`: Input, Select, Textarea, city and address search). 3.5:1 or
  more on every ground, light and dark (WCAG 1.4.11 asks 3, MEH-4467).
- **Green scale (`green-50` … `green-900`):** A 6-stop tint scale of the one
  brand green for systematic reference — `green-50 #EAF3DE` (badge / light
  surfaces; the legacy `light`), `green-100 #C8DCB3`, `green-300 #6FA284`
  (subtle highlight), `green-500 #2E6853` (= `primary`, brand identity),
  `green-700 #2E4A2E` (= `primary-dark`, the CTA hover/active target),
  `green-900 #143228` (deep emphasis, footer ground). This is a shading system,
  **not** a second brand color — the hover rule above still holds: brand greens
  go **deeper** on interaction (`primary` → `primary-dark` / `green-700`), never
  lighter.

### Contrast targets (Sapir 24/12/2026)

WCAG AA asks 4.5:1 for text and 3:1 for a field edge. A colour that only just
passes falls under the floor on a tinted ground, on a cheap screen or in the
sun, so ours clears it by a full step, by day and at night:

| What | Target | Tokens |
|---|---|---|
| Sentences, hints, dates, prices | 7:1 | `text`, `fg-muted`, `muted` |
| Links, coloured labels, button labels | 5.5:1 | `primary`, `primary-dark`, `accent`, `gold-deep`, `error`, `danger-600…900`, `warning-700…900` |
| Field edges, icons | 3.5:1 | `control` |

On `background-alt` and on a tint of itself a colour loses about a tenth, so it
takes its darker partner there: `primary` → `primary-dark`, `accent` →
`gold-deep`, `error` / `danger-600` → `danger-700`, `warning-700` →
`warning-800`. `muted` has no partner and measures 6.35 there. Lighter shades (`warning-500`, `danger-500`) are for dots and
bars, never for words. Placeholder drawings behind a missing photo carry no
information and are outside the table. A gold mark with no words (a rule, a dot, a
bar) is `bg-current text-accent`, so at night it takes the light gold; `bg-accent`
stays the day gold and is for a fill under white text. A category glyph takes a
night value of its own hue (`.cat-ink` + `catInk()`, `lib/category-ink.js`). Guard: `__tests__/ContrastMargin.test.js`,
which also fails when a token with no target is used as `text-…`.

### Raw palette shades are not tokens

Tailwind's stock palettes (`red-*`, `gray-*`, `amber-*`, …) are **not** tokens.
Use the semantic name: `text-error`, `bg-surface`, `border-border`,
`text-fg-muted`, `text-muted`. `green-*` is the one exception — it **is** a token
(the 6-stop scale above) and is exempt. A card or panel background is
`bg-surface`, never `bg-white` (no frosted bars: since MEH-4161 sticky and fixed bars are solid, no backdrop blur);
`bg-white/5…/60` stays raw on purpose, because it is a white tint over a dark or
photo ground, not a surface, and must not follow the surface in a future theme. An ESLint selector warns on the rest
(MEH-1629, `warn`: the ~170 historical hits are debt, not a build failure). If a
raw shade is genuinely required, mark it `// token-ok` + `eslint-disable-next-line`.

**The blocking gate is `scripts/checks/raw-color-tokens.sh` (MEH-2717, Repo guards).**
It ratchets every raw colour in `frontend/{app,components,lib,hooks}` — palette
classes including `white`/`black`, arbitrary `bg-[#…]` classes and hex literals in
JS/CSS — against `scripts/checks/raw-color-baseline.txt`. Existing occurrences are
frozen; a new one fails CI. `bg-white`, `border-white`, `ring-white` etc. are gated;
only `text-white` and `bg-black/<n>` scrims are exempt. The
`// token-ok` comment above silences only the ESLint warning; for the gate, a
genuinely fixed colour (a third-party brand colour, an SVG fill) is
`--update-baseline` plus a reason in the PR body. Why it matters: a future theme
switch (dark mode) can only re-colour what goes through the tokens.

Light is the default; dark mode is the visitor's choice (MEH-4353, Sapir 06/12:
three choices as in Claude's own setting, light by default). Light writes
nothing and the root keeps `:root { color-scheme: only light; }` (MEH-3927), so
Chrome's Auto Dark Theme does not invert the cream page on a phone in dark
mode. Dark sets `<html data-theme="dark">`; automatic sets
`data-theme="system"`, and the dark palette then applies while the device is
dark (`@media (prefers-color-scheme: dark)`), so a phone that turns dark at
night turns the site dark too. The choice is stored in localStorage
(`frontend/lib/theme-choice.js`) and copied to `<html>` by the inline head
script `frontend/lib/prehydration-flags-inline.js` before the first paint;
the colour blocks are generated by `frontend/theme-colors.js`.
The picker is not in the footer (MEH-4358, Sapir 06/12). On a phone it is a small
button, in the settings when signed in and in the account sheet for a guest (MEH-4821,
Sapir 02/01/2027), that opens
three 4:3 cards, each a small Mehamakor home page in that mode
(`frontend/components/ThemePicker.jsx`); on desktop a "מראה" row and the same
three cards side by side in the user menu (`frontend/components/Header.jsx`,
MEH-4546). A card paints its own mode
whatever the page is in: `[data-theme-preview="light|dark"]` carries a whole
set of colour variables (`frontend/theme-colors.js`).
The crash page `frontend/app/global-error.js` stays light in every theme: it
carries its own inline styles so it renders even when the app's CSS failed.
Guard: `frontend/e2e/flows/44-color-theme-choice.spec.ts`.

### Dark mode palette (MEH-4348, Sapir 06/12/2026)

The dark palette is decided here before any code (brand book first), under MEH-4348.

**Where the values live.** The `colorsDark` and `colorsDarkInk` maps in this
file's front matter. The DESIGN.md format has no dark mode yet, so `design.md
export` ignores both maps (one `token-like-ignored` lint warning each, accepted)
and `tailwind.tokens.json` does not change. This is the industry's base +
override shape (W3C DTCG resolver "theme" modifier, Style Dictionary dark
files): light is the base, and dark names only the tokens that change.

**Fill and ink.** One brand green cannot be both a button fill and a text
colour on a dark ground: `#2E6853` carries white text at 6.5:1 but is 2.7:1
against the dark page, too dim as text. So in dark mode a token may have two
values. `colorsDark` is the **fill** (`bg-*` and gradient stops);
`colorsDarkInk` is the **ink** (`text-*`, `border-*`, `ring-*`, `outline-*`,
`fill-*`, `stroke-*`, `decoration-*`, `placeholder-*`) where it differs. In
light mode fill and ink are the same value, as today.

**The principles.**
- **Warm, not black.** The page is `#1A1815`, a brown-black that keeps the
  cream's warmth; cards lift one step (`#26231F`), floating layers two
  (`#2E2A25`). Lighter means closer, the way a lit object reads at night.
- **Text is cream, not white.** `text` ink `#ECE6DA` (14.3:1 on the page);
  `fg-muted` `#C4BEB2` (9.6:1) and `muted` `#BCB6AA` (8.8:1) keep their order.
- **The primary button stays the brand green** (Sapir's choice 06/12), one step
  lighter: `#337259` with white text, 5.7:1 for the label and 3.1:1 against the
  page (WCAG 1.4.11 asks 3:1 for a control's boundary; `#2E6853` is 2.7:1).
  The boundary is the one value that stays near its minimum: a lighter green
  would take the label under 5.5. Cream labels (`text-background`) turn white
  at night for the same reason.
  Hover and press go **deeper**: `action-primary-hover` to `#285C49`, and a
  button whose hover is `primary-dark` to `#2E4A2E`, so for fills the rule above
  (greens go deeper on interaction, never lighter) holds in both modes. Ink is
  the one exception, by necessity: on a dark ground more contrast means
  lighter, so a green link's hover ink goes from `#7FAE93` to `#8CC4A5`.
- **Green as text is `#7FAE93`**: 7.1:1 on the page, 6.2:1 on a card, 5.7:1 on
  a floating layer and on a `green-50` chip. Its hover ink is `#8CC4A5`.
- **Gold stays gold.** `accent` and `gold-deep` fills keep their light value
  (white on them 6.4:1 / 8.2:1); their ink moves to `#D4AD5A` / `#E7C88A`
  (8.4:1 / 11:1). `#E7C88A` is the same value as `gold-on-dark`: in dark mode
  the whole page is a dark surface, so the on-dark gold is the gold ink. Its fill goes deeper (`#8A713F`), so gold text
  on a `bg-gold-on-dark/30` pill stays readable.
- **Tints invert, solid fills stay.** The pale `-50…-200` tints
  (`green-50`, `danger-50`, `warning-100` …) become deep tints of the same hue,
  so a chip or alert box reads as coloured without glaring. Solid fills that
  carry white text (`error`, `danger-600`, `accent`) keep their light value;
  their ink lightens so red and amber text stay readable.
- **`bg-text` is a dark chip.** Its fill is `#3A352E` in dark mode, so a
  `bg-text text-white` tooltip stays a dark chip with white text.
- **Deep green grounds stay deep green.** The footer and the dashboard footer
  are `bg-primary-dark` (`#2E4A2E`), and `primary-dark` keeps that fill in dark
  mode: against the dark page the footer reads as a quiet green band, not a
  light block, and its `green-50` / `green-100` / `gold-on-dark` / white text
  keeps the light-mode contrast. The same fill is the hover of a primary
  button, so a hover still goes deeper, never brighter (white on it 9.84:1).
  `green-50` and `green-100` as ink (the footer text, the hero text on its
  photo scrim) stay light for the same reason; only their fill turns into a
  dark tint (MEH-4353; MEH-4348 had moved `primary-dark` to `#2E6853`, which
  made the footer lighter in dark mode than in light mode and left
  `green-100` text on it at 4.45:1).
- Photos, logos and business colours (the seed layer below) do not change.

Contrast was measured against `#1A1815` (page), `#221F1B` (alt), `#26231F`
(card) and `#2E2A25` (floating); every ink in the table meets "Contrast
targets" on all four. The deep tints
(`-50…-200`) are fills, not grounds for every ink: the tested pair is each tint
with its own hue's ink. The code step adds
a test that recomputes these pairs from the front matter.

**How the code reads it (MEH-4350).** `npm run design:export` also writes
`frontend/theme-dark.tokens.json` from the two maps. `frontend/theme-colors.js`
turns every colour token into two CSS variables, `--color-<token>` (fill) and
`--ink-<token>` (ink), with light values on `:root` and the dark ones on
`:root[data-theme="dark"]`, and `frontend/tailwind.config.js` points the fill utilities and the ink
utilities at them. Class names do not change: `bg-primary` and `text-primary`
are written as before. In CSS, use `theme("colors.x")` for a fill and
`theme("textColor.x")` / `theme("ringColor.x")` for an ink. Guard:
`frontend/__tests__/ThemeColors.test.js` (sync, light identity, routing,
contrast).

### Address/city fields must use the canonical component

A hand-rolled `<input>` for an address or city, instead of `<AddressSearch>` /
`<CitySearch>`, has shipped two production bugs: a hand-typed city silently fell
outside the map's city filter (MEH-1455), and a hand-typed address saved with no
lat/lng — the pin never appeared (MEH-1766). Same mechanism as the palette rule
above (MEH-1767, `no-restricted-syntax`, `warn`): a raw `input`/`textarea` whose
literal `id`/`name`/`placeholder`/`aria-label` names "city"/"address"/"עיר"/
"כתובת" is flagged; `<CitySearch id="…">` / `<AddressSearch id="…">` never match
(component tag names aren't lowercase). Doesn't see through an i18n key
(`placeholder={t("city")}`) — same gap `no-literal-string` already has. Legitimate
exception (e.g. an admin raw-coordinates override)? Mark it `// address-field-ok`
+ `eslint-disable-next-line`.

**Since 15/12/2026 (Sapir, MEH-3080) one family sets every text role on the
site: Rubik** (Google's Rubik, OFL, self-hosted, Hebrew and Latin halves).
`globals.css` owns it through one variable, `--font-ui`, and one rule that
changes the family only: sizes, tracking and line heights below are
unchanged. Headline weight moved from 900 to **700** with Rubik (Sapir asked
15/12 why the titles looked heavier): 900 was right for a thin-stroked serif,
and Rubik Black at the same number reads about twice as dark. So there is no
`font-black` in product code; a heading is `font-bold` at most
(`FontWeightCeiling.test.js`). The Hebrew logo is the five seeds + "מהמקור" in Rubik 800, live
text (`LogoLockup.jsx`). Code and order identifiers (`.font-mono`) and the /en
lockup keep their own faces. The families named in the rest of this section
and in the token block above are what Rubik replaced; they stay declared for
canvas images and OG cards, which draw their own text, and are not preloaded.
Moving the token stacks themselves to Rubik, and deleting the rule, is a follow-up tracked on MEH-3080 (ADR-039, amendment 15/12).

Before 15/12: two families carried the whole system. **Frank Ruhl Libre** — a Hebrew serif —
for headlines, set at weight **900** for editorial gravitas (the canonical
headline weight per CONTEXT.md §5 and BRAND.md §3). **DM Sans** for all body,
labels, navigation and buttons. No more than three visible weights on one
screen.

- **Headlines (`headline-display`, `headline-lg`):** Frank Ruhl Libre 900.
  Large and confident — this is the magazine voice. Line-height stays tight
  (1.2–1.25) so multi-line Hebrew headlines hold together.
- **Sub-headings (`headline-md`):** Frank Ruhl Libre 700 for section titles
  where 900 would shout.
- **Body (`body-lg` / `body-md` / `body-sm`):** DM Sans 400, line-height
  1.5–1.6 for comfortable long-form Hebrew reading. `body-md` is 16px desktop;
  drop to 14px on mobile.
- **Labels (`label-md` / `label-sm`):** DM Sans 500–600 for buttons, chips and
  metadata.

**Hebrew fallback policy (body & label families).** DM Sans covers Latin only
(no Hebrew Unicode block, U+0590–05FF), so every `body-*` and `label-*` token
ships the stack `"DM Sans", "Heebo", sans-serif` — DM Sans renders Latin, **Heebo
catches Hebrew glyphs**, generic `sans-serif` is the last resort. Heebo here is a
**tokenized** fallback layer, not optional (restored in MEH-712 after the
DESIGN.md token transform briefly dropped it). The document root
(`globals.css` `body`) carries the same stack as a safety net.

**Cormorant Garamond** is reserved for Latin pull-quotes only (not tokenized).
Hebrew punctuation must be correct (`״`, `׳`, em-dash `—`).
One spelling per string (MEH-3462): the single "…" character, never three dots; no trailing "." / "!" on a short label the site writes without one elsewhere ("נשמר", "הועתק"); gershayim in acronyms ("ט״ו", "ק״ג", "מע״מ"; a real quotation such as ה"בעלים" keeps its quotes), and the distance pill reads 'כ-N ק״מ'. `en.json` uses the same '…' (URL placeholders like `https://...` excepted, MEH-3627). `__tests__/CopyVariantsGuard.test.js` fails on three dots or a string spelled two ways in `he.json`, on an acronym written with an ASCII quote in `he.json`, and on three dots in `en.json`.
Cormorant has **no Hebrew glyphs**, and its size-adjusted fallback face
(`local(Times New Roman)`, no unicode-range) catches every glyph it lacks — so
Hebrew set in `.font-english` used to render in a system serif. Since MEH-2488
the `.font-english` stack leads with Frank Ruhl's Hebrew half
(`var(--font-headline)`, Hebrew unicode-range only): Hebrew gets the brand face,
Latin and digits still get Cormorant. The change is global — it reaches every
`.font-english` use (home, process, events, join, producer sign-up, account
sheet) — but it only moves Hebrew glyphs, which had no brand face there before.

**Price form (MEH-3816, 21/12/2026).** Every price is the number, a no-break space (U+00A0), then the sign: "28 ₪", "1,250 ₪", never "28₪" or "₪28". A range takes one sign, after both numbers: "35–60 ₪", isolated left to right (`formatPriceRange`). It is the CLDR he-IL currency pattern, so it matches what `Intl.NumberFormat('he-IL', {style:'currency'})` prints, and the no-break space keeps the sign on the number's line. `formatPrice` in `lib/utils.js` writes it in code; `messages/he.json` writes it in copy; `__tests__/PriceFormNbsp.test.js` holds both. Emails and WhatsApp texts built in the backend are not covered yet.

**Prices are the dark text colour (Sapir 24/12/2026).** Every price tag on the
site is `text-text`, never gold or green: it is the number a buyer looks for,
and gold on cream was only just over the contrast minimum. A price inside a
coloured sentence ("from 6 units, 12 ₪ each") or a button keeps that text's
colour. Guard: `__tests__/PriceColorGuard.test.js`.

**Price token (ADR-039, MEH-2804).** An event's price — on the event row and the
event page, free and paid alike — is **Frank Ruhl (`font-headline-display`),
upright, bold, in `text`** (below), no forced direction (₪ on the same side as in every price), never `align-middle`.
Free reads "כניסה חופשית" in the same token. Cormorant italic (`.font-english`)
stays for **inline Latin** only — never for a number (its thin old-style
italic figures read as "ɜı" and, on a phone, as a rendering fault). Since
MEH-4487 (Sapir 08/12) the time on the event row, the year on the `/events`
month heading and the rescue row price are upright Frank Ruhl
(`font-headline-display`) as well. The home trust line is
the locked sentence alone, in the hero under the value line, with no count
(ADR-046, 12/12; the count line and a three-column fact row before it are
retired). See [ADR-039](./decisions/ADR-039-display-numerals.md).

**Section headings are `<SectionHeading>`, by role (MEH-3020, 13/11/2026).**
`components/ui/SectionHeading.jsx` owns the size of a section's h2; the call
site picks a role, never a size:
- `size="page"` (default) — a row on a front / landing page: home, `/about`,
  `/about/process`, `/join`. `headline-lg`, bold, 32px.
- `size="content"` — a section inside a content page: business page, event,
  experience, group buy, recipe, legal pages. Bold, 24px.
- `size="tool"` — a section or a card on a customer account page, under a 24px
  `PageTitle kind="tool"`: `/favorites`, `/my-orders`, `/settings`. Bold,
  18px, so no section reads as big as its page (approved mockup, 23/12/2026).

Its `className` takes layout (margin, alignment, width, leading) and an optional
colour, never a size, weight or family. Card, sheet, dialog, empty-state and
form-step titles are not section headings and keep their own classes. Until
13/11 each section chose its own size (home 24 / 32 / 48 and a 20px sans
caption, "גלו לפי קטגוריה" at the h1 display size; elsewhere 18 / 20 / 24 and
four clamp() ranges). Guards: `HomeSectionHeadingGuard.test.js` (no raw h2 on
home) and `SectionHeadingRatchet.test.js` (a public file may not gain a
hand-sized h2; the allowance list only shrinks). The closing CTA band
keeps its own h2.

**Page titles are `<PageTitle>`, by kind; tool pages use `<PageHeader>` (MEH-4469, 08/12/2026).**
`components/ui/PageTitle.jsx` owns the size of a page's h1 and replaces
`<Heading level={1}>`; the call site picks a kind, never a size:
- `kind="tool"` — a working screen: the owner dashboard, admin, account.
  `headline-md`, bold, 24px. The customer account pages
  (`/favorites`, `/my-orders`, `/settings`) share it with `mb-6` under it, no
  icon, and `py-8` around the page.
- `kind="page"` (default) — a public content page. `headline-lg`, 32px.
- `kind="hero"` — the home page and landing pages (`/about`, `/join`), and the
  imageless business masthead. `headline-lg` (32px) on a phone, `headline-display`
  (48px) from `md`, leading 1.05, tight tracking. The hub head (`/rescue`,
  `/events`, `/group-buys`) is `kind="page"` on the page's own cream, no photo band.

`tone` picks the ink: `default` (`text-text`, every page; the join, help and
guide titles were green until 29/12/2026, and "כל בית עסק כאן" was half gold) or
`onDark` (the hub band). Section headings on a cream page are `text-text` too. A business,
event, experience, group buy or recipe page is `kind="page"`: its title is 32px
at every width (Airbnb, Etsy and Eventbrite keep listing titles at 26–40px).

`components/ui/PageHeader.jsx` is the top of every dashboard page, in one
order: back link (optional) → title with an optional action at the end of the
same row → one-line description → links. Its row keeps `min-h-touch`, so a page
without an action is the same height as one with. Until 08/12 the site's h1
came in eight sizes (20–48px) and only some dashboard pages had a back link.
Guard: `PageTitleRatchet.test.js` (a file may not gain a raw h1 or
`<Heading level={1}>`; the allowance list only shrinks).

**No "→ חזרה" button on any page (15/12/2026).** Sapir, from her mobile
preview (MEH-3080): the generic back button is gone from every public page
(business, event, workshop, group buy, recipe, organizer, surprise bag,
listings). The browser's Back and the site navigation take the visitor back,
and the scroll and filter return logic (`lib/use-list-return.js`,
`lib/home-return-position.js`) is unchanged. `HistoryBackLink.jsx` is deleted
and `components/Breadcrumb.jsx` draws no back button (its trail, desktop only,
came back the same day: next paragraph). "חזרה למפה" on the business
page stays: a distinct action, shown only on an arrival from the map.

**Breadcrumb trail on a computer, nothing on a phone (MEH-3080, 15/12/2026).**
Sapir approved the trail back from her preview branch, which reverses the
13/12 decision ("להוריד מכל הדפים") that removed it for repeating the header,
the nav and the h1. `components/Breadcrumb.jsx` is the one owner, on every page
type (business, event, experience, group buy, recipe, the `/producers` landing
pages, search results), and it is built so it does not repeat what is on
screen: "בית" always leads (one label, `common.breadcrumb.home`, added by the
component); the current page is not drawn, because the h1 under it says it
(Amazon, Etsy and eBay item pages show the path to the parent only), but stays
in the markup for screen readers with `aria-current="page"` (NN/g); a page
right under home (`/producers`, favorites) gets no trail, since "בית" alone says
what the logo says. Desktop only (`hidden lg:block`): on a phone the trail
repeats the logo, the bottom nav and the h1 (NN/g, Baymard). There is no
"→ חזרה" button on any page (Sapir 15/12); the phone's own Back is the way
back. The BreadcrumbList JSON-LD in `lib/seo.js` is unchanged.

**"חזרה למפה" is an arrow on the photo, not a row (22/12/2026).** Sapir,
from the 1.5.49 preview: the "חזרה למפה" row between the header and the photo
did not look good and took a line. It is now an arrow (`ui/BackLink.jsx`
`variant="overlay"`, a 44px hit area): bare below `lg`, like the heart, share
and bell on its line, and in the 32px white face of `ui/overlay-icon-button.js`
from `lg` up, where the photo is not darkened. It sits on the photo's start corner, opposite the heart,
share and bell, as Airbnb, Booking and Wolt place the way back on a listing's
photo. `ImageGallery.jsx` takes it as `backButton`, on the imageless masthead
too. The photo counter ("1/3", phone) moved from beside it to the photo's
bottom-end corner, where it cannot make the arrow read as "next". It is
still shown only on an arrival from the map. A way back is never a row of its
own above a page's photo: `ProducerDetailBackLink.test.jsx` fails if
"חזרה למפה" comes back into the block above the gallery.

**Dashboard pages are `<DashboardPage template=…>` (MEH-4480, 08/12/2026).**
`components/ui/DashboardPage.jsx` is the whole shell of a dashboard page: the
width, `px-4 py-10`, and the `<PageHeader>` (its props pass straight through).
The page picks a template, never a width:
- `list` — things the business made (events, recipes, reviews). `max-w-3xl`.
- `form` — create or edit one thing. `max-w-2xl`, one column of fields.
- `settings` — a tool's settings, cards stacked. `max-w-3xl`.
- `day` — today's work, one column to scan (surprise bags; orders and group
  buys once their thread moves them). `max-w-3xl`.
- `overview` — a hub of cards or numbers side by side (insights, share kit;
  home and tools later). `max-w-5xl`.
Model: Shopify Polaris `Page` (title, back action, one primary action, narrow
or full width). Until 08/12 the pages used three widths and three paddings for
the same kind of page. Guard: ESLint `design-system/dashboard-page-template`
(a dashboard `page.js` that imports PageHeader directly; gated by the eslint
ratchet). Codemod: `scripts/codemods/dashboard-page.mjs <template> <file>`.

**Section headings are text only; icons lead fact lines (MEH-3028, 13/11/2026).**
No icon inside a `<SectionHeading>`, anywhere on the site. An icon marks one
*kind* of fact on the line that states it, and goes through
`components/ui/FactLine.jsx` (14px, `text-fg-muted`, fixed gap). Business page
kinds: delivery fee → Truck · order cutoff / hours → Clock · city → MapPin ·
self-pickup → Package. Repeated labels of the same kind (the gold day labels
"ימי חמישי", the one-day "יוצאים בימי …" line, the "משלוחים לכל הארץ" chip)
carry no icon — one truck per section, not one per day. The icon sits in a
one-line-tall box, so a wrapped line keeps it beside its first line. Sapir
chose this over "an icon on every heading" (research artifact
FGymGHjHMLDCstmSEDP2Bm: Google Maps, Airbnb, Wolt, Etsy all keep section titles
plain and put the icon on the fact row). Buttons, links, answer states, chips
and card titles keep their own icons. Guard: `FactLineIconGuard.test.js` (no
icon in any SectionHeading; on the business-page files a raw icon only as
listed, with its reason).

**Headings never strand one word on the last line** — `h1, h2, h3` carry
`text-wrap: balance` in `globals.css` (MEH-2488). **Hebrew is never
letter-spaced** (no `tracking-*` on Hebrew; MEH-2488 removed the last two:
the home trust band and the admin help ToC label).

**One type scale (MEH-1687 phase 4, 06/11/2026).** Font sizes are scale steps,
never `text-[Npx]`: `text-2xs` 11/16 (badges, chips; Material 3 label-small) ·
`text-xs` 12, and 14/20 under 768px · `text-compact` 12/16 · `text-sm` 14 · `text-base` 16 · `text-lg` 18 · `text-xl` 20 ·
`text-2xl` 24 · `text-3xl` 30 · `text-4xl` 36 · `text-5xl` 48 · `text-6xl` 60.
The 308 arbitrary sizes (26 values: 10, 13, 15, 17, 22 …) were snapped to the
nearest step, ties up for phone legibility. Fluid display headings
(`text-[clamp(…)]`) are allowed — that is fluid type, not drift.
`TypeScaleCodemod.test.js` blocks a new arbitrary size.
One card or dialog uses three of the steps: its title, its text and its small
line. A fact that needs to stand out gets weight or ink, not a size of its own
(27/12/2026).

**What a person reads is 14px on a phone (MEH-4467, Fable 24/12/2026).** The
12px step is split in two. `text-xs` is small reading text (facts on a card,
field hints, notes): 14/20 under 768px, 12/16 from there up, through
`--text-xs` in `globals.css`. `text-compact` is a label that is seen and not
read (status pills, count badges, order step names, the owner's top tab bar,
table column headers): 12/16 everywhere. Under 12px stay only: bottom bar
labels, number bubbles, date tiles, badges on a photo, the small heading above
a heading, numbers in a chart, the map credit, and print and share pictures. On a phone small and body text are both 14, so tell them apart by
weight, not by a paler grey. A line that no longer fits wraps; it is not cut,
except the second line of cards that all keep one height. A line that appears
on leaving a field keeps its height while empty (`min-h-5 md:min-h-4`), so the
button below does not move under the finger.
Facts joined by " · " drop the dot where the line breaks (each fact draws the
dot before it, inside a clipped box): `ui/DotFacts.jsx`, not `join(" · ")`,
where the line can wrap. Under 360px the owner's top bar and the
names under the round contact buttons are `text-2xs`.
Guard: `PhoneTextSize.test.js`.

### Seed layer (MEH-2833, approved by Sapir 08/11/2026)

Until 08/11 the rule was "one brand green — don't introduce a second brand
color". Now: **green stays the only action colour**, and the logo's colours
(the five pomegranate seeds) enter the site as the **seed layer** — an identity
layer, not UI colours. Source of truth in code: `frontend/lib/brand-seeds.js`
(shape, both colour sets, order, `seedColorFor`); components
`components/brand/SeedMark.jsx` (the bloom) and `Seed.jsx` (one seed).
One exception is a glyph, not a colour: `components/icons/BrandSeedGlyph.jsx`
draws the five seeds as the icon of "הזמנה במהמקור" (site orders) on chips,
the card line and the map card (Sapir 15/12, like Amazon's Prime mark). It is
decorative (`aria-hidden`); the label beside it carries the meaning. On a
pressed `<button aria-pressed>` chip its green seed turns cream. It is a
separate file from SeedMark because it takes the Phosphor icon contract
(`size`, `className`) and the pressed-chip CSS variable.

| Seed | On light (cream) | On dark (`bg-primary`, footer) |
|---|---|---|
| green | `#2E6853` | `#F5F0E8` |
| terracotta | `#C8632E` | `#E8823A` |
| gold | `#C99846` | `#E0B266` |
| sand | `#D9C8B0` | `#D9C8B0` |
| sage | `#5A8F73` | `#8FB89F` |

**Rules**
1. **Only in the seed shape, or as a soft tint (≤ ~25%) of a background.**
   Never text, buttons, links or status. Contrast on cream: terracotta 3.5:1,
   sage 3.3:1, gold 2.3:1, sand 1.4:1 — not enough for text.
2. **Green stays the only action colour.** Gold (`accent` `#785A12`) stays for
   small labels, borders and highlights; prices are `text`.
3. **In a sequence, always the logo order:** green, terracotta, gold, sand, sage.
4. **One colour moment per screen.**
5. **On a dark surface, the on-dark set.**
6. **Seeds are decoration** (`aria-hidden`). When they carry information (e.g.
   group-buy progress) it is always with text.

**The logo vs a single seed**
- **The logo (the five-seed bloom):** never rotated, recoloured, rearranged or
  distorted. One exception, Sapir 07/12/2026: the save moment (`lib/save-bloom.js`,
  MEH-4638) is an animation of the five seeds, so its variants may fan, rotate
  (the `ring` variant turns the whole bloom 150°) and play the seeds out of logo
  order. Rule 3 does not apply to it. It is decoration, `aria-hidden`, off under
  reduced motion, and the saved heart itself stays green (MEH-643).
  Second exception, Sapir 23/12/2026: a button that works shows the bloom in the
  button's own colour (`ButtonSpinner.jsx`), its seeds lighting up in turn. It
  does not rotate, and it is all lit under reduced motion.
- **Supergraphic:** the logo may be enlarged and cropped in a corner — no
  rotation, no mirroring, no tiling as a pattern, at least 3 seeds visible;
  text over it keeps valid contrast.
- **A single seed = a brand element, not the logo:** it may be rotated, scaled
  and given any seed colour.

**Where it appears (approved 08/11):** imageless business masthead
(supergraphic on sand) · section break in long-form pages (small bloom) ·
/about/process steps (a seed per step) · reviewer initials (a soft seed tint,
fixed per name) · success moments (bloom + seeds opening out: an order sent, a surprise bag reserved, a group joined, an event sign-up, a page sent for review) · the heart save on a card or a business page (`lib/save-bloom.js`) · the last order of a list handed over, on the orders board (`components/dashboard/orders/HandedMoment.jsx`, Sapir 28/12) · footer seed row
(on-dark) · no-photo card plate (name + one seed, colour fixed per business) ·
missing recipe/product/event image (same rule) · 404 and every "not found"
page (the full logo, small).
**Beside text (MEH-3676, approved by Sapir 22/11):** the bloom closes the
/login and /register hero line "טרי · מקומי · מהמקור" (on-dark set, 40px,
desktop only) and leads the dashboard row "מה חדש במהמקור" (16px, before the
unread dot). Only beside a string that names מהמקור, never in place of an icon
that carries meaning: below ~24px the sand seed all but disappears on cream, so
the mark is decoration, never a signal. Replacing the "מאומת" seal with it is
held for after launch (MEH-3677).

## Layout

An **8px base spacing scale** governs all rhythm. Allowed steps: 4, 8, 12, 16,
24, 32, 48, 64 — no arbitrary values. Mobile grid gutter is 16px. Card padding
is 16px on mobile, 24px on desktop. Desktop content sits in a fixed max-width
column; mobile is fluid. Whitespace is a feature, not waste — the editorial
feel comes from letting content breathe.

**Line length (24/12/2026).** Running text stays under 75 characters a line on
a computer (GOV.UK and Cedar, REI's design system, both name 75). The class is
`max-w-read` (31em, `tailwind.config.js`), measured on every page in Hebrew and
English. Never `ch` or `max-w-prose` to keep to the 75: `ch` is the width of a zero, and
`max-w-[56ch]` gave Hebrew lines of 83 characters. A page that is all text
(guide, story, terms, badges) also narrows its column with `max-w-read-page`,
so headings and cards share the text's edge; a page with cards or tables keeps
its width and puts `read-lines` (`globals.css`) on the column. Inside a box the text fills the
box, or the box shrinks to it (`w-fit`), never an empty end; stacked boxes that open and
close keep one width. Check:
`node scripts/qa/line-length.mjs --routes <file>`.

**Centred text (24/12/2026).** Text of three lines or more is aligned to the
start, heading and button included. An opening that is short on a computer and
long on a phone is `sm:text-center`: start-aligned under 640px.

**A button alone (Sapir, 30/12/2026).** It stands on the side of the text above it:
start under start, centre under centred text; an empty screen is centred. Under 640px
the filled main button takes the whole width (`w-full sm:w-auto`). "Show more" or "show
all" under a list stays in the middle (`ui/ShowMore`, or
`data-list-end` on a link). `e2e/_lone-button-check.mjs` measures it, and spec 80 fails
on it on the public and owner pages.

**One field with one action is one pill (Sapir, 30/12/2026).** `ui/FieldAction.jsx`:
the newsletter, a search with a button, the pickup code, the business search in Google
and the presence check. Not where a second field, a tick box, or an error under the
field comes before the button: ordering, sign-in, password reset, a delivery waiting list.

**A value changed elsewhere is text, not a locked field (Sapir, 30/12/2026).** The
account email, the number a code goes to: the value as text and, on the same line, the link "שינוי"
(a screen reader hears its full name). It drops under a value too long for the line.
A locked box with a button under it reads as two fields.
`design-system/no-readonly-or-disabled-inputs` stops the locked box,
and `design-system/no-value-in-field-box` a value drawn inside a field-like box.

**Near means together (27/12/2026).** The gap between two groups is at least one
step larger than the gap inside a group, a control stands beside what it
changes, and everything in one card or form starts on one edge.

Because the layout is RTL-first, always use **logical** spacing properties
(`ms-`/`me-`, `ps-`/`pe-`, `start-`/`end-`), never physical `ml-`/`mr-`. See
`.claude/rules/rtl.md` for the full rule and its narrow exceptions.

A box that must be at least one screen tall uses `100svh`, never `100vh`: on
an iPhone 100vh is the height with Safari's toolbar hidden, so while the
toolbar shows the box runs under it, and `dvh` resizes the box during a scroll.
Since MEH-3531 `tailwind.config.js` maps `screen` heights to `100svh`, so
`min-h-svh` and `min-h-screen` (also `h-screen`, `max-h-screen`) are the same,
each with a `100vh` fallback for browsers without svh (`globals.css` for
`min-h-svh`, a plugin in `tailwind.config.js` for the `-screen` classes).
`scripts/checks/viewport-unit-guard.sh` fails a new `100vh` (MEH-4059).

## Elevation & Depth

Mehamakor is a **flat, tonal** system. Depth comes from the cream-vs-white
tonal step and hairline borders — **not** from shadows. There is **no shadow
lift on hover** (that is a SaaS pattern, off-brand). Cards are white surfaces on
cream; that tonal contrast is the entire elevation language. The cards a
visitor browses (a business, a group buy, an offer) carry no hairline since
15/12/2026 (Sapir): the white box alone is the edge, and
`components/ui/cardSurface.js` owns it. Other cards keep the `border #E5DFD3`
hairline.

**A framed box holds no framed box (27/12/2026).** Inside a card, parts are set
apart by space, or by one `border-t` line between them; not by a second frame.
A field, a button and a dashed drop area keep theirs. A count on 27/12 found 15
places to look at when their screen is next touched, most of them in
`ProductsSection.jsx`, `LocationsEditor.jsx` and `GoogleProfileCheck.jsx`. No check: a
frame that comes from another file is not seen from here.

**Three shadows, for things that float (MEH-3067, 13/11/2026).** `shadow-sm` =
a resting float (sticky bar, toggle knob); `shadow-lg` = menus, popovers,
floating buttons; `shadow-xl` = modals and sheets. Nothing else — no bare
`shadow`, no `shadow-md`/`2xl`, no arbitrary `shadow-[…]` (the cookie banner's
upward shadow is the one design exemption). Cards stay flat.

**One disabled look, one focus look (MEH-3067).** Disabled = `opacity-50` on
every disabled variant (`disabled:`, `aria-disabled:`, `group-disabled:`).
Keyboard focus = a 2px ring on `focus-visible` (or `focus-within` on an input
wrapper; never plain `focus:`), **solid** `primary` on cream/white — the old 40%
ring measured ~1.8:1 on cream, under WCAG 1.4.11's 3:1 — with
`ring-offset-2` when the element itself is green; `gold-on-dark` on the green
bands, `white/70` on photos, `black/40` on the Apple button, `danger-400/40` on
a destructive action. `.focus-ring` is the same look as a class; inside a row that
scrolls it is `.focus-ring-inset`, since the row cuts a ring drawn outside. In Windows
high contrast the system drops the ring (a shadow), so `globals.css`
`@media (forced-colors: active)` draws an outline instead. Files other
open PRs own on 13/11 (ProductSheet, ProducerSections) are
exempt until those land.
`StateTokensGuard.test.js` reds anything else.

**A form's button says what is missing (MEH-4467, 23/12/2026).** A send or save
button is not grey because a field is empty or wrong. It stays pressable; the
press puts the focus on the first field with a problem and shows a line under
each one: `useMissingFields` (`lib/use-missing-fields.js`), texts in
`forms.missing`. The form is `noValidate`, so the browser's own bubble does not
show. Grey stays for: a request that is running, nothing changed to save, a
limit that was reached, a wait before "שליחה חוזרת", and a typed confirmation
before a permanent delete. The owner invite shows one line for the whole form
and moves the focus; the bio assistant ("צרו תיאור") keeps its grey button with
a reason written under it. Source: GOV.UK Design System "Button", disabled
buttons. Guard: `ButtonSaysWhatIsMissing.test.jsx`.

### State management — opacity-on-cream + fg-muted (ADR-019)

This is the load-bearing rule for component states (loading, vacation, disabled,
empty). Errors, status chips and destructive buttons have their own colours
(ADR-026, ADR-038). Per **ADR-019 (`docs/decisions/ADR-019-component-state-tokens.md`, decision §:24)**,
component state treatments use exactly two mechanisms:

1. **De-emphasized foreground** → switch text from `text` to `fg-muted`
   (`#4B4840`). This is the warm muted gray already in the system; it preserves
   editorial warmth without a color shift.
2. **De-emphasized surface** → reduce the opacity of foreground content on the
   existing cream background. Opacity scale: 100% / 70% / 50% / 30%. Never
   introduce a darker or lighter background token for a state.

Concrete applications:

- **Loading:** a screen that waits shows a shape, never a line of loading text
  (MEH-3068, Sapir 23/12/2026; guard: `LoadingTextGuard`). Known shape → a
  skeleton of the same size (`components/Skeleton.jsx`: one grey, a 15% tint of
  `fg-muted`; one 1.8s pulse; no `loading-bg-*` token). Unknown shape →
  `BrandLoader`. Nothing shows for the first 300–400 ms, so a fast load has no
  flash. A placeholder that replaces one already on the screen goes under
  `loader-instant`, which skips that wait. The words stay for screen readers.
  One exception (Sapir 27/12/2026): a loader in view for more than 6 seconds
  brings a toast, "עדיין טוען. בחיבור איטי זה יכול לקחת עוד רגע.", which leaves
  with the loader. A pressed button that shows only its spinner says after the
  same 6 seconds "הפעולה עדיין מתבצעת. כדאי להשאיר את הדף פתוח.". Every shared
  loader and button does it by itself (`lib/slow-loading.js`); a hand-made
  loader puts `watch` on one of its `SkeletonBlock`s. Strips and maps the page
  can do without stay quiet (guard and list: `LoadingGuard`).
- **Long work (tens of seconds: reading a menu or a site):** `ui/LongWaitNote`
  by the button while it runs, "זה יכול לקחת עד דקה. כדאי להשאיר את הדף
  פתוח.", and only where the reading is really cut by a minute. Count what is
  known ("קוראים חלק 2 מתוך 3…", "מעלה תמונה 2 מתוך 5…"). No percent and no
  "כמעט סיימנו" where the server answers once, at the end (Sapir 27/12/2026).
  One placeholder per wait: it has the size of what replaces it and is replaced
  once, by the content. Never a page's grey shape, then a component's own, then
  the rows (27/12/2026).
- **Vacation / unavailable:** background stays cream; text = `fg-muted`. The
  vacation banner is **not** amber and **not** slate — it recedes via
  `fg-muted`, it does not recolor.
- **Disabled button:** the same button at `opacity-50`. No `disabled-bg-*` token.
- **Empty state:** content at 50% opacity on cream.

## Shapes

Corners are softly rounded, never pill-shaped on non-action rectangles.
**Buttons (actions) are `rounded-full`** — `frontend/components/ui/Button.jsx`
is the canonical action radius (ruling "⚖️ 03/11", MEH-1687 E). A link that is an
action takes its classes from `buttonLook()` (`components/ui/button-look.js`), never
its own. Equal choices, such as the ways to import products, are all outlined next
to the one filled action, and fill their row on a phone (Sapir 23/12/2026). Inputs use
`rounded.sm` (8px); cards use `rounded.lg` (16px) — `rounded.md` (12px) is the
in-between for smaller cards; modals use `rounded.xl` (20px). **No
`rounded-full` on non-action rectangles** (cards, inputs, containers) — beyond
actions, full rounding is reserved for genuinely circular elements (avatars,
icon buttons).

**The top of a window (Sapir, 1/1/2027).** `components/ui/WindowHead.jsx` draws the title
and the X of a dialog or a sheet on one line, both on the edges of the text under them.
A short window with one question and one button is centred, all of it (`centered`, like
the sign-in prompt); a window to choose or fill in starts at the start. A second action
under a full-width button stands in its middle. `HandPlacedClose.test.js` holds the
windows that still place their own X, and `e2e/_window-place-check.mjs` measures the
windows at night. A video and a photo at full size share one dark screen; nothing stands
over the video (YouTube's terms).

**Which control for a choice (Sapir, 1/1/2027).** The kind of question decides, and one
question uses one kind:
- **Tiles**, up to eight answers that have an icon on the site: `ui/PillChoice.jsx`
  `layout="tiles"` for one, `ui/ToggleChips.jsx` `tiles` for several.
- **Pills**, up to eight answers of a word or two with no icon: the same two parts
  (`filled` with a ✓ for several).
- **Dropdown** (`ui/Select.jsx`), only a long list, or a row that repeats many times.
- **Rows with a box** (`FilterOption.jsx`), a filter panel, long names, or a choice with an
  ⓘ. A plain checkbox (`ui/Checkbox.jsx`): consent, a form, an add-on with a price.

The answers of a list with icons, their names and their icons are in one place,
`lib/choice-lists.js`, or `lib/owner-choice-lists.js` when only a business answers; a screen takes them with `useChoices(LIST)`. `ChoiceLists.test.js`
fails on a value with no name or no icon, and `ChoiceTileOwner.test.js` on a question or a
dropdown, outside admin, that is not listed there with its reason.

**One radius per surface kind (MEH-3091, 13/11/2026).** A content card or
panel (bordered, or a tinted `bg-background-alt` box) is `rounded-lg`; a small
row, and a box that opens over the page (`ui/floating-panel.js`, `FloatingPanelGuard`), is `rounded-md`; a discovery chip is a pill (below); a field is `rounded-sm`; a dialog, a sheet and
large media are `rounded-xl`, and a bottom sheet rounds its top only
(`rounded-t-xl`). ProducerCard and the listing cards are `rounded-xl`
(`components/ui/cardSurface.js`, Sapir 15/12/2026). `rounded-2xl` / `rounded-3xl` are not on the token scale and are
banned. `CardRadiusGuard.test.js` enforces both halves.

**The white box is `<Card>` (MEH-4467, 24/12/2026).** `components/ui/Card.jsx` owns
the static panel: `bg-surface`, a `border` hairline, `rounded-lg`, padding 16, 20 or
24px. `tone="highlight"` (green border) marks the one card to act on, at most one on a
screen. Its title is `<Heading level={2} size={3}>`, 18px bold. A hand-written copy
fails `design-system/no-html-card`.

**A screen does not draw a button (MEH-4821, 1/1/2027).** Outside `components/ui/`, a
thing people press (`Pressable`, `IconButton`, `Link`, `ExternalLink`, `label`) gets no
ground, frame or shadow of its own. It comes from `Button`, `PillChoice`, `ToggleChips`
or `buttonLook()` / `cardSurface()`; a look that is missing is added in `components/ui/`,
once. `design-system/no-hand-look` counts the old ones, and the count only goes down.

**A page's main search field is round too** (Sapir, 27/12/2026): `<Input pill>`, 48px,
white, with a green magnifier, like the site search in the header (`/help`). It keeps
the `border-control` edge, because a person types into it. Other fields stay `rounded-sm`.

**Discovery chips (Sapir's card, 22/12/2026, MEH-3080).** "סינון", the city, the
categories and the services, on the home page, the business list, the map,
events and group buys, are one low pill: `rounded-full`, 38px to see and 44px to
tap (an `::after` reaches past the border), the shape of the search field above
them. A chip is an action, so it follows the button radius. **Selected is always
solid `primary` with white text**, for a category, a service and "הכל" alike, the
same green as a chosen option in the filter panel; a selected category or service
swaps its glyph for a ✓ (WCAG 1.4.1). The category's own colour stays on the glyph
of an unselected chip and on the map pin. One home:
`frontend/components/ui/discovery-chip.js`. The way to the other view of a list
("לוח שנה", then "רשימה") is one chip like them, at every width, fixed at the end of
the row while the kinds scroll beside it; there is no two-way switch (Sapir, 28/12/2026). Controls that stand
in one row share one height; `screenChecks` warns on the captured pages of a screen
PR when they do not.

**What stands on the row and what is in "סינון" (Sapir, 26/12/2026).** The row
under the header answers one question, "which kind?": the category of a business or
an event, the status of a group buy, the kind of a surprise bag. It is the same
`ChipScrollRow` on every list, at every width, with an icon on each kind, and it
stays on screen while the list scrolls. Everything else (when, diet, kosher)
is in "סינון". The order is not a filter: "מיון" stands above the list, beside the
button that changes the view, and scrolls away with it (Sapir, 31/12/2026). A choice is never in both. A page with nothing left for "סינון" has
no such button (group buys), and a row with one kind is not drawn. The city is a
button that opens the city window, never a text field on the page.

**Every list has the same four controls (Sapir, 31/12/2026).** City, "סינון",
"מיון" and the view button. `frontend/lib/list-pages.js` names every list page and,
for a control it lacks, why. `ListPages.test.js` fails on a list page that is not
there, and `e2e/flows/106-list-pages-same-controls.spec.ts` opens the pages at phone
width and looks for each control.

**City, search and "סינון" are one box, the same on every list (Sapir, 26/12/2026).**
`DiscoverySearchBar` is the only place that draws them: under the title on home, in
the header on every other list and on the map, at every width. A page registers its
city and its panel (`frontend/lib/mobile-discovery-toolbar.ts`) and draws no button of
its own; `discovery-bar-guard.sh` fails one that does. From 1024px the panel opens
under the box, below that it is a bottom sheet. Words with no room are left out
whole ("חיפוש" instead of the sentence, then the magnifier alone), never cut.
A shop with 12 products or more has the same button, without a city (Sapir, 30/12/2026): the
page registers `onOpen`, and the panel (`components/public/ProductPriceFilter.jsx`) sorts and
filters its products by price. No second row above the products. In a search the same panel also
sorts the found products ("מיון מוצרים"); businesses are never ranked by price.

**From 768px the header has "גלו" and "מפה" beside the logo (Sapir, 31/12/2026).** They
had left it on 11/12 with nobody noticing, so the buttons every visitor must have are
one list, `REQUIRED_NAV` in `frontend/lib/nav-registry.js`: its comment says what checks
it and what removing one takes. On a tablet the logo is the flower alone, for room. On
home the search opens at 48rem under the title and narrows to its place in the header
before it gets there.

**The phone's top row and bottom bar are one family (Sapir, 28/12/2026).** Below md
both are built from one component, `FloatingShape` in `ui/FloatingShadow.jsx`: a long
white shape and a round one 8px from it, no border, the same shadow, quiet icons and
small swell under a finger. At the bottom that is the pages and the cart; at the top,
city, search and filters, and the assistant. A round button that floats alone on a phone
(back to top, near me, the map's key) is the same shape. The page passes behind them and fades into
cream (`.floating-fade-*` in `globals.css`, a plain gradient, never a blur: MEH-4161);
a pinned category row under the search sits on the same fade, which ends 16px below the
chips, so a photo is never sharp behind them. On a page with section
tabs, and before home's own search is pinned, the row has no fade. The city has one width, so the
search beside it stays put when the city changes, and on a phone no line parts them. The row's height (44px), the green city and the
logo stay its own. From md the bar is a solid full-width one, with the same edge (MEH-4821):
no line under it, a 16px fade instead, and a row stuck under it (`.floating-fade-under-md`)
is as wide as the screen and carries the fade itself.
`e2e/flows/102-top-bottom-bars-match.spec.ts` compares the two bars on the page and
lists what differs on purpose.

**One place per button, on every page (Sapir, 29/12/2026).**
- The assistant opens from the top bar, beside the search, at every width; from 1280px
  the word "עוזרת" stands beside its icon. It never floats: a floating button covered
  the sign-up button while scrolling. On home on a phone it sits in the green band.
- Share stands beside the heart on the cover of a business, recipe, event and workshop
  (`EntityCover`).
- A button that cancels, leaves or stops is red, on a page opened from an email too
  (`StatusPage` `primary.danger`).
- Delete never stands beside a daily control: a list's rare actions are behind the ⋮
  (`AdminRowMenu touch`), and a row taken off a list that is not saved yet leaves
  "ביטול" in its place (`ui/RemovedRow`).
- A long form is saved from where you stand: after the first change `SubmitCancelRow`
  floats at the bottom with the save alone, and at the end of the form "ביטול" is back.
- In the owner's lists the create button ends the title's row (`ui/PageHeader`), and
  goes under the title when a phone has no room; "עריכה" and the ⋮ end each item's row.

**Fields look the same everywhere (MEH-3092, 13/11/2026).** Every bordered
`input` / `textarea` / `select` — the shared `ui/Input.jsx` included — is
`rounded-sm` and carries `focus-ring` (or an explicit focus-visible ring), so no
browser draws its own outline. `FieldLookGuard.test.js` enforces it.

**One field per kind of answer (MEH-4821, Sapir 1/1/2027).** An email is
`ui/EmailField.jsx` and a phone is `ui/PhoneField.jsx`: each owns its label, side,
keypad and error text, and has no example inside the field (the error shows one). A
page passes `label` only when it says whose address it is, and `error` only for a text
of its own. `ui/Input.jsx` does the same for the side and keypad of a number.
`FieldTypeOwner.test.js` enforces it.

**No off-scale radius (MEH-1687 phase 5, 06/11/2026).** Radius is a scale step,
never `rounded-[Npx]`. The 140 off-scale sites (107 of them 10px) were placed by
the rule above: buttons and primary/outline link-actions → `rounded-full`;
inputs, selects, textareas → `rounded-sm`; everything else → the nearest step,
ties up (10→`md`, 14→`lg`, 18→`xl`, 6/9→`sm`, 4/5→`rounded`).
`RadiusTokenCodemod.test.js` blocks a new one.

**Actions are the shared `<Button>` (MEH-1687 phase 6, 06/11/2026).** A filled
primary, destructive or outlined action is `components/ui/Button.jsx`
(`variant="primary" | "danger" | "outlined"`, `size="sm" | "md" | "lg"`), never a
hand-styled `<button>`; layout classes (`w-full`, `flex-1`, margins) go in
`className`. `ButtonPrimitiveGuard.test.js` ratchets the hand-styled remainder.

**The quiet button is white with a thin line (Sapir 1/1/2027; beige from 29/12/2026
looked ugly to her, and the green outline before it crowded the page).**
`variant="outlined"`: dark words (17:1) beside the one filled green button. The class
`.quiet-fill` (`globals.css`) gives both the fill (`button-quiet`) and the line
(`button-edge`), on every ground; at night the fill is one lighter tone. A pill that cannot take `buttonLook()` wears `quiet-fill text-text border
border-transparent`. The red `dangerOutlined`, the round contact icons, `ShowMore`
and the sign-in buttons keep their own look. Guard: `ButtonQuietFill.test.js`.

**Press, working, saved (Sapir 23/12/2026).** Every `<Button>`, and every link
that takes `buttonLook`, shrinks to 97% while pressed (`.press` in
`globals.css`); under reduced motion it does not. While it works, the logo's
five seeds light up in turn (`ButtonSpinner.jsx`), in the button's colour, and
cover the label, which keeps its place unseen, so the button does not change
width; a long job that has something to tell ("קוראים את התפריט…") passes
`loadingText`, seen beside the seeds. After a save, `saved` + `savedText`
shows a check and "נשמר" in a width held from the start. A working or
just-saved button is not dimmed: `opacity-50` means disabled and nothing else.
When one state holds several buttons (a row, a list), each takes `busy={busy}`,
not `disabled={busy}`: they all stop taking presses and only the pressed one
shows the seeds. A press that opens a question shows none: the question's own
button does. `Pressable`, `IconButton` and `ShowMore` do the same, over their
own look; on `GoogleButton` the seeds come with `loading`, and `busy` only greys
it while another sign-in runs. A switch that flips under the finger (the heart,
the star) shows the press by itself. `ButtonRowGuard` fails any button,
a raw `<button>` too, that only greys while it works.
Nine of the owner's edit cards save with `edit/cards/CardSaveButton.jsx`;
a card that still writes its own save button moves to it when it is next edited.

**Selects carry the site's arrow (Sapir 23/12/2026).** `ui/Select` draws a green
chevron at the logical end (`.select-caret`, one drawing per theme) in place of
the browser's, which differs between iPhone, Android and desktop.

**Every action is a pill, on every element (MEH-3058, 13/11/2026).** A `<Link>` or
`<a>` that looks like an action (green fill + white text, or the quiet beige) is
`rounded-full` too (`<Button>` has no `href` yet). Secondary actions next to a
primary one (copy link, email) are quiet beige pills, not cards.
A link shown on screen is copied by the icon alone, at the end of its own box
(`ui/CopyLine.jsx`, Sapir 30/12/2026). The word stays when what is copied is not on
screen (a ready message), or when copying is the only thing to do there.
`ActionShapeGuard.test.js` reds a new off-shape action written as a class string on `<button>`, `<Link>`
or `<a>` (classes kept in a const or `cn()` are not seen) and ratchets the existing ones (shrink only).
A quiet button (grey hairline or a tint around one short line) is an action too, in the
admin and the owner dashboard as well: `<Button variant="outlined" size="sm">`, or
`buttonLook("outlined", "sm")` on a link (26/12/2026). Tiles and full-width rows are not buttons.

**Two buttons, or a button and a link (MEH-4821, Sapir 1/1/2027).** Two answers to one
question ("שמירה" / "ביטול", "כן" / "לא") are two buttons of one size, as below. A side road
or a way out of a full-page message ("החלפת חשבון", "חזרה לדף הבית") is a link under the
one button: `exit` on `components/StatusPage.jsx`, where `secondary` is for a second
answer. `StatusPageExit.test.js` lists each page that has two answers.

**Actions in a row are one width (MEH-4606, 11/12/2026).** Two or more actions
under a panel or form sit in `components/ui/ActionRow.jsx`: on a phone each takes
the full width, one under the other; from `sm` they sit side by side and every
button is as wide as the widest label. A list of on/off items with a switch
(the add-ons "במלאי" switches) is an even grid of tiles (`grid-cols-2`, three
from `sm`), each tile `rounded-md` with its switch at the inline end, not a wrap
of chips as wide as their names. Sapir's 11/12 screenshot of "תוספות ושינויים
במנות" showed both problems on one screen. Since 24/12/2026 (Sapir) it is the default for the whole site, dialogs included, and
`__tests__/ButtonRowGuard.test.js` reads every row of two or more buttons (its
header lists what it cannot see):
- **Width shows no preference, style does.** Equal width; the wanted action is
  filled (green, or red when it deletes, cancels or stops something), the rest
  are quieter: outlined, or a tint or no edge for a third, smaller choice. At most one filled button per row (the guard counts them, 24/12): "דחייה" next to "אישור" is outlined.
- **On an empty screen the button names what it shows** ("כל בתי העסק"), not what
  it erases ("ניקוי הסינון"), and does show it all (Sapir 30/12/2026;
  `FilterWordingParity.test.jsx`). Beside filters that are on, "ניקוי הכול" stays.
- **The action first, the way out after it.** "ביטול", "חזרה", "לא, להשאיר" is
  last and outlined; the few exceptions are in the guard's `ON_PURPOSE` list. In a question before an action (`useAskFirst`) the way out always
  reads "חזרה": next to "יקבלו מייל על הביטול", a "ביטול" button read as the harm.
- **The label says what happens** ("מחיקת המתכון"), not "כן" or "אישור".
Rows that keep their own layout are in the guard's `OWN_LAYOUT` list with the
reason: the small tools beside one row of a list, back/next around a label, a
sheet's stuck footer, a wrapping row that also holds fields or links.

**Ask before what cannot be taken back (Sapir 24/12/2026, MEH-4467).** An action
that cannot be undone (a delete, "לא הגיע", a link that stops working for whoever
holds it) asks once first, through `components/ui/use-ask-first.jsx`. The title is the
question, with the name of the thing; the body says what happens to whom; the
button names the action ("מחיקת המתכון"), never "כן" or "אישור" (the guard fails a label that is only "אישור"). A
dangerous button may sit next to a daily one only because it asks first. While
the action runs its button is loading; if it fails, the error is a toast,
because a line on the page behind can be off a phone's screen. The action comes
first and "חזרה" after it, both one width; red only when something is deleted,
removed or stopped (a new link in place of the old one is not red), and the focus starts on "חזרה". A delete that can be taken
back does not ask (Apple HIG "Alerts"): the row goes at once, and "ביטול המחיקה"
in the toast brings it back for 8 s. `lib/use-undo-rows.js` does it for a list of
rows (recipes, events, workshops), `lib/use-undo-delete.js` for anything else
(the products list, which also keeps its short question from before). An
event or a workshop still ahead that takes sign-ups on the site asks first, because
deleting it mails whoever signed up (`deleteMayMail`, `lib/owner-lists.js`). The browser's own grey box
(`alert`, `confirm`, `prompt`) is a lint error (`no-alert`); the one exception
is `hooks/useUnsavedGuard.js`, which needs its answer inside the click.

_As-of 03/11: the front-matter `button-primary` binding still reads
`{rounded.sm}`, because the token scale has no `full` step. Adding one changes
`frontend/tailwind.tokens.json` (the design-token drift gate re-exports it), so
it belongs to a code PR, not to this docs-only one. Until then this paragraph
and `ui/Button.jsx` are the action-radius rule._

## Components

Components are composed from the tokens above; see the `components` block in the
front matter for the normative token bindings.

To see the most used shared parts in every state (error, disabled, loading, dark,
phone, English): `npm run storybook` in `frontend/`. The states are in
`frontend/stories/`; a new state of a part gets a line there, and
`StoriesRender.test.jsx` draws them all on every PR.

A page builds from the shared owner in `frontend/components/ui/`, never from a
raw basic element. ESLint marks a raw `<button>`, `<select>`, `<textarea>`,
checkbox, radio, `<h1>`–`<h3>` or `<a>` outside `ui/`, a field whose only name
is its placeholder, and a read-only or always-disabled field (MEH-3829, modelled
on Atlassian's design-system lint rules); `npm run lint:ratchet` lets each
count only go down. The owner table is `frontend/components/CLAUDE.md`.

- **Buttons:** `button-primary` is forest green (`primary`) with white
  (`surface`) text, `rounded-full` (see Shapes), `label-md` type. Hover goes **darker**
  (`primary-dark`), never lighter and never with a shadow.
- **Cards (ProducerCard et al.):** white `surface` on cream, no hairline and no
  rule inside (15/12/2026), `rounded-xl`, 16px desktop padding. The
  photo is tall (25:27 on a phone, square from `sm`) and the same size on every
  card: no wide or "featured" card in a list, and no view switch (Sapir
  23/12/2026). Every text line has a fixed place: the name and
  what the business makes share three lines (the name takes one or two, the
  description the rest; the category when it only repeats a fact: "Six text
  lines" below), where it is (with the category
  first from `sm`; the category truncates, the city keeps its room), how it is
  received, the order status. Captions and metadata use the `muted`
  foreground (`card-caption`). Loading uses `card-skeleton`: bars in a 15%
  tint of `fg-muted` ("Loading" below), never a solid gray block. While a card's photo
  loads, its box shows a blurred small copy of that same photo (our 320px R2
  copy, `previewPhotoUrl` in `lib/cloudinary.js`, drawn through the image
  optimizer at 32 CSS px, about 1 KB, MEH-4088), removed once the photo is
  in (Sapir 15/12/2026, Wolt/Airbnb pattern). It is the photo arriving, not a
  decoration, so the "no blurred backgrounds" rule below does not apply to it.
  - **Hover (shipped spec — LOCKED):** name → `text-primary` · border →
    `border-primary` · image scale 1.02. **NO gold underline** — the
    `after:bg-accent` underline is a **nav-only** active indicator, deliberately
    not on the card (Sapir, v4). The v4 mock showed it on name-hover; it was
    intentionally not shipped. A future re-port must not reintroduce it.
  - **Place (Sapir 23/12/2026; replaces MEH-2440's city above the name):** the
    city and the distance sit in the muted `text-xs` line under the description. No
    city and no distance → no place line on a phone.
  - **No photo (26/12/2026; replaces MEH-2440's name plate, which wrote the
    business name a second time right above the title):** the category's icon
    (`resolveCategoryGlyph`, 56px / 80px sm+, `primary` at 45%) in the middle of
    a `background-alt` fill, with the seed in the start-top corner. An unknown
    category gets the seed alone. With a logo (MEH-3894, Sapir 26/11/2026) the
    logo stands in the middle instead (80px circle, `contain`), no icon, no seed.
  - **Badges on the photo, one line (MEH-3508, Sapir 20/11/2026):** the badge
    row (max 2 + "+N") sits bottom-start on the photo and never wraps. An offer,
    or a tier-4 TrustBadge, is its first pill and takes one of the two places
    (Sapir 28/12). Nothing to show →
    no strip, no row. The "+N" panel and badge tooltips avoid the strip, so
    they open above it, over the photo. (MEH-3321, 15/11, had moved the whole
    row into the body; it added rows to the card and was reversed.)
  - **Fact lines (MEH-3508; MEH-4222; signs: Sapir 26/12/2026):** under a thin
    divider, first "איך מקבלים" — the map card's facts
    (`lib/fulfillment-tags.js`) on one line after one 14px bold glyph, with "·"
    between them (28/12; "בתיאום מראש" is said only when the
    business chose it: nothing declared, nothing said), in `text`: green stays for "הזמנה במהמקור" and for an open status. The fee
    is on the delivery word (`components/CardFulfillmentLine.jsx`).
    Then how to order: "הזמנה במהמקור" in `primary`, bold, with a bag, for a
    business that takes site orders; otherwise "הזמנה באתר העסק" in
    muted text. "הזמנה בוואטסאפ" is said on the business page only (26/12/2026). (Sapir:
    "אני רוצה שיזמינו באתר"; every business can switch it on for free, so
    ADR-042 holds.) What is open now and the offer are on the photo ("Business
    cards are one size"). Left the card on 26/12/2026 (Sapir: a line stays only if it helps
    a visitor choose): "נשמר N פעמים", the count of one or two reviews, and the
    quantity price for a business buyer. The card's badges leave out "חדש" and
    "משלוח" (`CARD_HIDDEN_BADGES`, `lib/badges.js`). No pills in the body
    except TrustBadge.
  - **No photo plate, history:** the name plate of MEH-2440 replaced the MEH-643 leaf glyph + wordmark on
    `green-50`, which read as a template when most cards had no photo.
    **MEH-2833:** plus one `Seed` (≈70×105, rotated −36°, cropped in a
    top corner) in `seedColorFor(producer.id)` — the business keeps "its"
    colour. **MEH-2844:** wherever a control sits in a top corner (the card
    heart, the recipe page's share/save), the seed takes the opposite
    (start-top) corner; a seed never sits under or against a control. The same fill + seed replaces every leaf placeholder for a missing
    recipe/product/event image; image-only slots (no name) get the seed alone.
- **Inputs:** white `surface`, `text` foreground, `control` edge, 8px
  radius. Dividers use the `border` token.
- **Price tags:** `text`, with `label-md`. **Premium accents:** `accent`
  gold, used sparingly. The save/like ("heart") affordance is **green or gold, never a red
  fill** (BRAND.md §3; red is for errors and destructive actions).
- **Map near-me button (`NearMePill`, MEH-1194):** a 44px round button at the map's end
  corner on a phone, the shared `FloatingShape` with a crosshair and no words. It rides the
  edge of the sheet; the map's key ("?") stands one step above it.
- **Producer hero gallery (`ImageGallery`, MEH-1047 — imaged state):** editorial
  grid adaptation of the Airbnb listing pattern. **Desktop (md+):** hero cell at
  **inline-start** (~62%) + a tall stacked secondary column, `gap-2` (8px),
  `rounded-xl` (20px), `border-accent/30` gold hairline, `max-h ~460px`. Densities:
  **4+** = hero + `images[1]`/`images[2]` with a single **"כל התמונות (N)"** gold
  (`accent`) pill on the bottom stacked cell (N = total, `Images` Phosphor glyph);
  **3** = same grid; **2** = hero + one tall companion (no pill); **1** = the
  full-width banner (unchanged). **Mobile (375px):** single swipeable image +
  counter chip (1/N, `.numeric`-isolated, bottom-end) + a thin **gold progress bar**
  (`accent` fill, replaces dots); tap opens the lightbox. **FavoriteButton** stays
  pinned **top-end** (`end-3`) as a single shared overlay across both layouts; the
  start corner (`start-3`) holds the back arrow.
  First image is eager (`priority`); the rest are lazy. Imageless state = the
  Tinted Masthead (MEH-815, unchanged). RTL logical props only.
- **Organizer cover — all photos (`GalleryViewAllButton`, MEH-3341):** the
  organizer page keeps `images[0]` as its cover; with **2+** photos the same gold
  "כל התמונות (N)" pill sits in the cover's bottom inline-END corner (the avatar
  holds the start corner) and opens the shared `Lightbox`. **0** = no band (the avatar and share
  sit on a plain row), **1** = cover only — no pill in either.
- **Organizer contact = the business `ContactCard` (MEH-3459):** the organizer
  page renders the same card as the business page — the preferred channel as the
  big button, the others as the named circles. No ready-made questions: they
  live in the business page's own "שאלות נפוצות" section (MEH-3460), not the card. No card at all when the organizer filled no channel.
- **Which photo, everywhere (MEH-3894):** an item's own photo, else its
  business's first non-blank photo — picked in the API by `first_image`
  (`backend/app/services/producer_images.py`, held by
  `scripts/checks/first-image-guard.sh`) — else the surface's no-photo tile.
  Experiences follow it too (`owner_image_url`). A photo the browser cannot
  load drops to the same tile (`frontend/lib/use-image-loads.js` on the rows
  and covers drawn as a CSS background), never an empty box.
- **Event photo fallback, one pick per event (MEH-2546 · MEH-3459 · MEH-3892):**
  an event without its own photo shows `owner_image_url`, which the API picks
  once (`event_fallback_image`, `backend/app/services/producer_images.py`):
  one of the owner's non-cover photos, by the event's week, so a weekly
  event's dates take consecutive photos; the cover only when it is the only
  one; with none, a row shows the category tile and the event's own page opens on its title, no band. The row on
  the business and organizer pages, the `/events` list, the home card, the
  event page and its share preview all read that one value, so tapping a row
  never opens on another photo (production 08/12: the page picked from the
  gallery in the browser while the event page showed the cover). No owner
  initial on the owner's own page.
- **Producer detail — Quiet Direction v3 (MEH-1334, PR #1936 — ADOPTED; supersedes
  the stale sub-details in the surrounding pre-1334 blocks where they conflict):**
  the `/producer/[id]` editorial refresh. **Header = 4 groups:** [name + single
  ✓מאומתת seal] · [one-liner] · [meta block —
  **since MEH-2592 part ו (30/10/2026) one facts line + a status line + a tags
  row** (replaces MEH-2403's two-line block of 27/10): the facts line
  `producer-header-meta` is muted 14px "★ 4.8 · 12 ביקורות · [glyph] קטגוריה ·
  עיר · מאז 1998" — the rating anchor opens it **only when reviews exist**
  (at zero reviews the slot is empty — the MEH-1411/1746 "אין ביקורות עדיין"
  pill is retired, Sapir 30/10: Wolt / Booking / Airbnb show nothing there
  until a review exists), the primary category is a `<Link>` to its category page `/producers/<slug>` when that page exists, else `/producers?category=<id>` (MEH-4605, `categoryHref`)
  in `text-text` with the category's own **registry glyph + colour** before it
  (`lib/category-registry`, the same pair as its map pin; an unknown category
  gets no glyph), city, then "מאז"; the **status** stays alone on the next line
  (`producer-header-status-line` — Sapir's call: a longer tags row must never
  crowd it). Kosher is ONE outlined chip however many certificates it lists (up
  to 8 codes wrap inside it), last in the row of badges under the name
  (`producer-header-tags`, Sapir 28/12; until then a row of its own at the end); the gluten sentence stays plain text under
  all of it. Status tag since MEH-2596 (29/10/2026): dot + 10% tint of the
  status colour; text on its own tint is held by `ContrastMargin.test.js`:
  green text on a green tint is `primary-dark`, not `primary`]. The
  page's ONLY order status is that coloured tag on the status line — "פתוח
  להזמנות · עד {שעה}"=`primary`, closed / "ההזמנות סגורות עכשיו · נפתחות
  …"=`muted`; a business that takes orders on the site gets "הזמנה מראש ·
  שעות ההזמנות מ…"=`muted` instead of "ההזמנות סגורות"
  (`status-preorder`, MEH-3961). **The line renders only when it says something (MEH-4052, Sapir
  30/11):** a business with no order window that is not on vacation shows no
  status line at all (the old always-open "מקבל הזמנות" told the customer
  nothing; Wolt / Google Maps show a status only when it carries
  information). With a window, the status is decided from the page's render
  moment (`useNow`), so it is in the server HTML and never arrives after the
  paint (MEH-4452 follow-up; the reserved slot it replaced is gone). Vacation: "בחופשה · חוזרים ב־{תאריך}"=**`gold-deep`
  #654b0d** (7.2:1 on cream; the vacation banner was removed — the status
  owns the return date, "one home per fact"). Dropped from the header: premium
  chip, favorites count, TrustBadge, secondary-category chips,
  grass_fed/delivery chips, contact_name line (→ OwnerCard). **Quiet actions**
  שמירה·מעקב·שיתוף(lg+) beside the title (borderless icon+label, ≥44px);
  guests see them and get the login prompt; the intended action auto-completes
  after sign-in with scroll restore (`lib/pending-action.js`). **Mobile hero
  overlay = heart · share · bell** (`lg:hidden`; hidden in the owner's
  preview; MEH-1693 returned the heart, MEH-2671 put the group top-end).
  Every icon-only button on a photo shares one anatomy: a 32px white face
  inside a 44px hit area, text-ink icon, green only when on
  (`components/ui/overlay-icon-button.js`, MEH-3115); desktop hero clean.
  **Verified popover** (hero seal): locked dateless copy +
  link to `/about#verification`; mobile = bottom sheet with focus trap
  (`ui/Popover` `sheetOnMobile`). **Contact card:** one CTA + circular hairline icon
  row (the ready-made questions live in the page's own "שאלות נפוצות" section,
  MEH-3460); desktop phone tap reveals the number inline (dir=ltr pill, no dialing).
  **Location = one "הגעה ומיקום" section:** city-only address (MEH-829),
  collapsed neutral hours "היום · 9:00–17:00" (no green, no "פתוח", ranges
  `dir="ltr"`, expand → weekly table with font-weight-only today), Waze/Google
  **brand SVGs** (not mirrored, not recolored) on the standard deep links.
  **OwnerCard "מאחורי העסק":** data-gated — compact (single-letter `ui/Avatar` at
  inline-start + name; no town, the top of the page says it, 30/12/2026) is the live variant; bio/photo variants dormant
  until MEH-1335; hidden entirely without contact_name.
- **Producer trust strip (`ProducerHeader` + `ReviewExcerpt`, MEH-1048; since
  23/12/2026 the excerpt is off the business page and stays only on a rescue
  bag's page, Sapir, MEH-4467):** social
  proof beside the h1. A `green-50`/`accent` pill **`★ 4.8 · N ביקורות`** (Phosphor
  `Star`) links to the reviews section (`<a href="#reviews">` → `id="reviews"
  scroll-mt-24`); the rating decimal is `dir="ltr"` + `.numeric` (RTL flip guard).
  Below the tagline, one **review excerpt** (`Quotes` glyph in `accent`, italic
  `fg-muted`, `line-clamp-2`, ≤120 chars + `…`) — the most-recent review with text,
  also linking to `#reviews`. **Zero reviews → the whole strip is absent** (no
  "0 ביקורות"); a producer with only rating-only reviews shows the pill but no
  excerpt. Numerals stay Latin + bidi-isolated. RTL logical props only.
- **Business card on a phone (MEH-4467, Sapir 27/12/2026, "כרטיס אחד על
  התמונה"):** below `lg` the name, facts, next pickup and contact are ONE
  white card that covers the photo's last 44px (`-mt-11`, phones only). The logo
  (80px) stands on the card's top edge, at the start side (Sapir 28/12).
  It does not cover the photo on the owner's own page (her pencil is there) or
  with no photo (the masthead has the logo and name, never a badge: with a
  photo or without, all the badges are one row under it, Sapir 28/12).
  - Takes orders on the site: a clock line from the first free slot ("איסוף מחר,
    מ-08:00", `hooks/useNextHandover.js`; no slot, no line). 1–2 channels are
    bare 48px circles beside it; from 3 they are the icon row below.
    On a phone "להזמנה" is the floating pill alone, on screen from the start.
    From `lg` the floating button stands in the side column, under the assistant's
    box, never over the text (`sideColumnBar`, 30/12). No side column: the middle.
    The clock line has the look and the start edge of the facts above it, with
    no divider between them (Sapir 28/12).
  - Does not: the contact button, and the icon row under it.
  - The icon row, at every width (Sapir 28/12): known icons stand alone (44px to
    tap, the name in `aria-label` and on hover), three and the word "עוד" from five up.
    Names come back when "עוד" is open, or when a shown channel is not in
    `KNOWN_ICONS` (`ContactCard.jsx`: an order form, a table booking, a group).
  - The phone's photo is 60vw high (was 78vw), so that the products start on the
    first screen. Measured on the live businesses at 390×664, 28/12.
  - The description is cut after two lines with "עוד" at their end, only when
    text is really hidden (`BusinessTagline.jsx`, Sapir 28/12).
- **Business page from `md` (MEH-4467, Sapir 28/12/2026, "שם על תמונה
  רחבה"):** the same DOM. The photo is as wide as the screen; the logo (100px)
  and the name stand on it, over a black shade that is part of the text block, so
  the name stays at 4.1:1 or more even on a plain white photo (large text needs
  3:1). All other text is in the strip under it: on the photo it hid the picture
  (Sapir 28/12). A business that takes orders on the site has "להזמנה" as the
  one filled button of the contact column, with its channels as circles or icons
  under it ("אני מעדיפה שהפעולה הראשית תהיה להזמין באתר שלי", Sapir 28/12; it
  replaces the same day's "no button from tablet up"). Heart, share and bell are circles on the
  photo at every width.
  - The text under the name, by importance, at every width (Sapir 28/12), 12px
    before the third group: (1) one row of tags, the badges and then the kosher
    chip; (2) the description, the rating and the facts; (3) when the order is
    handed over: status, offer, the clock line. The "N days ahead" line shows
    only without a clock line, whose first slot is already that far ahead.
  - A name over 32 letters goes one size down by itself (`PageTitle`); on the
    photo it takes two lines at most. On a phone a badge uses its short label.
  - "מוצרים" is not a visible heading right under its own tab (`sr-only`).
- **Business page order (MEH-4467, Sapir 23/12/2026):** photo → name → facts →
  contact → section nav (sticky) → products + questions → "משלוח, שעות
  והגעה" → אודות → reviews → events, group buys, bags, recipes. The practical
  facts are one flat list of rows, with no frame around it or inside it (`BusinessInfo.jsx`, `ui/InfoDisclosureRow.jsx`): on a
  phone a row says its short answer and opens on a tap, from `lg` it is open.
- **Producer section anchor-nav (`SectionAnchorNav`, MEH-1207 — replaces the
  MEH-1168 P2 tab bar):** the section nav on
  `/producer/[id]`, at every width since MEH-4547 (Sapir 10/12; it was
  mobile-only until then, and since 23/12 the desktop sidebar sticks below the header) — a sticky, horizontally scrolling row of pills styled like the
  discovery chips were until 22/12/2026 (`rounded-md` · `px-4 py-2.5` · `text-sm` · border; active
  = solid `bg-state-selected` + white, Phosphor glyph in fill weight), for products · delivery and hours ·
  about · reviews
  (`Package`/`Truck`/`Info`/`ChatCircleText`). A pill renders only when its
  section renders (gates: `producer/[id]/lib/section-nav.js`). It sticks at
  `top: var(--chrome-top)` — the header height Header.jsx measures live — so it
  stays visible below the header page-long. Pills are `<a href="#section-…">`;
  the landing offset is each section's own `scroll-margin-top`
  (`--chrome-top` + the bar's live height `--section-nav-h`), no JS offset math.
  The active pill follows the scroll (IntersectionObserver, `aria-current`);
  `prefers-reduced-motion` → instant jump. RTL logical props only.
  Optional `stickyTop` (default `var(--chrome-top, 82px)`).

### Home page — section rhythm (MEH-2441, Sapir 27/10)

- **Order:** [ADR-046](./decisions/ADR-046-home-section-order.md) holds it, section by
  section with the reason. "איך זה עובד" and the comparison teaser are **not** on home: `/about` carries the full
  comparison (MEH-841) and `/about/process` the real four steps.
- **One order on every viewport (MEH-2747, Sapir 6/11).** Phone and desktop
  render the same sections in the same order, and that order is the JSX order.
  Never reorder sections with CSS (`order-*`, `*-reverse`, `row-start-*`): it
  moves only the paint, so VoiceOver and the keyboard read a different page
  (WCAG 1.3.2 / 2.4.3). Guards: `__tests__/VisualOrderGuard.test.js` (static)
  and the 375 ↔ 1440 parity row in `e2e/flows/manual/home-01.spec.ts`.
- **Featured business ("היכרות")** = one block on the page's cream: a photo
  with a sand panel (`bg-background-alt`, `text-text`) joined to it (Sapir
  30/12/2026, on cards comparing layouts and three panel colours; until then a
  full-bleed green band whose photo and text stood apart). The page's one green
  band is now the closing call. h2 "היכרות" is a `SectionHeading`; the block
  has its own space above and below (`my-12 md:my-16`; none above right after
  "מה קורה" or the rescue bags, which end with their own) and the same side
  edges as the grid and the map (`md:px-4`). On a phone the photo is
  edge to edge at 4:3 (`IMAGE_RATIOS.featured`) with the panel right under it;
  from `md` they stand side by side (half and half, 7/5 from `lg`) with
  `rounded-2xl` corners, at least 520px tall, and the photo fills the panel's
  height. In the panel, in this order: the logo (`logo_url`, 60px round, 72px
  from `lg`, gone when there is none or it fails to load) beside the name
  (h3, 30/36px, `keep-all`) and the place line `city · category` → the
  business's `short_description` → up to three of its products with a photo, one
  full-width row each between thin lines (photo, name, price, each opening the
  business page; `home/HomeFeaturedProducts.jsx`; the server reads them with the
  page, `lib/featured-products-ssr.js`, so the block has its final height from
  the first paint, and a business picked for the visitor's place is shown only
  together with its products; no rows when none has a photo) → one 14px line on
  how to get the food (delivery, the pickup city, or both; no line when the
  business set neither) → "להכיר את {name}" as the green `primary` pill, full
  width on a phone and in the middle of the panel from `md` (Sapir
  30/12/2026). No sub-heading, no long description (the producer page owns
  the story). Missing photo or a failed load → a `primary-dark` tonal plate.
- **Category grid:** layout A — 2 large + 8 small on desktop, the phone rail
  unchanged (MEH-2412). Photos stay. The two large tiles are **ירקות** and
  **לחמים ואפייה** (growers are the core of "from the source"; bakeries are the
  largest share of the Wave 1 leads). Captions are the name only — no 01–10
  numerals.
- **On/off switch (MEH-3065):** every `role="switch"` draws its track from
  `components/ui/Switch.jsx` — `<Switch>` for a standalone toggle (44px tap
  target), `<SwitchTrack>` inside a row that is itself the switch button.
  One size (40×24, 16px knob); the knob moves by logical inset (`start-1` off →
  `end-1` on), never `translate-x`. Guard: `__tests__/SwitchGuard.test.js`.

## Action hierarchy

**Exactly one primary-styled action per viewport; new page actions enter as
tertiary by default and may be promoted only by explicit design decision.**

A "primary-styled action" is the filled/green CTA (`button-primary`,
`btn-whatsapp`) — the dominant call to action. On any screen, at any scroll
position, only one may be visible at a time; competing primaries flatten the
hierarchy and read as clutter. When a page grows a new action (an order button
in a section, a share affordance, a nav-out link), it enters as a **tertiary**
treatment (neutral outline / quiet link) unless a specific design decision
promotes it. Established on the producer detail page (MEH-1146): the single
primary is the contact card's CTA; the sticky bar mirrors it (never co-visible; it takes over once half the button is under the header, `lib/watch-in-reach.js`);
the delivery section's WhatsApp order button is tertiary; follow + share are
tertiary. Verified per-viewport, not just per-section.

### Screen order: a new part is placed on the whole screen, not at its end

A screen built one PR at a time collects parts in the order they were built
(the `/join/check` result, 23/12/2026: two signup buttons, eight equal cards,
the good news under them; Sapir: "נראה שהוא נזרק אחד אחרי השני ואין חשיבות
למיקום"). Before a PR adds a part to an existing screen:

1. List every part of the screen, the new one included, by what the person
   needs first, at phone width (a [priority
   guide](https://alistapart.com/article/priority-guides-a-content-first-alternative-to-wireframes/)).
2. Next to each part, write the question it answers. Two parts that answer one
   question become one. A part that answers none is not added, or goes.
3. Read the whole screen once more for anything said or offered twice (a
   sentence, a price, a button, a heading), the parts you did not touch
   included, and take one of the two out. Take out too what the person can do
   without: a greeting, a card with a number nobody acts on. Prices, limits,
   dates, conditions and what cannot be undone stay (27/12/2026).
4. Build in that order, and put it in the PR body on one line:
   `Screen order: 1 <part>: <question>; 2 …; said twice: <what, or none>; removed: <what, or none>`.
   A change that adds and moves nothing: `Screen order: n/a — <reason>`.

A page with a skeleton keeps this list in its file, `docs/page-skeletons/`:
change the skeleton first, then build (Sapir 30/12/2026). A page that gets a new
part and has none gets its file in the same PR.

`scripts/checks/whole-screen-guard.sh` fails a PR that changes a screen file
without that line, or a page's order without its skeleton (blocks since
31/12/2026).

The CI `Visual review` reads the line and the whole screen (item 15 of
`scripts/ci/visual-review.py`). It fails a PR for a repeated main action, a
part in the wrong place, or two parts that do one job.

### A public page shows the real thing: which skills run, and when

Applies to a new page a visitor browses, and to a changed one whose layout or
first screen moves. Why: on 24/12/2026 six live pages read as machine-made, and
none had a wrong colour or font. They explained in words and equal boxes.

1. **Before code**, write in the PR body what is true only of this page. If its
   title and nouns could be swapped and another feature could use it, the idea
   is not ready.
2. **On the first phone screenshots**, run `critique`. Then one of: `arrange`
   (equal boxes, no clear first element), `distill` (too much text), `bolder`
   (the real thing is there but small).
3. **`polish` last.** It refines; it does not rescue a weak idea. If the page is
   generic, go back to step 1.

`bolder` here means giving more room to what we already own (a real photo, a
real screen, the headline font). Its gradients, textures, decorative frames and
parallax are off-brand, whatever the skill's text suggests.

How it is checked: item 16 of the CI `Visual review` asks five questions about
each public page in the shots and writes a note on the PR when the page looks
generic. The note never blocks (Sapir, 24/12/2026).

Item 17 asks, on every screen PR and for states after a press too, whether the
title, text, details and buttons look like one screen. Also a note. Before
showing a screen for approval, ask it yourself with the old version out of
sight: next to a worse one, a half-fitting screen looks finished.

**Contact CTA: one calm look (MEH-2813, Sapir 28/12/2026 "הירוק הבהיר
הרגוע").** `buttonLook("contact", "lg")` through `components/ContactCtaVariants.jsx`,
read by the contact card, the sticky bar and the product sheet, so they cannot
drift: light green, dark green words, the icon in the colour of the words, for
WhatsApp too. The full green is kept for one thing, "להזמנה" on the site. The
fill is opaque, because on a phone the button floats over photos.
At night the tint follows the dark surface and the text uses `.contact-look`.

On the order page (`/order/[id]`) the business card's contact button is quiet
(`<PrimaryContactButton quiet>`): white, framed, full width, only the icon coloured.
Under it the other parts are rows of one look (`LIST_ROW`, `DisclosureRow look="row"`):
icon, words, an arrow at the end of a row that opens, a hairline between rows. That page has a filled main action of its own
(Sapir 25/12/2026, MEH-4467). What is about this order comes first (write to them,
a problem, the seller's details); "קבלת עדכונים" is about later, so it is
the last row (Sapir 30/12/2026).

### Chrome budget — at most one top + one bottom sticky layer (MEH-1202)

On any mobile viewport, at most **one** sticky top layer and **one** fixed
bottom layer may be visible at once. Stacked chrome eats the reading area and
reads as a rendering bug (the ghost-strip class). Rules:

- **Top:** the global `Header` bar is the top layer (on a phone the
  floating shapes of "The phone's top row and bottom bar are one family", 61px in
  all; from md the full-width bar with the logo lockup). A page-level sticky
  element (e.g. the `/producer` section tab bar) attaches directly *below* it
  and the two read as one unit — never a second free-floating top bar.
- **Bottom:** `StickyContactBar` and `BottomNav` must not co-stack. On
  `/producer/[id]` mobile the contact bar is the sole bottom layer and
  `BottomNav` is gated off by route (`isProducerDetail`, `lib/producer-route.js`).
  A business that takes site orders shows the bar as "להזמנה" with the contact
  as a round icon beside it (MEH-4001); still one bottom layer.
  Since MEH-3027 the contact bar takes the pill's shape in its place: a
  floating `rounded-full` CTA (14px sides, safe-area + 16px bottom; the bar
  itself has 24px sides from 360px up, MEH-4467), no full-width strip and no rating beside it — a
  small-radius rectangle flush to the bottom was clipped by iPhone's rounded
  screen corners, because `env(safe-area-inset-bottom)` is 0 without
  `viewport-fit=cover`.
  `BottomNav` is also off on `/admin/*` and `/producer/dashboard/*` (MEH-2431):
  both have their own tab nav, and the pill covered list rows at 375. On mobile
  the header there shows the account button (`HeaderAccountButton`, MEH-4821),
  which opens the same account sheet, and no cart.
  At the end of `BottomNav` the cart is a round button of its own, apart from
  the tabs (`BottomNavCart`, MEH-4821): white when empty, filled green with a
  count when a cart is saved, never with a word under it. It is the only round button at the bottom of a
  phone screen (the assistant opens from beside the search). The bar holds at
  most five places, the cart included.
- **Never hardcode a stacked-chrome offset in px/vh.** A sticky layer that sits
  below another measures the layer above at runtime. `Header` publishes its
  live height as the `--chrome-top` CSS var (ResizeObserver); downstream sticky
  chrome offsets off `var(--chrome-top, …)`, never a frozen `top-[82px]`.
  At the bottom edge the cookie banner does the same with `--cookie-banner-h`:
  a sticky bar stands on `var(--cookie-banner-h, 0px)`, so an unanswered banner
  never covers its button.
- **A fixed bar near the end of the body appears whole (10/12/2026).** Chrome
  can paint a half-parsed page, which drew the bottom nav with one tab and the
  cookie banner without its buttons, then moved them. Such a bar carries
  `data-parse-whole` and ends with `<span data-parse-end hidden />` as its
  last element; `globals.css` keeps it `display: none` until the marker is
  parsed. Guard: `__tests__/ParseWholeGuard.test.jsx`.
- **Person avatar (MEH-3069):** the signed-in person's circle is
  `components/ui/Avatar.jsx` — photo, else ONE initial from `avatarInitial()`
  (first code point, upper-cased, "?" when empty). Header 34px, BottomNav 24px,
  account sheet 40px (`tone="none"` inside its own ring), settings 64px.
  **Owner / host initial on public pages (MEH-3461)** uses the same component:
  the business row of every page about one thing (`OwnerRow`), `OwnerCard`,
  the `EventEntryRow` mark. `tone="soft"` (green-50 + primary letter) is that
  look; `letterClassName` sets the letter's type; a caller placing it
  `absolute` keeps its own position. Never hand-draw an initial circle.
  **Inside a control whose `aria-label` already names the person** (the
  BottomNav account tab) pass `decorative` (MEH-3539): the circle is
  `aria-hidden` and the letter is drawn by CSS from `data-initial`, so it is
  not text in the control. Same pixels.
  Guard: `__tests__/AvatarGuard.test.js`.

### One table of surfaces (MEH-4821, 2/1/2027)

A ground, a frame and a corner are picked together, by name, from
`components/ui/surface-look.js` (`ui/Box.jsx` draws it): tones such as `white`,
`cream`, `sand`, `green`, `warning`; corners `field` 8px, `row` 12px, `card` 16px.
No screen writes them itself: `DrawnByHand.test.js` reads every screen file;
an exception needs a reason and a month to look at it again. Other values with one owner (screen widths, 44px,
see-through green, the veil, the ring of a text link): `DesignRuleOwners.test.js`.

## Do's and Don'ts

- **Do** keep pure white (`surface`) only on top of the cream page — cards,
  modals, inputs. **Don't** use `#FFFFFF` as a page background.
- **Do** use `primary` as the single action colour and `accent` gold only for
  small labels and premium highlights, never a price. **Don't** use the seed colours for text, buttons, links or
  status — they live only in the seed shape (*Seed layer*, MEH-2833).
- **Do** express state with opacity-on-cream + `fg-muted`; errors, status chips and
  destructive buttons use `error`, `danger` and `warning`. **Don't** add another
  state colour without an ADR.
- **Do** meet "Contrast targets" (7 / 5.5 / 3.5), above the WCAG 2.1 AA floor.
  Keyboard-navigable, screen-reader-labelled (IS 5568). **Don't** ship `muted`
  or `fg-muted` text on white where it drops below 4.5:1.
- **Do** use Tailwind tokens (`text-primary`, not `text-[#2e6853]`). **Don't**
  hard-code hex values in JSX.
- **Don't** draw a coloured line down the side of a card, a row or a message
  (the start side is the right on /he): it is the first mark of a generated
  screen, and a colour with no words says nothing to whoever does not see it
  (27/12/2026). A state is `ui/StatePill`, a message is `ui/InlineMessage`. Two
  lines stay: a quote (`<blockquote>`, 2px, no fill behind it), and the neutral
  `border-border` line that ties fields to the choice above them. ESLint
  `design-system/no-side-stripe` counts new ones.
- **Don't** draw a label bubble by hand (30/12/2026): each got its own tint. The
  public site has one, `ui/Badge` `soft` (light green, dark green words): under a
  product's name (`public/LeadMark`, `public/MostOrderedMark`). When the label is
  a link it is `press`: the white and thin line of the chips in the list it opens.
  The kind under a title (`public/KindLine`) is an icon and a word, no bubble. One label on a product,
  at most. **A drawn line means "press me".** A word nobody can press has none:
  diet marks and what is in a bag are plain words, with an icon where there is
  one (Carbon does the same: only clickable tags get a line). A state that changes is `ui/StatePill`. ESLint
  `design-system/no-label-pill` counts new ones, of both kinds.
- **Do** capture the whole list after changing some of its rows, the older parts
  beside them too, and compare them (30/12/2026: the leading product kept its
  old frame above the new rows).
- **Don't** add gradient orbs, blurred/glass backgrounds, or hover shadow lift —
  all signal "app", the opposite of "magazine" (BRAND.md §3).
- **Don't** number blocks that aren't a sequence. "01 / 02 / 03" over benefit
  cards, values or section marks is the generic template tell; numerals stay
  only where they order something the reader follows (the 4 steps on
  `/about/process`, `/join`, the register wizard) (MEH-2439).
- **Don't** decorate with a bar: no short rule above or beside a heading, no
  coloured side bar on a quote (a `<blockquote>` has the 2px line above, or none). It is the generic template tell; type size,
  face and space mark the order (Sapir 27/12/2026). A thin line that carries
  meaning stays: the active nav item, a timeline, a reply under a review, form
  fields nested under a choice.
- **Don't** set Frank Ruhl Libre in `italic` or letter-space Hebrew. The font
  ships no italic face, so the browser fakes a slant; tracking pulls Hebrew
  letters apart. Emphasis in a headline = weight or the `accent` colour
  (MEH-2439). **Enforced since MEH-2487** by one rule in `app/globals.css`:
  under `[dir="rtl"]`, `.italic` / `<em>` / `<i>` render upright; only a
  `dir="ltr"` island (the Cormorant numerals, English) keeps its real italic.
  Write it as `[dir]` selectors, never `:dir(rtl)` — the CSS minifier rewrites
  `:dir()` into `:lang(he)`, which also straightens the `ltr` islands.
- **Don't** put a drawn or AI-made picture where people expect a photo of food,
  a product, a place or a person. With no photo the card shows its category
  glyph or its text form (27/12/2026).
- **Don't** put a dot that says "live" on something that does not change while
  the page is open. The green "new" dot is another thing: it marks what was
  added since the last visit (27/12/2026).
- **Do** end a page on the full brand green when it closes with a CTA band
  (`bg-primary text-background`, cream button `bg-background text-primary`,
  gold separators `text-gold-on-dark`). Small text on that green is
  `text-background` in full (5.75:1; `/90` is 4.99:1, under our 5.5 target), and the
  focus ring is `ring-gold-on-dark ring-offset-primary` (`ring-primary/40`
  disappears on green). **Don't** use mint `green-50` as a section band — it
  reads off-palette next to the cream (MEH-2439: `/about`, `/about/process`).
  When that green band is the **last** thing on the page, mark it
  `data-meets-footer` so it runs straight into the footer without the footer's
  64px cream top margin (MEH-2487, `/about/process`). `/about` is not marked:
  its contact form follows the green close. A page that **ends on a business
  call to action** uses the shared `components/ClosingCtaBand.jsx` (MEH-2824:
  `/join`, `/join/tools`, home, `/about/process`, `/about/for-businesses`) — it carries all of the above, plus the
  inverted mark and the auth-aware button. Don't hand-build another one.
- **Do** clamp a card's preview text with `line-clamp-N`, and show it at a
  breakpoint with `sm:[display:-webkit-box]`, never `sm:block`: line-clamp only
  works on `-webkit-box`, so `sm:block` silently lets the text wrap without
  limit. The producer card's description gets what the name leaves of three lines, 2 at
  most (and 80 chars + "…"; the owner can type 160) (MEH-2487).

- **Do** let the words of a button, tab, form label, heading or city name wrap
  on a phone; never cut them with "…". When there is no room even for that, hide
  the words whole and keep the icon with its `aria-label` (the phone search bar,
  `DiscoverySearchBar.jsx`). A business name on a card may take two lines and is never cut to one ("Six text lines" below).
  Guard: `e2e/flows/78-cut-labels-phone.spec.ts` (MEH-4778).

### State colours: two families, nothing more

**ADR-019 (§:40–48)** permanently rejected a `--slate` token (`#64748B`, the
"SaaS dashboard" neutral) and per-state background tokens (`loading-bg-brown`,
`vacation-bg-grey`): once one state shade exists, every component proposes
another. Two later ADRs opened exactly two doors:

**Error (ADR-026):** `error` (`#B3261E`, AA on cream) + its on-dark pair
`error-on-dark` (`#FCA5A5`, for `green-900` surfaces), for form and validation
error text. A further state colour needs a new ADR, never a token quietly added to
`tailwind.config.js`. The heart stays `text-primary` (PR #831).

**Status scales (ADR-038, 06/11/2026):** `danger-50…900` and `warning-50…900`
are tokens, at exactly Tailwind's `red` / `amber` values, so `red-N → danger-N` and
`amber-N → warning-N` was a pixel-identical codemod. Use them for status surfaces,
borders and destructive buttons; keep `error` for error text on cream. Success
stays `primary` / `green-*`. `yellow-N → warning-N` followed in MEH-3928 (a small
hue shift to amber; the before/after swatch sheet and contrast table are in the
PR), and so did `bg-gray-50`: `bg-background` for admin table heads (the
shade under the mouse: "Tables"), `hover:bg-background-alt` for button hovers (visible
on cream and on white). **Status chips, 09/12/2026 (MEH-4467, Sapir chose from a
mock):** "open / info" (an open group buy, a claimed draft, a merged request) is
the brand gold — `bg-gold-on-dark/30 text-gold-deep border-gold-on-dark` — not a
blue token, so ADR-019 stands. Neutral chips (cancelled, unknown, pending
review) are `bg-background-alt text-fg-muted border-border`; the producer
statuses keep three distinguishable warm neutrals (unknown `bg-background`, draft
`bg-background-alt`, inactive `bg-border`, MEH-2126). `orange-N → warning-N`. The
holiday hint card is one gold look for every holiday (it had a colour per holiday,
Chanuka in blue). What stays raw in `raw-color-baseline.txt` is fixed on purpose:
third-party marks (Google, WhatsApp, Facebook/Instagram, Apple), Leaflet and
canvas drawing, the seed art palette, map density colours, print CSS and the
error page that renders without the app CSS.

## S4 design tokens (MEH-136)

The S4 homepage assembly (MEH-639) consumes a small set of **additive** tokens.
Authoring is split by what the `@google/design.md` exporter can carry — it emits
only 6-digit-hex colors, spacing, and type; it silently drops `cubic-bezier`,
`ms` durations, `rgba`, and `transparent`.

**In the token pipeline (front matter → `tailwind.tokens.json`):**

- `surface-card` / `surface-floating` (`#FFFEFB`) — a faint warm-white one tonal
  step above pure `surface` (`#FFFFFF`), for cards and floating elements. Fits
  the flat, shadowless elevation language above.
- Semantic action aliases: `action-primary` (= `primary` `#2e6853`) and
  `action-primary-hover` (= `primary-dark` `#2E4A2E`). **No new green** — the
  hover **reuses the existing palette dark per ADR-019**. The S4 exploration's
  `#1F4C3C` was rejected to avoid a third green; `green-700` (`#2E4A2E`) is
  unchanged. This keeps the documented "hover goes darker (`primary-dark`)"
  rule intact while giving S4 a role-named alias to bind to.
- Semantic selected-state alias: `state-selected` (= `primary-dark` `#2E4A2E`).
  The single "selected/active" affordance across the design system — map markers
  (selected pin border, MEH-763) and the producer page's section nav. **No new green**
  — selection reuses the existing palette dark per ADR-019, same precedent as
  `action-primary-hover`. Components bind to this role name so a future tweak to
  the selected colour is one token edit, not a grep across `/map`.

  > **Filter chips no longer use it.** The category ring of MEH-1181-A (a
  > selected category chip in its own colour) was replaced on 22/12/2026 by one
  > look for every chip: "Discovery chips" above.
  >
  > - **"סינון · N" counts only what is not already on screen** (MEH-2500): the
  >   sheet-only attributes, i.e. the tag strip. A lit promoted chip sits beside
  >   the button, and counting it read as a filter hidden in the sheet.
  > - **Tag-strip rule:** a category chosen alone is shown by its chip only;
  >   the exit is the "כל" chip. Beside "נקו הכל" (two filters or more) the
  >   category is a removable tag too, since the button must not stand next to
  >   a filter nobody named (MEH-3080, 22/12/2026). `clearAll()` / "נקו הכל"
  >   clears **both** categories and attributes.
- Spacing `5xl` (96px) / `6xl` (128px) — editorial section rhythm above `4xl`.
- Headline fallback: every Frank Ruhl Libre stack
  (`headline-display`/`-lg`/`-md`) degrades to `"David Libre", Georgia, serif`.

**In the CSS utility layer (`frontend/app/globals.css`):**

The exporter cannot represent these, so they live as utility classes — a
utility layer, **not** a parallel `:root` token authority (MEH-686 removed the
hand-written `:root` vars). The `--color-*` / `--ink-*` variables of MEH-4350
are not a second authority either: a Tailwind plugin generates them from
`tailwind.tokens.json` and `theme-dark.tokens.json`, both generated from this
file, and nobody writes their values by hand (see "Dark mode palette"):

- Motion (in `tailwind.config.js`, so every prefix works): `duration-fast`
  (180ms: colour, opacity, a press), `duration-base` (420ms: a photo that grows
  on hover, a bar that fills), `duration-slow` (640ms) + `ease-quart`
  (`cubic-bezier(.25,1,.5,1)` — the same curve already used by `.scroll-hint`).
  A class with its own ms or curve fails `StateTokensGuard.test.js` (MEH-4821);
  the bottom bar keeps the timings of the recording it was copied from.
- **How a window opens (MEH-4467):** `.enter-sheet` (a phone sheet rises from
  the bottom edge, 280ms), `.enter-dialog` (a centred dialog grows from 0.96,
  200ms), `.enter-popover` (a bubble or a small panel grows from 0.97 out of
  its trigger, 150ms, with an `origin-*` class or an inline `transformOrigin`)
  and `.enter-scrim` (its backdrop fades). They take breakpoint prefixes
  (`enter-sheet md:enter-dialog`). Opening only; closing is instant. What
  people open many times a day (header search, user menu, row menus,
  suggestion lists) has no entrance.
- **A phone sheet with a drag handle follows the finger (MEH-4467):**
  `lib/use-drag-to-close.js` on the handle. A slow pull past 80px or a short
  quick flick down closes it; anything else settles back in 200ms. A handle
  line is drawn only where it works, and the visible close button stays.
- `.focus-ring` — a solid 2px `primary` ring behind a 2px white gap (MEH-3060; the
  older 40% ring was under 3:1 on cream).
- `.action-ghost` / `.action-ghost-on-dark` — transparent button whose
  border/text come from `text` (or `background` on dark surfaces).

No component is restyled in MEH-136; consumption is MEH-639 / MEH-602.

## Dialogs (MEH-3093)

Every modal (`aria-modal="true"`) keeps one contract: an accessible name
(`aria-label` / `aria-labelledby`), focus moves in, Tab stays inside and focus
returns to what opened it (`hooks/useDialogFocus.js`; mark the safe button
`data-autofocus`), and Escape closes it (each dialog owns its Escape rule, e.g.
not mid-request). `DialogContractGuard.test.js` enforces it.
Whatever covers the page on a phone also closes on the phone's Back
(`lib/use-back-closes.js`, MEH-4467): a dialog, a sheet, a panel over a dimmed
page. ESLint `structural/dialog-contract` refuses a file that has one without
it; it does not see a bottom panel with neither a dialog role nor a scrim, nor a
second overlay in a file whose first one has it.

**One shell (MEH-3096).** A centred modal is `components/ui/Dialog.jsx`:
`bg-black/40` scrim at `z-[9000]`, `rounded-xl` `bg-surface` panel (`sm` /
`md` / `lg` widths, `max-h-[90dvh]` scroll), the focus contract above, a body
scroll lock, backdrop + Escape dismiss unless `dismissible={false}` (pass it
while a request is in flight), and `as="form"` for a dialog that submits. The
guard fails on a new hand-built centred overlay, Lightbox aside. The
sign-in prompt passes `interrupt`: drawn on `<body>`, above an ordinary dialog.

**A window on a phone opens from the bottom, in the same shell (Sapir 2/1/2027).**
`<Dialog mobileSheet>`: on the bottom edge and the full width, `rounded-t-xl`,
`bg-surface`, a handle that pulls it closed, and the X of `ui/WindowHead`. None
floats, and none draws its own ground or corners. Five windows whose inside is
their own (filters, product, the two assistants, the bubble) take the frame and
the handle from `ui/phone-sheet.jsx` and nothing else. The guard fails on a new
bottom panel drawn by hand. The map's list is part of the page and stays as it is.

**Menu rows (Sapir 2/1/2027).** Every row that opens the next screen is
`ui/MenuRow`, in a menu, a window or a card: 52px, 16px text, a green icon, a
quiet second line (`sub`), a count when something waits, and one caret. In a
card that clips its corners: `place="card"`. The way to the business is such a
row, first, and not a framed button among lines. `MenuRowGuard` fails a new row
drawn by hand.

**A dialog does not open a dialog (27/12/2026).** The smaller step happens inside
the open one: a field, a row that opens, or a second view with a way back. Four
may stand above another: the sign-in prompt (`interrupt`), one question before
what cannot be undone, a date's calendar, and a photo at full size. Nothing opens
from those. GitHub's Primer accepts two and warns about more. No machine checks
it (the two sit in different files); the rule-5a reviewer does.

## Icons (MEH-3089)

Phosphor only (`@phosphor-icons/react`). One scale and three weights, so two
icons doing the same job look the same anywhere on the site.

- **Size:** 12 · 14 · 16 · 18 · 20 · 24 in the UI (16 inline with body text,
  18–20 inside buttons, 24 for a stand-alone icon button); 32 · 40 · 48 · 64
  for display icons (empty states, page heads). Nothing in between.
- **Weight:** `regular` by default, `bold` for small icons that must hold up
  at 12–14 px, `fill` for a selected or active state (a saved heart, the
  current tab). No `duotone`, `light` or `thin`. The one exception is the
  category fallback glyph (the Leaf), drawn `thin` on the home grid.
- **When a button gets an icon (Sapir 31/12/2026).** Most buttons have none
  ([Atlassian](https://atlassian.design/components/button/usage),
  [Carbon](https://carbondesignsystem.com/components/button/usage/)). Yes: a known
  symbol for the action itself (calendar, share, copy, download, print, camera,
  WhatsApp, order again, review star), or several actions side by side that the eye
  has to tell apart. No: send, save, continue, confirm, cancel, delete, back and
  try again; a button repeated on every card of a list; a symbol that only
  decorates. Before the words, 18px, `leadingIcon`, `aria-hidden`; never an emoji.
  The same action looks the same on every page. An underlined line of words is a
  link and carries none. The list of words and their icons is
  `frontend/__tests__/ButtonIconRules.test.js`: it reads every button of the site
  (the admin's screens apart) and names the ones that differ.
- Enforced by `frontend/__tests__/IconScaleGuard.test.js` on literal `size`
  and `weight` props.
- **Sparkle means AI (Sapir 22/12/2026).** `Sparkle` marks only a feature
  where AI answers or writes (the business chat, the owner assistant, the AI
  description, the menu-photo import). Anywhere else, pick an icon that says
  what the thing is. `frontend/__tests__/SparkleOnlyForAi.test.js` lists the
  files allowed to import it. The assistant itself is a Sparkle everywhere, never
  a chat bubble, which reads as WhatsApp or a person (Sapir 25/12, MEH-4821).
- **One symbol per meaning (Sapir 25/12/2026, MEH-4821).** Choose the symbol
  people already know for the thing, put a word beside it, and check this list
  before using one for something new:

  | Meaning | Symbol |
  |---|---|
  | The customer's cart (bottom bar, header, empty cart page) | `ShoppingCartSimple` |
  | A group buy | `UsersThree` |
  | Surprise bags, everywhere (a basket beside the cart reads as a second cart) | `ShoppingBagOpen` |
  | A business's orders (dashboard) | `Basket` |
  | Ordering on the site | `BrandSeedGlyph` |
  | Delivery | `Truck` |
  | The steps of an order on the buyer's page (Sapir 27/12/2026) | sent `PaperPlaneTilt`, approved `ThumbsUp`, ready `ShoppingBagOpen`, handed over `HandHeart`, at her door `HouseLine` |
  | Something that opens or arrives in WhatsApp | `WhatsappLogo`, never a chat bubble (the test lists the files that may draw one) |
  | A price on a detail page | none: the number stands alone (never a coin with a dollar on it) |
  | How many people take part | `Users` (three people are a group buy) |
  | The business's own staff | `UsersFour` |
  | The month's numbers of a business | `ChartLineUp` |
  | A favourite | `HeartStraight` |
  | Email | `EnvelopeSimple` |
  | Editing | `PencilSimple` |
  | The order of a list | `ArrowsDownUp` |
  | What a place has | takeaway `BagSimple`, sitting outside `Sun`, children `Baby`, dogs `Dog`, accessible entrance, parking and toilet `Wheelchair`, `Car`, `Toilet` |
  | Where it is | a public place `Buildings`, a market stand `Umbrella`, not online yet `GlobeX` |
  | Allergens, always with the word | fish `Fish`, crustaceans `Shrimp`, gluten `Grains`, sulphites `Flask` |
  | Pastry in a surprise bag | `Cookie` |
  | The way to a place (Waze, Google Maps) | `NavigationArrow` |

  The cart was the square `ShoppingBag`, which at 20px reads as a box; a cart
  is known without a word, and the bottom bar shows none under it.
  `frontend/__tests__/IconMeanings.test.js` holds the cart and the bags to
  this list and keeps `ShoppingCart` and `ShoppingBag` out, as `SparkleOnlyForAi`
  does for AI; a new use adds its file there. It also keeps the second shape of a
  heart, an envelope and a pencil, and the dollar coin, out of every screen but
  the admin's, and stops a symbol the site never drew before until its meaning is
  looked up here. The other rows are read by the reviewer.
- **A symbol is drawn, never typed (Sapir 30/12/2026).** No message starts or
  ends with "←", "→" or "✓": a typed one looks different from the drawn ones, is
  read aloud and cannot flip on /en. `ui/MarkedText.jsx` draws it beside the words
  (`next`, `back`, `done`); `frontend/__tests__/TypedMarks.test.jsx` holds the messages.
- **The build keeps only these weights (MEH-4277).** A loader in
  `frontend/next.config.js` (`turbopack.rules`, `PHOSPHOR_WEIGHTS`) drops the
  others from every icon module, about half of each icon's bytes. A weight
  not on that list renders an **empty icon**, so an `icon-ok:` escape cannot
  excuse a weight. `frontend/__tests__/PhosphorWeights.test.js` reads every
  weight the components ask for, and `frontend/scripts/icon-weights-build-check.mjs`
  (postbuild, CI) fails the build if the loader stopped running.

## Interactive sizing minimums

Interactive elements — anything a user reads to act on or taps — carry two
floors, one for legibility and one for reach. Brand-doc precedes code: this
section is the authority; a component that drifts below a floor is a bug, not
a style choice.

**Type floor (legibility).** Interactive text is **≥ 14px**; the **default is
16px** for primary interactive text — nav links and `md`/`lg` buttons. 14px is
the absolute minimum for secondary/compact controls (`sm` buttons, dense
metadata actions); nothing interactive renders below it. Sub-14px type is
reserved for the documented non-interactive or exception cases below.

**Form fields on a phone or touch screen: ≥ 16px (MEH-4835).** iPhone Safari
zooms the page in when a tapped field's text is under 16px. `app/globals.css`
lifts every `input`, `select` and `textarea` to at least 16px below 768px and on
any touch screen; a `text-sm` field is 14px only on a mouse screen from 768px.
Spec: `frontend/e2e/flows/94-field-text-no-zoom.spec.ts`.

**Tap-target floor (reach).** On mobile (< md) every tappable control has a
hit area of **≥ 44 × 44px; the only exceptions are the documented ones below** (WCAG 2.5.5 Target Size
(Enhanced); Apple HIG 44pt). On desktop (md+) **≥ 32px** is allowed — pointer
precision, not touch. There is no 34px mobile carve-out (ruling "⚖️ 03/11",
the decision block at the top of the MEH-1687 Linear card, item E — delegated
by Sapir 03/11 01:18). When the
visible control is smaller than 44px, the target is enlarged with
`min-h-touch min-w-touch` (the `spacing.touch` token = 44px, MEH-2719; the
arbitrary `[44px]` spelling is forbidden by `TouchTokenCodemod.test.js`) plus
`flex items-center justify-center` so the
glyph stays centered inside the padded hit area — the `HeroSearch` submit
button and `BadgeRow` (MEH-813) outer-button hit-area are the canonical
patterns. A checkbox is `ui/Checkbox.jsx`, whose whole label row is the hit area
(`min-h-touch md:min-h-8`, MEH-3830).
The compact field sizes of `ui/field.jsx` (`sm`, `xs`, used by `ui/Input`,
`Select`, `Textarea`) carry the same `min-h-touch md:min-h-8` floor (MEH-4472):
the drawn padding is the same, the box is 44px tall on a phone. A column of
stacked small links (the `/about` closing links) gives each link a 44px row
with no gap instead of `.tap-area`, so two hit areas never overlap.
Two inline links side by side (a row's "עריכה · מחיקה") take `min-h-touch
md:min-h-8` (height only), not `.tap-area`, whose 44px-wide `::before` would
overlap the neighbour. On a phone or tablet (below lg), stacked-table action cells (`.table-stack`, and
every table in the admin shell by default, MEH-3531) give each
button and link 44×44 (MEH-4482, was 40), and Leaflet's zoom buttons are 44px
circles (`globals.css`, `.leaflet-control-zoom`; 32px from md up, was 30). A compact
admin control with `md:min-h-8` grows to the 32px pointer floor on desktop.

When the control must keep its drawn size (an "i" button, a badge chip, a
crumb, a back link: growing the box would move the line), give it the
`.tap-area` utility (`app/globals.css`, MEH-3827): an invisible `::before`
whose insets grow the hit area to 44 × 44 around the control and leave a
bigger control alone. Used by `ui/BackLink`, `InfoTooltip`, `BadgeRow` (business page only; not on cards, MEH-4162),
`Breadcrumb`, and since MEH-4472 the map links on home and `/producers`, the
mini-map "open full" link, the `/about` exit links and small admin links. It does not work inside a scroller with `overflow` (the pseudo
is clipped): use `min-h-touch` there, as the admin phone nav does.
Neighbouring hit areas may overlap; the later element in the DOM takes the tap.
An input drawn inside a taller frame fills the frame on a phone
(`-my-2.5 py-2.5 md:my-0 md:py-0` on a 24px line), so a tap on the frame lands in the
field and the frame keeps its height; a `<summary>` question does the same. Held by
`e2e/flows/80-small-targets-phone.spec.ts`: on the pages it lists
(public, dashboard, admin) no control is under the floor outside the exceptions
below (MEH-4482). It sees the first state of a page only: closed menus, open forms
and errors are held by review. The date picker's days and arrows
(`ui/DateCalendar`) are 44px at every width.
A button that is only an icon is `ui/IconButton.jsx` (MEH-3832): `label` is
required and becomes its name, and it carries `.tap-area`, so a 24px "×" keeps
its look and still takes a 44px tap. Its look stays the caller's `className`.

A button with words whose look is a row, a card, a custom chip or a text link
(not a pill) is `ui/Pressable.jsx` (MEH-4467): it draws nothing, so the
caller's `className` is the whole look; it defaults to `type="button"`, and
`tapArea` adds `.tap-area`. `scripts/codemods/button.mjs` moved the raw ones
onto it and IconButton; pills stay raw until they move to `ui/Button`.

**Documented exceptions.** These are deliberate and stay below a floor for a
recorded reason — do not "fix" them:

- **Badge pills on a business card — 24px hit area, no `.tap-area` (MEH-4162).**
  The pills sit over the card's photo link. With `.tap-area` a row of pills made a
  44px band across the bottom of the photo, and a tap meant for the photo opened
  and closed the badge popover instead of the business page ("4 taps" on prod,
  04/12). On the card the pill's own box is the target (≥ 24×24, WCAG 2.5.8 AA);
  on the business page the badges keep `.tap-area`. Held by
  `e2e/flows/64-card-badge-tap.spec.ts` and `__tests__/TapArea44.test.jsx`.
  The card's "+N" follows the same rule since MEH-4300 (its 44px reach with
  `-m-2.5` took photo taps too). The site-wide guard is
  `e2e/flows/65-tap-steal-sweep.spec.ts`: no control's invisible margin may take
  a tap meant for another control, except the card heart's 6px ring (MEH-3195)
  and the newsletter's inline submit arrow, both kept on purpose.
- **Business name on a card, map pins (MEH-4482).** The name link is one line tall,
  and the card's photo opens the same page. Pins keep the map's own size; the same
  businesses are listed beside the map.
- **BottomNav labels — 11px (`text-2xs`).** iOS tab-bar convention; the label is a caption
  under an icon, and the *tab itself* is ≥ 44px, so the reach floor is met even
  though the caption text is below the type floor.
- **`.leaflet-control-attribution` — 10px.** Third-party map attribution locked
  at 10px per MEH-919; it is legally-required fine print, not a primary control.
- **Inline body-text links.** Links that flow inside a paragraph inherit the
  body text size and are exempt from the standalone tap-target floor
  (WCAG 2.5.8 Target Size (Minimum) inline exception) — enlarging them would
  break the line box.

## Text links look tappable without hover (MEH-2831)

**Text links must look tappable without hover: a permanent underline (or
another always-visible cue such as a chevron/arrow icon or a button shape).
Hover only strengthens the cue.** A phone has no hover, so a link whose only
cue is `hover:underline` reads as plain text there — Sapir found "ירקות" on the
business page that way (iPhone, 08/11), sitting beside "3 ביקורות", which was
underlined: two links on one line, two languages.

**The treatment:** the class `text-link` (`app/globals.css`): a 1.5px line, 5px under
the word, in the link's own ink at 35%, and the full ink on hover and focus.
`TextLinkOwner.test.js` fails a line spelled out in a file (MEH-4821). When the
link wraps an icon, put the underline on the text span, not on the icon.

**Exempt** — these already carry an always-visible cue, so they keep their
hover-only underline (or none):
- whole-card links (the card is the link);
- nav items (header, footer columns, bottom nav, tab bars, breadcrumbs);
- buttons and pills (a filled or bordered shape). A text-only button — no fill,
  no border, e.g. "נסו שוב", "לשלוח שוב את מייל האימות" — is a link for this rule and gets the
  underline;
- icon buttons;
- the facts row under a business's name (category, city, reviews; Sapir 28/12:
  "לא אהבתי את הקו"): each has its icon, and darker ink than the plain facts;
- links with an always-visible arrow or icon inside them (ArrowLeft, CaretLeft,
  MapPin, Phone, ArrowSquareOut …), including the arrow of
  `ui/MarkedText.jsx`.

Colour alone (`text-primary`) is **not** a cue: on a page whose headings are
already green it does not read as "tap me".

## A row that opens something opens from anywhere on it (27/12/2026)

A row or a card with one place to go is one link: the whole of it answers a tap,
not a small "לפרטים" at its end. When it also holds buttons of its own, one real
link (the name) is stretched over the row (`after:absolute after:inset-0` on a
`relative` row) and the buttons sit above it; never a link around buttons. The
focus ring is drawn on the stretched area. With a mouse the whole row takes a light tint
(`hover:bg-background`, or `TABLE_ROW` in a table). Reference: `SearchProductCard.jsx`,
`MyOrdersRow.jsx`. A text people copy (an order number, a phone) is lifted above
the link, because text under it cannot be selected. No check: a link in a row
does not say how large its row is.

The heading of a sideways row that has a page of its own follows the same rule
(Sapir 29/12/2026, like Airbnb's rows): the heading is the link, stretched over
its line, with a 36px beige circle and a dark arrow at the end; no sentence
beside it. The circle takes `pointer-events-none`. Reference: `HomeSeasonalNow.jsx`.

## Choosing something moves nothing (27/12/2026)

A chosen tab, tile or chip changes colour, fill or ring, never `font-weight`:
bold letters are wider, so the label and its neighbours shift under the finger.
The weight is the same in both states (`PaymentInfoEditor.jsx`).
A tab or a filter that changes what the page lists is written to the address
(`replaceState`, as in `EventsClient.jsx` and `OrdersSections.jsx`), so Back,
refresh and a shared link open the same view.

## A fold hides two rows or more (27/12/2026)

"הצגת כל 3 הביקורות" stood on a business page to hide one review: the button took
the row's place and cost a tap. The number of rows a list opens with comes from
`useFold(total, limit)` (`frontend/lib/fold-limit.js`), which shows the last row
when it is the only one left. Test: `__tests__/fold-limit.test.js`. The city, area
and pickup lists of `DeliveryBlock.jsx` do not use it yet.

## Few or many (31/12/2026)

Before drawing a list, or a choice from one, say what it looks like with 0, 1, a
few and many. The first two are rules, the last two are defaults:

- **0:** no empty area. Draw nothing, or say what can be done.
- **1:** show the thing itself, already chosen. No select, radios, tabs, chips,
  filter, sort, search or view switch over a single item.
- **2 to 6:** everything on the screen, no search.
- **From 7:** a search, a filter or a fold may help. None is owed.

A list that has its own measured number keeps it (`SEARCH_FROM`,
`EVENTS_PREVIEW`, `PICKUP_PREVIEW_LIMIT`, `AREA_PREVIEW_LIMIT`): say why beside
the number. The 7 is our choice, not a standard. A chip that would hold the whole
list is no choice either, as one with no result is not (`lib/chip-gate.js`).

`__tests__/FewOrMany.test.jsx` draws the lists in its `LISTS` with 0, 1, 3 and 10
items and fails on a choice there is not; a new file that draws a choice needs a
row there. It does not see a layout, whether an empty area says enough, or the
files in `__tests__/helpers/few-or-many-not-drawn.js`, which nobody has drawn yet.

## Back links (MEH-3085, 13/11/2026)

**One look per action (Sapir 1/1/2027, MEH-4821).** `components/ui/ActionButton.jsx` owns
the buttons that repeat: print, download, copy, share, calendar, refresh and a step back
(a pill with the icon in a light circle), `AddButton` (a dashed row under a list, or a plus
beside a field) and `RowAction` (edit and delete, round). `ActionButtonOwner.test.js` fails
an action icon drawn on a button by hand. "חזרה" that moves to another page or step has an
arrow; "חזרה" that only closes a question has none (`BackMark.test.js`).

A link back to a parent page is `components/ui/BackLink` — it draws the arrow
(pointing back in both directions), the colour, the focus ring. (The
`tone="onDark"` variant went with the dark admin sidebar, MEH-4318: the sidebar
is light now.) Never type "→" into a back label: screen readers read it
aloud and it cannot flip per locale. `BackLinkGuard.test.js` reds a `<Link>`/`<a>`
whose text is a `back*` key, and a back label with a typed arrow. A step back
that stays on the page (the edit hub, the surprise-bag schedule) is the same
component with `onClick`. The label always says where it leads ("חזרה להזמנות"),
never a bare name or "חזרה" alone, as Shopify asks of its admin apps; the arrow
alone is only for the business page's photo (Sapir 01/01/2027). A link dressed
as a button that goes home is an action (ActionShapeGuard), not a back link.

## Question rows (24/12/2026)

Every question that opens to its answer is `components/FaqRow.jsx` inside its
`FaqList`: one box, a thin line between the questions, a 16px semibold question,
a green caret at the end, closed on load; the only answer of a business page starts open. Never a box per question.
On a business page the AI assistant is the last row of that box, white like the
others, under its AI mark and title. Its suggested questions are whole, never cut, and look the same on the
page and in the assistant's window (`components/AssistantQuestions.jsx`). A question that opens WhatsApp stands
after the answers, with the WhatsApp mark in place of the caret.
Any other row that opens is `ui/DisclosureRow`. `/join` and the tool guides under
it still draw their own and move over once the open changes to those files land.
The one-line "how it works" on `/group-buys` is help beside the title, not a
question list. `design-system/no-html-details` counts any new hand-written `<details>`.

## Struck prices (MEH-3465, 21/11/2026)

An old or regular price shown crossed out beside the paid one is
`components/ui/StruckPrice` — an `<s>`, bidi-isolated with no forced direction, `text-fg-muted`; the caller
passes only size and font. It is hidden from screen readers by default (two bare
prices read aloud say nothing). `decorative={false}` where the struck price is
the information: it has its own visible label, or nothing else on the card says
what it was. `StruckPriceOneOwnerGuard.test.jsx` reds a price struck by hand.
A strike says "this was the price", so only a price the product really had is
struck. A surprise bag's worth is the business's estimate and is said in words:
"שווי 45 ₪, משלמים 15 ₪" in a row (`rescue/RescueRowPrice.jsx`), "שווי משוער
45 ₪" beside a large price (MEH-4467, `RescueWorthNotStruck.test.jsx`).

## Step numbers (24/12/2026)

A number says "do this in order", so it stands only beside real steps. The parts
of a form that can be filled in any order (a custom order, the price calculator)
get a heading and no number. A real step's number is `ui/StepNumber`: a 28px
light-green circle with a green number. Steps that are plain sentences
are `offer-detail/HowSteps`; steps on one line with a dot each are `ui/Timeline`.
Drawn differently on purpose: the brand seeds on `/about/process`, the large
numerals of a recipe, and the printed counter card. `design-system/no-html-step-number`
counts any other circle with a number in it.

## Dates (MEH-3070, 13/11/2026)

A date on screen is printed by `formatDate(value, locale, style)` or
`formatEventDate` from `lib/format-date.js` — Israel time, the page locale, and
an empty string (never "Invalid Date") for a bad value. Styles: `numeric`
(05.11.2026: tables, dashboards, expiry lines), `dayMonth` (5 בנובמבר), `long`
(יום חמישי, 5 בנובמבר). "Today" comes from `lib/israel-date.js`.
`DateFormatGuard.test.js` reds `toLocaleDateString` / `toLocaleTimeString` /
`new Intl.DateTimeFormat` in a page or component.
Inside `lib/`, a formatter comes from `lib/intl-cache.js` (`dateTimeFormat`,
`numberFormat`, `listFormat`, `collator`), built once per locale and options:
building one per call held Safari's first frame after Back (MEH-4167). The
`no-restricted-syntax` selector in `frontend/eslint.config.mjs` reds a per-call
`new Intl.X`, `toLocaleString(locale)` and `localeCompare(b, locale)` anywhere;
`DateFormatGuard` keeps its narrower job (dates in pages and components go
through `format-date.js`).

## Status pills (24/12/2026)

A state in a word is `ui/StatePill` with a `tone`; the colours live in
`lib/dashboard-status-classes.js`. The same meaning takes the same tone on every
screen: approved, delivered, active = `success` (green); waiting, needs a fix,
paused = `warning` (amber); refused, failed, blocked = `error` (red); open or
merged = `info` (gold); over, unknown or a role (admin, customer) = `neutral`. An order's state with its
dot, the solid "approved" in the businesses list and the number badges of the
admin menu stay as they are. `design-system/no-html-status-pill` counts new
hand-made pills.

**A pill marks what stands out (27/12/2026).** In a list, the usual state is text
beside the date, and a pill is for the row that needs something or did not go
through: on `/my-orders` "אושרה" is text, "מוכנה" and "בוטלה" are pills. A pill on
every row marks nothing. On the owner's order card a tab that names a status
("מאושרות") is not repeated on its cards (`listStatus` on `OrderCard`); in a mixed
list "מאושרת" and "נמסרה" are a dot and a word, "מוכנה לאיסוף" a pill. The same for a badge on a business card: when the list's
own title says it, the cards leave it out (`statedBadges` on `ProducerCard`, with
`SEASON_BADGES` under "עכשיו בעונה" and the diet on a diet page), and the business
page keeps it. The same for the category: under a title that names it, a card of
that category leaves it out, and a card of another one says its own
(`statedCategory`, 29/12/2026). One thing on its own page (an order, a request) may show its state
as a pill.

## Required-field marking (MEH-2015)

**The rule: an asterisk is an enforced gate, always.** A field showing `*`
must block submission on both sides (client `validate*Form` + Pydantic
required). A genuinely optional field never shows an asterisk — it carries
`common.optional_suffix` (`(לא חובה)`) when naming its optionality helps.
No third state exists; a marker that does not gate is the bug this section
exists to prevent (precedents: MEH-951's visual-only city marker, and the
three unenforced starred fields MEH-2013/2015 closed).

**The mechanism: the JSX `required` prop, never the i18n string.** `ui/Input`
(and the local `Field` primitives in EventForm/ExperienceForm, plus
`CitySearch`) render the marker from `required` and set `aria-required` on
the control. The asterisk is **never baked into a label value** in
`he.json`/`en.json` — two mechanisms firing together is what put
`קטגוריה * *` on screen, and it happened AGAIN mid-review when a consumer
kept its literal span beside the new `required` prop (RecipeForm). The
label prop therefore never contains a literal `*`. Marker colour:
**`text-error`** — the semantic token, per the token linter; MEH-2015
converged the previous `text-red-500`/`text-red-700` mix onto it. The
marker span is `aria-hidden` — screen readers hear "required" once via
the native `required`/`aria-required`, not "star". Guard:
`frontend/__tests__/RequiredMarkerParity.test.jsx`, including a source
scan for literal asterisks inside `label={...}` props.

**No line explains the star** (Sapir, 30/12/2026). "* שדה חובה" above a form
looked like the name of a missing field, twice on one screen in /settings. Each
field says it itself: the star, or "(לא חובה)". A screen reader hears
"required" on the field.

**In a form with a star, a field that may be left empty says so** (26/12):
`ui/OptionalMark.jsx` after its label. `frontend/__tests__/OptionalFields.test.js`
holds it and lists the exceptions (one of several is needed, read only, a choice
already made). Forms with no star are not held to it yet; their count may only
go down.

Placeholders are exempt (a string attribute has no JSX layer); a placeholder
showing `*` documents the expectation without being a label mechanism.

**Chunk B closed the transitional exception (14.8.2026 ruling).** The
producer-register city marker was the last surviving instance of the bug
this rule bans — visual-only per MEH-951, gating nothing. Sapir's ruling
revoked MEH-951: city is now gated on both sides
(`RegisterProducerClient.jsx`'s `CROSS_STEP_REQUIRED` + `ProducerRegister.city`
required in `schemas.py`), and the now-redundant `city_required_marker` copy
(which said "חובה" next to a marker that didn't enforce it) is deleted. No
row is left in the middle; the audit table's other open row
(`experiences.new.field_city` / `sweep_tail.event_new.field_city_label`) was
already closed by MEH-2013.

**A button-group's `required` has no native attribute to carry it — `aria-required`
on `role="group"` is invalid (axe-core `aria-allowed-attr`; that attribute is
`radiogroup`-only).** `CategorySelector.jsx` and `ExperienceForm.jsx`'s
location_type group instead carry the marker as `sr-only` text inside the
element supplying the group's accessible name (the `aria-label`/
`aria-labelledby` target) — same "(חובה)" wording as `license_required_label`,
audible once, never announced as "star".

## Typed text is never lost (Apple HIG "Modality", approved 24/12/2026)

A window or a form that closes before it was sent keeps what was typed, and
opens with it again. X, Escape, Back, a tap outside and going to another page
all count as closing; none of them asks a question first. `useKeptDraft`
(`frontend/lib/use-kept-draft.js`) takes the place of `useState`:

- The key names the window and the item: `order-cancel:<order id>`.
- It is forgotten once sent, and on "ביטול" in a form that edits something.
  "סגירה" and "חזרה" keep it.
- It lives in this tab's memory only, never in storage (it can hold a name, a
  phone, an address), and goes on sign-out. A text typed while signed in opens
  only for that person, also when her session just expired. A code is never kept.
- Nothing brings it back after it was sent or dropped: a photo or an AI answer
  that arrives later is not kept.
- If the saved item changed meanwhile, the saved one is shown.

A session that ends in the middle of a page someone used (`lib/page-in-use.js`)
does not take the page away. `components/auth/SignInAgain.jsx` covers it, solid,
and the same account signs in on the spot; the words are there and she presses
"שמירה" again. Another account, or "יציאה", throws the page away first. No form
does anything for this. A page that sends a visitor to /login asks `user` from
`useAuth()`, never the answer of its own request, or it skips the cover.

Guards: `__tests__/KeptTextGuard.test.js` (a new `<Dialog>` with a text field
that does not use it fails), `__tests__/KeptDrafts.test.jsx` (each form),
`__tests__/SignInAgain.test.jsx` (the cover), and every form at night in
`e2e/flows/97-every-form.spec.ts`.

## Tables (24/12/2026)

Every table of data is `ui/DataTable`: one box, one head (`bg-background`,
14px medium `text-fg-muted`), 16px / 12px of space in a cell, one line between
rows, and a light shade under the mouse. A page writes the column names and what
is in each cell, never the look. The same holds for a new table. Three draw their
own: the admin businesses list (its phone rows differ; it shares the look through
`TABLE_HEAD`, `TABLE_HEAD_CELL` and `TABLE_ROW`), the opening hours on a business
page, and the comparison on `/about`.

- **On a phone** each row becomes a card (`data-label` on the cell); a long list
  passes `compact` and gets two lines a row.
- **Not a table:** a comparison of us and others, a calendar month, or one record's
  facts. `design-system/no-html-table` counts any new hand-written `<table>`.

## A row of cards is one row at every width (26/12/2026)

A block that shows a few cards beside other blocks (similar businesses, recipes
of a business, what's on, a holiday shelf, "עכשיו בעונה" inside home's list) is
`components/ui/CardRail.jsx`:

- a swiped row on a phone, and the same single row on a computer. It never
  breaks into a second line and never hides a card a phone shows;
- `CardRail` owns the width (Sapir 1/1/2027). On a computer every card is as wide
  as in a list of four, whether the row holds one card or ten: a card is never
  stretched to fill a row. The edge of a fifth shows, with arrows for a mouse,
  because whole cards alone read as "that is all" (NN/g, "The Illusion of
  Completeness"). On a phone there are two sizes: `small` for businesses, `large`
  for an event, a group buy or a recipe;
- one or two group buys join "מה קורה אצל בתי העסק" instead of a row of their own;
- a page's full list (search results, `/producers/season`, favourites) stays a
  grid: there, seeing everything at once is the point.

A card without a photo that stands on a beige band (`data-ground="alt"`) gets the
page background behind its picture, so it does not blend into the band.

Held by the lint rule `structural/card-rail-owner` and by
`e2e/flows/69-viewport-parity.spec.ts`, which measures the rows at 1280, 1024
and 768.

## Lines inside neighbouring cards share one height (26/12/2026)

Cards side by side show the same kind of fact at the same height: the town and
the order lines of a business, the price of a product or a group buy, the time
of a recipe. Without it the eye cannot run along a row to compare.

- One rule in `globals.css` ("Align within each row only") does it for every
  `grid`, with three shared rows for most cards: photo / words / details. A card says
  `data-row-card`, the box under its photo `data-row-card-body` with exactly two
  children. A card with no photo says `data-row-card="2"`. A new list of
  business cards needs nothing.
- A business card needs no shared rows: it is one size ("Business cards are one
  size", below).

- On a phone with enlarged text (from about 140%) business cards stand one in a
  row: two in a row left about one word a line. Same file, just above the rule.

## Business cards are one size (28/12/2026)

Sapir 28/12: "הכרטיסים בגדלים שונים". Every business card of a page has the
same width and height, whatever its name, description and services are. A card
never grows for a fact; the fact gets a fixed place or is left to the business
page.

- **Six text lines, always:** three for the name and the description together,
  one for the place, one for how to receive, one for how to order. A line with
  nothing to say stays blank. The heights are in `globals.css` ("Six text
  lines"), in rem, so they grow with the reader's text; the loading card uses
  the same ones.
- **The name is never cut to one line.** It takes one or two of the three
  lines (14 of 33 names need two on a phone), and the description takes what is
  left. After a two-line name on a phone the whole category stands there and not
  three words of a sentence.
- **The place line** is one line. On a phone: town, distance, rating; the
  distance is left out when it has no room, never cut, and so is the pin before
  a letter of the town is; /en has no pin, because English town names are longer. With no town the category stands there,
  with its own sign. From 640px the category opens the line.
- **How to receive** is one line with one sign and a "·" between services. The
  delivery price and minimum need a card 12rem wide (a computer, or the large
  phone card); two in a row on a phone say only the service.
- **What is open now is on the photo**, top start corner: "פתוח עד 19:00",
  "מקרר פתוח", a holiday, an opening day, a pre-order. Closed for orders says
  nothing on the card; the business page says when it opens. The pill clears the
  heart's 44px, and under 360px of screen it stands one row lower.
- **An offer** is the first badge at the bottom of the photo: up to two lines,
  then "…" (Sapir 28/12). One that needs the second line has only "+N" beside it.

- **The large phone card ("כרטיס גדול") is the exception (31/12/2026):** it
  stands alone in its row, with no neighbour to match, so it keeps no blank line
  and says how to receive to the end. Its photos swipe; over a product's photo
  the business's badges are hidden, because "ללא גלוטן" beside a product's name
  reads as said of that product.
- **No box around a sideways row changes under a finger** (opacity, scale,
  filter): Safari on an iPhone then drops the swipe (31/12/2026, every large
  card's photos stood still). The pressed look goes on what is beside the row.
  Held by `e2e/flows/105-sideways-rows-swipe.spec.ts` on every page and by
  `scripts/ios-sim/side_swipe_check.py` in Safari before a release.

Files: `components/CardWords.jsx`, `CardFulfillmentLine.jsx`,
`CardPhotoStatus.jsx`. Held by `e2e/flows/45-card-grid-equal-height.spec.ts`:
it makes the hard cards itself and measures every card of `/` and `/producers` at
320, 375, 768 and 1440, `/en` at 375, and one card in a row at 200% text.

**Every pair of the card's options (28/12/2026).** A business card has 12
options (photo, logo, badges, town, offer, order…). `e2e/visual/card-pairs.spec.ts`
builds the fewest businesses in which every two options meet, shows them in the
list and on the map at 390, 768 and 1440, and fails when words lie on words,
leave the card, are cut, or when a "·" is left at the end of a line. The
name, the description, a long town, a long line of services and an owner's own
offer may end in "…"; the business page has them whole. A new option on the card gets a row in `OPTIONS` (`card-pairs.ts`).

## The card of one thing (Sapir 01/01/2027)

Every page about one thing (an event, a workshop, a surprise bag, a group buy, a
recipe, an organizer) opens like the business page: the photo, and on a phone one
white card over its last 44px. The order never changes: title, one line, what
kind of thing it is, the business behind it.

- **The head** is `components/business/EntityHead.jsx`; the business in it is
  `components/OwnerRow.jsx`, which takes the business and no free text, so its
  row says the same on every page. From lg the head stands on the page with no box.
- **Something with a price** goes on in the same card
  (`components/business/EntityTicket.jsx`): two or three facts, a dashed line with
  a half circle cut from each side, like a ticket, then the price beside the one
  green button, and a row of small actions (an icon over one word). One card, never
  two with a gap. What stops a visitor (cancelled, over) is the first thing in it,
  before the facts (`TicketNotices`). From lg this half is the side card.
- **The kind of thing** is an icon and a word, not a pill. A dark-gold icon is a
  fact, a green one can be pressed.
- **The price on the card** is the body font, bold; the lists keep Frank Ruhl.
- **A list ends** with one line and one outlined button for whoever runs a
  business (`HostAddFooter`), the same on every list.
- Held by `frontend/e2e/_entity-card-check.mjs` (the drawn card on every page:
  the 44px, one width, no gap, the business under the title, the dashed line) and
  `frontend/__tests__/EntityRegistryGuard.test.js` (which page uses which part).
  Not seen: a text that is right in place but wrong.

## Offer cards (MEH-3585, 21/11/2026)

A time-limited offer on a business page (a group buy, a surprise bag) is drawn
by one component, `frontend/components/ui/OfferCard.jsx`: optional icon tile,
title + "where" lines, the price with the regular price struck (a bag's worth in words), a gold saving
line, a beige status band (progress in the logo seeds + a time). On the business
page the whole card is one link to the offer's own page, with the forward caret
beside the title, and holds no button, link or fold of its own: reserving,
joining and cancelling happen on that page (Sapir 22/11, MEH-3586). Both
offer sections lay the cards in `grid gap-3 sm:grid-cols-2`, so they are the
same size. A new kind of offer uses this card, never its own copy
(`OfferCardOneOwnerGuard.test.jsx`).

## In-place messages (MEH-3072)

A form-level or page-level message that appears in place (a submit error,
"נשמר", a row's load error) is `components/ui/InlineMessage.jsx`:
`tone` error (role alert) / success / info (role status), `size` sm / xs /
inherit, `variant` text / box. **One red: `text-error` (#b3261e, 5.8:1 on the
cream page).** `text-danger-600` is for destructive actions, not message text. A field's own error under its
input belongs to the form-field primitives (MEH-3060). Guard:
`__tests__/InlineMessageGuard.test.js` (per-file ratchet on hand-written
`role="alert"`).

**A toast stays long enough to read** (Apple HIG "Accessibility", "Minimize use
of time-boxed interface elements"; approved 24/12/2026): a plain confirmation
2.8 s, an error 6 s, a toast with a link or a button 8 s. `lib/toast.js`
(`lifeOf`) holds the floors, so a caller can ask an error or an action to stay
longer and never shorter. It also waits while a pointer or the focus is on it.
Guard: `__tests__/toast.test.js`.

**A message that names a place has the way there, and a removal has a way back**
(Sapir 26/12/2026, MEH-3135). A toast that says "במועדפים" or "בהגדרות" carries a
button to that page; a sentence that only names it leaves people looking. A
removal happens at once and its toast offers "ביטול" for 8 s, which puts the thing
back as it was: a favorite with its alert settings and its place in the list, a
product group with its hours and products, a stop in its order. What the server
can't give back (a turn in a waiting list) asks first instead. The server's answer
to the removal carries what the undo needs. Same as eBay's watchlist ("Undo" in
the snackbar) and Material ("acknowledge, and offer undo"). A toast is drawn
above an open window (`components/Toaster.jsx`), but Tab stays inside the window, so
there "ביטול" is a line in the window itself. `lib/offer-undo.js` ·
`lib/use-heart-save.jsx`. Guard: `scripts/checks/undo-and-way-guard.sh`,
`__tests__/RemovalUndo.test.jsx`.

**A load error offers "נסו שוב"** (Apple HIG "Writing": an error is
"clear about what someone can do to fix it"; Sapir 24/12/2026): a read that failed says so where the content would be, with a
button that reads again, and never sends the reader to refresh the page. It is
`components/ui/ListLoadError.jsx`: centred with room around it in place of a
whole list, `inline` inside a card or a form: a tinted box with the message and
a text-only "נסו שוב" in it, so it never reads as a pair with the form's own
button under it (Sapir 25/12/2026). An admin queue uses
`components/admin/AdminLoadError.jsx`, above the rows it still has. The caller re-sends its own
request in `onRetry`; nothing retries by itself. Guards:
`__tests__/LoadRetryGuard.test.js` (every "לא הצלחנו לטעון" message) and
`__tests__/LoadRetry.test.jsx`.

## After a form was sent (Sapir 24/12/2026, MEH-4467)

What takes the place of a sent form is `components/ui/DoneMessage.jsx`: title →
one line on what comes next → details → the way on. It starts at the form's
edge, in the form's frame, with buttons as wide as the form's own; nothing in it
is centred on its own. It takes focus, and comes into view only when it landed
outside the screen. Three cases, three owners: a form that was replaced =
`DoneMessage`; a page opened from a mail link = `StatusPage` (centred); a line
beside a form that stays = `InlineMessage`. The typed mail address is shown back
in `auth/SentAddress.jsx`. Guard: `__tests__/DoneMessageGuard.test.js`; it finds
a hand-built one, it does not judge how a screen looks.

## Small brand touches (Sapir 07/12/2026)

Details a visitor meets without looking for them. Each one is quiet, uses the
brand's own colours, and costs no JavaScript where CSS can do it.

- **Selected text** is a 22% tint of the green ink (`::selection` in
  `frontend/app/globals.css`); the text keeps its own colour, so contrast does
  not change. **The text cursor** (`caret-color`) and **native checkboxes,
  radios and sliders** (`accent-color`) are the green. Ink variables, so dark
  mode gets its lighter green.
- **Reading line** on articles (stories, business guides, "למה מקומי"):
  `frontend/components/ReadingProgress.jsx`, a 3px green line at the top edge
  that grows from the inline start through the article and is full where the
  article ends. CSS scroll-driven animation on the article's view timeline; a
  browser without support or with reduced motion enabled draws nothing. Guard:
  `frontend/e2e/flows/67-reading-progress.spec.ts`.
- **Adding to the cart is seen** (Sapir 23/12/2026). On a product row of a
  business page and on a product card in search, the product's photo flies to
  the bag in the header (520 ms) and the bag's number gives a small jump; with
  no photo only the number jumps. One photo in the air at a time. A row opts in
  with `data-cart-fly`, so no photo flies on `/cart`, in the order sheet or on
  the owner's screens. The sum on the order bar (the owner's "הוספת הזמנה" too)
  and on `/cart` rolls digit by digit to the new one (420 ms). `frontend/lib/fly-to-cart.js`,
  `frontend/components/ui/RollingAmount.jsx`; both off under reduced motion,
  and the text a screen reader reads never changes. Guards:
  `__tests__/CartFly.test.jsx`, `__tests__/RollingAmount.test.jsx`.
- **An order that was sent opens the flower once** (Sapir 23/12/2026). The logo's
  flower (`playSaveBloom`, variant `flower`) opens over "נשלחה" when the order
  page opens right after sending, never on a later visit
  (`frontend/lib/order-sent-mark.js`). While the order is open the page reads
  its status every 30 s and on return to the tab
  (`frontend/lib/use-order-live.js`): the line fills to the new step (500 ms),
  and a screen reader hears the new headline. Nothing moves under reduced
  motion. Guard: `__tests__/OrderPageLive.test.jsx`.
- **Photos appear softly** (Sapir 23/12/2026). A photo still loading when it
  reaches the page fades in over 240 ms (`frontend/lib/soft-photo.js`): product
  photos (`ui/ProductThumb.jsx`) and every `ImageWithFallback.jsx` photo
  (gallery, recipes, reviews, portraits) that is not `priority` or eager. A photo
  from the cache, one that is already partly drawn, and every photo under reduced
  motion just show; the server's HTML hides nothing. Business cards keep their
  blurred preview. Guard: `__tests__/SoftPhoto.test.jsx`.
- **How close the cart is to the minimum order** (Sapir 23/12/2026). A business
  with a minimum gets a thin bar over the order bar and in its card on `/cart`,
  with the missing sum in words; the bar fills with every product. On the
  business page it says the minimum was reached and leaves after 2.5 s; in the
  cart it stays, so nothing moves. No minimum, or a cart already at it: no bar.
  `frontend/components/public/MinOrderProgress.jsx`. Guard:
  `__tests__/CartMinimumUndo.test.jsx`.
- **A product that left the cart can come back** (Sapir 23/12/2026). Taking a
  line out of `/cart` acts at once, folds the list up (240 ms, `useListFold`,
  none under reduced motion) and shows a toast with an undo for 8 s, instead
  of asking first. The undo reads the saved cart again, so a change made in
  another tab stays. Emptying a whole cart still asks first. Guard: the same test.
- **A business page's products as photos** (Sapir 23/12/2026). When every
  product has a photo, the rows become photos: the leading product full width
  at 4:3 (from `md` half the width, its text beside it), the rest square, two in
  a row and three from `md`, with the name, price and short facts under each. A
  44px round "+" sits on the photo's corner and becomes the quantity control; a
  tap on the photo opens the product. One product without a photo and the whole
  list stays rows, so no business shows an empty square. A long list shows six
  on a phone and nine from `md`. `ProductPhotoGrid.jsx` in the business page's
  components; guard: `__tests__/ProductPhotoGrid.test.jsx`.
- **Theme switch fades.** A pick in the theme picker repaints inside a view
  transition (`applyThemeChoice` in `frontend/lib/theme-choice.js`), so the
  page and the logo fade across in 320 ms instead of jumping. None under
  reduced motion; a browser without the View Transitions API just switches.
  Guard: `frontend/__tests__/ThemeChoiceFade.test.js`.
- **The card's photo moves into the business page.** The photo of the tapped
  business card grows into the photo at the top of the page in 320 ms, ease-out
  (`frontend/lib/use-photo-flight.js`, React `<ViewTransition>`). One photo and
  nothing else: the rest of the page appears at once, and Back returns to the
  list at once. The map's small card does not take part. None under reduced
  motion or without the View Transitions API. An eager `<img>` inside the
  moving box holds the movement up to 500 ms, so the logo there is lazy.
  Guard: `frontend/e2e/flows/83-card-photo-to-page.spec.ts`.

## References

- The rules dated 27/12/2026 come from Gokhan Kurt's "How to unslop your UI",
  parts [1](https://x.com/gkurttech/status/2136014514784989589),
  [2](https://x.com/gkurttech/status/2136422260567314558) and
  [3](https://x.com/gkurttech/status/2137095387035128179), and from the longer
  list by [Grant Evans](https://x.com/gwevans6/status/2135441238375489556) that
  came two days earlier; [Sulat's article](https://news.sulat.com/2026/12/26/unslop-your-ui/)
  tests part 1. Each was checked against this site's screens. Kurt himself
  says not to follow them blindly, so where they meet a decision of Sapir's hers
  stays: `Sparkle` marks AI, and " · " joins short facts.
- **Tokens → Tailwind:** generated by `@google/design.md export` to
  `frontend/tailwind.tokens.json`, which `frontend/tailwind.config.js` spreads
  first; a legacy value there with the same name still wins (ADR-019).
- **Brand domain SoT:** `docs/BRAND.md` (positioning, voice, LOCKs, inspiration).
  Editorial inspiration direction lives there (Kinfolk / Natoora / The
  Infatuation / Cherry Bombe). The earlier `gardensweet` / `foraged` references
  are **retired** (Consolidation Plan §B.9 I1).
- **Voice / micro-copy:** `docs/BRAND.md` §4–7 and ADR-014 (audience-targeted
  CTAs, "מגזין" internal-only, brand-name UI vs outbound). Not duplicated here.
- **Color audit baseline:** `.claude/commands/design-review/design-principles.md`
  (design-review checklist; treated as a cross-check, not canonical).
- **External benchmarks:** `docs/design/BENCHMARKS.md` (5-site precedent + rationale;
  reference only — this file wins on any conflict).
- **Decisions:** ADR-011 (tagline), ADR-013 (iconography — Phosphor only, Lucide
  forbidden), ADR-014 (voice), ADR-019 (component state tokens).
- **Endpoints / data shapes:** `docs/DATA.md` (not a design concern).
- **RTL rules:** `.claude/rules/rtl.md`. **Accessibility law:** IS 5568.
