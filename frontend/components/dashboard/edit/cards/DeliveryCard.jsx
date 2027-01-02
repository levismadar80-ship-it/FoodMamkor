"use client";
// @ts-check

/**
 * Module:   components/dashboard/edit/cards/DeliveryCard
 * Purpose:  Location mode + delivery areas editor.
 * Does NOT: edit pickup locations or hours: that is LocationsEditor.jsx.
 * Related:  ../cards.jsx (re-exports this, so existing imports keep working);
 *           ../page.js (renders the cards).
 * History:  MEH-3152 — moved VERBATIM out of edit/cards.jsx (2,618 lines) into
 *           its own file; the per-change history is in the comments below.
 */

import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { useCityLabel } from "@/lib/place-names-context";
import CityName from "@/components/i18n/CityName";
import PlaceWhenField from "@/components/PlaceWhenField";
import { Warning } from "@phosphor-icons/react";
import api from "@/lib/api";
import { useSeen } from "@/lib/use-seen";
import { detailToMessage } from "@/lib/errors";
import { makeDeliveryCodeResolver } from "@/lib/delivery-errors";
import { fulfillmentTags, FULFILLMENT_WASH_GREEN, FULFILLMENT_WASH_NEUTRAL, FULFILLMENT_ICON_PX } from "@/lib/fulfillment-tags";
import { resolveStoreHours } from "@/lib/hours";
import FieldHelpLabel from "@/components/FieldHelpLabel";
import { DELIVERY_DAYS } from "@/lib/delivery-days";
import Input from "@/components/ui/Input";
import Box from "@/components/ui/Box";
import CitiesAutocomplete from "@/components/CitiesAutocomplete";
import CardSaveButton from "@/components/dashboard/edit/cards/CardSaveButton";
import InlineMessage from "@/components/ui/InlineMessage";
import { useMissingFields } from "@/lib/use-missing-fields";
import DeliveryBulkDay from "@/components/dashboard/edit/cards/DeliveryBulkDay";
import DeliveryZonesEditor, {
  zonesFromProfile,
  zonesForSave,
  zoneOfCity,
  zonesAfterSave,
} from "@/components/dashboard/edit/cards/DeliveryZonesEditor";
import DeliveryDefaultTerms from "@/components/dashboard/edit/cards/DeliveryDefaultTerms";
import Checkbox from "@/components/ui/Checkbox";
import PartnerStoresField from "@/components/PartnerStoresField"; // MEH-3977
import DeliveryFill from "@/components/dashboard/edit/cards/DeliveryFill"; // MEH-4057
import OrderLeadField from "@/components/dashboard/edit/cards/OrderLeadField"; // MEH-4145
import DeliveryFromCatalog from "@/components/dashboard/edit/cards/DeliveryFromCatalog"; // MEH-4590
import SHARED from "@/lib/server-constants.json";
import ShippingSettings from "@/components/dashboard/orders/ShippingSettings"; // MEH-4293
import { unlessOrdersOwn, useOrderSide } from "@/components/dashboard/edit/cards/use-order-side";
import ListLoadError from "@/components/ui/ListLoadError";
import OrderHoursDays, { DaysFromOrders } from "@/components/dashboard/edit/cards/OrderHoursDays";
import CityDayField from "@/components/dashboard/edit/cards/CityDayField";
import { keepDays } from "@/lib/order-delivery-terms";
import { MARKET } from "@/lib/site-region";
import { uiNames } from "@/components/ui/UiNames";

// MEH-1577: backend schemas.py MAX_DELIVERY_MONEY (generated copy). The ceiling
// exists to catch a typo before the round-trip 422, not as security.
const MAX_DELIVERY_MONEY = SHARED.max_delivery_money;

// ============================================================
// MEH-1242 PR5: producer-facing location-mode + delivery editor. Mirrors the
// admin ProducerForm "business_type" section (physical-store toggle, delivery
// toggle, nationwide-or-cities via CitiesAutocomplete). The owner now writes
// has_physical_location / offers_delivery / delivery_nationwide (previously
// admin-only). Client blocks the invalid states the backend
// ProducerUpdate._validate_location_mode also 422s (neither type;
// nationwide + cities). REUSES: components/admin/ProducerForm.jsx:491-543.
// MEH-1644: saves STRUCTURED delivery_areas rows (city · delivery_day ·
// min_order) instead of the flat delivery_area_cities list — each city gets
// an optional canonical-day select (lib/delivery-days.js mirrors the backend
// whitelist), and registration-captured min_order survives the save instead
// of being wiped by the flat delete+insert path. The admin form still uses
// the flat list (it has no day input — nothing to align).
// ============================================================

