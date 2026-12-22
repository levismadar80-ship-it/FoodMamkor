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
import { DISCOVERY_ACTION_TARGET, DiscoveryActionPill } from "@/components/DiscoveryActionPill";

/** Switch the current discovery results to their map view.
 * The accessible name is the visible word («מפה» / «רשימה»), so a voice user
 * can say what they see (WCAG 2.5.3, axe label-content-name-mismatch). A
 * longer `label` («הצגת התוצאות במפה») is the link's description. */
export default function DiscoveryMapLink({ href, label, view = "map", testId }) {
  const t = useTranslations();
  const Icon = view === "list" ? Rows : MapTrifold;
  const visibleLabel = t(view === "list" ? "map.applied.list_view" : "nav.map");
  const intent = useIntentPrefetch();
  const describedBy = useId();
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
