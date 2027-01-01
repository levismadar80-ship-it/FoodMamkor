// @ts-check
/**
 * Module:   PlaceFeaturesLine
 * Purpose:  On the business page, what a visitor finds at the business's place
 *           (seating, takeaway, kids, dogs) and its accessibility, as declared
 *           by the business: up to two fact lines in «הגעה ומיקום».
 * Does NOT: show a home point (approximate: no picker, and the API drops the
 *           list); read a second place (the primary exact one speaks for the
 *           page, like the map pin). Any exact kind counts: a branch, a pickup
 *           point or a market stand can each declare an accessible entrance.
 * Related:  app/[locale]/producer/dashboard/edit/PlaceFeaturesField.jsx (the
 *           owner's picker), backend app.constants.PLACE_FEATURES (the list).
 * History:  MEH-4478 (creation).
 */

import { useTranslations } from "next-intl";
import { Armchair, Wheelchair } from "@phosphor-icons/react";
import FactLine from "@/components/ui/FactLine";
import DotFacts from "@/components/ui/DotFacts";

/**
 * The place whose features the page shows: the primary exact location, else
 * the first exact one that declared any. Null when none did.
 * @param {any[] | null | undefined} locations
 * @returns {string[]}
 */
export function pageFeatures(locations) {
  const exact = (locations || []).filter(
    (l) => l && (l.precision ?? "exact") === "exact" && (l.place_features || []).length > 0,
  );
  const place = exact.find((l) => l.is_primary) || exact[0];
  return place ? place.place_features : [];
}

/** @param {{ locations: any[] | null | undefined }} props */
export default function PlaceFeaturesLine({ locations }) {
  const t = useTranslations("place_features.items");
  const features = pageFeatures(locations);
  if (features.length === 0) return null;
  const access = features.filter((f) => f.startsWith("accessible_"));
  const place = features.filter((f) => !f.startsWith("accessible_"));
  const line = (/** @type {string[]} */ keys) => <DotFacts as="span" className="block" facts={keys.map((k) => t(k))} />;
  return (
    <>
      {place.length > 0 && (
        <FactLine icon={Armchair} data-testid="place-features-line" className="text-sm text-fg-muted mb-3">
          {line(place)}
        </FactLine>
      )}
      {access.length > 0 && (
        <FactLine icon={Wheelchair} data-testid="place-access-line" className="text-sm text-fg-muted mb-3">
          {line(access)}
        </FactLine>
      )}
    </>
  );
}
