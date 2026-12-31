// @ts-check
"use client";

import { cloneElement } from "react";
import { useTranslations } from "next-intl";
import { CaretLeft, Info, SealCheck } from "@phosphor-icons/react";
import { Link as LocaleLink } from "@/i18n/navigation";
import { CODE_TO_KEY, allBadges, topBadges, badgeExplainerHref } from "@/lib/badges";
import { useNow } from "@/lib/use-israel-today";
import { useBadgeCopy, hasKey } from "@/lib/use-badge-copy";
import Popover from "@/components/ui/Popover";
import SourceLink from "@/components/ui/SourceLink";
import { KASHRUT_BUSINESS_PORTAL_URL } from "@/lib/outside-sources";
import { badgeIcon } from "@/lib/chip-icons";
import Pressable from "@/components/ui/Pressable";

/**
 * BadgeRow — horizontal row of pill badges for a producer (MEH-18).
 *
 * MEH-76 chunk 4 (S12 spec): the temporary "מאומת" pill is replaced by the
 * S12 tier chip/seal, rendered from the live ADR-022 public contract
 * (verification_tier / verified_at / verification_doc_type — MEH-762):
 *   verified + license   → gold seal chip + verified_tooltip_license({date})
 *   verified + exemption → gold seal chip + verified_tooltip_exemption({date})
 *   verified + cosmetics → gold seal chip + verified_tooltip_cosmetics({date})
 *                          (MEH-2216 — locked by Sapir 29/08. Before that the
 *                          card seal opened nothing, so a cosmetics business
 *                          carried a trust claim with no stated scope; after
 *                          MEH-2213 made the seal the only licensing signal a
 *                          reader sees, that silence was the whole gap.)
 *   declared             → NO chip on any surface (MEH-1170: the S12 "מוצהר"
 *                          chip contradicted ADR-022 "tier 2 = no badge"; MEH-2710
 *                          also removed the header's «ללא תג מאומת» line — the
 *                          ADR-022 gate 1 explanation lives on /about/process)
 *   null                 → no badge, no negative tag (ADR-022 gate 1)
 *
 * `surface` (S12 §04): "hero" (default — full chip with the word) or "card"
 * (icon-only seal). Declared renders nothing on either surface.
 * {date} renders d.m.yyyy LTR-isolated (LRI/PDI) inside the RTL strings.
 *
 * Props:
 *   producer — producer object (bools + computed fields from /producers)
 *   limit    — optional max number to render (used by ProducerCard)
 *   surface  — "hero" | "card" tier-badge density (default "hero")
 *   nowrap   — MEH-2856: one line (ProducerCard). Two pills keep their
 *              natural width so the card can measure the overflow; a single
 *              pill may still shrink and break inside itself (MEH-2849).
 *
 * Each badge is clickable: tap opens a small popover below with a
 * Hebrew explainer. Outside click + Esc closes. Works on mobile
 * without requiring hover.
 */
// MEH-1711: the card badge names the CERTIFICATION, not a word we invented.
// `CODE_TO_KEY` is imported from its owner, lib/badges.js, which the
// detail page reads too, rather than copied, so the two surfaces cannot drift apart. That
// import is also what preserves the map's WHITELIST role
// (KashrutBadgeStrip.jsx:144 filters unknown codes through it); deriving the
// key with `code.replace(/-/g,"_")` would have produced the same string for
// known codes while silently accepting unknown ones.
//
// Filter BEFORE counting, deliberately: the detail page renders the filtered
// set, so counting raw codes could show "חלק" there and the fallback here for
// the same producer — the exact cross-surface disagreement this ticket closes.
//
// Zero or 2+ codes -> the locked fallback. Naming one certificate out of two
// would be a misstatement, and naming none is the honest state; both are the
// MEH-986 / MEH-1259 legal-compliance posture, not a display preference.
function kosherLabel(producer, tKashrut, fallback, card = false) {
  const codes = (producer?.kashrut_badges ?? []).filter((code) => CODE_TO_KEY[code]);
  if (codes.length !== 1) return fallback;
  const key = `badges.${CODE_TO_KEY[codes[0]]}`;
  // MEH-4339: a card uses the certificate's short name when it has one.
  if (card && hasKey(tKashrut, `${key}.short_label`)) return tKashrut(`${key}.short_label`);
  return tKashrut(`${key}.label`);
}

