// @ts-check
import Image from "next/image";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import BusinessCtaLink from "@/components/BusinessCtaLink";
import FaqRow from "@/components/FaqRow";
import { JOIN_COMPARE_PATH } from "@/components/join/JoinCompare";
import JoinComparePicker from "@/components/join/JoinComparePicker";
import { ChatScene, HandoffScene, MenuScene, SearchScene } from "@/components/join/JoinCompareScene";
import ComparisonTable from "@/components/ui/ComparisonTable";
import Card from "@/components/ui/Card";
import { JOIN_CTA } from "@/components/join/join-cta";
import HowSteps from "@/components/offer-detail/HowSteps";
import BackLink from "@/components/ui/BackLink";
import DisclosureRow from "@/components/ui/DisclosureRow";
import PageTitle from "@/components/ui/PageTitle";
import SectionHeading from "@/components/ui/SectionHeading";
import { PRICING_PATH, latestPriceList, pricingCopyValues } from "@/lib/pricing";
import PRODUCT_SHOTS from "@/lib/product-shots.json";
import { buildSeoPageMetadata } from "@/lib/seo-page-metadata";
import { uiNames } from "@/components/ui/UiNames";

/**
 * Module:   join/compare/page
 * Purpose:  «I already have Instagram, or a site of my own, why Mehamakor
 *           too?» as a page to send to an owner who asks and to find in search.
 *           Two comparisons behind one choice: no site yet (social media,
 *           messages, phone, a stand or a street shop), and the business's own
 *           site or online shop (#site). What a business gains comes first;
 *           the full table, which marks the stronger side of every topic,
 *           theirs included, opens on a tap.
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
 * Pictures (same-origin files): the shop photos are the demo bakery's; the map
 * is drawn from the site's own tiles with the pin /map uses, on a town and no
 * real business.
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
    steps: ["open", "link", "post"],
    rows: { found: "ours", audience: "other", prices: "ours", orders: "ours", contact: "other" },
    faq: ["market", "phone", "price", "weekly", "address", "workshops"],
  },
  {
    value: "site",
    column: "compare_page.col_site",
    Scene: HandoffScene,
    lines: ["found", "main", "stays"],
    steps: ["import", "photos", "main_link"],
    rows: { found: "ours", payment: "other", design: "other", cost: null },
    faq: ["system", "google", "stock", "shipping"],
  },
];
const MAP_SHOT = PRODUCT_SHOTS["compare-map-area"].src;
const WRAP = "mx-auto max-w-5xl px-4 sm:px-6";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildSeoPageMetadata(locale, { namespace: "seo.join_compare", path: JOIN_COMPARE_PATH });
}

/** The page's one button, with what it costs under it. */
function OpenShop({ placement, label, hint }) {
  return (
    <>
      <BusinessCtaLink href="/register/producer" trackPlacement={placement} data-testid={`${placement}-cta`} className={JOIN_CTA}>
        {label}
      </BusinessCtaLink>
      <p className="mt-3 text-sm text-fg-muted">{uiNames(hint)}</p>
    </>
  );
}

/** What a business gains, each gain next to a picture of it; the button closes the list. */
function Gains({ t, tag, children }) {
  const words = (/** @type {string} */ key) => (
    <div>
      <SectionHeading className="mb-3 text-balance">{t(`gains.${key}.title`)}</SectionHeading>
      <p className="max-w-xl text-lg leading-relaxed text-pretty text-text/85">{t(`gains.${key}.text`)}</p>
    </div>
  );
  const pair = "grid grid-cols-1 items-center gap-6 lg:grid-cols-2 lg:gap-14";
  return (
    <div className="space-y-12 pt-10 sm:space-y-20 sm:pt-16" data-testid="join-compare-page-gains">
      <section className="space-y-6">
        {words("link")}
        <div className="rounded-lg bg-background-alt p-4 sm:p-8">
          <ChatScene t={(/** @type {string} */ key) => t(`social.${key}`)} tag={tag} />
        </div>
      </section>
      <section className={pair}>
        {words("found")}
        <div className="relative aspect-[460/320] overflow-hidden rounded-xl border border-border">
          <Image src={MAP_SHOT} alt="" fill sizes="(min-width: 1024px) 460px, 92vw" className="object-cover" />
        </div>
      </section>
      <section className={pair}>
        {words("menu")}
        <div className="rounded-lg bg-background-alt p-4 sm:p-8">
          <MenuScene t={t} tag={tag} />
        </div>
      </section>
      <div>{children}</div>
    </div>
  );
}

