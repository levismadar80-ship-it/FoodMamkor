// @ts-check
"use client";
/**
 * Module:   HeaderMapLink
 * Purpose:  The phone's way to the map: a round button beside the search, on
 *           every page that has the bottom bar. It opens the map on the places
 *           the page is already narrowed to, when the page has handed them over.
 *           On the map it is the current page, filled, so the search beside it
 *           keeps its width from page to page.
 * Does NOT: appear from md up (the list has its own floating map button there,
 *           DiscoveryMapLink.jsx).
 * Related:  components/Header.jsx and app/[locale]/home/HomeHero.jsx (where it
 *           is drawn) · components/AssistantButton.jsx (the same shape beside
 *           it) · components/BottomNav.jsx (had the map tab until this).
 * History:  MEH-4467 (Sapir 27/12/2026: events and opportunities each get a tab
 *           of their own in the bottom bar, so the map moves up).
 */
import { MapTrifold } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { hasBottomNav } from "@/lib/bottom-nav-routes";
import { useDiscoveryToolbarState } from "@/lib/mobile-discovery-toolbar";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch";

/** For the assistant beside it: under 390px the two leave the search no room for
 *  its word or a long city's name (e2e 78-cut-labels-phone), and the assistant is
 *  also a row of the search window. */
export const YIELDS_TO_MAP = "max-[389px]:hidden";
/** The same, for a header that is also drawn on pages with no map button. @param {string} pathname */
export const yieldsToMap = (pathname) => (hasBottomNav(pathname) ? YIELDS_TO_MAP : "");

export default function HeaderMapLink({ className = "" }) {
  const t = useTranslations();
  const pathname = usePathname() || "/";
  const href = useDiscoveryToolbarState(pathname)?.mapHref || "/map";
  const intent = useIntentPrefetch();
  if (!hasBottomNav(pathname)) return null;
  const current = pathname === "/map";
  return (
    <Link prefetch={false} href={href} {...(current ? {} : intent(href))} aria-label={t("nav.map")} title={t("nav.map")}
      data-testid="header-map" aria-current={current ? "page" : undefined}
      className={`grid size-touch shrink-0 place-items-center rounded-full border focus-ring md:hidden ${current ? "border-primary bg-primary text-white" : "border-border bg-surface text-primary"} ${className}`}>
      <MapTrifold size={20} weight={current ? "fill" : "regular"} aria-hidden="true" />
    </Link>
  );
}
