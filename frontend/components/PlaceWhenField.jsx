// @ts-check
"use client";
/**
 * Module:   PlaceWhenField
 * Purpose:  The «can customers come to you?» part of the fulfilment question,
 *           asked the Google Business way: one box for the place, and only
 *           when it is ticked, «מתי אפשר להגיע?» as one pick of two (fixed
 *           hours / by arrangement). Same look on /join, the owner's
 *           delivery card and the admin create form.
 * Does NOT: hold state or know the stored shape — the caller passes
 *           hasPlace / arranged and maps onPlace / onWhen onto its own fields
 *           (the join wizard's fulfilment string, the dashboard's
 *           hasPhysical + byArrangement, the admin form's columns).
 *           Delivery stays the caller's own box.
 * Related:  components/ui/PillChoice.jsx · lib/fulfillment-tags.js (the tags
 *           these two fields draw on the map and the business card)
 * History:  MEH-4006 (creation; replaced the two place boxes that undid each
 *           other, MEH-2447)
 */
import Checkbox from "@/components/ui/Checkbox";
import PillChoice from "@/components/ui/PillChoice";

/**
 * @param {{
 *   hasPlace: boolean,
 *   arranged: boolean,
 *   onPlace: (on: boolean) => void,
 *   onWhen: (v: "onsite" | "arranged") => void,
 *   labels: { place: string, when: string, onsite: string, arranged: string },
 *   testIdPrefix: string,
 *   boxClassName?: string,
 * }} props
 */
export default function PlaceWhenField({ hasPlace, arranged, onPlace, onWhen, labels, testIdPrefix, boxClassName = "flex items-center gap-3 text-sm" }) {
  return (
    <>
      <Checkbox
        className={boxClassName}
        data-testid={`${testIdPrefix}-onsite`}
        checked={hasPlace}
        onChange={(e) => onPlace(e.target.checked)}
      >
        <span className="text-sm text-text">{labels.place}</span>
      </Checkbox>
      {hasPlace && (
        <div className="ps-8" data-testid={`${testIdPrefix}-when-wrap`}>
          <PillChoice
            label={labels.when}
            value={arranged ? "arranged" : "onsite"}
            options={[
              { value: "onsite", label: labels.onsite },
              { value: "arranged", label: labels.arranged },
            ]}
            onChange={(v) => onWhen(v === "arranged" ? "arranged" : "onsite")}
            testId={`${testIdPrefix}-when`}
          />
        </div>
      )}
    </>
  );
}
