// @ts-check
"use client";
/**
 * Module:   HeaderMapLink. Not drawn anywhere now: the bottom bar has the map tab
 *           again (Sapir 28/12/2026). Kept with its test until she says it can go.
 * Purpose:  The phone's way to the map: a round button beside the search, on
 *           every page that has the bottom bar. It opens the map on the places
 *           the page is already narrowed to, when the page has handed them over.
 *           On the map it is the current page, filled, so the search beside it
 *           keeps its width from page to page.
 * Does NOT: appear from md up («מפה» is in the header there,
 *           HeaderPageLinks.jsx).
 * Related:  components/Header.jsx and app/[locale]/home/HomeHero.jsx (where it
 *           was drawn) · components/AssistantButton.jsx (the same shape beside
 *           it) · components/BottomNav.jsx (had the map tab until this).
 * History:  MEH-4467 (Sapir 27/12/2026: events and opportunities each get a tab
 *           of their own in the bottom bar, so the map moves up).
 */
import { surfaceLook } from "@/components/ui/surface-look";
import { MapTrifold } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { hasBottomNav } from "@/lib/bottom-nav-routes";
import { useDiscoveryToolbarState } from "@/lib/mobile-discovery-toolbar";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch";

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
      className={`grid size-touch shrink-0 place-items-center focus-ring md:hidden ${current ? surfaceLook("solid", "round", "strong") : `text-primary ${surfaceLook("white", "round")}`} ${className}`}>
      <MapTrifold size={20} weight={current ? "fill" : "regular"} aria-hidden="true" />
    </Link>
  );
}