/**
 * The one entry point every surface that renders a badge label must call.
 *
 * MEH-1711 resolved the label inside BadgeRow's own `.map`, which fixed the
 * visible pills and left one surface behind: ProducerCard builds the `+N`
 * overflow list straight from `allBadges(producer)` (ProducerCard.jsx:349-356)
 * and reads `b.label` off BADGE_CONFIG, never passing through BadgeRow at all.
 * A kosher pill in position 3+ therefore said the fallback while the detail
 * page said "חלק" — the original three-surface contradiction surviving on the
 * one surface nobody was looking at.
 *
 * Exported rather than duplicated so the overflow cannot drift from the pill:
 * the resolution rule (filter through CODE_TO_KEY, then count) lives here once.
 * `badge` must already carry its copy (useBadgeCopy, MEH-2740).
 * Every other badge is returned untouched — this is a label resolver, not a
 * badge filter, and it must not become one.
 */
export function resolveBadgeLabel(badge, producer, tKashrut) {
  return badge.key === "kosher" ? kosherLabel(producer, tKashrut, badge.label) : badge.label;
}

/** MEH-4339: the words a CARD pill shows — the short form where one exists. */
export function resolveCardLabel(badge, producer, tKashrut) {
  const fallback = badge.cardLabel ?? badge.label;
  return badge.key === "kosher" ? kosherLabel(producer, tKashrut, fallback, true) : fallback;
}

/**
 * What is read aloud holds the words that are on the pill (WCAG 2.5.3): the
 * full name where the short one is part of it, both where it is not
 * («Cert. kosher» for «Verified kosher»), so saying either one presses it.
 * @param {{ label: string, cardLabel?: string }} badge
 */
export function spokenLabel({ label, cardLabel }) {
  return !cardLabel || label.includes(cardLabel) ? label : `${cardLabel}, ${label}`;
}

/** @param {{ producer: import("@/types/entities").ProducerSummary, limit?: number, surface?: string, hideKeys?: string[], avoidRef?: import("react").RefObject<HTMLElement>, nowrap?: boolean, stated?: string[] }} props `stated`: see cardBadges (lib/badges.js); read with `limit` only */
export default function BadgeRow({ producer, limit, surface = "hero", hideKeys, avoidRef = null, nowrap = false, stated = undefined }) {
  const t = useTranslations("producer.badge_row");
  const tTier = useTranslations("producer.badge");
  // MEH-1711: same namespace KashrutBadgeStrip.jsx:115 uses, so both surfaces
  // read the identical `kashrut.badges.*.label` strings.
  const tKashrut = useTranslations("kashrut");
  const withCopy = useBadgeCopy();
  const now = useNow();
  const all = (limit != null ? topBadges(producer, limit, now, stated) : allBadges(producer, now)).map((b) => withCopy(b, { producer, now }));
  // MEH-1124 (MEH-1074 Task C): optional per-surface suppression. The producer
  // detail header passes hideKeys={["products", "delivery"]} — the products
  // badge is meaningless next to the page's own products section, and delivery
  // is rendered once in the header's capability strip instead. Card surfaces
  // omit the prop, so their badge set is byte-unchanged (lib/badges.js is SoT).
  const badges = hideKeys?.length ? all.filter((b) => !hideKeys.includes(b.key)) : all;
  if (badges.length === 0) return null;
  // MEH-2856: see the `nowrap` prop above.
  let layout = "flex-wrap";
  // Two+ pills: the row itself must not shrink either — a shrinking row lets
  // its pills spill under «+N» without the card's scrollWidth seeing it.
  if (nowrap) layout = badges.length > 1 ? "flex-nowrap shrink-0 [&>*]:shrink-0" : "flex-nowrap min-w-0";

  return (
    <div
      className={`flex ${layout} items-center gap-1.5`}
      role="list"
      aria-label={t("aria")}
    >
      {badges.map((b) =>
        b.key === "verified" ? (
          <VerifiedTierBadge key="verified" producer={producer} surface={surface} t={tTier} avoidRef={avoidRef} />
        ) : (
          // MEH-1711: only the kosher pill's LABEL is swapped. earnsBadge, the
          // badge set, the ordering, and the max-2 cap are untouched — this
          // changes what the pill says, never who earns it.
          <Badge
            key={b.key}
            badge={{ ...b, label: resolveBadgeLabel(b, producer, tKashrut), cardLabel: resolveCardLabel(b, producer, tKashrut) }}
            surface={surface}
            avoidRef={avoidRef}
          />
        ),
      )}
    </div>
  );
}

