# Self-hosted brand typefaces (MEH-2029)

Seven `.woff2` files — the two subsets this site actually renders (latin,
hebrew) for the four brand families. Loaded by [`../fonts.js`](../fonts.js).

## Provenance — these are not re-encoded

Every file here is a **byte-for-byte copy** of a file that `next/font/google`
itself emitted into `.next/static/media` on the last build before this
migration. Nothing was re-downloaded, re-subsetted, or re-compressed, so the
outlines and the head/OS-2 metrics are necessarily identical to what the site
was already serving. That is the whole reason for harvesting them from the
build output rather than fetching them from Google directly: it removes
"did the glyphs change?" from the review entirely.

| File | Family | Subset | Size |
|---|---|---|---|
| `frank-ruhl-libre-hebrew.woff2` | Frank Ruhl Libre | hebrew | 18 KB |
| `frank-ruhl-libre-latin.woff2` | Frank Ruhl Libre | latin | 43 KB |
| `dm-sans-latin.woff2` | DM Sans | latin | 36 KB |
| `heebo-hebrew.woff2` | Heebo | hebrew | 12 KB |
| `heebo-latin.woff2` | Heebo | latin | 29 KB |
| `cormorant-garamond-latin.woff2` | Cormorant Garamond | latin, normal | 37 KB |
| `cormorant-garamond-latin-italic.woff2` | Cormorant Garamond | latin, italic | 38 KB |

**214 KiB total (219,240 bytes), down from 482 KiB (493,144 bytes).** The 13
dropped files — 267 KiB, 56% of the payload — were the
`latin-ext`, `cyrillic`, `cyrillic-ext`, `vietnamese` and math/symbol faces —
no surface on this site renders those scripts, and `next/font/google` fetched
them on every build regardless of the `subsets:` option.

All four are **variable** fonts: one file per subset covers the entire wght
axis, which is why the previous build produced 60 `@font-face` rules from only
20 files.

## Rubik (MEH-3080, 15/12/2026)

`rubik-hebrew.woff2` (9 KB) and `rubik-latin.woff2` (35 KB) are Google's Rubik
variable files for the two subsets the site renders, copied byte for byte from
the preview branch Sapir approved. Licence: `OFL-Rubik.txt`. Rubik sets every
text role (`--font-ui` in `globals.css`); the seven files above are no longer
preloaded.

## Playpen Sans Hebrew and Suez One (MEH-4467, 29/12/2026)

`playpen-sans-hebrew-{hebrew,latin}.woff2` (weight 800 only) and
`suez-one-{hebrew,latin}.woff2` are copied byte for byte from the npm packages
`@fontsource/playpen-sans-hebrew` and `@fontsource/suez-one`. Licences:
`OFL-Playpen-Sans-Hebrew.txt`, `OFL-Suez-One.txt`. They are the hand-written and
the painted letters of two story posters
(`components/admin/tagged-story-draw.js`), which load them with `FontFace` only
while such a poster is drawn. They are not in `../fonts.js`: no page sets text
in them.

## Licence

All four families are licensed under the **SIL Open Font License 1.1**, which
permits redistribution — including bundling the font files in an application —
provided the licence travels with them and the fonts are not sold on their own.

- Frank Ruhl Libre — © The Frank Ruhl Libre Project Authors
- DM Sans — © The DM Sans Project Authors
- Heebo — © The Heebo Project Authors
- Cormorant Garamond — © The Cormorant Project Authors

Full text: <https://openfontlicense.org/open-font-license-official-text/>

## Replacing or adding a file

1. Add or replace the `.woff2` here.
2. Add its `src` entry in [`../fonts.js`](../fonts.js) — as a **literal**, never
   via a helper. Turbopack serialises those call arguments statically and drops
   anything it cannot evaluate; a dropped `src` fails loudly, a dropped
   `declarations` fails silently.
3. `npx vitest run __tests__/fonts-are-local.test.js` — it checks that every
   declared path exists, that nothing re-introduces `next/font/google`, and that
   the fallback-bearing half of a split family still sorts last in the stacks.
4. Expect VRT to move if the typeface actually changed, and review the PNGs by
   eye before accepting any baseline.

## Which faces are preloaded (MEH-2850)

`localFont` preloads every face by default, on **every** page. One call opts out
with `preload: false`:

| Call | Why it is not preloaded |
|---|---|
| `heeboLatin` | DM Sans comes first in every body stack and covers the Latin glyphs, so this face is rarely reached: on `/` it is never requested (measured on the PR preview 08/11). Dropping the preload saves 31KB on every page. |

**`cormorantGaramond` stays preloaded, on purpose.** Taking it off saves 78KB on
`/`, but Cormorant text is drawn there: the event times in «אירועים קרובים»
(`EventEntryRow`), the rescue-bag prices (`BagRow`), and the language toggle in
the account sheet (`AccountSheet`). Without the preload that text shows in the
Times fallback until the face arrives (measured: the italic face at ~3.8s on a
phone; the regular face only when the sheet first opens). That is a visible
change, so it is Sapir's call, not a default.

`__tests__/HomeWeightMEH2850.test.jsx` pins the split: `heeboLatin` says
`preload: false`, every other face does not. Before turning a preload off, check
whether the face is drawn on `/` at all — above or below the fold, and inside
anything that opens on a tap (count computed `font-family` per text element).
