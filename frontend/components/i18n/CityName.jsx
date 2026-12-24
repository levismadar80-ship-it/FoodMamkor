// @ts-check
"use client";

/**
 * Module:   CityName
 * Purpose:  A town's name in the page's language, for a component that also
 *           renders on the server, where useCityLabel() cannot be called.
 * Does NOT: add an element; it prints text.
 * Related:  lib/place-names-context.js, app/[locale]/producer/[id]/components/OwnerCard.jsx.
 * History:  MEH-4467 (creation).
 */

import { useCityLabel } from "@/lib/place-names-context";

/** @param {{ city: string }} props */
export default function CityName({ city }) {
  return useCityLabel()(city);
}
