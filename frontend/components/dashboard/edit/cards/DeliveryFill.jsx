// @ts-check
"use client";
/**
 * Module:   DeliveryFill
 * Purpose:  «ספרו לנו לאן אתם שולחים» (MEH-4057): the owner writes her delivery
 *           terms in a sentence and the delivery card fills itself as a draft
 *           (nationwide or cities, fee, free-above, minimum, areas on other
 *           terms). She checks the card and saves it as usual.
 * Touches:  POST /producers/me/ai-fill/delivery, through FormFillBox.
 * Does NOT: save (DeliveryCard's «שמירה»); run on the admin edit page (the
 *           route reads the signed-in owner's business, so DeliveryCard mounts
 *           this only on the owner's own card).
 * Related:  components/FormFillBox.jsx · DeliveryCard.jsx (form shape) ·
 *           DeliveryZonesEditor.jsx (zone shape, suggestZoneName) ·
 *           backend/app/data/form_maps/delivery.json
 * History:  MEH-4057 (creation)
 */
import { useTranslations } from "next-intl";
import FormFillBox from "@/components/FormFillBox";
import { suggestZoneName } from "@/components/dashboard/edit/cards/DeliveryZonesEditor";
import SHARED from "@/lib/server-constants.json";

const MAX_ZONES = SHARED.max_delivery_zones;

/** @param {unknown} v @returns {string[]} */
const strings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
/** @param {unknown} v @returns {string|number} "" = not stated, as the card holds money */
const money = (v) => (typeof v === "number" ? v : "");

/**
 * The draft laid over the card's form: a stated value replaces, an unstated
 * one leaves the card as it was; cities and zones are added to what is there.
 * @param {Record<string, unknown>} draft
 * @param {any} form DeliveryCard's form state
 * @param {(cities: string[]) => string} suggest a zone name from its cities
 * @returns {Record<string, unknown>} the patch for DeliveryCard's `set`
 */
export function deliveryDraftPatch(draft, form, suggest) {
  const nationwide = draft.nationwide === "nationwide" ? true : form.nationwide;
  const drafted = (Array.isArray(draft.zones) ? draft.zones : [])
    .map((z) => /** @type {Record<string, unknown>} */ (z))
    .filter((z) => z && strings(z.cities).length > 0);
  const zoneCities = drafted.flatMap((z) => strings(z.cities));
  /** @type {Record<string, unknown>} */
  const patch = {};
  const cities = nationwide ? [] : [...new Set([...form.cities, ...strings(draft.delivery_cities), ...zoneCities])];
  const moneyStated = ["delivery_fee", "free_delivery_above", "delivery_min_order"].some((k) => typeof draft[k] === "number");
  // A fee alone turns delivery on too: with it off the card saves the money as null.
  if (nationwide || cities.length > 0 || moneyStated || drafted.length > 0) {
    Object.assign(patch, { offersDelivery: true, nationwide, cities: nationwide ? [] : cities });
  }
  if (nationwide) patch.excluded = [...new Set([...form.excluded, ...strings(draft.excluded_cities)])];
  for (const [key, field] of [["fee", "delivery_fee"], ["freeAbove", "free_delivery_above"], ["minOrder", "delivery_min_order"]]) {
    if (typeof draft[field] === "number") patch[key] = draft[field];
  }
  if (drafted.length > 0) {
    // A city sits in one zone: a drafted zone takes its cities out of the old ones.
    // A zone left with no city goes too: it would save with a name and nothing
    // in it, and a second apply could then name two zones alike (MAX_DELIVERY_ZONES = 20).
    const old = form.zones
      .map((z) => ({ ...z, cities: z.cities.filter((c) => !zoneCities.includes(c)) }))
      .filter((z) => z.cities.length > 0);
    const added = drafted.map((z, i) => {
      const zc = strings(z.cities);
      const name = suggest(zc);
      return {
        key: `f${Date.now()}-${i}`, name, autoName: name, cities: zc, days: [],
        min: money(z.delivery_min_order), fee: money(z.delivery_fee), free: money(z.free_delivery_above),
        dmin: "", dmax: "", cutDay: "", cutTime: "",
      };
    });
    patch.zones = [...old, ...added].slice(0, MAX_ZONES);
  }
  return patch;
}

/** @param {{ form: any, set: (patch: Record<string, unknown>) => void }} props */
export default function DeliveryFill({ form, set }) {
  const t = useTranslations("dashboard.producer.delivery");
  /** @param {string[]} cities */
  const suggest = (cities) => suggestZoneName(cities, (key, v) => t(`zone_name_suggest_${key}`, v));
  return (
    <FormFillBox
      form="delivery"
      headingAs="h3"
      title={t("fill_title")}
      intro={t("fill_intro")}
      onDraft={(draft) => set(deliveryDraftPatch(draft, form, suggest))}
    />
  );
}
