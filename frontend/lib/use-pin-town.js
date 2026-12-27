// @ts-check
"use client";

/**
 * Module:   lib/use-pin-town
 * Purpose:  A place form's map point belongs to the town it was picked in. When
 *           she types another known town, the point no longer stands for the
 *           place and is dropped; filling an empty town keeps it. Back in the
 *           point's own town, with the same address, the point comes back: a
 *           wrong pick, or a town whose name starts with another town's
 *           («מגדל», «מגדל העמק»), costs nothing.
 * Does NOT: change the form: the form spreads the answer into its fields.
 * Related:  components/EventPlaceField.jsx, components/ExperienceForm.jsx,
 *           app/[locale]/producer/dashboard/edit/LocationsEditor.jsx;
 *           lib/city-key.js (two names of one town are one town).
 * History:  MEH-4467 (an event or workshop kept the old town's pin).
 */

import { useState } from "react";
import { sameTown } from "@/lib/city-key";

const NO_POINT = { lat: null, lng: null };
/** "" is an empty text field. @param {number | string | null | undefined} value */
const given = (value) => value !== null && value !== undefined && value !== "";

/**
 * @template {number | string} C
 * @param {{ lat?: C | null, lng?: C | null, city?: string | null, address?: string | null }} place
 * @returns {(town: string, meta?: { known?: boolean }) => { lat: C | null, lng: C | null } | null}
 *   called with each town CitySearch reports. What the point becomes: none, the
 *   one that was dropped, or null when it stays as it is.
 */
export function usePinTown({ lat, lng, city, address }) {
  // A new point (a suggestion, a saved place, a filled draft) starts from the
  // town shown with it.
  const [pin, setPin] = useState({ lat, lng, town: city || "" });
  if (pin.lat !== lat || pin.lng !== lng) setPin({ lat, lng, town: city || "" });
  const [dropped, setDropped] = useState(/** @type {{ lat: C | null, lng: C | null, town: string, address: string } | null} */ (null));
  const street = address || "";
  return (town, meta) => {
    if (!given(lat) || !given(lng)) {
      const back = dropped !== null && dropped.address === street && sameTown(town, dropped.town);
      return back ? { lat: dropped.lat, lng: dropped.lng } : null;
    }
    // CitySearch reports every keystroke: only a whole known town counts.
    if (!meta?.known) return null;
    if (!pin.town || sameTown(town, pin.town)) {
      setPin((p) => ({ ...p, town }));
      return null;
    }
    setDropped({ lat, lng, town: pin.town, address: street });
    return NO_POINT;
  };
}
