// @ts-check
"use client";
/**
 * Module:   BulkPricePanel
 * Purpose:  «שינוי מחיר לכמה מוצרים», a link under the owner's product list:
 *           she marks products, says how much up or down (an amount or a percent), sees every
 *           new price beside the one of today, and only then saves.
 * Touches:  POST /producers/me/product-prices/preview, PUT /producers/me/product-prices,
 *           GET /producers/me/products (only when a save has no clear answer).
 * Does NOT: compute a price or round one: the server answers each new price
 *           (backend services/product_bulk_price.py), and the save sends back
 *           `seen`, so a price that changed meanwhile is shown again, not
 *           overwritten. Nor guess after a save with no clear answer: it reads
 *           the prices, so the same change is not offered on top of itself.
 * Related:  components/ProductOrganizer.jsx (the link above it, same shape and
 *           place), components/ProductsSection.jsx (the host)
 * History:  MEH-4467 (creation; Sapir chose the place 30/12/2026).
 */
import { useCallback, useRef, useState } from "react";
import { useTranslations } from "next-intl";

import ProductPrice from "@/components/ProductPrice";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Checkbox from "@/components/ui/Checkbox";
import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";
import Input from "@/components/ui/Input";
import PillChoice from "@/components/ui/PillChoice";
import Pressable from "@/components/ui/Pressable";
import RequiredNote from "@/components/ui/RequiredNote";
import api from "@/lib/api";
import { errorMessage, refusalText } from "@/lib/errors";
import { MARKET } from "@/lib/site-region";
import { agorotToShekels, formatAgorot, shekelsToAgorot } from "@/lib/money";
import { agorotFromInput } from "@/lib/product-orders";
import SHARED from "@/lib/server-constants.json";
import FORM from "@/lib/server-form-constants.json";
import { showToast } from "@/lib/toast";
import { toggleInSet } from "@/lib/toggle-in-set";
import { formatPriceRange } from "@/lib/utils";

/** @typedef {{ id: string, name: string, price_min?: any, price_max?: any, price_range?: string | null, variants?: { price_agorot?: number | null }[] }} Product */
/** @typedef {{ name: string | null, up_to: boolean, before_agorot: number, after_agorot: number }} Step */
/** @typedef {{ product_id: string, prices: Step[], problem: "no_price" | "out_of_range" | "same" | null, ends_sale: boolean, multi_buy?: { qty: number, price_agorot: number } | null, qty_discounts?: { min_qty: number, percent: number }[] | null, shows_deal: boolean, hides_deal: boolean }} Row */
/** @typedef {{ body: Record<string, any>, rows: Row[], seen: string }} Preview */

const LINK = "inline-flex items-center min-h-touch text-sm text-primary font-medium underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current";
const PERCENT = FORM.field_range.BulkPriceIn.percent;
const PRICES_CHANGED = 409;
const HIGHEST_PRICE = SHARED.product_price_max;
const LONGEST_AMOUNT = HIGHEST_PRICE.toFixed(2).length + 2; // the highest price, with its comma and a sign beside it

/** A price of its own, or on one of its sizes. @param {Product} p */
const priced = (p) => p.price_min != null || Boolean(p.variants?.some((v) => v.price_agorot != null));

/** Every price of a product in agorot, in the order of the preview's steps. @param {Product} p */
const pricesOf = (p) => [
  ...[p.price_min, p.price_max].filter((v) => v != null).map((v) => shekelsToAgorot(Number(v))),
  ...(p.variants ?? []).flatMap((v) => v.price_agorot ?? []),
];

/** The new prices of the preview are already the product's prices in the shop. @param {Row} row @param {Map<string, Product>} shop */
const hasNewPrices = (row, shop) => {
  const product = shop.get(row.product_id);
  return product != null && pricesOf(product).join() === row.prices.map((s) => s.after_agorot).join();
};

/** @param {Product[]} list */
const byId = (list) => new Map(list.map((p) => [p.id, p]));

/** The save may have been done although it did not say so: no answer, a fault of the server, or prices
 * that are no longer those of the preview, perhaps from this very save. @param {number | undefined} status */
