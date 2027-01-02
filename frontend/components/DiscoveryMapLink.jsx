// @ts-check
"use client";

/**
 * Purpose: The link that switches the current results between list and map.
 */
import { MapTrifold, Rows } from "@phosphor-icons/react";
import { useId } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch";
import { DISCOVERY_ACTION_TARGET, DiscoveryActionPill } from "@/components/ui/DiscoveryActionPill";

/** Switch the current discovery results to their map view.
 * The accessible name is the visible word («מפה» / «רשימה»), so a voice user
 * can say what they see (WCAG 2.5.3, axe label-content-name-mismatch). A
 * longer `label` («הצגת התוצאות במפה») is the link's description.
 *
 * `floating` (Sapir 15/12, decision card): a solid pill fixed at the bottom
 * centre of the viewport, from md up, so the map stays one tap away while the
 * list scrolls. Airbnb and Google's local results float their map toggle the
 * same way; Baymard found shoppers miss a map link that sits in the sort and
 * filter row (baymard.com/blog/accommodations-split-view). Phones have the map
 * in the bottom bar and in the line above the list (BusinessListBar.jsx), so the
 * pill is hidden there. */
export default function DiscoveryMapLink({ href, label, view = "map", testId, floating = false }) {
  const t = useTranslations();
  const Icon = view === "list" ? Rows : MapTrifold;
  const visibleLabel = t(view === "list" ? "map.applied.list_view" : "nav.map");
  const intent = useIntentPrefetch();
  const describedBy = useId();
  if (floating) {
    return (
      <>
      {/* rtl-ok: left-1/2 + -translate-x-1/2 is the centring idiom. */}
      <Link href={href} prefetch={false} {...intent(href)} data-testid={testId}
        aria-describedby={label ? describedBy : undefined}
        data-floating-map=""
        // eslint-disable-next-line no-restricted-syntax -- rtl-ok: the centring idiom (left-1/2 -translate-x-1/2), not a direction
        className="focus-ring fixed bottom-[calc(1.5rem+var(--cookie-banner-h,0px))] left-1/2 z-40 hidden -translate-x-1/2 items-center gap-2 rounded-full bg-text px-5 py-3 text-sm font-semibold text-white shadow-lg transition-transform hover:scale-[1.03] motion-reduce:transition-none md:inline-flex">
        <Icon size={18} weight="bold" aria-hidden="true" />
        {visibleLabel}
      </Link>
      {label && <span id={describedBy} hidden>{label}</span>}
      </>
    );
  }
  return (
    <>
    <Link href={href} prefetch={false} {...intent(href)} data-testid={testId}
      aria-describedby={label ? describedBy : undefined}
      className={DISCOVERY_ACTION_TARGET}>
      <DiscoveryActionPill>
        <Icon size={16} aria-hidden="true" />
        {visibleLabel}
      </DiscoveryActionPill>
    </Link>
    {label && <span id={describedBy} hidden>{label}</span>}
    </>
  );
}
