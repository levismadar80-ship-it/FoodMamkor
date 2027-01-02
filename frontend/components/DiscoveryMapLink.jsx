// @ts-check
"use client";

/**
 * Purpose: The link from the map to the list of the same results. The way back,
 *          from a list to its map, is «מפה» in the site's bar (lib/use-main-links.js).
 */
import { Rows } from "@phosphor-icons/react";
import { useId } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch";
import { DISCOVERY_ACTION_TARGET, DiscoveryActionPill } from "@/components/ui/DiscoveryActionPill";

/** The accessible name is the visible word («רשימה»), so a voice user can say
 * what they see (WCAG 2.5.3, axe label-content-name-mismatch). A longer `label`
 * is the link's description.
 * @param {{ href: string, label?: string, testId?: string }} props */
export default function DiscoveryMapLink({ href, label, testId }) {
  const t = useTranslations();
  const intent = useIntentPrefetch();
  const describedBy = useId();
  return (
    <>
    <Link href={href} prefetch={false} {...intent(href)} data-testid={testId}
      aria-describedby={label ? describedBy : undefined}
      className={DISCOVERY_ACTION_TARGET}>
      <DiscoveryActionPill>
        <Rows size={16} aria-hidden="true" />
        {t("map.applied.list_view")}
      </DiscoveryActionPill>
    </Link>
    {label && <span id={describedBy} hidden>{label}</span>}
    </>
  );
}