const isUnclear = (status) => !status || status >= 500 || status === PRICES_CHANGED;

/**
 * What she typed as the request reads it, or null when it is not an amount.
 * @param {"amount" | "percent"} unit @param {string} text
 */
export function changeOf(unit, text) {
  if (unit === "amount") {
    const agorot = agorotFromInput(text, SHARED.product_price_max);
    return agorot ? { amount_agorot: agorot } : null;
  }
  const percent = Number(text.replace("%", "").trim() || Number.NaN);
  return Number.isInteger(percent) && percent >= PERCENT.min && percent <= PERCENT.max ? { percent } : null;
}

/**
 * @param {{ products: Product[], onProductsChange: (products: any[]) => void }} props
 */
export default function BulkPricePanel({ products, onProductsChange }) {
  const t = useTranslations("settings.products.bulk_price");
  const [open, setOpen] = useState(false);
  // The link comes back when the panel closes, and the focus with it.
  const closed = useRef(false);
  const focusLink = useCallback((/** @type {HTMLElement | null} */ el) => {
    if (closed.current) el?.focus();
  }, []);

  if (products.length < 2) return null;
  if (open) {
    return <BulkPriceForm products={products} onProductsChange={onProductsChange} onClose={() => { closed.current = true; setOpen(false); }} />;
  }
  return (
    <div className="mb-4" data-testid="bulk-price">
      <Pressable ref={focusLink} type="button" data-testid="bulk-price-open" aria-expanded="false" onClick={() => setOpen(true)} className={LINK}>
        {t("heading")}
      </Pressable>
      <p className="text-xs text-fg-muted mt-1">{t("open_hint")}</p>
    </div>
  );
}

