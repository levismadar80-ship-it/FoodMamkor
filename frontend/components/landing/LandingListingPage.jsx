// @ts-check
/**
 * Module:   LandingListingPage
 * Purpose:  The body shared by the MEH-4406 landing pages (a category across
 *           the country, a region): JSON-LD, breadcrumb, H1, count line, the
 *           business grid, chip rows and the way back to /producers.
 * Does NOT: fetch or gate anything — the route resolves the page (and 404s
 *           under the threshold) before this renders.
 * Related:  app/[locale]/producers/[category]/[region]/page.js — the same
 *           layout for the category x region cells, kept inline there.
 * History:  MEH-4406 (creation, 2026-12-07).
 */
import BusinessListHeading from "@/components/BusinessListHeading";
import BusinessCardGrid from "@/components/BusinessCardGrid";
import BusinessListBar from "@/components/BusinessListBar";
import ProducerCard from "@/components/ProducerCard";
import Breadcrumb from "@/components/Breadcrumb";
import BackLink from "@/components/ui/BackLink";
import PageTitle from "@/components/ui/PageTitle";
import LandingCityButton from "@/components/landing/LandingCityButton";
import LandingSort from "@/components/landing/LandingSort";
import LandingChipNav from "@/components/landing/LandingChipNav";
import { cardImagePriority } from "@/lib/card-image-priority";
import { serializeJsonLd } from "@/lib/seo";

/**
 * @param {{
 *   jsonLd: object | null,
 *   heading: string,
 *   countLine: string,
 *   hubLabel: string,
 *   backLabel: string,
 *   items: { id: string, name: string }[],
 *   referrer: string,
 *   statedCategory?: number,
 *   mapHref?: string,
 *   title?: import("react").ReactNode,
 *   cityButton?: import("react").ComponentProps<typeof LandingCityButton> | null,
 *   ratingEnabled?: boolean | null,
 *   chipGroups: { heading: string, testId: string, links: { key: string, href: string, label: string }[] }[],
 * }} props
 */
export default function LandingListingPage({ jsonLd, heading, countLine, hubLabel, backLabel, items, referrer, statedCategory, mapHref, chipGroups, title = heading, cityButton = null, ratingEnabled = false }) {
  return (
    // MEH-4605: a div, not <main> — the layout already renders <main id="main-content">.
    <div className="mx-auto w-full max-w-7xl px-4 py-8 md:py-12">
      {jsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />
      )}
      <Breadcrumb className="mb-4" items={[{ href: "/producers", label: hubLabel }, { label: heading }]} />
      {title && <PageTitle kind="tool">{title}</PageTitle>}
      {cityButton && <LandingCityButton {...cityButton} />}
      <BusinessListBar mapHref={mapHref} noFloatingMap className="mt-3"
        sort={items.length > 1 && cityButton?.filterQuery !== undefined && <LandingSort filterQuery={cityButton.filterQuery} ratingEnabled={ratingEnabled} />}>
        {title ? (
          <p className="text-base text-fg-muted max-md:text-sm" data-testid="landing-count-line">{countLine}</p>
        ) : (
          <PageTitle kind="count" data-testid="landing-count-line">{countLine}</PageTitle>
        )}
      </BusinessListBar>
      <BusinessListHeading />
      <BusinessCardGrid className="mt-2 md:mt-8">
        {items.map((producer, i) => (
          // MEH-2233: the LCP here is a first-row card photo.
          <ProducerCard key={producer.id} producer={producer} referrer={referrer} statedCategory={statedCategory} imagePriority={cardImagePriority(i)} />
        ))}
      </BusinessCardGrid>
      <div className="mt-2">
        {chipGroups.map((group) => (
          <LandingChipNav key={group.testId} heading={group.heading} testId={group.testId} links={group.links} />
        ))}
      </div>
      <p className="mt-10">
        <BackLink href="/producers" label={backLabel} />
      </p>
    </div>
  );
}
