// @ts-check
"use client";
/**
 * Module:   MapKeySample
 * Purpose:  One mark in the map's key, drawn by the code that draws it on the
 *           map (lib/map-marks.js) and shown a little smaller, so the key and
 *           the map can't part ways.
 * Does NOT: hold the words or open the key (MapKey.jsx). Loaded when the key
 *           opens: the marks bring the glyph renderer with them.
 * Related:  lib/map-marks.js · components/MapComponent.jsx
 * History:  MEH-4821 (creation: the key drew eight marks of its own).
 */
import { HERE_MARK, businessMarkHtml, countMarkHtml, discHtml, pickupMarkHtml, sameBusinessMarkHtml } from "@/lib/map-marks";

// Bakery is the example because it is the commonest pickup case. Named by its
// slug, so the colour and the glyph come from the registry, as on the map.
const SAMPLE = { categories: [{ slug: "bread" }], images: [] };
const here = discHtml({ size: HERE_MARK.radius * 2, color: HERE_MARK.fillColor, glyph: "", lineWidth: 0, shadow: "none" });

/** @type {Record<string, string[]>} */
const MARKS = {
  photo: [businessMarkHtml(SAMPLE)],
  verified: [businessMarkHtml({ ...SAMPLE, verification_tier: "verified" })],
  cluster: [countMarkHtml(5)],
  same_business: [sameBusinessMarkHtml(SAMPLE, 3)],
  pickup: [pickupMarkHtml(SAMPLE)],
  approximate: [businessMarkHtml(SAMPLE, { approximate: true }), pickupMarkHtml(SAMPLE, { approximate: true })],
  dimmed: [businessMarkHtml(SAMPLE)],
  my_location: [here],
};

/** `dimmed` wears the two classes the map itself fades a pin with (globals.css). @param {{ mark: string }} props */
export default function MapKeySample({ mark }) {
  return (
    <span aria-hidden="true" data-testid={`map-key-sample-${mark}`} className={`flex items-center gap-4 [zoom:.75] ${mark === "dimmed" ? "mehamakor-map-focused" : ""}`}>
      {MARKS[mark].map((html) => (
        <span key={html} className="mehamakor-marker-wrap shrink-0" dangerouslySetInnerHTML={{ __html: html }} />
      ))}
    </span>
  );
}
