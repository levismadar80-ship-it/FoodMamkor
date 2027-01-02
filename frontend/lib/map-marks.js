// @ts-check
/**
 * Module:   map-marks
 * Purpose:  What every mark on the map looks like, as the HTML string Leaflet
 *           asks for (Tailwind can't reach it): a business, a pickup point, a
 *           group, a group of one business. The map draws its pins from here
 *           and the map's key (MapKeySample) draws its samples from here, so
 *           the key cannot show a pin that the map no longer has. It did: the
 *           pins got a white ring in MEH-953 and the key kept the old frame.
 * Does NOT: know Leaflet, place a pin (lib/map-pin.js) or pick a colour or a
 *           glyph (styleForProducer in lib/category-registry.js).
 * Related:  components/MapComponent.jsx · app/[locale]/map/components/MapKeySample.jsx
 * History:  MEH-4821 (moved out of MapComponent).
 *
 * The values are design tokens through lib/color-tokens; `top` and `right` are
 * physical on purpose, a pin is not mirrored in English.
 */
import { PIN_SHADOW } from "@/lib/basemap";
import { styleForProducer } from "@/lib/category-registry";
import { chipIconComponent } from "@/lib/chip-icons";
import { IMAGE_RATIOS, optimizeCloudinary } from "@/lib/cloudinary";
import { COLOR, seeThrough } from "@/lib/color-tokens";
import { categoryGlyphSvg } from "@/lib/marker-glyph";

export const BUSINESS_MARK_PX = 36;
export const PICKUP_MARK_PX = 24;
export const COUNT_MARK_PX = 40;
/** «You are here»: a Leaflet circle on the map, a disc in the key. */
export const HERE_MARK = { radius: 8, color: COLOR.primary, fillColor: COLOR.primary, fillOpacity: 0.85, weight: 2 };

/**
 * A round pin as the HTML string Leaflet asks for (Tailwind can't reach it).
 * Filled with `color` for a business, or `hollow`, a colored line on white,
 * for a pickup point or a market stand.
 * @param {{ size: number, color: string, glyph: string, hollow?: boolean, lineWidth?: number, lineStyle?: "solid" | "dashed", shadow?: string }} pin
 */
export function discHtml({ size, color, glyph, hollow = false, lineWidth = 2, lineStyle = "solid", shadow = PIN_SHADOW }) {
  return `<div style="
        width:${size}px;height:${size}px;border-radius:50%;
        background:${hollow ? COLOR.surface : color};
        border:${lineWidth}px ${lineStyle} ${hollow ? color : COLOR.surface};
        box-shadow:${shadow};
        display:flex;align-items:center;justify-content:center;
        transition:all 0.18s ease-out;
      ">${glyph}</div>`;
}

