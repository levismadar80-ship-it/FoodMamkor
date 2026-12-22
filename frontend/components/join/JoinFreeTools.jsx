// @ts-check
/**
 * Module:   JoinFreeTools
 * Purpose:  The two tools a business can use without signing up, as two cards
 *           at the top of /join/tools, under the page's h1 (JoinFeatures'
 *           `lead`): the presence check (/join/check) and the price calculator
 *           (inside the product-pricing guide).
 * Does NOT: hold either tool (components/join/PresenceCheck.jsx,
 *           components/PricingCalculator.jsx) or the list of signed-up tools
 *           (JoinFeatures.jsx, lib/business-features.js).
 * Related:  app/[locale]/join/tools/page.js · components/join/JoinBenefits.jsx
 *           (the /join link that names these two).
 * History:  MEH-4619 (creation, 22/12/2026, Sapir picked one free-tools block
 *           at the top of /join/tools; big sites keep one tools hub in the
 *           business area: shopify.com/tools, airbnb.com/host).
 *
 * The labels are <p>, not headings: the cards are links, and the list below
 * them carries the page's h2s.
 */

import { useTranslations } from "next-intl";
import { ArrowLeft } from "@phosphor-icons/react/ssr";
import { Link } from "@/i18n/navigation";

export const PRESENCE_CHECK_PATH = "/join/check";
// The calculator's own heading id (PricingCalculator.jsx), so the link lands on it.
export const PRICE_CALCULATOR_PATH = "/about/for-businesses/guides/product-pricing#pricing-calculator-title";

const TOOLS = [
  { key: "check", href: PRESENCE_CHECK_PATH },
  { key: "calc", href: PRICE_CALCULATOR_PATH },
];

export default function JoinFreeTools() {
  // Sync on purpose (next-intl's useTranslations works in a server component).
  const t = useTranslations("join.free_tools");
  const tCheck = useTranslations("presence_check");
  return (
    <section className="max-w-3xl mx-auto mb-10" aria-labelledby="join-free-tools-heading" data-testid="join-free-tools">
      <p id="join-free-tools-heading" className="text-sm font-medium text-fg-muted text-center mb-4">
        {t("heading")}
      </p>
      <ul className="grid gap-3 sm:grid-cols-2">
        {TOOLS.map(({ key, href }) => (
          <li key={key}>
            <Link
              href={href}
              data-testid={`join-free-tool-${key}`}
              className="group flex h-full flex-col rounded-xl border border-border bg-surface-card p-5 transition-colors duration-fast ease-quart hover:border-primary focus-ring"
            >
              <span className="font-semibold text-text mb-1">{t(`${key}_title`)}</span>
              <span className="text-sm text-text/85 leading-relaxed mb-3">{t(`${key}_text`)}</span>
              <span className="mt-auto inline-flex items-center gap-2 text-sm font-semibold text-primary group-hover:underline">
                {/* The check's link is the check page's own start button, so the
                    words she taps here greet her there. */}
                {key === "check" ? tCheck("start") : t("calc_link")}
                <ArrowLeft size={16} aria-hidden="true" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
