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

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildGuideMetadata(locale, {
    namespace: "guides.product_pricing",
    path: guidePath("product-pricing"),
  });
}

const BLOCKS_STRUCTURE = [
  { type: "h3", key: "b0" },
  { type: "ol", key: "b1", count: 4 },
  { type: "h3", key: "b2" },
  { type: "blockquote", key: "b3" },
  { type: "h3", key: "b4" },
  { type: "p", key: "b5" },
  { type: "h3", key: "b6" },
  { type: "ul", key: "b7", count: 3 },
  { type: "h3", key: "b8" },
  { type: "ul", key: "b9", count: 2 },
];

// MEH-4124: the calculator sits right after the jam-jar example (b3), and
// starts on the same numbers.
const CALCULATOR_AFTER = BLOCKS_STRUCTURE.findIndex((b) => b.key === "b3") + 1;

const READ_MINUTES = BUSINESS_GUIDES.find((g) => g.slug === "product-pricing")?.readMinutes;

/**
 * @param {Array<object>} blocks
 * @param {Record<string, unknown>} copy  guides.pricing_calculator, read here on the server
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
  return (
    <GuideArticle
      title={t("title")}
      subtitle={t("subtitle")}
      readMinutes={READ_MINUTES}
      blocks={withCalculator(buildGuideBlocks(BLOCKS_STRUCTURE, t), guides.raw("pricing_calculator"))}
      slug="product-pricing"
    />
  );
}
