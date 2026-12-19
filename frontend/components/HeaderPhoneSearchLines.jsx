// @ts-check
"use client";
/**
 * Module:   HeaderPhoneSearchLines
 * Purpose:  The phone header's search on home with the location under it:
 *           magnifier, «חיפוש» on the first line, where the list is on the
 *           second (Sapir 14/12).
 * Does NOT: load with the header. Only home publishes a location, so Header
 *           fetches this on home alone and /map's first load stays under its
 *           budget (MEH-4277); until it arrives the pill shows the plain
 *           search label, as before the location was known.
 * Related:  components/Header.jsx.
 */
import { MagnifyingGlass } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { homeLocationLabel } from "@/lib/home-location-store";

/** @param {{ title: string, location: import("@/lib/home-location-store").HomeLocation }} props */
export default function HeaderPhoneSearchLines({ title, location }) {
  const t = useTranslations();
  const label = homeLocationLabel(location);
  const where = t(`home.location.${label.key}`, label.values);
  return (
    <>
      <MagnifyingGlass size={20} weight="bold" aria-hidden="true" className="shrink-0 text-primary" />
      <span className="flex min-w-0 flex-col leading-tight">
        <span className="truncate text-sm font-semibold text-text">{title}</span>
        <span className="truncate text-xs text-fg-muted">{where}</span>
      </span>
    </>
  );
}
