// @ts-check
import { getTranslations, setRequestLocale } from "next-intl/server";
import {
  Check,
  Gift,
  Prohibit,
} from "@phosphor-icons/react/ssr";
import SeedMark from "@/components/brand/SeedMark";
import { Link } from "@/i18n/navigation";
import { BUSINESS_TERMS_PATH } from "@/lib/legal-paths";
import BusinessCtaLink from "@/components/BusinessCtaLink";
import ClosingCtaBand from "@/components/ClosingCtaBand";
import FaqRow, { FaqList } from "@/components/FaqRow";
import BackLink from "@/components/ui/BackLink";
import Heading from "@/components/ui/Heading";
import SectionHeading from "@/components/ui/SectionHeading";
import { buildSeoPageMetadata } from "@/lib/seo-page-metadata";
import { PRICING_PATH, UNMARKED_ORDERS_COUNT, pricingCopyKey } from "@/lib/pricing";
import { comingPricesToday, launchEndToday, pricingCopyValuesToday } from "@/lib/pricing-today";
import { rescueBagsEnabled } from "@/lib/rescue";
import { JOIN_TOOLS_PATH } from "@/components/join/JoinBenefits";
import MoreDetails from "@/components/join/MoreDetails";
import PageTitle from "@/components/ui/PageTitle";
import { JOIN_CTA } from "@/components/join/join-cta";

/**
 * Module:   join/pricing/page
 * Purpose:  The public price list for businesses (MEH-3166, ADR-042 §2:
 *           prices are published from day one). Order: what the page is →
 *           three steps: nothing now, the first paying months, then
 *           your choice (Sapir, 25/12/2026) → what is free
 *           → the two ways to pay once there are results, each with its price
 *           and percent in view and its detail in a closed row → joining
 *           during the launch → closed questions about being charged → what
 *           is never for sale → the join band.
 * Touches:  nothing — a static server page, no fetch.
 * Does NOT: hold a single number. Every figure is an ICU value from
 *           lib/pricing.js; PricingCopyGuard.test.js fails on a number
 *           written into the copy. Does NOT take payment or show a per-business
 *           state — the «תוכנית וחיוב» dashboard screen is MEH-3165.
 * Related:  lib/pricing.js (numbers) · docs/PRICING.md (the same list for
 *           people) · app/[locale]/join/page.js (the FAQ that links here).
 * History:  MEH-3166 (creation, 2026-11-14).
 *
 * DO NOT link this page from the header or the home page — readers do not
 * need it (placement, MEH-3166). Entry points: the cost question on /join,
 * the same question on /about/for-businesses, the registration hint.
 */

export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildSeoPageMetadata(locale, { namespace: "seo.pricing", path: PRICING_PATH });
}

const CARD = "rounded-lg border border-border bg-surface-card p-5 sm:p-6";
const FREE_ITEMS = ["free_item_page", "free_item_found", "free_item_verified"];
const FEE_ITEMS = [
  "fee_item_booking",
  "fee_item_group",
  "fee_item_order", // MEH-4320: a product order handed over is counted
  "fee_item_bag",
  "fee_item_free",
];
// MEH-3219 (B16): while rescue bags are off (production's default) the price
// list does not price a tool the business cannot see.
const BAG_ONLY_ITEMS = ["fee_item_bag"];
// The questions a business asks about being charged, each a closed row
// (Sapir 23/12: keep the detail one tap away). What a business must know
// before choosing (price, percent, the month's threshold) is never in a row.
// Same order as NOTES in lib/pricing-md.js, which opens with "early".
const NOTES = ["counted", "notice", "money", "dispute", "change", "trial", "cancel", "unpaid"];

/** @param {{ items: string[] }} props */
function CheckList({ items }) {
  return (
    <ul className="flex flex-col gap-2.5">
      {items.map((text) => (
        <li key={text} className="flex items-start gap-2.5 leading-relaxed text-text">
          <Check size={18} weight="bold" className="mt-1 shrink-0 text-primary" aria-hidden="true" />
          <span>{text}</span>
        </li>
      ))}
    </ul>
  );
}

/** @param {{ label: string, price: string, children: import("react").ReactNode, testId: string }} props */
function OptionCard({ label, price, children, testId }) {
  return (
    <div className={`${CARD} flex flex-col gap-3`} data-testid={testId}>
      <p className="text-sm font-medium text-fg-muted">{label}</p>
      <p className="font-headline-lg text-3xl font-bold leading-tight text-text">{price}</p>
      {children}
    </div>
  );
}