/** @param {{ products: Product[], onProductsChange: (products: any[]) => void, onClose: () => void }} props */
function BulkPriceForm({ products, onProductsChange, onClose }) {
  const t = useTranslations("settings.products.bulk_price");
  const tErr = useTranslations("error");
  const tShared = useTranslations(); // words that are already there (messages-hygiene guard)
  const [marked, setMarked] = useState(/** @type {Set<string>} */ (new Set()));
  const [direction, setDirection] = useState("up");
  const [unit, setUnit] = useState(/** @type {"amount" | "percent"} */ ("percent"));
  const [text, setText] = useState("");
  const [errors, setErrors] = useState(/** @type {{ text?: string, marked?: string, all?: string }} */ ({}));
  const [loaded, setPreview] = useState(/** @type {Preview | null} */ (null));
  const [busy, setBusy] = useState(false);
  const amount = useRef(/** @type {HTMLInputElement | null} */ (null));
  // Each step opens with the focus on its heading: the button that led to it is gone.
  const focusHeading = useCallback((/** @type {HTMLElement | null} */ el) => {
    el?.focus({ preventScroll: true });
    el?.scrollIntoView?.({ block: "start" });
  }, []);

  const can = products.filter(priced);
  const picked = can.filter((p) => marked.has(p.id)); // one deleted meanwhile is no longer picked

  // A product of the preview was deleted in the list above: back to choosing.
  const preview = loaded?.body.product_ids.every((/** @type {string} */ id) => products.some((p) => p.id === id)) ? loaded : null;

  /** @param {Record<string, any>} body */
  const load = async (body) => {
    const { data } = await api.post("/producers/me/product-prices/preview", body);
    setPreview({ ...data, body });
  };

  const show = async () => {
    const change = changeOf(unit, text);
    const found = {
      ...(!picked.length && { marked: t("pick_one") }),
      ...(!change && { text: t(unit === "amount" ? "amount_invalid" : "percent_invalid", PERCENT) }),
    };
    setErrors(found);
    // The amount stands above a long list, far from the button that was pressed.
    if (!change) amount.current?.focus();
    if (!picked.length || !change) return;
    setBusy(true);
    try {
      await load({ product_ids: picked.map((p) => p.id), direction, ...change });
    } catch (err) {
      setErrors({ all: errorMessage(err, tErr) });
    } finally {
      setBusy(false);
    }
  };

  /** @param {Map<string, Product>} shop */
  const update = (shop) => onProductsChange(products.map((p) => shop.get(p.id) ?? p));
  const done = () => {
    showToast.success(t("saved"));
    onClose();
  };

  /** @param {Preview} shown @param {any} err */
  const afterFailure = async (shown, err) => {
    const status = err?.response?.status;
    if (isUnclear(status)) {
      const read = await api.get("/producers/me/products").catch(() => null);
      if (!read) return setErrors({ all: t("save_unclear") });
      const shop = byId(read.data);
      update(shop);
      const changing = shown.rows.filter((r) => !r.problem);
      const saved = changing.filter((r) => hasNewPrices(r, shop));
      if (saved.length === changing.length) return done();
      if (saved.length) {
        // This save was done and one product was edited since: she chooses again,
        // without the products that would get the same change a second time.
        setMarked((s) => new Set([...s].filter((id) => !saved.some((r) => r.product_id === id))));
        setPreview(null);
        return setErrors({ all: t("partly_saved") });
      }
    }
    setErrors({ all: refusalText(err) || errorMessage(err, tErr) });
    // The new prices take the place of the old ones, and she decides again.
    if (status === PRICES_CHANGED) await load(shown.body).catch(() => setPreview(null));
  };

  const save = async () => {
    if (!preview) return;
    setBusy(true);
    setErrors({});
    try {
      const { data } = await api.put("/producers/me/product-prices", { ...preview.body, seen: preview.seen });
      update(byId(data));
      done();
    } catch (err) {
      await afterFailure(preview, err);
    } finally {
      setBusy(false);
    }
  };

  const failed = errors.all && <InlineMessage tone="error">{errors.all}</InlineMessage>;
  const heading = (/** @type {string} */ words, /** @type {string} */ under) => (
    <div key={words} ref={focusHeading} tabIndex={-1} className="space-y-1 focus:outline-none scroll-mt-44 lg:scroll-mt-40">
      <Heading level={3} size={4} variant="sans">{words}</Heading>
      <p className="text-xs text-fg-muted">{under}</p>
    </div>
  );

  if (preview) {
    const changing = preview.rows.filter((r) => !r.problem).length;
    return (
      <Card className="mb-4 max-w-2xl space-y-4" data-testid="bulk-price-preview">
        {heading(t("preview_heading"), changing ? t("preview_count", { count: changing }) : t("preview_none"))}
        <ul className="divide-y divide-border border-y border-border">
          {preview.rows.map((r) => (
            <PreviewRow key={r.product_id} row={r} name={products.find((p) => p.id === r.product_id)?.name ?? ""} />
          ))}
        </ul>
        {failed}
        <ActionRow>
          {changing > 0 && (
            <Button type="button" size="sm" loading={busy} onClick={save} data-testid="bulk-price-save">{t("save")}</Button>
          )}
          <Button type="button" size="sm" variant="outlined" disabled={busy} onClick={() => { setErrors({}); setPreview(null); }} data-testid="bulk-price-back">
            {t("back")}
          </Button>
        </ActionRow>
      </Card>
    );
  }

  return (
    <Card className="mb-4 max-w-2xl space-y-5" data-testid="bulk-price-panel">
      {heading(t("heading"), t("panel_hint"))}
      <RequiredNote />
      <PillChoice label={t("direction_label")} value={direction} onChange={setDirection} testId="bulk-price-direction"
        options={[{ value: "up", label: t("up") }, { value: "down", label: t("down") }]} />
      <PillChoice label={t("unit_label")} value={unit} testId="bulk-price-unit"
        onChange={(v) => { setUnit(/** @type {"amount" | "percent"} */ (v)); setErrors({}); }}
        options={[{ value: "percent", label: t("by_percent") }, { value: "amount", label: t("by_amount") }]} />
      <div className="max-w-xs">
        <Input ref={amount} label={t(unit === "amount" ? "amount_label" : "percent_label")} required dir="ltr" maxLength={LONGEST_AMOUNT} inputMode={unit === "amount" ? "decimal" : "numeric"}
          startAdornment={unit === "amount" ? MARKET.currencySymbol : "%"} value={text} error={errors.text}
          helperText={unit === "percent" ? t("percent_hint") : undefined} data-testid="bulk-price-amount"
          onChange={(/** @type {import("react").ChangeEvent<HTMLInputElement>} */ e) => { setText(e.target.value); setErrors(({ text: _, ...rest }) => rest); }} />
      </div>
      <fieldset className="space-y-1">
        <legend className="text-sm font-medium text-text">{t("products_label")}</legend>
        {can.length > 1 && (
          <Checkbox className="text-sm text-text font-medium w-full" checked={picked.length === can.length} data-testid="bulk-price-all"
            onChange={() => { setMarked(new Set(picked.length === can.length ? [] : can.map((p) => p.id))); setErrors({}); }}>
            {t("all")}
          </Checkbox>
        )}
        <ul className="divide-y divide-border border-y border-border">
          {products.map((p) => (
            <li key={p.id} data-testid="bulk-price-row">
              <Checkbox className="flex w-full items-center gap-3 py-2 text-sm text-text" disabled={!priced(p)} checked={priced(p) && marked.has(p.id)}
                onChange={() => { setMarked((s) => toggleInSet(s, p.id)); setErrors({}); }}>
                <span className="min-w-0 flex-1">
                  <span className="block own-direction break-words">{p.name}</span>
                  <span className="block text-fg-muted">{priced(p) ? <ProductPrice product={p} /> : tShared("auth.register.producer.import.preview_no_price")}</span>
                </span>
              </Checkbox>
            </li>
          ))}
        </ul>
        {errors.marked && <InlineMessage tone="error">{errors.marked}</InlineMessage>}
      </fieldset>
      {failed}
      <ActionRow>
        <Button type="button" size="sm" loading={busy} onClick={show} data-testid="bulk-price-show">{t("show")}</Button>
        <Button type="button" size="sm" variant="outlined" disabled={busy} onClick={onClose} data-testid="bulk-price-close">{tShared("common.aria.close")}</Button>
      </ActionRow>
    </Card>
  );
}

