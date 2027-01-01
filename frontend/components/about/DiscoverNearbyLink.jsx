// @ts-check
/**
 * Module:   DiscoverNearbyLink
 * Purpose:  The one "discover businesses near you" button of the content
 *           pages: the same words, the same look and the same arrow
 *           wherever it shows (/about top and close, /about/why-local, the
 *           404 page's words). Screen review 1/1/2027: the same link had
 *           four labels and three looks.
 * Does NOT: choose where the page puts it; decide a list link such as
 *           "לכל בתי העסק" (that goes to /producers, not /map).
 * Related:  components/ui/button-look.js (the look), app/[locale]/not-found.js.
 * History:  MEH-4821 (creation).
 */
import { useTranslations } from "next-intl";
import { ArrowLeft } from "@phosphor-icons/react/ssr";
import { Link } from "@/i18n/navigation";
import { buttonLook } from "@/components/ui/button-look";

/** @param {{ onDark?: boolean, className?: string, testId?: string }} props */
export default function DiscoverNearbyLink({ onDark = false, className = "", testId }) {
  const t = useTranslations("common");
  return (
    <Link
      href="/map"
      data-testid={testId}
      className={`${buttonLook(onDark ? "onDark" : "primary", "lg")} w-full sm:w-auto font-semibold ${className}`}
    >
      {t("discover_nearby")}
      {/* Forward arrow: points left in Hebrew, flips in English. */}
      <ArrowLeft size={20} aria-hidden="true" className="ltr:rotate-180" />
    </Link>
  );
}
