// @ts-check
/**
 * MEH-2109: /pricing.md, the business price list in plain Markdown for AI
 * agents (Ora `pricing-md`). Same words and numbers as /join/pricing: the
 * Hebrew `pricing.page` messages with lib/pricing.js values. Static: nothing
 * here changes without a deploy.
 */
import { getTranslations } from "next-intl/server";
import { buildPricingMd } from "@/lib/pricing-md";
import { rescueBagsEnabled } from "@/lib/rescue";

export async function GET() {
  const t = await getTranslations({ locale: "he", namespace: "pricing.page" });
  return new Response(buildPricingMd(t, rescueBagsEnabled()), {
    // MEH-2109: /join/pricing is the page that ranks; this copy is for agents.
    headers: { "Content-Type": "text/markdown; charset=utf-8", "X-Robots-Tag": "noindex" },
  });
}
