// @ts-check
"use client";

import { MapTrifold, Rows } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch";
import { DISCOVERY_ACTION_TARGET, DiscoveryActionPill } from "@/components/DiscoveryActionPill";

/** Switch the current discovery results to their map view. */
export default function DiscoveryMapLink({ href, label, view = "map", testId }) {
  const t = useTranslations();
  const Icon = view === "list" ? Rows : MapTrifold;
  const visibleLabel = t(view === "list" ? "map.applied.list_view" : "nav.map");
  const intent = useIntentPrefetch();
  return (
    <Link href={href} prefetch={false} {...intent(href)} data-testid={testId} aria-label={label ?? visibleLabel}
      className={DISCOVERY_ACTION_TARGET}>
      <DiscoveryActionPill>
        <Icon size={16} aria-hidden="true" />
        {visibleLabel}
      </DiscoveryActionPill>
    </Link>
  );
}
