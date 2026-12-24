// @ts-check
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import BusinessCtaLink from "@/components/BusinessCtaLink";
import JoinCompare, { JOIN_INSTAGRAM_PATH, PAGE_ROWS } from "@/components/join/JoinCompare";
import { JOIN_CTA } from "@/components/join/join-cta";
import BackLink from "@/components/ui/BackLink";
import PageTitle from "@/components/ui/PageTitle";
import SectionHeading from "@/components/ui/SectionHeading";
import { PRICING_PATH } from "@/lib/pricing";
import { pricingCopyValuesToday } from "@/lib/pricing-today";
import { buildSeoPageMetadata } from "@/lib/seo-page-metadata";

/**
 * Module:   join/instagram/page
 * Purpose:  «I already have Instagram or a WhatsApp group, do I need a shop
 *           too?» as a page of its own, so it can be sent to an owner who asks
 *           and found in search. Says when Instagram is enough and what
 *           Mehamakor does not have, next to what a shop adds.
 * Touches:  nothing: a static server page.
 * Does NOT: own the comparison rows (components/join/JoinCompare.jsx) or the
 *           price answer (join.faq.a_cost, numbers from lib/pricing.js).
 * Related:  app/[locale]/join/page.js and join/tools/page.js (link here).
 * History:  MEH-4574 (creation, 24/12/2026).
 */

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

const LISTS = [
  { key: "enough", items: ["known", "few", "full"] },
  { key: "helps", items: ["asked", "lost", "new"] },
  { key: "missing", items: ["payment", "delivery", "young"] },
];
const STEPS = ["open", "link", "post"];

export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildSeoPageMetadata(locale, { namespace: "seo.join_instagram", path: JOIN_INSTAGRAM_PATH });
}

export default async function JoinInstagramPage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "join" });
  const tPricing = await getTranslations({ locale, namespace: "pricing" });
  const pricingValues = await pricingCopyValuesToday();
  return (
    <div className="min-h-svh bg-background text-text">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-8 sm:pt-12 pb-12">
        <header className="text-center mb-10">
          <PageTitle kind="hero" tone="primary" className="mb-5">
            {t("instagram.h1")}
          </PageTitle>
          <p className="text-text/85 leading-relaxed max-w-xl mx-auto">{t("instagram.lead")}</p>
        </header>

        <JoinCompare rows={PAGE_ROWS} page />

        {LISTS.map(({ key, items }) => (
          <section key={key} className="mb-8" data-testid={`join-instagram-${key}`}>
            <SectionHeading size="content" className="mb-3">{t(`instagram.${key}_title`)}</SectionHeading>
            <ul className="list-disc ps-5 space-y-2 text-text/85 leading-relaxed">
              {items.map((item) => <li key={item}>{t(`instagram.${key}.${item}`)}</li>)}
            </ul>
          </section>
        ))}

        <section className="mb-8" data-testid="join-instagram-both">
          <SectionHeading size="content" className="mb-3">{t("instagram.both_title")}</SectionHeading>
          <ol className="list-decimal ps-5 space-y-2 text-text/85 leading-relaxed">
            {STEPS.map((step) => <li key={step}>{t(`instagram.both.${step}`)}</li>)}
          </ol>
        </section>

        <section className="mb-10" data-testid="join-instagram-cost">
          <SectionHeading size="content" className="mb-3">{t("faq.q_cost")}</SectionHeading>
          <p className="text-text/85 leading-relaxed">
            {t("faq.a_cost", pricingValues)}{" "}
            <Link href={PRICING_PATH} className="tap-area rounded font-semibold text-primary underline underline-offset-4 focus-ring">
              {tPricing("link_full")}
            </Link>
          </p>
        </section>

        <div className="text-center">
          <BusinessCtaLink
            href="/register/producer"
            trackPlacement="join-instagram"
            data-testid="join-instagram-cta"
            className={JOIN_CTA}
          >
            {tPricing("page.cta")}
          </BusinessCtaLink>
          <p className="text-sm text-fg-muted mt-3">{t("trust_hint")}</p>
          <p className="text-sm text-fg-muted mt-8">{t("instagram.checked")}</p>
          <p className="mt-6">
            <BackLink href="/join" label={tPricing("page.back_link")} data-testid="join-instagram-back" />
          </p>
        </div>
      </div>
    </div>
  );
}