// MEH-730: v4 chip recolor (Phase 2 freeze). Green chips carry cream
// (`background`) text per the design's --background fill; the gold chip keeps
// white — cream-on-accent measures 4.48:1, a hair under AA for 12px text
// (white = 5.08:1 ✓). Neutral chips move green-50 → surface-card with
// green-700 ink (v4 --bg-card / --green-dark; green-700 is the closest
// existing token — no third green per ADR-019).
export const COLOR_CLASSES = {
  primary: "bg-primary text-background",
  accent: "bg-accent text-white",
  secondary: "bg-primary text-background",
  muted: "bg-surface-card text-green-700 border border-border",
};

// The hero verified chip's face (gold ring + seal on the card surface). The
// interactive chip below wraps it in a popover button; explainers that show
// the badge as it looks — /about trust cards, /about/badges (MEH-2827) — use
// VerifiedChip, the same face with no button and no popover.
const VERIFIED_CHIP_CLASS =
  "inline-flex items-center gap-1 rounded-full border border-accent/40 bg-surface-card text-accent text-compact px-2.5 py-0.5 font-medium";

export function VerifiedChip({ label, className = "" }) {
  return (
    <span data-testid="verified-chip" className={`${VERIFIED_CHIP_CLASS} ${className}`.trim()}>
      <SealCheck size={14} aria-hidden="true" />
      {label}
    </span>
  );
}

/** d.m.yyyy from a date-only ISO string, LRI/PDI-isolated (S12 bidi lock). */
function formatTierDate(isoDate) {
  if (!isoDate) return null;
  const [y, m, d] = String(isoDate).split("T")[0].split("-").map(Number);
  if (!y || !m || !d) return null;
  return `\u2066${d}.${m}.${y}\u2069`;
}

/**
 * MEH-1843 — the hero/masthead popover body, derived from what was actually
 * checked instead of one absolute sentence for everyone.
 *
 * The retired copy ("...עובר אישור ידני ופועל ברישיון") was false for two of the
 * three doc types: an `exemption` business operates lawfully with NO licence
 * (honey, raw produce), and `cosmetics` fell through to the same claim. That put
 * the popover in direct conflict with /terms §4, which already disclaims any
 * guarantee about licences.
 *
 * Exported because ImageGallery's masthead seal renders this same popover on the
 * same producer page — one owner, so the two cannot drift. (A shared home in
 * lib/ would read better; the shared-extraction axis is MEH-800's, so this stays
 * a named export here rather than opening a new file under this ticket.)
 *
 * `hasDate` drives an ICU select rather than concatenation, so a missing
 * verified_at drops the whole " נבדק ב-…" clause instead of leaving a dangling
 * preposition or an empty placeholder.
 */
function getVerifiedPopoverBody(producer, t) {
  const date = formatTierDate(producer?.verified_at);
  const key =
    {
      license: "verified_popover_body_license",
      exemption: "verified_popover_body_exemption",
      cosmetics: "verified_popover_body_cosmetics",
    }[producer?.verification_doc_type] ?? "verified_popover_body_generic";
  return t(key, { hasDate: date ? "yes" : "no", date: date ?? "" });
}

/** Locked tooltip per doc type — null = render chip without a popover. */
function getVerifiedTooltip(producer, t) {
  const date = formatTierDate(producer?.verified_at);
  if (!date) return null;
  switch (producer?.verification_doc_type) {
    case "license":
      return t("verified_tooltip_license", { date });
    case "exemption":
      return t("verified_tooltip_exemption", { date });
    case "cosmetics":
      // MEH-2216. The copy names the scope in plain Hebrew rather than the
      // registry's official term ("מרשם העוסקים בתמרוקים"), which is accurate
      // and unreadable -- the MEH-1548 precedent. It mirrors its two siblings
      // above exactly: <document> + הוגש ונבדק בתאריך + {date}, no promise.
      return t("verified_tooltip_cosmetics", { date });
    default:
      // An unrecognised doc_type earns the seal but states no scope, which is
      // the honest fallback: better silent than claiming a check we cannot name.
      return null;
  }
}

