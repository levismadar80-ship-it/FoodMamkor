// @ts-check
"use client";
/**
 * Module:   HeaderLogo
 * Purpose:  The logo at the start of the top bar, and its way home. In the
 *           owner's dashboard it stays in it; the way out is the switch.
 * Used by:  Header.jsx.
 * Related:  brand/LogoLockup.jsx, brand/SeedMark.jsx, HeaderSideSwitch.jsx.
 * History:  MEH-4821 (creation, out of Header.jsx)
 */
import { useLocale, useTranslations } from "next-intl";
import LogoLockup from "@/components/brand/LogoLockup";
import SeedMark from "@/components/brand/SeedMark";
import { FLOATING_ICON, FLOATING_PRESS } from "@/components/ui/FloatingShadow";
import { isDefaultLocale } from "@/i18n/languages";
import { Link } from "@/i18n/navigation";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch"; // MEH-3628

/** @param {{ ownerBar: boolean, pathname: string }} props */
export default function HeaderLogo({ ownerBar, pathname }) {
  const t = useTranslations();
  const locale = useLocale();
  const intent = useIntentPrefetch();
  const markOnly = !isDefaultLocale(locale);
  const homeHref = ownerBar ? "/producer/dashboard" : "/";
  // MEH-900: same-route home click ("/" while already on "/") is a Next.js
  // Link no-op — no navigation event, no scroll-restore — so the logo
  // scrolls to the top itself.
  const handleHomeClick = () => {
    if (pathname !== "/") return;
    window.scrollTo({ top: 0, behavior: "auto" });
  };
  return (
    <Link prefetch={false} href={homeHref} {...intent(homeHref)} onClick={handleHomeClick} className={`group logo-glow shrink-0 inline-flex items-center min-h-touch w-touch justify-center ${markOnly ? "" : "lg:w-auto"} ${FLOATING_PRESS}`} data-cursor-plain="" aria-label={t(ownerBar ? "nav.brand_dashboard_aria" : "nav.footer.brand_aria")}>
      {/* MEH-4419 (small delight 11): hover / keyboard focus lights the
          seeds (.logo-glow, globals.css); data-cursor-plain keeps the
          custom cursor dot small here so it does not cover the glow. */}
      {/* MEH-3412: the link carries the localized name (he "מהמקור — דף הבית",
          en "Mehamakor — Home page", same key as the Footer), so the
          lockup is decorative. MEH-4380: the lockup follows the site
          language — on /he the seeds + "מהמקור" in Rubik 800, live
          text since MEH-3080; seeds + "Mehamakor" on /en. MEH-1103 size: 111×42. */}
      {/* MEH-3200 (Sapir 12/12): on a phone the five-seed mark alone,
          32px — the 111×42 lockup took a third of the bar beside the
          search. The mark is the logo (never recoloured: the light
          set on cream, the on-dark set in dark mode); the link's
          aria-label still names the brand. The full lockup from lg:
          on a tablet the page links need its room (Sapir 31/12), and in
          English, whose words are longer, at every width (02/01/2027). */}
      <span className={`inline-flex items-center justify-center ${markOnly ? "" : "lg:hidden"} ${FLOATING_ICON}`} data-testid="header-home-mobile-symbol">
        <SeedMark size={32} className="theme-light-only" />
        <SeedMark size={32} variant="dark" className="theme-dark-only" />
      </span>
      {!markOnly && <span className="hidden lg:inline-flex items-center" data-testid="header-logo-lockup">
        <LogoLockup locale={locale} width={111} height={42} />
      </span>}
    </Link>
  );
}
