// @ts-check
"use client";

/**
 * Module:   ProductDietPanel
 * Purpose:  At the top of the owner's products card: diet tags the business
 *           wrote in a product's own text and did not tick. One tap ticks the
 *           tag, one says it does not fit; both can be taken back.
 * Touches:  PUT /producers/me/products/{id} with that one tag.
 * Does NOT: tick a tag by itself (MEH-4237: only the business declares one),
 *           or offer a product that is off the page.
 * States:   no offer → nothing drawn; closed → a count; open → one group for each
 *           tag, its meaning said once, then its products;
 *           the last one answered → a line that says so.
 * Related:  lib/diet-from-text.js (what is offered) ·
 *           components/dashboard/ProductMoreFields.jsx (the same five chips).
 * History:  MEH-4237 (creation, Sapir 30/12/2026).
 */

import { useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { CaretUp } from "@phosphor-icons/react";
import api from "@/lib/api";
import { withSeen } from "@/lib/use-seen";
import { useStoredValue } from "@/lib/use-client-store";
import { offerUndo } from "@/lib/offer-undo";
import { dietOffers, offerKey, readTurnedDown, setTurnedDown } from "@/lib/diet-from-text";
import { seasonOver } from "@/components/dashboard/ProductSeasonField";
import Button from "@/components/ui/Button";
import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";
import { uiNames } from "@/components/ui/UiNames";

/**
 * @param {{ products: any[], today: string, hidden?: boolean, onSaved: (product: any) => void }} props
 *   hidden: a product form is open. Kept mounted, so a save that runs ends.
 */
export default function ProductDietPanel({ products, today, hidden = false, onSaved }) {
  const t = useTranslations("settings.products.diet_offers");
  const tProducts = useTranslations("settings.products");
  const tCommon = useTranslations("common.aria"); // «סגירה»
  const listId = useId();
  const [open, setOpen] = useState(false);
  const section = useRef(/** @type {HTMLElement | null} */ (null));
  const turnedDown = new Set(useStoredValue(readTurnedDown, "").split(" "));

  const rows = products
    .filter((p) => !p.hidden_by_admin_at && !seasonOver(p, today))
    .map((product) => ({ product, offers: dietOffers(product).filter((o) => !turnedDown.has(offerKey(product, o.code))) }))
    .filter((row) => row.offers.length > 0);
  if (rows.length === 0 && !open) return null;
  const codes = [...new Set(rows.flatMap((row) => row.offers.map((o) => o.code)))];
  let line = open ? t("note") : t("found", { count: rows.length });
  if (rows.length === 0) line = t("all_done");

  return (
    <section ref={section} tabIndex={-1} hidden={hidden} aria-labelledby={`${listId}-title`} className="mb-5 border-b border-border pb-5 focus:outline-none" data-testid="product-diet">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-36">
          <Heading level={4} size={4} id={`${listId}-title`}>{tProducts("form.diet_heading")}</Heading>
          <p className="text-sm text-fg-muted" aria-live="polite" data-testid="product-diet-count">
            {line}
          </p>
        </div>
        <Button type="button" variant={open ? "text" : "outlined"} size="sm" aria-expanded={open} aria-controls={listId} onClick={() => setOpen(!open)}>
          {open ? tCommon("close") : t("open")}
          {open && <CaretUp size={14} aria-hidden="true" />}
        </Button>
      </div>
      <div id={listId} hidden={!open}>
        {open &&
          codes.map((code) => (
            <div key={code} className="mt-5" data-testid={`product-diet-tag-${code}`}>
              <p id={`${listId}-${code}`} className="text-sm font-semibold text-primary">{tProducts(`form.diet_${code}`)}</p>
              <p className="text-xs text-fg-muted">{uiNames(tProducts(`form.diet_def_${code}`))}</p>
              <ul aria-labelledby={`${listId}-${code}`} className="mt-1 divide-y divide-border">
                {rows.flatMap(({ product, offers }) => offers.filter((o) => o.code === code).map((offer) => (
                  <DietOffer key={product.id} product={product} offer={offer} onSaved={onSaved}
                    onAnswered={() => section.current?.focus({ preventScroll: true })} />
                )))}
              </ul>
            </div>
          ))}
      </div>
    </section>
  );
}

/** @param {{ product: any, offer: { code: string, words: string }, onSaved: (product: any) => void, onAnswered: () => void }} props
 *   onAnswered: the pressed button leaves with its offer, so the panel takes the focus. */
function DietOffer({ product, offer, onSaved, onAnswered }) {
  const t = useTranslations("settings.products.diet_offers");
  const tProducts = useTranslations("settings.products");
  const tCommon = useTranslations("common");
  const tError = useTranslations("error");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const tag = tProducts(`form.diet_${offer.code}`);
  const column = `is_${offer.code}`;
  const key = offerKey(product, offer.code);

  /** @param {boolean} ticked @param {any} row */
  const save = async (ticked, row) => {
    const saved = await api.put(`/producers/me/products/${product.id}`, withSeen({ [column]: ticked }, row));
    onSaved(saved.data);
    return saved.data;
  };
  /** @param {string} message @param {() => unknown} undo */
  const say = (message, undo) =>
    offerUndo({ id: "diet-offer", message, label: tCommon("undo"), failed: tProducts("errors.save_failed"), retry: tError("retry"), undo });

  const tick = async () => {
    setSaving(true);
    setError("");
    try {
      const saved = await save(true, product);
      onAnswered();
      say(t("ticked", { tag }), () => save(false, saved));
    } catch {
      setError(tProducts("errors.save_failed"));
      setSaving(false);
    }
  };
  const turnDown = () => {
    if (!setTurnedDown(key, true)) return setError(tError("generic"));
    onAnswered();
    return say(t("turned_down"), () => setTurnedDown(key, false));
  };

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2" data-testid="product-diet-row">
      <div className="min-w-0 flex-1 basis-32">
        <p className="own-direction break-words text-sm font-medium text-text">{product.name}</p>
        {offer.words && <p className="own-direction line-clamp-2 break-words text-xs text-fg-muted">{t("quote", { words: offer.words })}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Button type="button" variant="outlined" size="sm" loading={saving} aria-label={t("tick_aria", { tag, name: product.name })} onClick={tick}>
          {t("tick")}
        </Button>
        <Button type="button" variant="text" size="sm" busy={saving} aria-label={t("not_right_aria", { tag, name: product.name })} onClick={turnDown}>
          {t("not_right")}
        </Button>
      </div>
      {error && <InlineMessage size="xs" className="w-full">{error}</InlineMessage>}
    </li>
  );
}
