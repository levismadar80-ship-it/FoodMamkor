// @ts-check
/**
 * Module:   JoinFreeTools
 * Purpose:  The two tools a business can use without signing up, as two cards
 *           on /join/tools, under the list of tools (JoinFeatures'
 *           `after`): the presence check (/join/check) and the price
 *           calculator (inside the product-pricing guide).
 * Does NOT: hold either tool (components/join/PresenceCheck.jsx,
 *           components/PricingCalculator.jsx) or the list of signed-up tools
 *           (JoinFeatures.jsx, lib/business-features.js).
 * Related:  app/[locale]/join/tools/page.js · components/join/JoinBenefits.jsx
 *           (the /join link that names these two).
 * History:  MEH-4619 (creation, 22/12/2026, Sapir picked one free-tools block
 *           on /join/tools, moved under the tools by MEH-4467; big sites keep one tools hub in the
 *           business area: shopify.com/tools, airbnb.com/host).
 *
 * The labels are <p>, not headings: the cards are links, and the list above
 * them carries the page's h2s.
 */

import { useTranslations } from "next-intl";
import { ArrowLeft } from "@phosphor-icons/react/ssr";
import { Link } from "@/i18n/navigation";
import { uiNames } from "@/components/ui/UiNames";

const PRESENCE_CHECK_PATH = "/join/check";
// The calculator's own heading id (PricingCalculator.jsx), so the link lands on it.
const PRICE_CALCULATOR_PATH = "/about/for-businesses/guides/product-pricing#pricing-calculator-title";

const TOOLS = [
  { key: "check", href: PRESENCE_CHECK_PATH },
  { key: "calc", href: PRICE_CALCULATOR_PATH },
];

export default function JoinFreeTools() {
  // Sync on purpose (next-intl's useTranslations works in a server component).
  const t = useTranslations("join.free_tools");
  return (
    <section className="min-w-0" aria-labelledby="join-free-tools-heading" data-testid="join-free-tools">
      <p id="join-free-tools-heading" className="text-sm font-medium text-fg-muted mb-3">
        {t("heading")}
      </p>
      <ul className="grid grid-cols-2 gap-3">
        {TOOLS.map(({ key, href }) => (
          <li key={key}>
            <Link
              href={href}
              data-testid={`join-free-tool-${key}`}
              className="group flex h-full flex-col rounded-lg border border-border bg-surface-card p-4 sm:p-5 transition-colors duration-fast ease-quart hover:border-primary focus-ring"
            >
              <span className="font-semibold text-text mb-1">{t(`${key}_title`)}</span>
              {/* On a phone the two cards sit side by side; the tool page a tap opens explains itself. */}
              <span className="hidden sm:block text-sm text-text/85 leading-relaxed mb-3">{uiNames(t(`${key}_text`))}</span>
              <span className="mt-auto pt-2 sm:pt-0 inline-flex items-center gap-2 text-sm font-semibold text-primary group-hover:underline">
                {t(`${key}_link`)}
                <ArrowLeft size={16} aria-hidden="true" className="ltr:rotate-180" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
