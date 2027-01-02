// @ts-check
import MarkedText from "@/components/ui/MarkedText";
import { Link } from "@/i18n/navigation";
import { uiNames } from "@/components/ui/UiNames";

// MEH-1630 chunk 1 (decision 1): disc geometry per `size`. Class strings are
// literals so Tailwind's scanner sees w-16/w-20/w-24 — never build them by
// concatenation, the JIT would drop them.
const CIRCLE_SIZES = {
  sm: { disc: "w-16 h-16", icon: 28 },
  md: { disc: "w-20 h-20", icon: 32 },
  lg: { disc: "w-24 h-24", icon: 40 },
};

/** With no description the title keeps the room the description gives a button. */
const titleGap = (description, control) => (!description && control ? "mb-6" : "mb-2");

/** The way home leaves the page, so it has the arrow of every other way back.
 * @param {string | undefined} href @param {import("react").ReactNode} label */
const homeMarked = (href, label) => (href === "/" ? <MarkedText mark="back">{label}</MarkedText> : label);

/** @param {{ icon?: import("react").ElementType, emoji?: string, title?: import("react").ReactNode, description?: import("react").ReactNode, ctaLabel?: import("react").ReactNode, ctaHref?: string, ctaOnClick?: (e: import("react").MouseEvent) => void, secondaryLabel?: import("react").ReactNode, secondaryHref?: string, example?: import("react").ReactNode, circle?: boolean, size?: "sm"|"md"|"lg", gated?: boolean, unblockLabel?: import("react").ReactNode, unblockHref?: string, headingLevel?: 2|3, quiet?: boolean, action?: import("react").ReactNode, compact?: boolean }} props */
export default function EmptyState({
  // MEH-979b: `icon` is the Emoji-LOCK-safe visual — pass a Phosphor icon
  // component (e.g. ShoppingCart). `emoji` is the legacy prop still used by
  // the not-yet-migrated consumers; prefer `icon` for new usages.
  icon: Icon,
  emoji,
  title,
  description,
  ctaLabel,
  ctaHref,
  ctaOnClick,
  secondaryLabel,
  secondaryHref,
  // MEH-1097 (F15): optional ghost "this is what a good entry looks like" card,
  // rendered under the description. Presentational only — aria-hidden and
  // non-interactive; existing consumers that omit it are unaffected.
  example,
  // MEH-1630 chunk 1 (decision 2): `circle` puts the icon inside the green disc
  // that nine inline empty-state blocks hand-rolled, so chunk 2 can delete them
  // rather than keep a second system alive. Off by default — every existing
  // call site renders the bare icon exactly as before.
  circle = false,
  // MEH-1630 chunk 1 (decision 1): disc size, so chunk 2 can migrate each block
  // at the geometry it already has instead of normalizing. Normalization is
  // deferred to chunk 3 and is blocked by MEH-1727 (webfonts blocked in E2E →
  // VRT regeneration is untrustworthy, must not be run).
  // Inert unless `circle` is set.
  size = "sm",
  // MEH-1630 chunk 1 (decision 4): `gated` is a blocked action — NN/g's rule is
  // that it gets no control at all, not a disabled one. Suppresses the primary
  // CTA even when ctaLabel + a handler are passed, so a caller cannot half-gate
  // a surface by forgetting to strip props. Off by default.
  gated = false,
  // MEH-1630 chunk 1 (decision 3): the way out of a gated state has its own
  // pair, separate from `secondaryLabel`/`secondaryHref` — those keep their
  // existing meaning for the NON-gated case only. One prop, one rendering.
  unblockLabel,
  unblockHref,
  // MEH-3191: the title's heading level. Default h3 (unchanged for every
  // caller); a page whose h1 sits right above the empty state passes 2, so
  // the outline does not skip a level (axe heading-order).
  headingLevel = 3,
  // 24/12/2026: a page that has real businesses to show under it says «nothing
  // here yet» in two lines at the start, with no icon, no circle and nothing
  // centred, so the businesses are in the first screen. Off by default: every
  // other caller is unchanged. Title and description only.
  quiet = false,
  // MEH-4882: one control of the caller's own under the text (an outlined link
  // beside a page that already has its filled button), where the CTA would sit.
  action = null,
  // 27/12/2026: inside a narrow container (a card at 200% text) the side
  // padding steps down, so the words keep their room without the caller
  // pulling the box past its card (spec 94 on #8046). Off by default.
  compact = false,
}) {
  const TitleTag = headingLevel === 2 ? "h2" : "h3";
  // Gating wins over any CTA the caller passed — see the `gated` note above.
  const showCta = !gated && ctaLabel && (ctaHref || ctaOnClick);
  const showUnblockLink = gated && unblockLabel && unblockHref;
  // Unknown size falls back to the default. `hasOwn`, not `CIRCLE_SIZES[size]
  // || …`: a plain object inherits from Object.prototype, so `size="constructor"`
  // (or toString / valueOf / __proto__) returns a TRUTHY non-config, the `||`
  // never fires, and the disc renders as `className="undefined …"` with an
  // undefined icon size. Own-key lookup is the only form that actually holds.
  const disc = Object.hasOwn(CIRCLE_SIZES, size) ? CIRCLE_SIZES[size] : CIRCLE_SIZES.sm;

  if (quiet) {
    return (
      <div className="pt-4 pb-6 text-start" data-testid="empty-state-quiet">
        <TitleTag className="font-headline-md text-xl font-bold text-text">{title}</TitleTag>
        {description && <p className="mt-1 text-base text-fg-muted">{uiNames(description)}</p>}
      </div>
    );
  }

  return (
    <div className={`text-center py-12 px-6${compact ? " [@container_(max-width:12rem)]:px-0" : ""}`}>
      {Icon && circle ? (
        <div
          className={`${disc.disc} rounded-full bg-green-50 mx-auto mb-4 flex items-center justify-center`}
          aria-hidden="true"
        >
          <Icon size={disc.icon} className="text-primary" />
        </div>
      ) : Icon ? (
        <Icon size={64} className="text-primary mx-auto mb-4" aria-hidden="true" />
      ) : emoji ? (
        <p className="text-5xl mb-4" aria-hidden="true">
          {emoji}
        </p>
      ) : null}
      <TitleTag className={`font-headline-md text-2xl font-bold text-text ${titleGap(description, action || showCta || showUnblockLink)}`}>{title}</TitleTag>
      {description && (
        <p className="text-base text-fg-muted max-w-xs mx-auto mb-6">{uiNames(description)}</p>
      )}
      {example && (
        <div aria-hidden="true" className="mb-6 flex justify-center">
          {example}
        </div>
      )}
      {action}
      {showUnblockLink && (
        // Tap-target floor (DESIGN.md § "Tap-target floor (reach)"): a bare text
        // link is ~20px tall, and in a gated state it is the ONLY control on
        // screen. The floor is on the hit AREA — "≥ 44 × 44px … enlarged with
        // `min-h-touch min-w-touch` plus `flex items-center justify-center`"
        // — so BOTH axes are pinned, not just height. `unblockLabel` is a free
        // prop on a component used across 20+ surfaces: a long label satisfies
        // the width incidentally, a short one ("עוד") renders a ~25px-wide
        // target under a 44px-tall box and misses the floor on the axis nobody
        // checked. justify-center keeps a sub-44px label centred in the box
        // rather than pinned to the inline start; it is a no-op once the label
        // is wider. WhatsThis.jsx:37 carries the same half-fix — pre-existing,
        // out of scope here, flagged rather than changed.
        <Link
          href={unblockHref}
          className="min-h-touch min-w-touch inline-flex items-center justify-center text-sm font-medium text-primary text-link hover:text-primary-dark focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-sm transition"
        >
          {unblockLabel}
        </Link>
      )}
      {showCta && (
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          {ctaHref ? (
            <Link
              href={ctaHref}
              className="inline-block bg-primary text-white rounded-full px-6 py-3 text-sm font-medium hover:bg-primary-dark transition focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            >
              {homeMarked(ctaHref, ctaLabel)}
            </Link>
          ) : (
            <button
              onClick={ctaOnClick}
              className="inline-block bg-primary text-white rounded-full px-6 py-3 text-sm font-medium hover:bg-primary-dark transition focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            >
              {ctaLabel}
            </button>
          )}
          {secondaryLabel && secondaryHref && (
            <Link
              href={secondaryHref}
              className="inline-block border border-transparent quiet-fill text-text rounded-full px-6 py-3 text-sm font-medium transition"
            >
              {homeMarked(secondaryHref, secondaryLabel)}
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