// Exported for isolation tests (EditTabDeliveryCard.test.jsx).
// MEH-3475: `saveUrl` lets the admin edit page mount this same card against
// PUT /admin/producers/{id} (ProducerAdminUpdate ⊇ the owner's fields).
// MEH-4590: `catalog` = delivery rows read from her catalog screenshots, or null.
export function DeliveryCard({ profile, onSave, reportDirty = () => {}, saveUrl = "/producers/me", catalog = null, zonesHeadingAs = "h4" }) {
  const t = useTranslations("dashboard.producer.delivery");
  const cityLabel = useCityLabel();
  const tOrders = useTranslations("dashboard.producer.orders.settings");
  const tMap = useTranslations("map.producer_card");
  const tStands = useTranslations("market_stands"); // MEH-4423
  const tStores = useTranslations("partner_stores");
  const tFailed = useTranslations("dashboard.producer.section_errors");
  const initial = {
    hasPhysical: profile?.has_physical_location ?? true,
    // MEH-2447: the owner's «בתיאום מראש» answer.
    byArrangement: profile?.by_arrangement ?? false,
    offersDelivery: profile?.offers_delivery ?? false,
    nationwide: profile?.delivery_nationwide ?? false,
    cities: profile?.delivery_areas?.map((d) => d.city).filter(Boolean) ?? [],
    // MEH-1255: nationwide exclusion list ("לכל הארץ חוץ מ:").
    excluded: profile?.delivery_excluded_cities ?? [],
    // MEH-3977: «נמכר דרך חנויות אחרות».
    partnerStores: profile?.partner_stores ?? [],
    // MEH-4423: «דוכן בשוק». The stands themselves are edited in «מיקומים».
    sellsAtMarkets: profile?.sells_at_markets ?? false,
    // MEH-4145: days ahead to order, any channel. "" = not stated.
    leadDays: profile?.order_lead_days ?? "",
    // MEH-1577: structured delivery cost. Held as STRINGS in form state (an
    // <input> value must be), with "" meaning "not stated" → null on save.
    // `?? ""` and not `|| ""`: a stored 0 is a real value ("משלוח חינם") and
    // `||` would blank the field every time the owner reopened the form.
    fee: profile?.delivery_fee ?? "",
    freeAbove: profile?.free_delivery_above ?? "",
    // MEH-3511: business-wide minimum and delivery time (business days).
    minOrder: profile?.delivery_min_order ?? "",
    dmin: profile?.delivery_days_min ?? "",
    dmax: profile?.delivery_days_max ?? "",
    // MEH-1644: optional per-city dispatch day (canonical Hebrew values —
    // lib/delivery-days.js mirrors the backend whitelist). "" = no day
    // ("בתיאום מראש"). Legacy free-text values not in the vocabulary load as
    // "" so the select never offers an unstorable value; the stored row is
    // only rewritten on the next save (expand-only).
    days: Object.fromEntries(
      (profile?.delivery_areas ?? [])
        .filter((d) => d.city)
        .map((d) => [d.city, DELIVERY_DAYS.includes(d.delivery_day) ? d.delivery_day : ""]),
    ),
    // MEH-1772 chunk 3: optional per-city fee override. Same string-in-form-
    // state convention as `fee`/`freeAbove` above ("" = not stated → null on
    // save), and the same `?? ""` rather than `|| ""` — a stored 0 means
    // "משלוח חינם for this city" and `||` would blank it on every reopen,
    // silently converting the free case back to "inherits the business rate".
    fees: Object.fromEntries(
      (profile?.delivery_areas ?? [])
        .filter((d) => d.city)
        .map((d) => [d.city, d.delivery_fee ?? ""]),
    ),
    // MEH-3475: per-city minimum order, editable (was carried through only).
    // Same string-in-form / "" = not stated rule as `fees`.
    mins: Object.fromEntries(
      (profile?.delivery_areas ?? [])
        .filter((d) => d.city)
        .map((d) => [d.city, d.min_order ?? ""]),
    ),
    // MEH-3484: named zones (the server copies their values onto their
    // cities), and each city's stored day list so a save that leaves a
    // city's select alone does not drop its other days.
    zones: zonesFromProfile(profile?.delivery_zones),
    storedDays: Object.fromEntries(
      (profile?.delivery_areas ?? [])
        .filter((d) => d.city)
        .map((d) => [d.city, d.delivery_days ?? []]),
    ),
  };
  const seen = useSeen(profile); // MEH-3625
  const [baseline, setBaseline] = useState(initial);
  const [form, setForm] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  // Refs MEH-4467: the parcel by post and the days of the order hours, or null.
  const orders = useOrderSide(saveUrl, form, baseline);
  // Ticked with no name was saved as «no stores», and came back unticked.
  const [storesTicked, setStoresTicked] = useState(initial.partnerStores.length > 0);
  const noStoreNamed = storesTicked && form.partnerStores.length === 0;
  const missing = useMissingFields([{ id: "partner-stores-names", problem: noStoreNamed && tStores("names_missing") }]);

  const set = (patch) => {
    setForm((f) => ({ ...f, ...patch }));
    setSaved(false);
  };

  const dirty =
    Boolean(orders?.dirty) ||
    noStoreNamed ||
    form.hasPhysical !== baseline.hasPhysical ||
    form.byArrangement !== baseline.byArrangement ||
    form.offersDelivery !== baseline.offersDelivery ||
    form.nationwide !== baseline.nationwide ||
    form.cities.length !== baseline.cities.length ||
    form.cities.some((c, i) => c !== baseline.cities[i]) ||
    form.excluded.length !== baseline.excluded.length ||
    form.excluded.some((c, i) => c !== baseline.excluded[i]) ||
    form.partnerStores.join("\n") !== baseline.partnerStores.join("\n") ||
    form.sellsAtMarkets !== baseline.sellsAtMarkets ||
    // MEH-1577: String() both sides — baseline holds numbers after a save,
    // form holds input strings, and 35 !== "35" would keep the card
    // permanently dirty (blocking the unsaved-changes guard from ever clearing).
    String(form.fee) !== String(baseline.fee) ||
    String(form.freeAbove) !== String(baseline.freeAbove) ||
    ["minOrder", "dmin", "dmax", "leadDays"].some((k) => String(form[k]) !== String(baseline[k])) ||
    // MEH-1644: a day change on any currently-chosen city is a real edit.
    form.cities.some((c) => (form.days[c] || "") !== (baseline.days[c] || "")) ||
    // MEH-1772 chunk 3: same for a per-city fee. String() both sides for the
    // MEH-1577 reason above — baseline holds numbers after a save, form holds
    // input strings, and 20 !== "20" would keep the card permanently dirty.
    form.cities.some(
      (c) => String(form.fees[c] ?? "") !== String(baseline.fees[c] ?? ""),
    ) ||
    form.cities.some(
      (c) => String(form.mins[c] ?? "") !== String(baseline.mins[c] ?? ""),
    ) ||
    JSON.stringify(zonesForSave(form.zones, form.nationwide ? null : form.cities)) !==
      JSON.stringify(zonesForSave(baseline.zones, baseline.nationwide ? null : baseline.cities));
  useEffect(() => {
    reportDirty("delivery", dirty);
    return () => reportDirty("delivery", false);
  }, [dirty, reportDirty]);

  // MEH-3977: other stores alone are a way to reach customers.
  // MEH-4423: so is a market stand.
  const neitherType = !form.hasPhysical && !form.offersDelivery && form.partnerStores.length === 0
    && !form.sellsAtMarkets;
  const zoneOf = zoneOfCity(form.zones);
  // MEH-4821: the days delivery hours are set for; empty = the card owns the days.
  const sharedDays = orders?.hours?.shared ?? [];
  const locked = Boolean(orders?.locked);
  // MEH-2561: the tag her /map card shows, from the SAME function the card
  // uses. Delivery reads the live form (mirrors producer_queries.py:185 —
  // offers_delivery AND (an area OR nationwide)), so toggling here updates the
  // preview before saving. Pickup and hours live in LocationsEditor, so they
  // read the locations loaded with the page (mirrors producer_queries.py:196).
  const mapTags = fulfillmentTags(
    {
      delivers: form.offersDelivery && (form.nationwide || form.cities.length > 0),
      // MEH-4786: or site orders collected at the main address (from the server).
      offersPickup: !!profile?.offers_pickup || (profile?.locations ?? []).some(
        (loc) => loc?.kind === "pickup" || loc?.kind === "market_stand",
      ),
      storeWithHours: form.hasPhysical && !form.byArrangement && !!resolveStoreHours(profile),
      byArrangement: form.hasPhysical && form.byArrangement,
      partnerStores: form.partnerStores.length > 0, // MEH-3977
      nationwide: form.offersDelivery && form.nationwide, // MEH-4222: same tag as the map card
    },
    tMap,
  );
  // Nothing declared → no tag on her card; the hint says how to earn one.
  const mapEmpty = mapTags.length === 0;
  // MEH-3972: delivery with no cities saves — the page then reads
  // «משלוחים בתיאום מראש» (DeliveryBlock `arranged`), not an error.
  const blocked = neitherType;

  const handleSave = async () => {
    if (orders?.problem) return setErrorMsg(tOrders(orders.problem));
    if (missing.stop()) return;
    setSaving(true);
    setSaved(false);
    setErrorMsg(null);
    const sentForm = form;
    // Normalise: nationwide/cities only meaningful when delivering; cities
    // cleared when nationwide (matches admin form + the backend XOR guard).
    // MEH-1255: excluded list only meaningful in nationwide-delivery mode.
    const cities = form.offersDelivery && !form.nationwide ? form.cities : [];
    const excluded =
      form.offersDelivery && form.nationwide ? form.excluded : [];
    // MEH-1577: "" → null (owner cleared the field / never filled it), any
    // other value → Number. Written as an explicit ""-check rather than
    // `Number(v) || null`, which would turn a legitimate 0 into null and
    // silently downgrade "delivery is free" to "cost not stated".
    const toNullableInt = (v) => (v === "" || v == null ? null : Number(v));
    const normalized = {
      hasPhysical: form.hasPhysical,
      byArrangement: form.hasPhysical && form.byArrangement,
      offersDelivery: form.offersDelivery,
      nationwide: form.offersDelivery ? form.nationwide : false,
      cities,
      excluded,
      partnerStores: form.partnerStores,
      sellsAtMarkets: form.sellsAtMarkets, // MEH-4423
      leadDays: toNullableInt(form.leadDays), // MEH-4145: also without delivery
      // Cost is meaningless for a pickup-only business — cleared alongside
      // nationwide/cities above, same normalisation rule.
      fee: form.offersDelivery ? toNullableInt(form.fee) : null,
      freeAbove: form.offersDelivery ? toNullableInt(form.freeAbove) : null,
      minOrder: form.offersDelivery ? toNullableInt(form.minOrder) : null,
      dmin: form.offersDelivery ? toNullableInt(form.dmin) : null,
      dmax: form.offersDelivery ? toNullableInt(form.dmax) : null,
      days: form.days,
      fees: form.fees,
      mins: form.mins,
      zones: form.zones,
      storedDays: form.storedDays,
    };
    // MEH-3484: pickup-only sends no zones (the server clears them).
    // MEH-3511: nationwide keeps its zones — areas on other terms, cities
    // picked freely (null = no city list to limit them to).
    const zones = form.offersDelivery
      ? zonesForSave(normalized.zones, normalized.nationwide ? null : cities).filter(
          (z) => z.name || z.cities.length,
        )
      : [];
    // MEH-1644: structured rows replace the flat delivery_area_cities send —
    // each city carries its optional canonical day ("" → null = בתיאום מראש)
    // and preserves any registration-captured min_order (previously wiped by
    // the flat delete+insert path).
    // MEH-1772 chunk 3: delivery_fee rides the same row. toNullableInt, not
    // `|| null` — 0 is a real override ("משלוח חינם" for that city) and must
    // survive the save as 0, not collapse to "inherit the business rate".
    const rows = normalized.cities.map((c) => ({
      city: c,
      delivery_day: normalized.days[c] || null,
      delivery_days: keepDays(normalized.storedDays[c], normalized.days[c]),
      min_order: toNullableInt(normalized.mins[c] ?? ""),
      delivery_fee: toNullableInt(normalized.fees[c] ?? ""),
    }));
    try {
      const payload = {
        has_physical_location: normalized.hasPhysical,
        by_arrangement: normalized.byArrangement,
        offers_delivery: normalized.offersDelivery,
        delivery_nationwide: normalized.nationwide,
        delivery_areas: rows,
        delivery_excluded_cities: normalized.excluded,
        partner_stores: normalized.partnerStores,
        sells_at_markets: normalized.sellsAtMarkets,
        ...unlessOrdersOwn(orders, { order_lead_days: normalized.leadDays }),
        delivery_fee: normalized.fee,
        free_delivery_above: normalized.freeAbove,
        delivery_min_order: normalized.minOrder,
        delivery_days_min: normalized.dmin,
        delivery_days_max: normalized.dmax,
        delivery_zones: zones,
      };
      const res = await api.put(saveUrl, seen.add(payload));
      seen.saved(payload, res);
      // Patch the parent profile so LocationCard gating + re-seeds stay in sync.
      // Rows and zones as stored: the server copies a zone's terms onto its cities.
      onSave({
        ...payload,
        delivery_areas: res?.data?.delivery_areas ?? rows,
        delivery_zones: res?.data?.delivery_zones ?? zones,
      });
      // MEH-1577: back to "" for the inputs — normalized carries null, and a
      // null <input value> makes React warn about an uncontrolled component.
      const asFields = {
        ...normalized,
        fee: normalized.fee ?? "",
        freeAbove: normalized.freeAbove ?? "",
        minOrder: normalized.minOrder ?? "",
        dmin: normalized.dmin ?? "",
        dmax: normalized.dmax ?? "",
        leadDays: normalized.leadDays ?? "",
        zones: zonesAfterSave(normalized.zones),
      };
      await orders?.save();
      setBaseline(asFields);
      // MEH-4467: what she typed while the save was on its way stays (and
      // shows as unsaved); an unchanged form takes the stored values.
      // A zone that was saved under a name keeps that name as its stored one,
      // so the next save renames it instead of adding it again.
      const storedName = new Map(asFields.zones.map((z) => [z.key, z.savedName]));
      setForm((old) =>
        old === sentForm
          ? asFields
          : { ...old, zones: old.zones.map((z) => (storedName.has(z.key) ? { ...z, savedName: storedName.get(z.key) } : z)) },
      );
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (err) {
      // MEH-1943 chunk 3: the delivery_validation.py 422s carry a `code`;
      // unknown codes fall back to the server `message`.
      setErrorMsg(
        detailToMessage(err?.response?.data?.detail, makeDeliveryCodeResolver(t)) ||
          t("save_error"),
      );
    } finally {
      setSaving(false);
    }
  };

  // MEH-1821: makes the per-city override's three-value semantics visible.
  // Mirrors the server contract (DeliveryAreaCreate._validate_area_delivery_fee):
  // "" / null = inherits the business-level default · 0 = free for this city ·
  // positive = the city's own rate. Deliberately NOT a truthiness test — `!raw`
  // would collapse 0 into the inherit branch and silently redescribe a free
  // city as "inherits 35 ₪". Returns null when there is nothing to declare:
  // an unstated city while the business default is itself unstated inherits
  // nothing, so no hint is rendered at all.
  const areaFeeHint = (city) => {
    const raw = form.fees[city];
    const stated = raw !== "" && raw !== null && raw !== undefined;
    if (!stated) {
      const base = form.fee;
      if (base === "" || base === null || base === undefined) return null;
      // A business-level 0 is free delivery, and the row below states its own
      // 0 as "משלוח חינם" — rendering the inherited one as "יורש 0 ₪" would
      // show the same value two different ways in the same list. The 0 case
      // is reachable on purpose: the fee input is min="0" and its label tells
      // the owner to write 0 when delivery is free.
      return Number(base) === 0
        ? t("area_fee_inherits_free")
        : t("area_fee_inherits", { fee: base });
    }
    return Number(raw) === 0 ? t("area_fee_free") : null;
  };

  return (
    <div>
      {/* MEH-1540: scope helper — this card is delivery destinations only,
          the business address itself lives in LocationCard. */}
      <p className="text-xs text-fg-muted mb-4">{uiNames(t("scope_helper"))}</p>
      {/* Keyed by the read, so a second import opens a fresh box. */}
      {catalog && <DeliveryFromCatalog key={catalog.id} rows={catalog.rows} form={form} set={set} />}
      {/* MEH-4057: the terms from a sentence. Owner only — the fill route
          reads the signed-in owner's business, not the one an admin edits. */}
      {saveUrl === "/producers/me" && (
        <div className="mb-4">
          <DeliveryFill form={form} set={set} />
        </div>
      )}

      {/* MEH-2561: preview of the fulfillment tag on her /map card. The tag is
          inferred, never chosen — this line is the only place she sees it. */}
      <Box className="mb-4 px-3 py-2" data-testid="delivery-map-preview">
        {!mapEmpty && <div className="flex flex-wrap items-center gap-1.5 text-xs text-fg-muted">
          <span>{t("map_preview_label")}</span>
          {mapTags.map((tag) => (
            <span
              key={tag.key}
              data-testid={`delivery-map-preview-${tag.key}`}
              className={`inline-flex max-w-full items-center gap-1 rounded px-1.5 py-0.5 text-xs leading-4 ${
                tag.neutral ? FULFILLMENT_WASH_NEUTRAL : FULFILLMENT_WASH_GREEN
              }`}
            >
              {tag.Icon && <tag.Icon size={FULFILLMENT_ICON_PX} weight="regular" aria-hidden="true" />}
              {tag.label}
            </span>
          ))}
        </div>}
        {mapEmpty && (
          <p className="text-xs text-fg-muted" data-testid="delivery-map-preview-hint">
            {uiNames(t("map_preview_arranged_hint"))}
          </p>
        )}
      </Box>

      <div className="space-y-3">
        {/* MEH-2447: fixed hours or by arrangement. MEH-4006: asked the
            Google Business way, as on /join — the place box, then «מתי
            אפשר להגיע?» only when it is ticked. */}
        <PlaceWhenField
          testIdPrefix="delivery-place"
          boxClassName="flex items-center gap-2 text-sm"
          hasPlace={form.hasPhysical}
          arranged={form.hasPhysical && form.byArrangement}
          labels={{ place: t("place_onsite"), when: t("place_when"), onsite: t("when_onsite"), arranged: t("day_arranged") }}
          onPlace={(on) => set(on ? { hasPhysical: true, byArrangement: false } : { hasPhysical: false, byArrangement: false })}
          onWhen={(v) => set({ hasPhysical: true, byArrangement: v === "arranged" })}
        />
        <Checkbox
          className="flex items-center gap-2 text-sm"
          checked={form.offersDelivery}
          onChange={(e) => set({ offersDelivery: e.target.checked })}
        >
          {t("offers_delivery")}
        </Checkbox>
        {form.offersDelivery && (
          <div className="space-y-3 border-s-2 border-border ps-3 pt-1 md:ms-6 md:ps-4">
            <Checkbox
              className="flex items-center gap-2 text-sm"
              checked={form.nationwide}
              onChange={(e) =>
                  set({
                    nationwide: e.target.checked,
                    ...(e.target.checked ? { cities: [] } : {}),
                  })
                }
            >
              {t("delivery_nationwide")}
            </Checkbox>
            {/* MEH-1577: structured delivery cost. Both optional — leaving them
                empty keeps the public page exactly as it is today. Where the
                details appear is said once, at the top of the card, and a
                field's explanation sits behind its «?», per the standard (docs/audits/dashboard-field-
                guidance-audit.md, MEH-1539). min=0 on the fee (0 = free),
                min=1 on the threshold, and max=MAX_DELIVERY_MONEY on both
                mirror the server validators, so the browser catches the same
                values the API would 422 on — the ceiling round-trips instead
                of only surfacing after a submit.
                MEH-1821: this block sits ABOVE the area list, not below it.
                It is the default every `delivery_areas` row inherits, and a
                default stated after its own exceptions reads as a repetition
                of them — which is exactly how it was read in the field. Order
                follows Shopify's profile → zone → rate hierarchy: the general
                rate is set first, zones override it underneath. Moving this
                block is presentational only; `handleSave` below is untouched
                and the PUT /producers/me payload is byte-identical. */}
            <div className="space-y-3 pt-1" data-testid="delivery-default-block">
              {/* MEH-1821: the copy is mode-dependent because the block is
                  not. It renders whenever delivery is on, but the per-area
                  list it points at exists only in the non-nationwide branch
                  below — nationwide clears `cities`, so there is no row to
                  override and "ברירת מחדל" would name exceptions that cannot
                  exist. Nationwide gets its own pair: one country-wide fee,
                  nothing beneath it. */}
              <FieldHelpLabel
                label={t(form.nationwide ? "default_block_title_nationwide" : "default_block_title")}
                help={t(form.nationwide ? "default_block_hint_nationwide" : "default_block_hint")}
                testId="delivery-default-help"
              />
              <div>
                <label htmlFor="delivery-fee" className="block text-sm font-medium text-text mb-1">
                  {t("fee_label")}
                </label>
                <Input inline size="sm"
                  id="delivery-fee"
                  startAdornment={MARKET.currencySymbol}
                  type="number"
                  inputMode="numeric"
                  min="0"
                  max={MAX_DELIVERY_MONEY}
                  step="1"
                  value={form.fee}
                  onChange={(e) => set({ fee: e.target.value })}
                  placeholder={t("fee_placeholder")}
                  className="w-32 max-w-full"
                />
              </div>
              <div>
                <label
                  htmlFor="free-delivery-above"
                  className="block text-sm font-medium text-text mb-1"
                >
                  {t("free_above_label")}
                </label>
                <Input inline size="sm"
                  id="free-delivery-above"
                  startAdornment={MARKET.currencySymbol}
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max={MAX_DELIVERY_MONEY}
                  step="1"
                  value={form.freeAbove}
                  onChange={(e) => set({ freeAbove: e.target.value })}
                  placeholder={t("free_above_placeholder")}
                  className="w-32 max-w-full"
                />
              </div>
              <DeliveryDefaultTerms
                minOrder={form.minOrder}
                dmin={form.dmin}
                dmax={form.dmax}
                onChange={set}
              />
            </div>
            {!form.nationwide && (
              <div>
                <span className="block text-sm text-muted mb-1">
                  {t("delivery_cities_label")}
                </span>
                <CitiesAutocomplete
                  value={form.cities}
                  onChange={(cities) => set({ cities })}
                  showRegionChips
                />
                {form.cities.length === 0 && (
                  <p className="text-xs text-fg-muted mt-1">
                    {t("delivery_cities_optional_hint")}
                  </p>
                )}
                {/* MEH-1644: optional per-city dispatch day — select-from-
                    canonical (lib/delivery-days.js), never free text. Empty
                    option = "בתיאום מראש" (stored as null). Dashboard field
                    standard: label + where-it-appears hint + select. */}
                {form.cities.length > 0 && (
                  <div className="mt-3">
                    {sharedDays.length > 0 ? (
                      <DaysFromOrders href={orders.hoursHref} />
                    ) : (
                      <FieldHelpLabel label={t("delivery_days_label")} help={t("delivery_days_hint")} testId="delivery-days-help" />
                    )}
                    {/* MEH-1772 chunk 3: the per-city fee override shares this
                        list — both are per-city dimensions of the same row, so
                        a second list would ask the owner to match cities across
                        two tables. Each box has its own caption, and the row says
                        which general fee an empty fee box takes. min/max mirror the server validators
                        (DeliveryAreaCreate._validate_area_delivery_fee). */}
                    <DeliveryBulkDay
                      cities={form.cities}
                      hourDays={sharedDays}
                      disabled={locked}
                      onApply={(picked, day) =>
                        set({ days: { ...form.days, ...Object.fromEntries(picked.map((c) => [c, day])) } })
                      }
                    />
                    <ul className="space-y-5 md:space-y-1.5">
                      {form.cities.map((c) => zoneOf[c] ? (
                        // MEH-3484: a zoned city takes the zone's values, so
                        // its own boxes would be overwritten on save.
                        <li key={c} className="flex flex-wrap items-center justify-between gap-x-2 text-sm min-h-11" data-testid={`delivery-city-zone-${c}`}>
                          <span data-testid="delivery-city-name" className="min-w-16 flex-1 break-words"><CityName city={c} /></span>
                          <span className="text-xs text-fg-muted">{t("city_in_zone", { zone: zoneOf[c] })}</span>
                        </li>
                      ) : (
                        <li
                          key={c}
                          className="flex flex-wrap items-center justify-between gap-2 text-sm"
                        >
                          {/* MEH-4778: the name has its own line on a phone. Beside
                              the boxes it kept 28px and showed «חד…». */}
                          <span data-testid="delivery-city-name" className="w-full font-medium md:w-auto md:min-w-0 md:flex-1 md:font-normal break-words"><CityName city={c} /></span>
                          {/* MEH-3475: each box carries its own visible caption —
                              two bare number boxes side by side read alike. */}
                          <label className="flex flex-col gap-0.5 text-xs text-muted">
                            {t("area_fee_label")}
                          <Input inline size="xs" startAdornment={MARKET.currencySymbol}
                            type="number"
                            inputMode="numeric"
                            min="0"
                            max={MAX_DELIVERY_MONEY}
                            step="1"
                            value={form.fees[c] ?? ""}
                            aria-label={t("area_fee_aria", { city: cityLabel(c) })}
                            data-testid={`delivery-fee-input-${c}`}
                            onChange={(e) =>
                              set({ fees: { ...form.fees, [c]: e.target.value } })
                            }
                            placeholder={t("area_fee_placeholder")}
                            className="w-24 max-w-full"
                          />
                          </label>
                          <label className="flex flex-col gap-0.5 text-xs text-muted">
                            {t("area_min_label")}
                          <Input inline size="xs" startAdornment={MARKET.currencySymbol}
                            type="number"
                            inputMode="numeric"
                            min="1"
                            max={MAX_DELIVERY_MONEY}
                            step="1"
                            value={form.mins[c] ?? ""}
                            aria-label={t("area_min_aria", { city: cityLabel(c) })}
                            data-testid={`delivery-min-input-${c}`}
                            onChange={(e) =>
                              set({ mins: { ...form.mins, [c]: e.target.value } })
                            }
                            className="w-24 max-w-full"
                          />
                          </label>
                          <CityDayField
                            city={c}
                            day={form.days[c] || ""}
                            stored={keepDays(form.storedDays[c], form.days[c])}
                            hourDays={sharedDays}
                            disabled={locked}
                            onChange={(day) => set({ days: { ...form.days, [c]: day } })}
                          />
                          {/* MEH-1821: declares what an unstated row inherits.
                              `w-full` makes it wrap onto its own line inside
                              the flex row rather than competing for width with
                              the inputs. */}
                          {areaFeeHint(c) && (
                            <p
                              className="w-full text-xs text-fg-muted"
                              data-testid={`delivery-fee-hint-${c}`}
                            >
                              {areaFeeHint(c)}
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                    <DeliveryZonesEditor
                      headingAs={zonesHeadingAs}
                      hourDays={orders?.hours?.byZone} sharedDays={sharedDays} hoursHref={orders?.hoursHref} daysLocked={locked}
                      zones={form.zones}
                      cities={form.cities}
                      onChange={(zones) => set({ zones })}
                    />
                  </div>
                )}
              </div>
            )}
            {/* MEH-1255: nationwide exclusion list — "לכל הארץ חוץ מ:" */}
            {form.nationwide && (
              <div>
                <span className="block text-sm text-muted mb-1">
                  {t("delivery_excluded_label")}
                </span>
                <p className="text-xs text-fg-muted mb-1">
                  {t("delivery_excluded_hint")}
                </p>
                <CitiesAutocomplete
                  value={form.excluded}
                  onChange={(excluded) => set({ excluded })}
                  showRegionChips
                />
              </div>
            )}
            {/* MEH-4056: its own block, not inside «חוץ מ» — an owner read
                the zones as more cities she does not deliver to. */}
            {form.nationwide && (
              <DeliveryZonesEditor
                headingAs={zonesHeadingAs}
                hourDays={orders?.hours?.byZone} sharedDays={sharedDays} hoursHref={orders?.hoursHref} daysLocked={locked}
                zones={form.zones}
                cities={[]}
                nationwide
                onChange={(zones) => set({ zones })}
              />
            )}
            {orders?.hours && <OrderHoursDays form={form} hours={orders.hours} href={orders.hoursHref} />}
          </div>
        )}
        {orders?.failed && <ListLoadError inline message={tFailed("tools")} onRetry={orders.retry} testId="delivery-orders-load-error" />}
        {orders?.shown && (
          <ShippingSettings form={orders.parcel} set={(patch) => { orders.set(patch); setSaved(false); }} shared={orders.shared} page={orders.page} />
        )}
        {/* MEH-3977: after delivery's own options, so they stay under it. */}
        <PartnerStoresField
          value={form.partnerStores}
          onChange={(partnerStores) => set({ partnerStores })}
          onOpenChange={setStoresTicked}
          error={missing.of("partner-stores-names")}
        />
        {/* MEH-4423 (T9): «דוכן בשוק» — the declaration; the markets, days
            and hours are «מיקומים» rows of kind «דוכן שוק». */}
        <div>
          <Checkbox
            className="flex items-center gap-2 text-sm"
            data-testid="delivery-sells-at-markets"
            checked={form.sellsAtMarkets}
            onChange={(e) => set({ sellsAtMarkets: e.target.checked })}
          >
            {tStands("field_label")}
          </Checkbox>
          {form.sellsAtMarkets && (
            <p className="mt-1 ps-7 text-xs text-fg-muted">{uiNames(tStands("field_hint"))}</p>
          )}
        </div>
        <OrderLeadField value={form.leadDays} orderHours={orders?.leadHours} disabled={locked} onChange={(leadDays) => set({ leadDays })} />
        {neitherType && (
          <InlineMessage size="xs">{t("type_validation")}</InlineMessage>
        )}
      </div>

      {errorMsg && (
        <InlineMessage size="xs" className="mt-3 flex items-center gap-1.5">
          <Warning size={16} weight="fill" aria-hidden="true" className="shrink-0" />
          {uiNames(errorMsg)}
        </InlineMessage>
      )}

      <CardSaveButton t={t} saving={saving} saved={saved && !dirty} onClick={handleSave} disabled={!dirty || blocked} className="mt-4" />
    </div>
  );
}
