// @ts-check
import Image from "next/image";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import BusinessCtaLink from "@/components/BusinessCtaLink";
import FaqRow from "@/components/FaqRow";
import { JOIN_COMPARE_PATH } from "@/components/join/JoinCompare";
import JoinComparePicker from "@/components/join/JoinComparePicker";
import { ChatScene, HandoffScene } from "@/components/join/JoinCompareScene";
import ComparisonTable from "@/components/ui/ComparisonTable";
import { JOIN_CTA } from "@/components/join/join-cta";
import HowSteps from "@/components/offer-detail/HowSteps";
import BackLink from "@/components/ui/BackLink";
import PageTitle from "@/components/ui/PageTitle";
import SectionHeading from "@/components/ui/SectionHeading";
import { PRICING_PATH, latestPriceList, pricingCopyValues } from "@/lib/pricing";
import { buildSeoPageMetadata } from "@/lib/seo-page-metadata";

/**
 * Module:   join/compare/page
 * Purpose:  «I already have Instagram, or a site of my own, why Mehamakor
 *           too?» as a page to send to an owner who asks and to find in search.
 *           Two comparisons behind one choice: no site yet (social media,
 *           messages, phone, a stand or a street shop), and the business's own
 *           site or online shop (#site). Each gives a straight
 *           answer first, says when we are not needed, and marks the stronger
 *           side of every topic, theirs included.
 * Touches:  nothing: a static server page (the choice is a client island).
 * Does NOT: own the short blocks on /join and /join/tools
 *           (components/join/JoinCompare.jsx) or the price numbers
 *           (lib/pricing.js; the full list is /join/pricing).
 * Related:  app/[locale]/join/page.js and join/tools/page.js (link here).
 * History:  MEH-4574 (creation, 24/12/2026; redrawn the same day after Sapir's
 *           «זה לא השוואה מספיק טובה»: the own-site comparison, a scene of
 *           both sides, and marks that also go to the other side; then the
 *           choice became «do you have a site», so a market stand or a
 *           phone-order business finds itself here too).
 *
 * What makes the own-site claims true: signup reads a site's details
 * (backend services/site_scan.py) and a Shopify or WooCommerce product list,
 * text only (services/store_products.py); the main button can lead to the
 * business's site (lib/contact-method.js, `website` / `external_order`); a
 * Google Sheet re-read is one tap (components/CatalogSync.jsx); orders on the
 * business's own site carry no commission (pricing.page.results_lead).
 *
 * Pictures: the sample shop's own screens (same-origin files; shop-top.webp and
 * the challah were shot from the demo bakery on staging, 24/12/2026). Each is cut above its contact bar, so the page shows
 * no other company's mark.
 */

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// The side each topic favours. Not a scoreboard to win: the rows the other side
// takes are what an owner checks first. `null` = no clear advantage.
const COMPARISONS = [
  {
    value: "social",
    column: "compare.col_social",
    Scene: ChatScene,
    steps: ["open", "link", "post"],
    rows: { audience: "other", found: null, prices: "ours", orders: "ours", payment: null, contact: "other" },
    faq: ["market", "phone", "price", "weekly", "address", "workshops"],
  },
  {
    value: "site",
    column: "compare_page.col_site",
    Scene: HandoffScene,
    steps: ["import", "photos", "main_link"],
    rows: { found: null, payment: "other", design: "other", cost: null, update: "other" },
    faq: ["system", "google", "stock", "shipping"],
  },
];
const SHOP_SHOT = "/images/join/shop-top.webp";
const MAP_SHOT = "/images/join/clip-found-poster.webp";
const WRAP = "mx-auto max-w-5xl px-4 sm:px-6";
const SHOT_FRAME = "absolute overflow-hidden rounded-xl border border-border bg-surface-card";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildSeoPageMetadata(locale, { namespace: "seo.join_compare", path: JOIN_COMPARE_PATH });
}

/** The same mark /join puts on its clip: the shop in the pictures is a sample, its name and badge included. */
function SampleTag({ label, place }) {
  return (
    <span aria-hidden="true" data-testid="join-sample-label" className={`absolute ${place} rounded-full border border-border bg-surface-card px-2.5 py-0.5 text-xs font-medium text-text`}>
      {label}
    </span>
  );
}

/** The page's picture: the sample shop, with the map it is found on behind it. */
function HeroShots({ alt }) {
  return (
    <div className="relative mx-auto aspect-[10/9] w-full max-w-md overflow-hidden rounded-xl bg-background-alt lg:max-w-none" data-testid="join-compare-page-picture">
      <div className={`${SHOT_FRAME} end-[6%] top-[30%] aspect-[39/60] w-[42%]`}>
        <Image src={MAP_SHOT} alt="" fill sizes="(min-width: 1024px) 190px, 42vw" className="object-cover object-top" />
      </div>
      <div className={`${SHOT_FRAME} start-[6%] top-[8%] aspect-[780/870] w-[62%]`}>
        <Image src={SHOP_SHOT} alt={alt} fill priority sizes="(min-width: 1024px) 280px, 62vw" className="object-cover object-top" />
        <SampleTag label={alt} place="top-2 start-2" />
      </div>
    </div>
  );
}

