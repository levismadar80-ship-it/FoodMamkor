// @ts-check
/**
 * Module:   guide-product-pricing
 * Purpose:  /about/for-businesses/guides/product-pricing — the four parts of a price, a worked example, and how to show a price on the page.
 *           Copy approved by Sapir 1/12/2026 («מאשרת את כל מה שאמרת»).
 * Touches:  none.
 * Does NOT: render layout — that lives in GuideArticle.
 * Related:  frontend/lib/owner-guides.js (the guide list, shared with the
 *           dashboard's «מדריכים» card).
 * History:  1/12/2026 (creation). Refs MEH-3429.
 */
import { getTranslations, setRequestLocale } from "next-intl/server";
import GuideArticle from "@/components/GuideArticle";
import { buildGuideMetadata } from "@/lib/guide-metadata";
import { buildGuideBlocks } from "@/lib/guide-blocks";
import { BUSINESS_GUIDES, guidePath } from "@/lib/owner-guides";
import PricingCalculator from "@/components/PricingCalculator";
import { pricingCalculatorCopy } from "@/lib/pricing-calculator-copy";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildGuideMetadata(locale, {
    namespace: "guides.product_pricing",
    path: guidePath("product-pricing"),
  });
}

const BLOCKS_STRUCTURE = [
  // 9/12/2026: steps first, depth in closed sections (Google / Mozilla / Zendesk help-article shape).
  { type: "ol", key: "s0", count: 6 },
  { type: "details", key: "s1", list: { type: "p", key: "s2" } },
  { type: "details", key: "s3", list: { type: "p", key: "s4" } },
  // 27/12/2026, refs MEH-4896: the order of the list, and where a discount is set.
  { type: "details", key: "s5", list: { type: "p", key: "s6" } },
  { type: "details", key: "s7", list: { type: "p", key: "s8" } },
];

// MEH-4124: the calculator sits right after the jam-jar example (b3), and
// starts on the same numbers.
const CALCULATOR_AFTER = BLOCKS_STRUCTURE.findIndex((b) => b.key === "s1") + 1;

const READ_MINUTES = BUSINESS_GUIDES.find((g) => g.slug === "product-pricing")?.readMinutes;

/**
 * @param {Array<object>} blocks
 * @param {Record<string, unknown>} copy  the calculator's words, read here on the server
 */
function withCalculator(blocks, copy) {
  return [
    ...blocks.slice(0, CALCULATOR_AFTER),
    { type: "node", node: <PricingCalculator copy={copy} /> },
    ...blocks.slice(CALCULATOR_AFTER),
  ];
}

export default async function ProductPricingGuidePage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "guides.product_pricing" });
  const guides = await getTranslations({ locale, namespace: "guides" });
  const products = await getTranslations({ locale, namespace: "settings.products" });
  const copy = pricingCalculatorCopy(guides.raw("pricing_calculator"), products.raw("form"));
  return (
    <GuideArticle
      title={t("title")}
      subtitle={t("subtitle")}
      readMinutes={READ_MINUTES}
      blocks={withCalculator(buildGuideBlocks(BLOCKS_STRUCTURE, t), copy)}
      slug="product-pricing"
    />
  );
}
