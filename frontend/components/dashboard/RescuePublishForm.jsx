// @ts-check
"use client";
/**
 * Module:   RescuePublishForm
 * Purpose:  «לפרסם סלים»: the point, what is in the bag, how many, at what
 *           price and when, with the optional rest folded; then «להיום» or
 *           «למחר».
 * Does NOT: hold the values or call the server. RescueTab owns both, so what
 *           was typed survives a failed publish and closing the form.
 * Related:  components/dashboard/RescueTab.jsx · RescueItemFields.jsx
 *           (MEH-4421) · RescueBagContents.jsx
 * History:  MEH-4480 (taken out of RescueTab.jsx; worth, allergens and the
 *           cancel time folded).
 */
import { useState } from "react";
import { PriceVatHint } from "@/components/dashboard/ListingHints";
import { useTranslations } from "next-intl";
import CityName from "@/components/i18n/CityName";
import { BagAllergensField, BagItemsField, PickupNotePointer } from "@/components/dashboard/RescueBagContents";
import RescueDisclosure from "@/components/dashboard/RescueDisclosure";
import RescueBagPreview from "@/components/dashboard/RescueBagPreview";
import RescueItemFields, { itemIncomplete } from "@/components/dashboard/RescueItemFields";
import RescueNotice from "@/components/dashboard/RescueNotice";
import { RESCUE_CARD } from "@/components/dashboard/RescueTodayCard";
import FieldHelpLabel from "@/components/FieldHelpLabel";
import Button from "@/components/ui/Button";
import Heading from "@/components/ui/Heading";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import TimeOfDaySelect from "@/components/ui/TimeOfDaySelect"; // MEH-3823
import UnverifiedEmailNotice from "@/components/UnverifiedEmailNotice";
import useMyProducts from "@/hooks/useMyProducts";
import { Link as LocaleLink } from "@/i18n/navigation";
import { agorotFromInput } from "@/lib/product-orders";
import { RESCUE_CANCEL_CUTOFFS, RESCUE_MAX_QTY, shekels } from "@/lib/rescue";
import { MARKET } from "@/lib/site-region";

/** @typedef {{ qty_total: number | string, price: number | string, worth: number | string, from: string, to: string, cancelMin: number | string }} PublishForm */

/**
 * @param {{
 *   titled: boolean, form: PublishForm, setForm: (f: PublishForm) => void,
 *   item: import("./RescueItemFields").RescueItem, setItem: (i: import("./RescueItemFields").RescueItem) => void,
 *   contents: import("./RescueBagContents").BagContents | null,
 *   business: any, points: any[], pointId: string, setPointId: (id: string) => void,
 *   busy: boolean, ready: boolean, onPublish: (dayOffset: number) => void, onLeave: () => void,
 *   emailNotice: boolean, unverifiedHits: number,
 *   notice: import("./RescueNotice").Notice,
 * }} props onLeave: the business goes on to the weekly schedule from here;
 *   ready: the pickup points were read, so publishing has a point to go to
 */
