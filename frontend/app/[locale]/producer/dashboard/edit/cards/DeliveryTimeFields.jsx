// @ts-check
"use client";
/**
 * Module:   DeliveryTimeFields
 * Purpose:  «זמן משלוח (ימי עסקים)»: from–to business days (MEH-3511), for
 *           the whole business (DeliveryCard default block) and for a zone
 *           (DeliveryZonesEditor). «עד» alone is a valid answer («עד 5»).
 * Does NOT: validate beyond the input bounds (the server's 1..30 and
 *           from ≤ to are the authority — schemas/delivery_time.py).
 * Related:  components/DeliveryTerms.jsx (how the page reads it).
 * History:  MEH-3511 (creation).
 */
import { useId } from "react";
import { useTranslations } from "next-intl";
import FieldHelpLabel from "@/components/FieldHelpLabel";
import Input from "@/components/ui/Input";
import SHARED from "@/lib/server-constants.json";

// Backend MIN_BUSINESS_DAYS / MAX_BUSINESS_DAYS (schemas/delivery_time.py), via lib/server-constants.json.
const MIN_DAYS = SHARED.delivery_min_business_days;
const MAX_DAYS = SHARED.delivery_max_business_days;

/**
 * @param {{ min: string | number, max: string | number, testid: string,
 *   onChange: (patch: { dmin?: string, dmax?: string }) => void }} props
 */
export default function DeliveryTimeFields({ min, max, testid, onChange }) {
  const t = useTranslations("dashboard.producer.delivery");
  const labelId = useId();
  /** @type {Array<["dmin" | "dmax", string, string | number]>} */
  const ends = [
    ["dmin", t("time_from"), min],
    ["dmax", t("time_to"), max],
  ];
  return (
    <div role="group" aria-labelledby={labelId}>
      <FieldHelpLabel labelId={labelId} label={t("time_label")} help={t("time_hint")} testId={`${testid}-help`} />
      <div className="flex flex-wrap gap-3">
        {ends.map(([key, label, value]) => (
          <label key={key} className="flex max-w-full items-center gap-1.5 text-xs text-muted">
            {label}
            <Input
              inline
              size="xs"
              type="number"
              inputMode="numeric"
              min={MIN_DAYS}
              max={MAX_DAYS}
              step="1"
              value={value}
              onChange={(e) => onChange({ [key]: e.target.value })}
              data-testid={`${testid}-${key}`}
              className="w-20 min-w-0"
            />
          </label>
        ))}
      </div>
    </div>
  );
}
