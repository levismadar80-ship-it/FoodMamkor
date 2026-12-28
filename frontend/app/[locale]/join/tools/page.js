// @ts-check
import { getTranslations, setRequestLocale } from "next-intl/server";
import ClosingCtaBand from "@/components/ClosingCtaBand";
import JoinFeatures from "@/components/join/JoinFeatures";
import JoinFreeTools from "@/components/join/JoinFreeTools";
import JoinCompare from "@/components/join/JoinCompare";
import JoinLiveDemo from "@/components/join/JoinLiveDemo";
import { JOIN_TOOLS_PATH } from "@/components/join/JoinBenefits";
import BackLink from "@/components/ui/BackLink";
import { buildSeoPageMetadata } from "@/lib/seo-page-metadata";

/**
 * Module:   join/tools/page
 * Purpose:  The full list of business tools, moved off /join so that page
 *           stays short (MEH-4024). Renders the existing JoinFeatures section
 *           unchanged, with the «פותחים חנות» button under it and a way back.
 * Touches:  nothing — a static server page.
 * Does NOT: own the list or its words (lib/business-features.js and
 *           messages `business_features` do).
 * Related:  app/[locale]/join/page.js (links here from «מה מקבלים») ·
 *           app/[locale]/join/pricing/page.js (links here from the launch card).
 * History:  MEH-4024 (creation, 2026-11-29). MEH-4619 22/12: the full
 *           Instagram/WhatsApp comparison and the sample product card moved
 *           here from /join, which keeps 3 comparison rows (Sapir «לקצר ולאחד»).
 *           Same day: the two no-signup tools (presence check, price
 *           calculator) as a block (JoinFreeTools), under the tools since 24/12 (MEH-4467).
 */

export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildSeoPageMetadata(locale, { namespace: "seo.join_tools", path: JOIN_TOOLS_PATH });
}

export default async function JoinToolsPage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "join" });
  const tPricing = await getTranslations({ locale, namespace: "pricing.page" });
  return (
    <div className="min-h-svh bg-background text-text">
      <JoinFeatures headingAs="h1" after={<JoinFreeTools />} />
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-16 px-4 py-14 sm:px-6 md:gap-24 md:py-24">
        <JoinLiveDemo />
        <JoinCompare />
        <p>
          <BackLink href="/join" label={tPricing("back_link")} data-testid="join-tools-back" />
        </p>
      </div>
      <ClosingCtaBand
        data-testid="join-tools-closing"
        title={t("closing.heading")}
        body={t("closing.line")}
        ctaHref="/register/producer"
        ctaLabel={t("cta")}
        ctaPlacement="join-tools"
        ctaTestId="join-tools-cta"
        meta={t("trust_hint")}
      />
    </div>
  );
}
