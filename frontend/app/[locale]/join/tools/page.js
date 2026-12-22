// @ts-check
import { getTranslations, setRequestLocale } from "next-intl/server";
import BusinessCtaLink from "@/components/BusinessCtaLink";
import JoinFeatures from "@/components/join/JoinFeatures";
import JoinFreeTools from "@/components/join/JoinFreeTools";
import JoinCompare from "@/components/join/JoinCompare";
import JoinLiveDemo from "@/components/join/JoinLiveDemo";
import { JOIN_TOOLS_PATH } from "@/components/join/JoinBenefits";
import BackLink from "@/components/ui/BackLink";
import { buildSeoPageMetadata } from "@/lib/seo-page-metadata";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

/**
 * Module:   join/tools/page
 * Purpose:  The full list of business tools, moved off /join so that page
 *           stays short (MEH-4024). Renders the existing JoinFeatures section
 *           unchanged, with the «מצטרפים» button under it and a way back.
 * Touches:  nothing — a static server page.
 * Does NOT: own the list or its words (lib/business-features.js and
 *           messages `business_features` do).
 * Related:  app/[locale]/join/page.js (links here from «מה מקבלים») ·
 *           app/[locale]/join/pricing/page.js (links here from the launch card).
 * History:  MEH-4024 (creation, 2026-11-29). MEH-4619 22/12: the full
 *           Instagram/WhatsApp comparison and the sample product card moved
 *           here from /join, which keeps 3 comparison rows (Sapir «לקצר ולאחד»).
 *           Same day: the two no-signup tools (presence check, price
 *           calculator) as a block at the top, under the h1 (JoinFreeTools).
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
    <div className="min-h-svh bg-background text-text pt-8 sm:pt-12">
      <JoinFeatures headingAs="h1" lead={<JoinFreeTools />} />
      <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-12">
        <JoinCompare />
        <JoinLiveDemo />
      </div>
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12 text-center">
        <BusinessCtaLink
          href="/register/producer"
          trackPlacement="join-tools"
          data-testid="join-tools-cta"
          className="inline-flex items-center gap-2 bg-primary text-white rounded-lg px-8 py-3.5 font-medium transition hover:bg-primary-dark"
        >
          {t("cta")}
        </BusinessCtaLink>
        <p className="text-sm text-fg-muted mt-3">{t("trust_hint")}</p>
        <p className="mt-8">
          <BackLink href="/join" label={tPricing("back_link")} data-testid="join-tools-back" />
        </p>
      </div>
    </div>
  );
}