/** One product: each price from today to the new one, or why it stays. @param {{ row: Row, name: string }} props */
function PreviewRow({ row, name }) {
  const t = useTranslations("settings.products.bulk_price");
  const tDeal = useTranslations("product_variants"); // the words of the product's page
  const deal = [
    ...(row.multi_buy ? [tDeal("multi_buy", { qty: row.multi_buy.qty, price: formatAgorot(row.multi_buy.price_agorot) ?? "" }).replaceAll(" ", "\u00a0")] : []),
    ...(row.qty_discounts ?? []).map((s) => tDeal("qty_discount", { percent: s.percent, qty: s.min_qty })),
  ].join(", ");
  const own = row.prices.filter((s) => s.name === null);
  const lines = [...(own.length ? [own] : []), ...row.prices.filter((s) => s.name !== null).map((s) => [s])];
  const text = (/** @type {Step[]} */ steps, /** @type {"before_agorot" | "after_agorot"} */ when) =>
    formatPriceRange(agorotToShekels(steps[0][when]), steps[1] ? agorotToShekels(steps[1][when]) : null) ?? "";
  return (
    <li className="py-3 space-y-1 text-sm" data-testid="bulk-price-preview-row">
      <p className="font-medium text-text own-direction break-words">{name}</p>
      {!row.problem && lines.map((steps) => (
        <p key={steps[0].name ?? ""} className="text-text">
          {(steps[0].name || lines.length > 1) && <span>{steps[0].name ?? t("own_price")}: </span>}
          <span className="font-semibold">{text(steps, "after_agorot")}</span>{" "}
          <span className="text-fg-muted">{t("today", { price: text(steps, "before_agorot") })}</span>
        </p>
      ))}
      {row.problem && <p className="text-fg-muted">{t(`problem_${row.problem}`, { min: SHARED.product_price_min, max: SHARED.product_price_max })}</p>}
      {row.ends_sale && <p className="text-text">{t("ends_sale")}</p>}
      {row.hides_deal && <p className="text-text">{t("hides_deal")}</p>}
      {!row.problem && deal && <p className="text-text">{t(row.shows_deal ? "shows_deal" : "keeps_deal", { deal })}</p>}
    </li>
  );
}