/** One comparison: the answer, the same moment on both sides, the table, the steps. */
function Comparison({ comparison, column, t, sampleLabel }) {
  const { value, Scene, steps, rows, faq } = comparison;
  const tOne = (/** @type {string} */ key) => t(`${value}.${key}`);
  const headingId = `join-compare-${value}-heading`;
  return (
    <div className="space-y-10 sm:space-y-14" data-testid={`join-compare-${value}`}>
      <div className="max-w-2xl">
        <SectionHeading className="mb-3 text-balance">{tOne("answer_title")}</SectionHeading>
        <p className="text-lg leading-relaxed text-pretty text-text/85">{tOne("answer")}</p>
      </div>
      <section className="rounded-xl bg-background-alt p-4 sm:p-8">
        <SectionHeading size="content" className="mb-5">{tOne("scene_title")}</SectionHeading>
        <Scene t={tOne} tag={sampleLabel} />
      </section>
      <section>
        <SectionHeading id={headingId} className="mb-5 text-balance">{tOne("table_title")}</SectionHeading>
        <ComparisonTable
          labelledBy={headingId}
          columns={{ topic: t("col_topic"), other: column, ours: t("col_page") }}
          stronger={t("stronger")}
          rows={Object.entries(rows).map(([key, wins]) => ({
            key,
            wins,
            topic: tOne(`rows.${key}.topic`),
            other: tOne(`rows.${key}.other`),
            ours: tOne(`rows.${key}.ours`),
          }))}
        />
        <p className="mt-3 max-w-2xl text-sm text-fg-muted">{tOne("note")}</p>
      </section>
      <div className="max-w-2xl">
        <HowSteps title={tOne("steps_title")} steps={steps.map((step) => tOne(`steps.${step}`))} headingId={`${headingId}-steps`} headingSize="page" />
      </div>
      <section>
        <SectionHeading className="mb-5 text-balance">{t("faq_title")}</SectionHeading>
        <div className="max-w-3xl space-y-3">
          {faq.map((key) => (
            <FaqRow key={key} question={tOne(`faq.${key}.q`)}>{tOne(`faq.${key}.a`)}</FaqRow>
          ))}
          {/* The same answer closes both comparisons. */}
          <FaqRow question={t("faq_leave.q")}>{t("faq_leave.a")}</FaqRow>
        </div>
      </section>
    </div>
  );
}

/**
 * The price answer: free today first and larger, then what comes later, a
 * sentence to a row, with the percent and the monthly price. On a phone the
 * button comes last; on a desktop it sits under the answer, next to the card.
 */
function Cost({ title, now, later, linkLabel, children }) {
  return (
    <section className={`${WRAP} grid gap-6 py-10 sm:py-16 lg:grid-cols-[1fr_1.15fr] lg:grid-rows-[auto_1fr] lg:gap-x-14`} data-testid="join-compare-page-cost">
      <div>
        <SectionHeading className="mb-3">{title}</SectionHeading>
        <p className="text-lg font-semibold leading-relaxed text-pretty">{now}</p>
      </div>
      <div className="rounded-lg border border-border bg-surface-card p-5 leading-relaxed sm:p-8 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <ul className="divide-y divide-border text-text/85">
          {later.map((line) => (
            <li key={line} className="py-3 text-pretty first:pt-0">{line}</li>
          ))}
        </ul>
        <Link
          href={PRICING_PATH}
          className="tap-area mt-1 inline-block rounded font-semibold text-primary underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {linkLabel}
        </Link>
      </div>
      <div className="lg:col-start-1 lg:row-start-2">{children}</div>
    </section>
  );
}

export default async function JoinComparePage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "join" });
  const tPricing = await getTranslations({ locale, namespace: "pricing" });
  // What will be charged, so the last price list and not the one in force today:
  // nobody pays during the launch (list 2, from 1/1/2027, has another percent).
  const pricingValues = pricingCopyValues(latestPriceList());
  return (
    <div className="min-h-svh bg-background text-text">
      <div className={`${WRAP} pt-4 sm:pt-6`}>
        <BackLink href="/join" label={tPricing("page.back_link")} data-testid="join-compare-page-back" />
        <div className="pb-4 pt-6 lg:pt-10">
          <JoinComparePicker
            label={t("compare_page.pick_label")}
            picture={<HeroShots alt={t("features.sample_label")} />}
            intro={
              <header>
                <PageTitle kind="hero" tone="primary" className="mb-5 text-balance">
                  {t("compare_page.h1")}
                </PageTitle>
                <p className="max-w-xl text-lg leading-relaxed text-pretty text-text/85">{t("compare_page.lead")}</p>
                <div className="mt-7">
                  <BusinessCtaLink
                    href="/register/producer"
                    trackPlacement="join-compare-page-hero"
                    data-testid="join-compare-page-hero-cta"
                    className={JOIN_CTA}
                  >
                    {tPricing("page.cta")}
                  </BusinessCtaLink>
                  <p className="mt-3 text-sm text-fg-muted">{t("trust_hint")}</p>
                </div>
              </header>
            }
            tabs={COMPARISONS.map((comparison) => ({
              value: comparison.value,
              label: t(`compare_page.tab_${comparison.value}`),
              panel: (
                <Comparison
                  comparison={comparison}
                  column={t(comparison.column)}
                  t={(/** @type {string} */ key) => t(`compare_page.${key}`)}
                  sampleLabel={t("features.sample_label")}
                />
              ),
            }))}
          />
        </div>
      </div>

      <Cost title={t("faq.q_cost")} now={t("compare_page.cost.now")} later={["notice", "early", "later", "base", "money"].map((key) => t(`compare_page.cost.${key}`, pricingValues))} linkLabel={tPricing("link_full")}>
        <BusinessCtaLink
          href="/register/producer"
          trackPlacement="join-compare-page"
          data-testid="join-compare-page-cta"
          className={JOIN_CTA}
        >
          {tPricing("page.cta")}
        </BusinessCtaLink>
        <p className="mt-3 text-sm text-fg-muted">{t("trust_hint")}</p>
      </Cost>
    </div>
  );
}