export default async function PricingPage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "pricing.page" });
  const tJoin = await getTranslations({ locale, namespace: "join" });
  const tFooter = await getTranslations({ locale, namespace: "nav.footer" });
  const v = await pricingCopyValuesToday();
  const bags = rescueBagsEnabled();
  const coming = await comingPricesToday(bags);
  const launchEnds = await launchEndToday();
  const feeItems = FEE_ITEMS.filter((key) => bags || !BAG_ONLY_ITEMS.includes(key));

  return (
    <div className="min-h-svh bg-background text-text" data-testid="pricing-page">
      <div className="read-lines mx-auto max-w-3xl px-4 pt-12 sm:px-6 sm:pt-16">
        <header className="mb-8 sm:mb-10 sm:text-center">
          <SeedMark size={56} className="mb-4 hidden sm:mx-auto sm:block" />
          <p className="mb-3 text-sm font-medium text-accent">{t("eyebrow")}</p>
          <PageTitle kind="hero" tone="primary" className="mb-5 text-balance">
            {t("h1")}
          </PageTitle>
          <p className="sm:mx-auto max-w-read leading-relaxed text-text/85">{t("lead")}</p>
          <p className="mt-6">
            <BusinessCtaLink
              href="/register/producer"
              trackPlacement="join-pricing"
              data-testid="pricing-hero-cta"
              className={JOIN_CTA}
            >
              {tJoin("cta")}
            </BusinessCtaLink>
          </p>
        </header>

        {/* ── Now → the first paying months → your choice. Step 1 is what a
            business pays today, so it is the filled card. ── */}
        <section className="mb-10 sm:mb-14" data-testid="pricing-steps" aria-labelledby="pricing-steps-heading">
          <h2 id="pricing-steps-heading" className="sr-only">
            {t("steps_label")}
          </h2>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
            <li className="rounded-lg bg-primary p-5 text-background" data-testid="pricing-launch">
              <Heading level={3} size={3} className="text-background">{t("launch_title", v)}</Heading>
              <p className="mt-1 leading-relaxed text-background">{t("launch_body", v)}</p>
              <p className="mt-3">
                <Link
                  href={JOIN_TOOLS_PATH}
                  className="tap-area rounded-sm font-semibold text-background underline underline-offset-4 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-on-dark"
                  data-testid="pricing-tools-link"
                >
                  {t("tools_link")}
                </Link>
              </p>
            </li>
            {["step2", "step3"].map((key) => (
              <li key={key} className={CARD}>
                <Heading level={3} size={3} className="text-primary-dark">{t(`${key}_title`, v)}</Heading>
                <p className="mt-1 leading-relaxed text-text/85">{t(`${key}_body`, v)}</p>
              </li>
            ))}
          </ul>
        </section>

        {/* ── Free ── */}
        <section className="mb-12 sm:mb-16" data-testid="pricing-free">
          <SectionHeading className="mb-3">{t("free_title")}</SectionHeading>
          <p className="mb-5 leading-relaxed text-text/85">{t("free_lead")}</p>
          <div className={CARD}>
            <CheckList items={FREE_ITEMS.map((key) => t(key))} />
          </div>
        </section>

        {/* ── Once there are results: two ways ── */}
        <section className="mb-12 sm:mb-16" data-testid="pricing-results">
          {/* The no-break space keeps the last two words together, so no browser leaves the last one alone on a line. */}
          <SectionHeading className="mb-3 text-balance">{t("results_title").replace(/ (\S+)$/, "\u00A0$1")}</SectionHeading>
          <p className="mb-5 leading-relaxed text-text/85">{t("results_lead", v)}</p>
          <div className="grid grid-cols-1 items-stretch gap-3 sm:grid-cols-[1fr_auto_1fr] sm:gap-4">
            <OptionCard label={t("sub_title")} price={t("sub_price", v)} testId="pricing-subscription">
              <p className="leading-relaxed text-text/85">{t("sub_note", v)}</p>
              <p className="leading-relaxed text-text">{t(pricingCopyKey("sub_fee", bags), v)}</p>
              <div className="border-t border-border pt-3">
                <p className="font-medium text-text">{t("sub_fit", v)}</p>
                <MoreDetails bodyClassName="flex flex-col gap-3 pb-1 pt-2" label={t("sub_more")} testId="pricing-subscription-more">
                  <p className="text-sm leading-relaxed text-text/85" data-testid="pricing-subscription-example">
                    {t("sub_example", v)}
                  </p>
                </MoreDetails>
              </div>
            </OptionCard>
            <p className="self-center text-center font-headline-md text-lg font-bold text-fg-muted" aria-hidden="true">
              {t("or")}
            </p>
            <OptionCard label={t("fee_title")} price={t("fee_price", v)} testId="pricing-commission">
              <p className="leading-relaxed text-text/85">{t("fee_note", v)}</p>
              <p className="leading-relaxed text-text" data-testid="pricing-fee-off">{t("fee_off")}</p>
              <div className="border-t border-border pt-3">
                <p className="font-medium text-text">{t("fee_fit")}</p>
                <MoreDetails bodyClassName="flex flex-col gap-3 pb-1 pt-2" label={t("fee_more")} testId="pricing-commission-more">
                  <CheckList items={feeItems.map((key) => t(key, v))} />
                </MoreDetails>
              </div>
            </OptionCard>
          </div>
          {/* Business terms §4 «change»: a new list is on this page before it applies. */}
          {coming && (
            <div className={`${CARD} mt-4`} data-testid="pricing-next">
              <Heading level={3} size={3} className="mb-1 text-primary-dark">{t("coming_title", { from: coming.from })}</Heading>
              <p className="mb-3 leading-relaxed text-text/85">{t("coming_lead")}</p>
              <ul className="list-disc space-y-2 ps-5 leading-relaxed text-text">
                {coming.lines.map(({ key, to, was }) => (
                  <li key={key}>{t(`coming_${key}`, { to, was })}</li>
                ))}
              </ul>
            </div>
          )}
          <p className="mt-4 leading-relaxed text-text/85" data-testid="pricing-compare">
            {t("compare_body", v)}
          </p>
        </section>

        {/* ── Joining during the launch: about every business reading this now, so it stays open ── */}
        <section className={`${CARD} mb-12 w-fit sm:mb-16`} data-testid="pricing-early">
          <Gift size={24} className="mb-3 text-primary" aria-hidden="true" />
          <SectionHeading size="content" className="mb-2 text-primary-dark">{t("early_title")}</SectionHeading>
          <p className="leading-relaxed text-text/85">{t(pricingCopyKey("early_body", bags), v)}</p>
          {launchEnds && (
            <p className="mt-2 font-medium leading-relaxed text-text" data-testid="pricing-launch-end">{t("early_ends", { until: launchEnds })}</p>
          )}
        </section>

        {/* ── Questions about being charged ── */}
        <section className="mb-12 sm:mb-16" data-testid="pricing-notes">
          <SectionHeading className="mb-5">{t("notes_title")}</SectionHeading>
          <FaqList>
            {NOTES.map((key) => (
              <FaqRow key={key} question={t(`${key}_title`)} asHeading testId="pricing-note">
                {t(pricingCopyKey(`${key}_body`, bags), v)}
                {key === "counted" && UNMARKED_ORDERS_COUNT && ` ${t(pricingCopyKey("counted_unmarked", bags))}`}
              </FaqRow>
            ))}
          </FaqList>
        </section>

        {/* ── Not for sale: never, and not today (ADR-030 Amendment) ── */}
        <section
          className="mb-10 flex w-fit items-start gap-4 rounded-lg border border-primary/20 bg-background-alt px-5 py-5 sm:px-7"
          data-testid="pricing-never"
        >
          <Prohibit size={24} className="mt-1 shrink-0 text-primary" aria-hidden="true" />
          <div>
            <SectionHeading size="content" className="mb-1 text-primary-dark">{t("never_title")}</SectionHeading>
            <p className="leading-relaxed text-text/85">{t("never_body")}</p>
          </div>
        </section>

        <p className="mb-6 text-center text-sm text-fg-muted" data-testid="pricing-as-of">
          {t("as_of", v)}
          <span className="block" data-testid="pricing-vat">
            {t("vat")}
          </span>
          {/* MEH-4815: the binding text of these prices, one tap from them (Etsy and Wolt link seller terms beside the fees). */}
          <Link
            href={BUSINESS_TERMS_PATH}
            className="tap-area mt-1 inline-block underline underline-offset-4 hover:no-underline"
            data-testid="pricing-business-terms"
          >
            {tFooter("business_terms")}
          </Link>
        </p>

        <p className="pb-14 text-center sm:pb-20">
          <BackLink href="/join" label={t("back_link")} data-testid="pricing-back" />
        </p>
      </div>

      <ClosingCtaBand
        data-testid="pricing-closing"
        title={t("closing_heading")}
        body={t("closing_line")}
        ctaHref="/register/producer"
        ctaLabel={tJoin("cta")}
        ctaTestId="pricing-closing-cta"
        ctaPlacement="join-pricing-closing"
        contact
      />
    </div>
  );
}