/**
 * The hit area of a badge chip, per surface.
 * Business page ("hero"): `.tap-area` grows the chip to 44×44 (MEH-3827).
 * Card ("card"): the chip's own box only, at least 24×24 (WCAG 2.5.8 AA).
 * DO NOT add `.tap-area` back on the card — the chips sit over the card's
 * photo link, and the 44px band (12px above and below a row of pills) took
 * taps meant for the photo: each one opened or closed the badge popover
 * instead of the business page, «4 taps until it opened» on prod 04/12
 * (MEH-4162).
 * @param {string} surface
 */
function badgeHitArea(surface) {
  return surface === "card" ? "" : "tap-area ";
}

/**
 * S12 verified chip/seal — gold seal glyph; the word "מאומת" only on the
 * hero surface (cards drop to icon-only so the name stays the hero).
 */
function VerifiedTierBadge({ producer, surface, t, avoidRef = null }) {
  const tCommon = useTranslations("common.aria"); // MEH-3271: sheet ✕
  const tooltip = getVerifiedTooltip(producer, t);
  const ariaLabel = tooltip ? t("aria_verified", { tooltip }) : t("aria_verified_plain");
  const iconOnly = surface === "card";

  // MEH-800: the chip carries no onClick of its own in the popover branch —
  // ui/Popover injects the toggle + the card-Link tap guard (S12 §03).
  // MEH-813: outer <button> is a transparent ≥24×24 hit-area (WCAG 2.5.8 AA).
  // The visible pill lives in the inner <span> so bg/border/padding/text stay
  // byte-identical to pre-MEH-813. Focus ring stays around the pill (not the
  // larger hit-box) via group-focus-visible so ring geometry is unchanged.
  // The iconOnly seal was already 26×26 (border + p-1 + 16px glyph); min-h/-w
  // here are defensive parity, not a visual delta.
  const chip = (
    <Pressable
      type="button"
      aria-label={ariaLabel}
      data-badge="verified"
      className={`${badgeHitArea(surface)}group inline-flex items-center justify-center min-h-[24px] min-w-[24px] focus:outline-none`}
    >
      <span
        className={
          iconOnly
            ? // Card seal sits over the photo (shipped Assembly-v2 slot) —
              // surface-card backing keeps the gold glyph legible there.
              "inline-flex items-center rounded-full bg-surface-card border border-accent/40 text-accent p-1 group-focus-visible:ring-2 group-focus-visible:ring-primary"
            : // MEH-2032: bg-accent/10 on the cream page background computed 4.07:1
              // (AA fail for 12px text) — same usage-level fix as the iconOnly
              // branch above (MEH-2025/#2825): solid bg-surface-card gets accent
              // to 5.19:1.
              `${VERIFIED_CHIP_CLASS} group-focus-visible:ring-2 group-focus-visible:ring-primary transition`
        }
      >
        <SealCheck size={iconOnly ? 16 : 14} aria-hidden="true" />
        {!iconOnly && t("verified_label")}
        {/* MEH-4171: ⓘ tells a phone visitor the chip opens an explanation
            (no hover on touch). Business page only — cards stay clean. */}
        {!iconOnly && <Info size={12} aria-hidden="true" data-testid="badge-info-icon-verified" />}
      </span>
    </Pressable>
  );

  // MEH-1334: the hero seal gets the richer verification popover — the manual
  // approval + licensing story (DNA-LOCK differentiator) was invisible behind
  // a date-only tooltip. Content = the LOCKED v3 copy exactly: title + body +
  // link out. MEH-1840: the link target moved /about#verification → /about/process
  // — the acceptance-process page is the canonical "how we vet" surface, while the
  // /about section is a summary. The #verification anchor stays live on /about
  // (AboutClient.jsx, MEH-3667: on the trust summary) so existing deep-links keep resolving. Same retarget applied
  // to the duplicate popover in ImageGallery.jsx (masthead seal) — the two must
  // not diverge, they render identically on the same producer page.
  // MEH-1334 chunk-2 (CLARIFY c) deliberately made this popover DATELESS and
  // one-size-fits-all. MEH-1843 reverses both halves of that: the body is now
  // per-doc-type and carries the check date again. Not a regression of that
  // decision — a supersession of it, on newer grounds (copy-honesty guard +
  // the /terms §4 conflict, since the flat "פועל ברישיון" claim was untrue for
  // exemption and cosmetics businesses). The industry pattern it now follows —
  // declared scope + a date + no promise — is Thumbtack/Airbnb/Yelp's.
  // Unchanged from MEH-1334: the verified SEAL only renders for
  // verification_tier === "verified" (badges.js:140), so this popover can never
  // make a trust claim on a non-verified producer (CLARIFY a/b). Cards keep
  // their own compact date tooltip via the non-hero branch below.
  if (surface === "hero") {
    return (
      <span role="listitem" className="inline-block">
        <Popover
          trigger={chip}
          role="dialog"
          sheetOnMobile
          closeLabel={tCommon("close")} // MEH-3271
          contentTestId="badge-tooltip-verified"
          contentClassName="w-64 flex flex-col gap-1.5"
          sheetContentClassName="flex flex-col gap-2"
        >
          <span className="flex items-center gap-1.5 font-bold text-sm text-text">
            <SealCheck size={18} className="text-primary" weight="fill" aria-hidden="true" />
            {t("verified_popover_title")}
          </span>
          <span className="block text-sm leading-relaxed">
            {getVerifiedPopoverBody(producer, t)}
          </span>
          <LocaleLink
            href="/about/process"
            className="inline-flex items-center gap-1 font-semibold text-primary hover:text-primary-dark"
          >
            {t("verified_popover_link")}
            {/* Forward chevron points LEFT in RTL (MEH-1334 revision-1 #11) */}
            <CaretLeft size={14} aria-hidden="true" className="ltr:rotate-180" />
          </LocaleLink>
        </Popover>
      </span>
    );
  }

  return (
    <span role="listitem" className="inline-block">
      {tooltip ? (
        <Popover trigger={chip} contentTestId="badge-tooltip-verified" contentClassName="w-52" overlay={Boolean(avoidRef)} avoidRef={avoidRef}>
          {tooltip}
        </Popover>
      ) : (
        // No tooltip -> no popover. Since MEH-2216 that is only an
        // unrecognised doc_type: license, exemption and cosmetics all resolve
        // to copy above. Keeps the card-Link tap guard the popover branch
        // gets from ui/Popover.
        <span className="relative inline-block">
          {cloneElement(chip, {
            onClick: (e) => {
              e.stopPropagation();
              e.preventDefault();
            },
          })}
        </span>
      )}
    </span>
  );
}

