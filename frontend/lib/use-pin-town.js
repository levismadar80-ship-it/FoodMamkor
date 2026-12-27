// @ts-check
"use client";

/**
 * Module:   lib/use-pin-town
 * Purpose:  A place form's map point belongs to the town it was picked in. When
 *           she types another known town, the point no longer stands for the
 *           place and is dropped; filling an empty town keeps it.
 * Does NOT: clear the point itself: the form does, from the answer.
 * Related:  components/EventPlaceField.jsx, components/ExperienceForm.jsx;
 *           lib/city-key.js (two spellings of one town are one town).
 * History:  MEH-4467 (an event or workshop kept the old town's pin).
 */

import { useState } from "react";
import { cityKey } from "@/lib/city-key";

/**
 * @param {{ lat?: number | null, lng?: number | null, city?: string | null }} place
 * @returns {(town: string, meta?: { known?: boolean }) => boolean} called with each
 *   town CitySearch reports; true when the point should go
 */
export function usePinTown({ lat, lng, city }) {
  // A new point (a suggestion, a saved place, a filled draft) starts from the
  // town shown with it.
  const [pin, setPin] = useState({ lat, lng, town: city || "" });
  if (pin.lat !== lat || pin.lng !== lng) setPin({ lat, lng, town: city || "" });
  return (town, meta) => {
    // CitySearch reports every keystroke: only a whole known town counts.
    if (!meta?.known) return false;
    const moved = Boolean(pin.town) && cityKey(town) !== cityKey(pin.town);
    if (!moved) setPin((p) => ({ ...p, town }));
    return moved;
  };
}
