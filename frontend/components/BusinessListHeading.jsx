// @ts-check
/**
 * Module:   BusinessListHeading
 * Purpose:  The h2 above a list of business cards, for screen readers only.
 *           Each card's name is an h3, so under a page's h1 the list needs an
 *           h2 between them: people who move by heading otherwise land on a
 *           level that skips one.
 * Does NOT: show on screen, or go where a visible h2 already names the list
 *           (home has its own words for it).
 * Related:  components/ProducerCard.jsx, components/MapProducerCard.jsx (h3);
 *           e2e/flows/12-axe-a11y.spec.ts `heading-order` (the check).
 */
import { useTranslations } from "next-intl";
import SectionHeading from "@/components/ui/SectionHeading";

export default function BusinessListHeading() {
  const t = useTranslations("a11y");
  return <SectionHeading className="sr-only">{t("business_list")}</SectionHeading>;
}