export default function RescuePublishForm({ titled, form, setForm, item, setItem, contents, business, points, pointId, setPointId, busy, ready, onPublish, onLeave, emailNotice, unverifiedHits, notice }) {
  const t = useTranslations("rescue.dashboard");
  const tItem = useTranslations("rescue.dashboard.item");
  const tSchedule = useTranslations("rescue.schedule");
  const [more, setMore] = useState(false);
  const products = useMyProducts(); // drafts already left out by the route
  const isItem = item.kind === "item";
  const set = (/** @type {Partial<PublishForm>} */ patch) => setForm({ ...form, ...patch });
  const cutoff = RESCUE_CANCEL_CUTOFFS.find(([minutes]) => minutes === Number(form.cancelMin)) ?? RESCUE_CANCEL_CUTOFFS[0];
  const labels = { n: Number(form.qty_total) || 0, price: shekels(agorotFromInput(form.price) || 0) };
  const blocked = !ready || itemIncomplete(item);
  return (
    <section id="rescue-publish-form" className={`${RESCUE_CARD} space-y-3`} data-notice-scope="publish" data-testid="rescue-publish-form" aria-label={t("publish_title")}>
      {/* Opened from the button, which already says it. */}
      {titled && <Heading level={2} size={3}>{t("publish_title")}</Heading>}
      {/* MEH-2918: say it before the fields; publishing 403s without it. */}
      {emailNotice && <UnverifiedEmailNotice key={unverifiedHits} live={unverifiedHits > 0} focusOnMount={unverifiedHits > 0} />}
      {points.length > 1 && (
        <Select label={t("field.point")} size="md" value={pointId} onChange={(/** @type {any} */ e) => setPointId(e.target.value)} data-testid="rescue-publish-point">
          {points.map((l) => (
            <option key={l.id} value={String(l.id)}>
              {[l.label, l.address].filter(Boolean).join(" · ") || <CityName city={l.city} />}
            </option>
          ))}
        </Select>
      )}
      <RescueItemFields value={item} onChange={setItem} products={products} />
      {contents && !isItem && <BagItemsField contents={contents} />}
      <div className="grid grid-cols-2 gap-3">
        <Input label={isItem ? tItem("qty") : t("field.qty")} type="number" inputMode="numeric" min={1} max={RESCUE_MAX_QTY} value={form.qty_total} onChange={(e) => set({ qty_total: e.target.value })} data-testid="rescue-publish-qty" />
        <Input label={isItem ? tItem("price") : t("field.price")} startAdornment={MARKET.currencySymbol} type="number" inputMode="decimal" min={0} step="any" value={form.price} onChange={(e) => set({ price: e.target.value })} data-testid="rescue-publish-price" />
        {/* MEH-3823: hour and minute selects, not <input type="time">, which
            shows AM/PM on an iPhone set to English. min-w-0 keeps the row
            inside its column on iOS (MEH-2730). */}
        <div className="text-sm font-medium min-w-0" role="group" aria-labelledby="rescue-publish-from-label">
          <span id="rescue-publish-from-label">{t("field.from")}</span>
          <TimeOfDaySelect value={form.from} onChange={(v) => set({ from: v })} hourLabel={t("field.from_hour")} minuteLabel={t("field.from_minute")} testId="rescue-publish-from" className="mt-1" />
        </div>
        <div className="text-sm font-medium min-w-0" role="group" aria-labelledby="rescue-publish-to-label">
          <span id="rescue-publish-to-label">{t("field.to")}</span>
          <TimeOfDaySelect value={form.to} onChange={(v) => set({ to: v })} hourLabel={t("field.to_hour")} minuteLabel={t("field.to_minute")} testId="rescue-publish-to" className="mt-1" />
        </div>
      </div>
      <PriceVatHint />
      <div className="border-t border-border">
        <RescueDisclosure
          title={t("more_title")}
          sub={t(isItem ? "more_sub_item" : "more_sub", { cancel: t(`field.cancel_${cutoff[1]}`) })}
          open={more}
          onToggle={() => setMore((v) => !v)}
          testId="rescue-publish-more"
          className="py-2"
        >
          <div className="space-y-4 pb-2 pt-1">
            {!isItem && (
              <div>
                <FieldHelpLabel htmlFor="rescue-publish-worth" helpId="rescue-publish-worth-about" label={t("field.worth")} help={t("field.worth_help")} testId="rescue-publish-worth-help" />
                <Input id="rescue-publish-worth" aria-describedby="rescue-publish-worth-about" inline startAdornment={MARKET.currencySymbol} type="number" min={0} step="any" inputMode="decimal" value={form.worth} onChange={(e) => set({ worth: e.target.value })} data-testid="rescue-publish-worth" className="w-full" />
              </div>
            )}
            {contents && !isItem && <BagAllergensField contents={contents} />}
            <Select label={t("field.cancel")} size="md" value={form.cancelMin} onChange={(/** @type {any} */ e) => set({ cancelMin: Number(e.target.value) })} data-testid="rescue-publish-cancel">
              {RESCUE_CANCEL_CUTOFFS.map(([minutes, key]) => (
                <option key={minutes} value={minutes}>{t(`field.cancel_${key}`)}</option>
              ))}
            </Select>
            <PickupNotePointer />
          </div>
        </RescueDisclosure>
      </div>
      <RescueBagPreview form={form} item={item} itemsText={contents?.items ?? ""} products={products} business={business} point={points.find((p) => String(p.id) === pointId)} />
      <Button onClick={() => onPublish(0)} busy={busy} disabled={blocked} data-testid="rescue-publish-today" className="w-full">
        {(isItem ? tItem : t)("publish_today", labels)}
      </Button>
      <Button variant="outlined" onClick={() => onPublish(1)} busy={busy} disabled={blocked} data-testid="rescue-publish-tomorrow" className="w-full">
        {(isItem ? tItem : t)("publish_tomorrow", labels)}
      </Button>
      <RescueNotice notice={notice} at="publish" />
      {/* MEH-3703: the same bag every week, set once on its own page. */}
      <LocaleLink href="/producer/dashboard/rescue/schedule" onClick={onLeave} data-testid="rescue-schedule-setup-link" className="inline-flex items-center min-h-touch text-sm font-medium text-primary text-link focus-ring rounded-sm">
        {tSchedule("setup_link")}
      </LocaleLink>
    </section>
  );
}