/** One comparison: how to start, the full table behind a tap, the questions. */
function Comparison({ comparison, column, t, sampleLabel }) {
  const { value, Scene, lines, steps, rows, faq } = comparison;
  const tOne = (/** @type {string} */ key) => t(`${value}.${key}`);
  const headingId = `join-compare-${value}-heading`;
  return (
    <div className="space-y-10 sm:space-y-14" data-testid={`join-compare-${value}`}>
      {Scene && (
        <section className="rounded-lg bg-background-alt p-4 sm:p-8">
          <SectionHeading size="content" className="mb-5">{tOne("scene_title")}</SectionHeading>
          <Scene t={tOne} tag={sampleLabel} />
          <ul className="mt-6 max-w-2xl list-disc space-y-2 ps-5 text-lg leading-relaxed text-text/85">
            {lines.map((line) => <li key={line}>{tOne(`lines.${line}`)}</li>)}
          </ul>
        </section>
      )}
      <div className="max-w-2xl">
        <HowSteps title={tOne("steps_title")} steps={steps.map((step) => tOne(`steps.${step}`))} headingId={`${headingId}-steps`} headingSize="content" />
      </div>
      <DisclosureRow look="card" label={t("full_table")} testId={`join-compare-${value}-table`}>
        <SectionHeading size="content" id={headingId} className="mb-4 text-balance">{tOne("table_title")}</SectionHeading>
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
      </DisclosureRow>
      <section>
        <SectionHeading size="content" className="mb-4 text-balance">{t("faq_title")}</SectionHeading>
        <div className="max-w-3xl space-y-3">
          {faq.map((key) => (
            <FaqRow key={key} question={tOne(`faq.${key}.q`)}>{tOne(`faq.${key}.a`)}</FaqRow>
          ))}
          {/* The same two answers close both comparisons. */}
          <FaqRow question={t("faq_when.q")}>{t("faq_when.a")}</FaqRow>
          <FaqRow question={t("faq_leave.q")}>{t("faq_leave.a")}</FaqRow>
        </div>
      </section>
    </div>
  );
}

/**
 * The price answer: free today first and larger, then what comes later, a
 * sentence to a row; the rates stay in the price list. On a phone the
 * button comes last; on a desktop it sits under the answer, next to the card.
 */
function Cost({ title, now, later, linkLabel, children }) {
  return (
    <section className={`${WRAP} grid grid-cols-1 gap-6 pb-2 pt-10 sm:py-16 lg:grid-cols-[1fr_1.15fr] lg:grid-rows-[auto_1fr] lg:gap-x-14`} data-testid="join-compare-page-cost">
      <div>
        <SectionHeading className="mb-3">{title}</SectionHeading>
        <p className="text-lg font-semibold leading-relaxed text-pretty">{now}</p>
      </div>
      <Card padding="lg" className="leading-relaxed sm:p-8 lg:col-start-2 lg:row-span-2">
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
      </Card>
      <div className="lg:col-start-1">{children}</div>
    </section>
  );
}

export default async function JoinComparePage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "join" });
  const tPage = (/** @type {string} */ key) => t(`compare_page.${key}`);
  const tAbout = await getTranslations({ locale, namespace: "about_business" });
  const tPricing = await getTranslations({ locale, namespace: "pricing" });
  // What will be charged, so the last price list and not the one in force today:
  // nobody pays during the launch (list 2 has another percent).
  const pricingValues = pricingCopyValues(latestPriceList());
  const later = ["when", "fee", "early", "money"].map((key) => t(`compare_page.cost.${key}`, pricingValues));
  return (
    <div className="min-h-svh bg-background text-text">
      <div className={`${WRAP} pt-4 sm:pt-6`}>
        <BackLink href="/join" label={tPricing("page.back_link")} data-testid="join-compare-page-back" />
        <div className="pb-4 pt-3 sm:pt-6 lg:pt-10">
          <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-x-14 gap-y-5 sm:gap-y-8 lg:grid-cols-[1.15fr_1fr]">
            <header>
              <PageTitle kind="hero" tone="primary" className="mb-4 text-balance sm:mb-5">
                {t("compare_page.h1")}
              </PageTitle>
              <p className="max-w-xl text-lg leading-relaxed text-pretty text-text/85">{t("compare_page.lead")}</p>
              <div className="mt-5 sm:mt-7">
                <OpenShop placement="join-compare-page-hero" label={t("cta")} hint={t("compare_page.hero.hint")} />
              </div>
            </header>
            <SearchScene name={tAbout("showcase.example_name")} t={tPage} tag={t("features.sample_label")} />
          </div>
        </div>
        <Gains t={tPage} tag={t("features.sample_label")}>
          <OpenShop placement="join-compare-page-gains" label={t("cta")} hint={t("trust_hint")} />
        </Gains>
        <section className="pt-12 sm:pt-20">
          <SectionHeading className="mb-3 text-balance">{t("compare_page.keep_title")}</SectionHeading>
          <p className="mb-7 max-w-2xl text-lg leading-relaxed text-pretty text-text/85">{t("compare_page.keep_text")}</p>
          <JoinComparePicker
            label={t("compare_page.pick_label")}
            tabs={COMPARISONS.map((comparison) => ({
              value: comparison.value,
              label: t(`compare_page.tab_${comparison.value}`),
              panel: (
                <Comparison
                  comparison={comparison}
                  column={t(comparison.column)}
                  t={tPage}
                  sampleLabel={t("features.sample_label")}
                />
              ),
            }))}
          />
        </section>
      </div>

      <Cost title={t("faq.q_cost")} now={t("compare_page.cost.now")} later={later} linkLabel={t("compare_page.cost.link")}>
        <OpenShop placement="join-compare-page" label={t("cta")} hint={t("trust_hint")} />
      </Cost>
    </div>
  );
}
