// @ts-check
"use client";
/**
 * Module:   OrderSheetChoices
 * Purpose:  The tap-to-pick parts of the order sheet: pickup or delivery as
 *           two buttons (ui/PillChoice.jsx), and the note behind
 *           «הוספת הערה».
 *           Wolt shows delivery/pickup as a switch and times as a list, not a
 *           dropdown (MEH-3658 research).
 * Does NOT: decide which ways or slots exist (lib/order-sheet.js) or hold the
 *           form (OrderSheet.jsx owns it and passes values down).
 * Related:  components/public/OrderSheet.jsx, components/public/ProductGroupChips.jsx
 *           (the same pill look)
 * History:  MEH-3658 (creation; replaced two Selects and an always-open note;
 *           review: arrow keys, focus after a reveal, aria-required)
 *           MEH-4004 the slots grouped under their day
 *           MEH-4010 the slots moved to OrderSheetSlots.jsx (day, then time);
 *           the note opens from outside too («צריכים שעה אחרת?»)
 *           MEH-4006 PillChoice moved to ui/ (its second user is /join)
 *           MEH-4231 NoDeliveryHelp: the served cities and a way back to pickup
 *           MEH-4467 NameField: a name the server would refuse is said under it
 */

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Plus } from "@phosphor-icons/react";

import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import PillChoice from "@/components/ui/PillChoice";
import Textarea from "@/components/ui/Textarea";
import SHARED from "@/lib/server-constants.json";
import { serverTextLimit } from "@/lib/server-text-limit";
import Pressable from "@/components/ui/Pressable";
import { SERVED_CITIES_SHOWN } from "@/lib/order-sheet";
import { useCityLabel } from "@/lib/place-names-context";

// The note's cap: backend ORDER_NOTE_MAX (schemas/product_order_buy.py), via lib/server-constants.json.
export const NOTE_MAX = SHARED.order_note_max;

/** @param {{ ways: string[], value: string, onChange: (v: string) => void }} props */
export function WayChoice({ ways, value, onChange }) {
  const t = useTranslations("producer.detail.order_sheet");
  if (ways.length < 2) return null;
  return (
    <PillChoice
      label={t("how")}
      hideLabel
      value={value}
      options={ways.map((way) => ({ value: way, label: t(way) }))}
      onChange={onChange}
      testId="order-sheet-fulfilment"
    />
  );
}

/**
 * MEH-4191: «מאיפה לאסוף?» when the pickup slots are at two points or more.
 * Nothing is picked for her: the day and time show once she picks a point.
 * @param {{ places: { id: string, text: string }[], value: string, onChange: (v: string) => void }} props
 */
export function PlaceChoice({ places, value, onChange }) {
  const t = useTranslations("producer.detail.order_sheet");
  if (places.length < 2) return null;
  return (
    <PillChoice
      label={t("where")}
      value={value}
      options={places.map((place) => ({ value: place.id, label: place.text }))}
      onChange={onChange}
      testId="order-sheet-place"
      required
    />
  );
}

const lettersIn = (/** @type {string} */ text) => (text.match(/[א-תa-zA-Z]/g) ?? []).length;

/**
 * MEH-4467: the refusal of a name came only after sending, at the bottom of
 * the form. Now it stands under the field once she leaves it.
 * @param {{ value: string, onChange: (v: string) => void, testId?: string }} props
 */
export function NameField({ value, onChange, testId = "order-sheet-name" }) {
  const t = useTranslations("producer.detail.order_sheet");
  const [left, setLeft] = useState(false);
  const bad = left && value !== "" && lettersIn(value) < SHARED.order_name_min_letters;
  return (
    <Input
      label={t("name")}
      required
      value={value}
      {...serverTextLimit(SHARED.person_name_max)}
      error={bad ? t("name_short") : undefined}
      onChange={(event) => onChange(event.target.value)}
      onBlur={() => setLeft(true)}
      autoComplete="name"
      autoCorrect="off" // MEH-4467: a phone keyboard must not "fix" a name
      spellCheck={false}
      data-testid={testId}
    />
  );
}

/**
 * @param {{ value: string, onChange: (v: string) => void, ask?: number }} props
 *   ask: bumped by «צריכים שעה אחרת?» (MEH-4010), which fills an opener: the
 *   note opens and takes focus with the caret after the opener.
 */
export function NoteField({ value, onChange, ask = 0 }) {
  const t = useTranslations("producer.detail.order_sheet");
  const [open, setOpen] = useState(Boolean(value));
  const box = useRef(/** @type {HTMLDivElement | null} */ (null));
  const shown = open || ask > 0;
  useEffect(() => {
    if (!ask) return;
    const field = /** @type {HTMLTextAreaElement | null | undefined} */ (box.current?.querySelector("textarea"));
    field?.focus();
    field?.setSelectionRange(field.value.length, field.value.length);
  }, [ask]);
  if (!shown) {
    return (
      <Pressable type="button" onClick={() => setOpen(true)} className="inline-flex min-h-touch items-center gap-1 self-start text-sm text-primary text-link focus-ring" data-testid="order-sheet-add-note">
        <Plus size={14} aria-hidden="true" />
        {t("add_note")}
      </Pressable>
    );
  }
  return (
    <div ref={box}>
      <Textarea autoFocus={!value} label={t("note")} value={value} onChange={(event) => onChange(event.target.value)} maxLength={NOTE_MAX} rows={2} data-testid="order-sheet-note" />
    </div>
  );
}

/**
 * MEH-4231: under «no delivery to this city»: the cities the business does
 * deliver to (when it lists them) and one tap to pickup (when it offers it).
 * Uber Eats and Wolt answer an address out of range the same way: switch to
 * pickup rather than a dead end. Nothing to show: null.
 * @param {{ cities: string[], canPickup: boolean, onPickup: () => void }} props
 */
export function NoDeliveryHelp({ cities, canPickup, onPickup }) {
  const t = useTranslations("producer.detail.order_sheet");
  const cityLabel = useCityLabel();
  if (cities.length === 0 && !canPickup) return null;
  const shown = cities.slice(0, SERVED_CITIES_SHOWN).map(cityLabel).join(", ");
  const more = cities.length - SERVED_CITIES_SHOWN;
  return (
    <div className="mt-2 space-y-2" data-testid="order-sheet-no-delivery-help">
      {cities.length > 0 && (
        <p className="text-sm text-text" data-testid="order-sheet-served-cities">
          {more > 0 ? t("served_cities_more", { cities: shown, count: more }) : t("served_cities", { cities: shown })}
        </p>
      )}
      {canPickup && (
        <Button type="button" variant="outlined" size="sm" onClick={onPickup} data-testid="order-sheet-to-pickup">
          {t("to_pickup")}
        </Button>
      )}
    </div>
  );
}