// MEH-1060 (SEO-14): the marker photo is a meaningful image (the producer),
// not decorative — it needs an alt for image indexing + a11y (matches the
// ProducerCard `alt={producer.name}` pattern). Because the marker HTML is a
// raw string injected via Leaflet's divIcon, producer.name must be
// HTML-attribute-escaped so it can't break out of the alt="..." quotes.
/** @param {unknown} str */
function escapeHtmlAttr(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// MEH-3824: while an offer switch is on, a matching business's pin carries
// that switch's glyph (Sapir 25/11: only while it is on). Top corner, so it
// never sits on the verified tick (bottom). Same divIcon raw-HTML exception
// and physical `top`/`right` as the cluster count dot. Decorative: the switch
// the visitor just turned on already names what the mark means. Drawn on the
// primary pin AND on the secondary one, because a business without a branch is
// shown by its pickup point / market stand alone (mapPinPoints).
/** @param {string | null} offerKey @param {{ size?: number, glyph?: number, offset?: number }} [look] */
function offerMarkHtml(offerKey, { size = 20, glyph = 11, offset = 5 } = {}) {
  const OfferIcon = offerKey ? chipIconComponent(offerKey) : null;
  if (!OfferIcon) return "";
  return `<div data-offer-mark="${offerKey}" aria-hidden="true" style="
        position:absolute;top:-${offset}px;right:-${offset}px;z-index:1;
        width:${size}px;height:${size}px;border-radius:50%;
        background:${COLOR.primary};border:2px solid ${COLOR.surface};box-sizing:border-box;
        box-shadow:0 1px 3px rgba(0,0,0,0.25);
        display:flex;align-items:center;justify-content:center;
        pointer-events:none;
      ">${categoryGlyphSvg(OfferIcon, { size: glyph, weight: "bold" })}</div>`;
}

/** A business's own pin: its photo, or its category's glyph. @param {any} producer @param {{ active?: boolean, hovered?: boolean, approximate?: boolean, offerKey?: string | null }} [state] */
export function businessMarkHtml(
  producer,
  { active = false, hovered = false, approximate = false, offerKey = null } = {},
) {
  // S5 FINAL: all markers are uniform 36px circles; state shows via border +
  // rings, not size (drops the old 28/32/36 size jump).
  const size = BUSINESS_MARK_PX;
  const isVerified = producer.verification_tier === "verified"; // MEH-766 ch1: doc-verification tier

  // Round photo (square crop), else MEH-936 category-glyph fallback.
  // MEH-1976: this comment used to read "No onerror→fallback swap: strict CSP
  // blocks inline handlers". That was FALSE, and measured so — next.config.js:93
  // ships script-src with 'unsafe-inline' and declares no script-src-attr, so
  // inline handlers do run. Branching on image presence alone was therefore not
  // a CSP constraint, it was an unnecessary limitation, and it left a live
  // Cloudinary 401 (MEH-1925) rendering the browser broken-glyph. There is now
  // an onerror swap below. The glyph + colour come from styleForProducer (the legend's
  // single source of truth); empty/null category degrades to DEFAULT (Leaf on
  // primary). Glyph SVG is memoized in lib/marker-glyph (keyed by component ref).
  // MEH-2010: explicit width — c_fill carries no default cap (cloudinary.js:58-66),
  // so without this the full original is delivered into a 36px circle.
  // This is the one call site with no `sizes` to read and no next/image in
  // front of it: the marker is a raw <img> in a divIcon HTML string, so this
  // URL is exactly what the browser downloads. The container is `size` px
  // square (`:158`, the only value on this path — `createSecondaryMarker`'s 24
  // and the cluster badge's 36 never reach optimizeCloudinary) and the <img>
  // is width:100%;height:100%. 36 CSS px x DPR 2 = 72, matching the repo's
  // explicit-2x convention for direct <img> delivery (OwnerCard.jsx
  // `optimizeWidth={avatarSize * 2}`; RecipeDetail 112/56; ProducerSections
  // 128/64).
  const imgUrl = producer.images?.[0]
    ? optimizeCloudinary(producer.images[0], {
        aspectRatio: IMAGE_RATIOS.square,
        width: 72,
      })
    : null;
  const { color: categoryColor, icon: GlyphIcon } = styleForProducer(producer);
  // raw img: this is an HTML *string* handed to Leaflet's divIcon, not JSX.
  // next/image is a React component and cannot be serialised into it — there
  // is no React tree here to render into. Structural, not a preference.
  const inner = imgUrl
    // MEH-1976: onerror degrades a failed load (the MEH-1925 Cloudinary 401)
    // to the category colour instead of the browser's broken-image glyph. It
    // does NOT restore the category glyph SVG — re-injecting that markup from
    // inside an HTML attribute needs escaping this string cannot do safely, so
    // the pin reads as a clean coloured circle rather than the full empty
    // state. Inline handlers DO fire here: next.config.js:93 ships
    // script-src 'unsafe-inline' (checked, not assumed).
    // MEH-4280: the URL is escaped too. The server accepts only Cloudinary
    // URLs today; a quote in one must still not open a new attribute here.
    ? `<img src="${escapeHtmlAttr(imgUrl)}" loading="lazy" alt="${escapeHtmlAttr(producer.name)}" onerror="this.style.display='none';this.parentNode.style.background='${categoryColor}'" style="width:100%;height:100%;object-fit:cover;display:block;" />`
    : `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;background:${categoryColor};">${categoryGlyphSvg(GlyphIcon)}</div>`;

  // Verified badge — tiny white-on-green checkmark, bottom-right.
  // pointer-events:none prevents intercepting marker clicks.
  // FROZEN (MEH-762 handoff): glyph + semantics kept byte-identical.
  const verifiedBadge = isVerified
    ? `<div style="
        position:absolute;bottom:-2px;right:-2px;z-index:1;
        width:12px;height:12px;border-radius:50%;
        background:${COLOR.primary};border:1.5px solid ${COLOR.surface};
        display:flex;align-items:center;justify-content:center;
        font-size:7px;color:${COLOR.surface};font-weight:700;line-height:1;
        pointer-events:none;
      ">✓</div>`
    : "";

  const offerMark = offerMarkHtml(offerKey);

  // MEH-953: the photo fills the 36px circle, then a white ring, then a thin
  // primary line; selected (active) → a thicker state-selected line. Drawn as
  // shadows so the circle, its anchor and the verified tick stay where they
  // were. Order matters: the first shadow is painted on top.
  const line = active ? `5.5px ${COLOR["state-selected"]}` : `4px ${COLOR.primary}`;
  const activeRing = active ? `,0 0 0 9px ${seeThrough(COLOR.primary, 0.22)}` : "";
  const hoverRing = hovered && !active ? `,0 0 0 7px ${seeThrough(COLOR.primary, 0.18)}` : "";
  // MEH-1412: precision=approximate (e.g. a private home) → soft outer halo so
  // the pin reads as "around here", not a pinpoint address. Inline rgba is the
  // primary token (#2e6853), same divIcon raw-HTML exception noted above.
  // MEH-1569: 7px → 4px. The halo is drawn OUTSIDE the 36px circle, so at 7px it
  // added 14px to the pin's effective footprint (36 → 50) and roughly doubled the
  // overlap area wherever approximate pins sit close together — the density
  // complaint this ticket fixes. 4px keeps the "around here" read without the
  // pile-up. MEH-953: it starts outside the 4px of rings, so 7px here shows 3.
  const approxRing = approximate ? `,0 0 0 7px ${seeThrough(COLOR.primary, 0.2)}` : "";
  const boxShadow = `0 0 0 2.5px ${COLOR.surface},0 0 0 ${line}${activeRing}${hoverRing}${approxRing},${PIN_SHADOW}`;

  return `
    <div style="position:relative;width:${size}px;height:${size}px;">
      <div style="
        width:${size}px;height:${size}px;border-radius:50%;overflow:hidden;
        box-shadow:${boxShadow};
        transition:all 0.18s ease-out;
      ">
        ${inner}
      </div>
      ${verifiedBadge}
      ${offerMark}
    </div>`;
}

// MEH-1412 (MEH-1388 chunk 3): pickup / market_stand points render as a
// SECONDARY outline marker — smaller (24px), hollow (white fill), category-
// colour ring + category glyph in the category colour (weight "regular", not
// the primary's white fill) — so a producer's self-pickup / market points read
// as visually distinct from its primary business pin. No photo, no verified
// badge (a pickup point is a place, not the business identity). Inline hex is
// the same divIcon raw-HTML exception documented above createCategoryMarker.
/** A pickup point or a market stand. @param {any} producer @param {{ active?: boolean, hovered?: boolean, approximate?: boolean, offerKey?: string | null }} [state] */
export function pickupMarkHtml(
  producer,
  { active = false, hovered = false, approximate = false, offerKey = null } = {},
) {
  // MEH-1569: 26px → 24px. Against the 36px primary pin (createCategoryMarker,
  // :100 — 36px since the MEH-763 S5 uniform-circle pass), 26px read as "almost
  // the same size", so a business's branch did not stand out from its own pickup
  // points in a dense stack. 24px makes the primary clearly dominant (36 vs 24).
  //
  // DO NOT drop this below 24 — WCAG 2.2 SC 2.5.8 (AA) sets the minimum target
  // size at 24×24 CSS px, and these markers are real targets: they carry a click
  // handler, `keyboard: true`, and role="button" + aria-label (MEH-765). The SC's
  // spacing exception (a 24px circle around the target must not intersect a
  // neighbour's) fails **by definition** in exactly the dense/spiderfied stacks
  // this ticket exists to declutter, so it cannot rescue a smaller pin here.
  // Israeli accessibility compliance (IS 5568) treats this as a legal
  // requirement, not a preference. This shipped briefly at 22px in PR #2203 and
  // was corrected to 24 the same day.
  const size = PICKUP_MARK_PX;
  const { color: categoryColor, icon: GlyphIcon } = styleForProducer(producer);
  const borderWidth = active ? 3 : 2;
  // Preserved: dashed border still carries `approximate` on the secondary pin —
  // only the halo shrinks (MEH-1569), so the precision signal survives at 24px.
  const borderStyle = approximate ? "dashed" : "solid";
  // MEH-953: a white ring outside the coloured one, as on the primary pin.
  const activeRing = active ? `,0 0 0 6px ${seeThrough(COLOR.primary, 0.22)}` : "";
  const hoverRing = hovered && !active ? `,0 0 0 5px ${seeThrough(COLOR.primary, 0.18)}` : "";
  // MEH-1569: a small halo, matching createCategoryMarker above.
  const approxRing = approximate ? `,0 0 0 5px ${seeThrough(COLOR.primary, 0.2)}` : "";
  const boxShadow = `0 0 0 2px ${COLOR.surface}${activeRing}${hoverRing}${approxRing},${PIN_SHADOW}`;
  const glyph = categoryGlyphSvg(GlyphIcon, {
    color: categoryColor,
    weight: "regular",
    // MEH-1569: 14 → 12 → 13. Dropped to 12 for the 22px circle in PR #2203,
    // then back up to 13 when the circle returned to 24px (see the size constant
    // above) — the glyph keeps its breathing room inside the border, which eats
    // 4px of the diameter.
    size: 13,
  });
  const disc = discHtml({ size, color: categoryColor, glyph, hollow: true, lineWidth: borderWidth, lineStyle: borderStyle, shadow: boxShadow });
  return `
    <div style="position:relative;width:${size}px;height:${size}px;">
      ${disc}
      ${offerMarkHtml(offerKey, { size: 16, glyph: 9, offset: 6 })}
    </div>`;
}

// MEH-1568: a cluster whose leaves ALL belong to one business is not a "1" —
// it is that business shown N times. The old badge rendered the unique-business
// count (correct semantics, MEH-1412) which read as a bug on a 9-pickup cluster:
// a green circle saying "1". This renders the business's own category marker
// (same visual language as createCategoryMarker: 36px circle, category colour +
// glyph from styleForProducer, the same white and primary rings) with a small count dot
// carrying the MARKER count, so "9 points of one business" is legible at a
// glance. No photo — a cluster is a group of places, not the business identity
// portrait, and the glyph fallback is already the no-photo language (MEH-936).
// Inline hex is the same divIcon raw-HTML exception documented above
// createCategoryMarker; #2e6853 = primary, white = surface. The count dot's
// physical `right`/`top` are raw CSS inside a Leaflet divIcon (not Tailwind
// logical props) — same exception as createCategoryMarker's verified badge.
/** @param {any} producer @param {number} markerCount */
export function sameBusinessMarkHtml(producer, markerCount) {
  const size = BUSINESS_MARK_PX;
  const { color: categoryColor, icon: GlyphIcon } = styleForProducer(producer);
  return `
    <div style="position:relative;width:${size}px;height:${size}px;">
      <div style="
        width:${size}px;height:${size}px;border-radius:50%;overflow:hidden;
        box-shadow:0 0 0 2.5px ${COLOR.surface},0 0 0 4px ${COLOR.primary},${PIN_SHADOW};
        display:flex;align-items:center;justify-content:center;
        background:${categoryColor};
      ">${categoryGlyphSvg(GlyphIcon)}</div>
      <div style="
        position:absolute;top:-4px;right:-4px;
        min-width:18px;height:18px;padding:0 4px;box-sizing:border-box;
        border-radius:9px;background:${COLOR.primary};border:2px solid ${COLOR.surface};
        display:flex;align-items:center;justify-content:center;
        font-family:'DM Sans',sans-serif;font-size:11px;font-weight:600;
        line-height:1;color:${COLOR.surface};pointer-events:none;
      ">${markerCount}</div>
    </div>`;
}

/** A group of businesses. @param {number} count */
export const countMarkHtml = (count) => `
    <div style="
      background:${COLOR.primary};color:${COLOR.surface};border-radius:50%;
      width:${COUNT_MARK_PX}px;height:${COUNT_MARK_PX}px;display:flex;align-items:center;
      justify-content:center;font-family:'DM Sans',sans-serif;
      font-size:15px;font-weight:600;border:3px solid ${COLOR.surface};
      box-shadow:${PIN_SHADOW};
    ">${count}</div>`;
