// @ts-check
/**
 * MEH-2109: /pricing.md, the business price list in plain Markdown for AI
 * agents (Ora `pricing-md`). Same words and numbers as /join/pricing: the
 * Hebrew `pricing.page` messages with lib/pricing.js values, re-read
 * every hour (lib/pricing-today.js).
 */
import { getTranslations } from "next-intl/server";
import { buildPricingMd } from "@/lib/pricing-md";
import { comingPricesToday, launchEndToday, pricingCopyValuesToday } from "@/lib/pricing-today";
import { rescueBagsEnabled } from "@/lib/rescue";

export async function GET() {
  const t = await getTranslations({ locale: "he", namespace: "pricing.page" });
  const bags = rescueBagsEnabled();
  const md = buildPricingMd(t, bags, await pricingCopyValuesToday(), await comingPricesToday(bags), await launchEndToday());
  return new Response(md, {
    // MEH-2109: /join/pricing is the page that ranks; this copy is for agents.
    headers: { "Content-Type": "text/markdown; charset=utf-8", "X-Robots-Tag": "noindex" },
  });
}
