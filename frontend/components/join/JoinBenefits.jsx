// @ts-check
/**
 * Module:   JoinBenefits
 * Purpose:  The «מה מקבלים» section of /join: three plain benefits and one
 *           link to the full tool list, so a business owner who is not
 *           technical sees what she gets without a list of every tool.
 * Touches:  nothing — a static server component.
 * Does NOT: list tools. The full list is JoinFeatures, on /join/tools
 *           (app/[locale]/join/tools/page.js), fed by lib/business-features.js.
 * Related:  app/[locale]/join/page.js · components/join/JoinFeatures.jsx.
 * History:  MEH-4024 (creation — /join shortened from about seven phone
 *           screens to five) · MEH-4406 (a pain question above each benefit).
 */
import { useTranslations } from "next-intl";
import { ArrowRight, ChatCircleText, MagnifyingGlass, SquaresFour } from "@phosphor-icons/react/ssr";
import { Link } from "@/i18n/navigation";
import Heading from "@/components/ui/Heading";
import SectionHeading from "@/components/ui/SectionHeading";

export const JOIN_TOOLS_PATH = "/join/tools";

const BENEFITS = [
  { key: "found", Icon: MagnifyingGlass },
  { key: "direct", Icon: ChatCircleText },
  { key: "one_place", Icon: SquaresFour },
];

export default function JoinBenefits() {
  // Sync on purpose: useTranslations renders from a server parent and keeps
  // the page testable in jsdom (an async child is not, MEH-4024).
  const t = useTranslations("join");
  return (
    <section className="mb-14 sm:mb-20" data-testid="join-benefits">
      <p className="text-sm font-medium text-fg-muted sm:text-center mb-2">{t("features.eyebrow")}</p>
      <SectionHeading className="sm:text-center mb-8">{t("features.heading")}</SectionHeading>
      <ul className="flex flex-col gap-6">
        {BENEFITS.map(({ key, Icon }) => (
          <li key={key} className="flex items-start gap-4" data-testid="join-benefit">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary-dark">
              <Icon size={24} aria-hidden="true" />
            </span>
            <div>
              {/* MEH-4406 (Sapir 14/12, Edentory's /sell): each benefit opens
                  with the owner's pain as a question, then the answer. */}
              <p className="text-sm font-medium text-accent mb-1" data-testid="join-benefit-pain">
                {t(`benefits.${key}_pain`)}
              </p>
              <Heading level={3} className="mb-1">{t(`benefits.${key}_title`)}</Heading>
              <p className="max-w-read text-text/85 leading-relaxed" data-testid="join-benefit-text">{t(`benefits.${key}_text`)}</p>
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-8 sm:text-center">
        <Link
          href={JOIN_TOOLS_PATH}
          data-testid="join-tools-link"
          className="tap-area inline-block text-primary-dark font-semibold hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {t("tools_link")}
          {/* Inline, so it follows the last word when the English line wraps. */}
          <ArrowRight size={16} className="ms-2 inline-block align-middle rtl:rotate-180" aria-hidden="true" />
        </Link>
      </p>
    </section>
  );
}
