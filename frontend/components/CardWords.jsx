// @ts-check
/**
 * Module:   CardWords
 * Purpose:  The first four text lines of a business card: three for the name
 *           and the description together, one for the place. The same height on
 *           every card (Sapir 28/12; heights in app/globals.css «Six text
 *           lines», docs/DESIGN.md «Business cards are one size»).
 * Does NOT: decide what the description says (ProducerCard does) or show how
 *           to receive and order (CardFulfillmentLine).
 * Related:  components/ProducerCard.jsx (the only caller).
 * History:  28/12/2026, taken out of ProducerCard.
 */
import { useLocale, useTranslations } from "next-intl";
import { MapPin } from "@phosphor-icons/react";
import { isDefaultLocale } from "@/i18n/languages";
import { Link } from "@/i18n/navigation";
import RatingCompact from "@/components/ui/RatingCompact";
import { resolveCategoryGlyph } from "@/lib/category-registry";
import { categoryLabel } from "@/lib/category-label";
import { hebrewLang } from "@/lib/hebrew-lang";
import { highlightMatch } from "@/lib/highlight-match";
import { keepNumbersWhole } from "@/lib/keep-numbers-whole";
import { useCityLabel } from "@/lib/place-names-context";
import { hasCardRating } from "@/lib/rating-gate";

const DOT = "\u00a0·\u00a0";

/** What the name leaves of the three lines: two for the description, or one.
 *  One line cuts a sentence to three words, so on a phone, where the place line
 *  names a town and no category, the category stands there whole instead.
 *  `stated`: the list's title says the category, so that line stays empty.
 *  @param {{ leadText: string, category?: string, stated: boolean, hasPlace: boolean }} props */
function Description({ leadText, category, stated, hasPlace }) {
  const givesWay = Boolean(category && hasPlace);
  return (
    <div className="text-sm leading-snug text-fg-muted" data-card-words-room="" data-testid="card-context-zone">
      {leadText ? (
        <>
          {/* MEH-2487: line-clamp works only on display:-webkit-box; never add a
              display utility here. */}
          <p className="line-clamp-2 [overflow-wrap:anywhere]" data-testid="card-description" data-gives-way={givesWay ? "" : undefined} lang={hebrewLang(leadText)}>
            {/* bdi: on /en a Hebrew sentence keeps its full stop at its own end. */}
            <bdi>{keepNumbersWhole(leadText)}</bdi>
          </p>
          {givesWay && !stated && <p className="truncate" data-card-words-short="" data-testid="card-category-short">{category}</p>}
        </>
      ) : category && !stated ? (
        <p className="line-clamp-2" data-testid="location-line">{category}</p>
      ) : null}
    </div>
  );
}

/** One line. From sm the category opens it and gives way first; on a phone the
 *  category is there only when there is no town. A distance with no room beside
 *  the town drops to a second line that is not shown, never a cut number. The
 *  zero-width `before` fills the first line, so it drops when it stands alone too.
 *  `signs`: town names are longer in English, so /en leaves them the sign's room.
 *  @param {{ category?: string, Glyph: any, city?: string, distanceLabel: string | null, signs: boolean }} props */
function Place({ category, Glyph, city, distanceLabel, signs }) {
  const hasPlace = Boolean(city || distanceLabel);
  return (
    <span className="flex h-[1lh] min-w-0 flex-1 items-baseline overflow-hidden max-sm:flex-wrap max-sm:before:content-['\200b']">
      {category && (
        <span className={`min-w-0 max-w-full truncate ${hasPlace ? "max-sm:hidden" : "max-sm:font-normal"}`} data-testid="location-line">
          {signs && Glyph && <Glyph size={14} className="me-1 inline-block align-text-bottom sm:hidden" aria-hidden="true" />}
          {category}
        </span>
      )}
      {/* Outside the text that may be cut, so «…» never swallows it. */}
      {category && hasPlace && <span aria-hidden="true" className="shrink-0 max-sm:hidden">{DOT}</span>}
      {city && (
        // The pin gives way before the town is cut: with no room the town goes to
        // a second line, and the box shows its last line (content-end), so the pin
        // is the one out of sight. Three of 24 towns were cut only for it at 360px
        // (29/12). self-start: a baseline would be read from the hidden line.
        <span className="flex h-[1lh] max-w-full flex-wrap content-end items-baseline self-start overflow-hidden sm:shrink-0">
          {/* From sm the category opens the line, so the pin would stand mid-line. */}
          {signs && <MapPin size={14} weight="bold" className="me-1 shrink-0 self-center sm:hidden" aria-hidden="true" />}
          <span data-testid="card-place" className="max-w-full truncate"><bdi>{city}</bdi></span>
        </span>
      )}
      {distanceLabel && (
        <span className="shrink-0 whitespace-nowrap" data-card-distance="">
          {city && DOT}
          <span data-testid="distance-pill">{distanceLabel}</span>
        </span>
      )}
    </span>
  );
}

/**
 * @param {{ statedCategory?: number | string, producer: any, href: string, linkProps: object, leadText: string, distanceLabel: string | null, highlightQuery?: string | null }} props
 */
export default function CardWords({ producer, href, linkProps, leadText, distanceLabel, highlightQuery = null, statedCategory = undefined }) {
  const t = useTranslations();
  const cityLabel = useCityLabel();
  const hebrew = isDefaultLocale(useLocale());
  const first = producer.categories?.[0];
  const category = first?.name ? categoryLabel(t, first) : undefined;
  const stated = first?.id != null && statedCategory != null && String(first.id) === String(statedCategory);
  const { glyph, isFallback } = resolveCategoryGlyph(first);
  return (
    <div className="flex min-w-0 flex-col gap-1" data-testid="card-identity" data-row-card-words="">
      <div className="flex min-w-0 flex-col gap-1" data-card-words="">
        <Link prefetch={false} {...linkProps} href={href} className="block min-w-0 focus-ring">
          {/* MEH-1028 (CARD-27): 16px name on a phone, 20px from sm. */}
          <h3 className="font-headline-md font-bold text-base sm:text-xl text-text group-hover:text-primary transition-colors duration-fast ease-quart leading-snug line-clamp-2 [overflow-wrap:anywhere] [text-wrap:balance]">
            {/* bdi, not dir on the h3: a name that starts in English keeps its
                own order and still starts at the page's side. */}
            <bdi>{highlightQuery ? highlightMatch(producer.name, highlightQuery) : producer.name}</bdi>
          </h3>
        </Link>
        <Description leadText={leadText} category={category} stated={stated} hasPlace={Boolean(producer.city || distanceLabel)} />
      </div>
      <div className="flex h-[1lh] min-w-0 items-baseline gap-x-2 text-xs font-medium leading-snug text-fg-muted" data-testid="card-context">
        <Place
          category={leadText && !stated ? category : undefined}
          Glyph={isFallback ? null : glyph}
          city={producer.city ? cityLabel(producer.city) : undefined}
          distanceLabel={distanceLabel}
          signs={hebrew}
        />
        {/* MEH-1243: ★ X.X (N). One or two reviews say nothing here (Sapir
            26/12): a count without an average helps no one choose. */}
        {hasCardRating(producer) && (
          <RatingCompact avg={producer.avg_rating} count={producer.reviews_count} size="xs" className="shrink-0" data-testid="card-rating" />
        )}
      </div>
    </div>
  );
}