function Badge({ badge, surface = "hero", avoidRef = null }) {
  const tBadges = useTranslations("badges");
  const colorClass = COLOR_CLASSES[badge.color] || COLOR_CLASSES.muted;
  // MEH-2584: the card pill is tighter (12px glyph, 2px gap, px-2) so
  // "חדש" + an iconed badge + the +N still fit one line in a 166px mobile card
  // (measured at 375); the name plate's pb-12 only clears one line.
  const compact = surface === "card";
  const icon = badgeIcon(badge.key, compact ? 12 : 14);

  // MEH-1492: on the HERO surface (producer detail), a badge with an aboutHref
  // (recommended → /about/badges#editors-pick) turns its popover body into a link — the
  // locked tooltip copy becomes the clickable explainer to the criteria + the
  // ADR-030 "can't be bought" promise. Mirrors the verified seal's hero-only
  // link-out popover above (which MEH-1840 retargeted to /about/process); no new
  // copy. MEH-3667: `recommended` points at /about/badges#editors-pick, where
  // the full criteria moved from /about (lib/badges.js aboutHref).
  // Card surfaces keep the compact plain-text tooltip (never mount a locale link).
  // MEH-2701: every other hero badge links to its group on /about/badges, so
  // the short tooltip always leads to the full explanation of who stands behind
  // the claim. An explicit aboutHref (recommended) still wins.
  const linkOut = surface === "hero";
  const explainer = linkOut ? (
    <LocaleLink
      href={badge.aboutHref ?? badgeExplainerHref(badge)}
      className="inline-flex items-start gap-1 font-medium text-primary hover:text-primary-dark"
    >
      <span>{badge.tooltip}</span>
      {/* Forward chevron points LEFT in RTL (mirrors the verified popover). */}
      <CaretLeft size={14} className="ltr:rotate-180 mt-0.5 shrink-0" aria-hidden="true" />
    </LocaleLink>
  ) : (
    badge.tooltip
  );
  // MEH-4459: on the business page the kosher popover also links to the
  // Rabbinate's portal, where anyone can check a certificate themselves.
  const popoverBody =
    linkOut && badge.key === "kosher" ? (
      <span className="flex flex-col gap-1.5">
        {explainer}
        <SourceLink href={KASHRUT_BUSINESS_PORTAL_URL} testId="badge-kosher-portal-link">
          {tBadges("kosher.portal_link")}
        </SourceLink>
      </span>
    ) : (
      explainer
    );

  // MEH-800: click-popover routed through ui/Popover — the primitive owns
  // the toggle, Esc/outside-click dismissal, and the ProducerCard-Link tap
  // guard that used to live inline here.
  return (
    // MEH-2849: a long label (e.g. «עסק של מילואימניקים» at 200% text on a 375
    // card) stays inside the card instead of running past it — measured 35px
    // off-screen before. On the page it wraps (min-w-0 + overflow-wrap); on a
    // card it is cut with an ellipsis since MEH-4339 (see the label below).
    // What makes it fit is the label's min-w-0 +
    // overflow-wrap / truncate (the Popover's inline-block wrapper then fits the
    // available width); max-w-full keeps each box from asking for more.
    // rounded-xl, not rounded-full: on a one-line pill the 0.75rem radius is
    // ≥ half its height, so the ends are exactly as round as before (it scales
    // with rem, so this holds at 200% too); on a wrapped pill it stays a
    // rounded rectangle instead of swelling into an ellipse. Labels that fit
    // render as before.
    // MEH-4339: on a card every box down to the label may shrink (min-w-0 /
    // max-w-full, the Popover's own wrapper included), so the label's ellipsis
    // can take effect instead of the pill running out of the card.
    <span role="listitem" className={compact ? "flex min-w-0 max-w-full [&>span]:max-w-full" : "inline-block max-w-full"}>
      <Popover
        contentTestId={`badge-tooltip-${badge.key}`}
        contentClassName="w-52"
        // MEH-1593: ProducerCard supplies the badge strip as the boundary, which
        // switches this popover to the MEH-1592 overlay mode. Hero surfaces pass
        // no ref and are byte-identical.
        overlay={Boolean(avoidRef)}
        avoidRef={avoidRef}
        trigger={
          // MEH-813: outer button = ≥24×24 hit-area (WCAG 2.5.8 AA); visible
          // pill in inner span keeps byte-identical bg/border/padding.
          <Pressable
            type="button"
            aria-label={`${spokenLabel(badge)}: ${badge.tooltip}`}
            data-badge={badge.key}
            className={`${badgeHitArea(surface)}group inline-flex items-center justify-center min-h-[24px] min-w-[24px] max-w-full focus:outline-none`}
          >
            <span className={`inline-flex items-center max-w-full ${compact ? "min-w-0 gap-0.5 px-2 text-compact" : "gap-1 px-2.5 text-compact"} py-0.5 rounded-xl font-medium group-focus-visible:ring-2 group-focus-visible:ring-primary transition ${colorClass}`}>
              {/* MEH-2584: same glyph as the filter chip (lib/chip-icons.js),
                  aria-hidden — the label stays the accessible name. */}
              {/* On the narrowest phones a card's pill keeps its words, not its
                  glyph: beside «+N» there is no room for both at 320px. */}
              {icon && <span aria-hidden="true" className={`inline-flex shrink-0 ${compact ? "max-[359px]:hidden" : ""}`}>{icon}</span>}
              {/* MEH-4339: on a card the label is ONE line — a short card label
                  (cardLabel) where the full one is too long, and an ellipsis if
                  even that does not fit (large text). A card badge that broke
                  inside itself (MEH-2849) stacked «עסק של מילואימניקים» letter
                  by letter at 200% and took half the photo at 375. The button's
                  aria-label and the tap note keep the full words. The business
                  page still wraps: it has the room. */}
              <span className={compact ? "min-w-0 truncate" : "min-w-0 [overflow-wrap:anywhere]"}>
                {compact || !badge.cardLabel || badge.cardLabel === badge.label ? (
                  badge.cardLabel ?? badge.label
                ) : (
                  // On a phone the page takes the short label too, so this badge
                  // and «מאומת» share one line beside the logo (Sapir 28/12).
                  <>
                    <span className="md:hidden">{badge.cardLabel}</span>
                    <span className="hidden md:inline">{badge.label}</span>
                  </>
                )}
              </span>
              {/* MEH-4171: same ⓘ signifier as the «מאומת» chip, page only. */}
              {!compact && <Info size={12} aria-hidden="true" className="shrink-0" data-testid={`badge-info-icon-${badge.key}`} />}
            </span>
          </Pressable>
        }
      >
        {popoverBody}
      </Popover>
    </span>
  );
}
