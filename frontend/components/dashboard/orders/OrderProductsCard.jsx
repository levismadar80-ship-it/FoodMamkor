// @ts-check
"use client";

/**
 * Module:   OrderProductsCard
 * Purpose:  The business's products with the two switches on-site ordering
 *           needs every day: «פתוח להזמנה באתר» and «אזל כרגע».
 * Touches:  GET /producers/me/products/ordering · PUT
 *           /producers/me/products/{id}/ordering (one row per tap) · PATCH
 *           /producers/me/products/ordering (many, ProductsBulkBar.jsx).
 * Does NOT: edit a product (name, price, photo) — that stays in «עריכה»
 *           (ProductsSection.jsx). A product with no price cannot be opened
 *           for ordering; the server says so in Hebrew and the row shows it.
 *           Renders NOTHING for a business with no products (0 items).
 * Related:  lib/orderable-products.js, OrderSettingsCard.jsx (same fold)
 * History:  MEH-3216 gaps (creation) · MEH-3752 (an order-setup draft marks
 *           products to open; they wait, switched on, for «שמירה», which
 *           saves each through the same per-row route; a «?» on the first
 *           «פתוח להזמנה באתר»); daily stock (27/11: «כמה ביום» per product
 *           and per size or flavour, DailyLimitField.jsx) · MEH-4344 (one
 *           line per product: name, a short summary and «פתוח להזמנה באתר»;
 *           the rest under «הגדרות»; «בחירת כמה» with ProductsBulkBar.jsx;
 *           a search above SEARCH_FROM products — Shopify's product list)
 */

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { CaretDown } from "@phosphor-icons/react";

import FieldHelpLabel from "@/components/FieldHelpLabel";
import ProductPairsField from "@/components/dashboard/orders/ProductPairsField";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import Checkbox from "@/components/ui/Checkbox";
import InlineMessage from "@/components/ui/InlineMessage";
import ListLoadError from "@/components/ui/ListLoadError";
import Switch from "@/components/ui/Switch";
import SmallTitle from "@/components/ui/SmallTitle";
import RowList from "@/components/ui/RowList";
import DailyLimitField from "@/components/dashboard/orders/DailyLimitField";
import LeadDaysField from "@/components/dashboard/orders/LeadDaysField";
import ProductsBulkBar from "@/components/dashboard/orders/ProductsBulkBar";
import useProductsSelection from "@/components/dashboard/orders/use-products-selection";
import { detailToMessage } from "@/lib/errors";
import { loadProductsOrdering, saveProductOrdering } from "@/lib/orderable-products";
import { draftProductIds } from "@/lib/order-setup-draft";
import { MAX_QTY_PER_ITEM } from "@/lib/order-cart-picks";
import { showToast } from "@/lib/toast";
import SearchField from "@/components/ui/SearchField";

/** MEH-4344: from this many products a search box sits above the list. */
const SEARCH_FROM = 9;
/** The typed numbers of a row: they look the same before and after a save. */
const TYPED = ["daily_limit", "variant_limits", "min_order_qty", "order_qty_step"];
/** What one order may ask for of a product (backend: 2..99). */
const AMOUNT_RANGE = { min: 2, max: MAX_QTY_PER_ITEM };

/**
 * A switch's visible name; with `help`, the «?» that opens its explanation.
 * Both forms share FieldHelpLabel's look, so the first product row (the one
 * with the «?») reads the same as the others (MEH-4467 review).
 * @param {{ id: string, label: string, help?: string }} props
 */
function SwitchLabel({ id, label, help = undefined }) {
  return help ? (
    <FieldHelpLabel labelId={id} label={label} help={help} testId="order-help-product_ids" />
  ) : (
    <SmallTitle as="span" id={id}>{label}</SmallTitle>
  );
}

/** @param {{ id: string, label: string, checked: boolean, busy: boolean, onChange: (on: boolean) => void, help?: string }} props
 *   help: the field's «?» text (MEH-3752), shown on one row only. */
function SwitchLine({ id, label, checked, busy, onChange, help = undefined }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1">
      <SwitchLabel id={id} label={label} help={help} />
      {/* aria-busy, not disabled: a disabled button drops keyboard focus on
          every tap. A tap while saving is ignored instead. */}
      <Switch checked={checked} aria-busy={busy} aria-labelledby={id} onClick={() => !busy && onChange(!checked)} data-testid={id} />
    </div>
  );
}

/**
 * MEH-4000 follow-up: buyers who asked «לעדכן אותי» on this product. Nothing
 * at 0; the email goes when the owner turns «אזל כרגע» off.
 * @param {{ count: number }} props
 */
export function RestockWaiting({ count }) {
  const t = useTranslations("restock");
  if (count <= 0) return null;
  return (
    <p className="text-xs text-fg-muted ps-1" data-testid="restock-waiting-count">
      <span className="font-medium text-text">{t("owner_waiting", { count })}</span>
      {" · "}
      {t("owner_waiting_note")}
    </p>
  );
}

/**
 * MEH-4344: what «הגדרות» holds, said in a few words beside the name, so a
 * closed row still shows it: sold out, a daily cap, days ahead. Nothing when
 * none is set.
 * @param {{ product: any }} props
 */
function ProductSummary({ product }) {
  const t = useTranslations("dashboard.producer.orders.products");
  const parts = [
    !product.in_stock && t("chip_sold_out"),
    typeof product.daily_limit === "number" && t("chip_limit", { n: product.daily_limit }),
    typeof product.min_order_qty === "number" && t("chip_least", { n: product.min_order_qty }),
    typeof product.order_qty_step === "number" && t("chip_step", { n: product.order_qty_step }),
    typeof product.lead_days === "number" && t("lead_option", { n: product.lead_days }),
    product.ships && t("chip_ships"), // MEH-4293
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return <p className="text-xs text-fg-muted" data-testid="order-product-summary">{parts.join(" · ")}</p>;
}

/**
 * @param {{ product: any, onSaved: (product: any) => void, help?: string, pending?: boolean, onPending?: (on: boolean) => void, products?: any[], error?: string | null, select?: { on: boolean, toggle: () => void } | null }} props
 *   pending: a draft opens this product, not saved yet — the switch shows on
 *   and a tap takes it back, with no call. error: its draft save failed.
 *   select: «בחירת כמה» is on — the row's checkbox (MEH-4344).
 */
function ProductRow({ product, onSaved, help = undefined, pending = false, onPending = undefined, products = [], error = null, select = null }) {
  const t = useTranslations("dashboard.producer.orders");
  const tMenu = useTranslations("account.menu"); // «הגדרות», one key for the word (messages-hygiene)
  const [state, setState] = useState(/** @type {{ busy?: boolean, error?: string|null }} */ ({}));
  const save = async (/** @type {{ is_orderable?: boolean, in_stock?: boolean, daily_limit?: number | null, lead_days?: number | null, min_order_qty?: number | null, order_qty_step?: number | null, pairs_with?: string[], ships?: boolean, variant_limits?: { id: string, daily_limit: number | null }[] }} */ change) => {
    setState({ busy: true });
    try {
      onSaved(await saveProductOrdering(product, change));
      setState({});
      // A switch shows its new side; a typed number looks the same before and after, so say it.
      if (TYPED.some((field) => field in change)) showToast.success(t("settings.saved"));
    } catch (err) {
      setState({ error: detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || t("actions.failed") });
    }
  };
  const key = String(product.id);
  return (
    <li className="py-2 space-y-1" data-testid="order-product">
      <div className="flex items-start gap-2">
        {select && (
          <Checkbox
            checked={select.on}
            onChange={select.toggle}
            aria-label={t("products.select_row", { name: product.name })}
            data-testid={`order-product-select-${key}`}
          />
        )}
        {/* Dashboard redesign (MEH-4467): name, «פתוח להזמנה באתר» and the
            summary in one block, the switch beside the name: one row less per
            product (Shopify's product list puts the status on the name row). */}
        <div className="min-w-0 flex-1 py-1">
          <p className="font-medium text-text">{product.name}</p>
          <SwitchLabel id={`orderable-${key}`} label={t("products.orderable")} help={help} />
          <ProductSummary product={product} />
        </div>
        <Switch
          className="mt-1"
          checked={product.is_orderable || pending}
          aria-busy={Boolean(state.busy)}
          aria-labelledby={`orderable-${key}`}
          onClick={() => {
            if (state.busy) return;
            const on = !(product.is_orderable || pending);
            if (pending) onPending?.(on);
            else save({ is_orderable: on });
          }}
          data-testid={`orderable-${key}`}
        />
      </div>
      <RestockWaiting count={product.restock_waiting ?? 0} />
      {/* MEH-4344: the less daily settings fold under «הגדרות». */}
      <details className="group/settings" data-testid={`order-product-settings-${key}`}>
        <summary className="flex items-center gap-1 cursor-pointer list-none min-h-touch text-sm text-primary focus-ring rounded-sm [&::-webkit-details-marker]:hidden">
          {tMenu("settings")}
          <CaretDown size={14} aria-hidden="true" className="transition-transform group-open/settings:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="space-y-1 ps-1">
          <SwitchLine
            id={`sold-out-${key}`}
            label={t("products.sold_out")}
            checked={!product.in_stock}
            busy={Boolean(state.busy)}
            onChange={(soldOut) => save({ in_stock: !soldOut })}
          />
          <DailyLimits product={product} busy={Boolean(state.busy)} save={save} />
          <OrderAmounts product={product} busy={Boolean(state.busy)} save={save} />
          <ProductPairsField product={product} products={products} busy={Boolean(state.busy)} onSave={(ids) => save({ pairs_with: ids })} />
          {/* MEH-3932: how many days ahead this product must be ordered. */}
          <LeadDaysField id={`lead-${key}`} value={product.lead_days} busy={Boolean(state.busy)} onSave={(days) => save({ lead_days: days })} />
          {/* MEH-4293: may go in a «משלוח לכל הארץ» parcel (never with alcohol). */}
          {!product.contains_alcohol && (
            <SwitchLine id={`ships-${key}`} label={t("products.ships")} checked={Boolean(product.ships)}
              busy={Boolean(state.busy)} onChange={(on) => save({ ships: on })} />
          )}
        </div>
      </details>
      {(state.error || error) && <InlineMessage tone="error">{state.error || error}</InlineMessage>}
    </li>
  );
}

/**
 * The unit beside «כמה ליום»: the price units' own words, «× 100 גרם» apart.
 * @param {string} priceUnit
 * @param {{ t: (key: string) => string, tUnits: (key: string) => string }} tr
 *   t: this card's translator; tUnits: producer.offer.units
 */
function unitLabel(priceUnit, { t, tUnits }) {
  if (priceUnit === "100g") return t("limit_unit_100g");
  return tUnits(priceUnit === "kg" ? "kg" : "units");
}

/**
 * How much one order takes: the least, and the step it is sold in («בכפולות
 * של 6»). Both optional; the server refuses a pair nobody could order by.
 * @param {{ product: any, busy: boolean, save: (change: any) => Promise<void> }} props
 */
function OrderAmounts({ product, busy, save }) {
  const t = useTranslations("dashboard.producer.orders.products");
  const tUnits = useTranslations("producer.offer.units");
  const key = String(product.id);
  const shared = { unit: unitLabel(product.price_unit, { t, tUnits }), busy, range: AMOUNT_RANGE, invalidText: t("amount_invalid", { max: MAX_QTY_PER_ITEM }) };
  return (
    <div data-testid="order-amounts">
      <DailyLimitField id={`least-${key}`} label={t("least")} none={t("least_none")} value={product.min_order_qty} onSave={(n) => save({ min_order_qty: n })} {...shared} />
      <DailyLimitField id={`step-${key}`} label={t("step")} none={t("step_none")} value={product.order_qty_step} onSave={(n) => save({ order_qty_step: n })} {...shared} />
    </div>
  );
}

/**
 * Daily stock: «כמה ביום» for the product, and — with two sizes or flavours
 * or more — one more field for each of them on its own.
 * @param {{ product: any, busy: boolean, save: (change: any) => Promise<void> }} props
 */
function DailyLimits({ product, busy, save }) {
  const t = useTranslations("dashboard.producer.orders.products");
  const key = String(product.id);
  const variants = /** @type {any[]} */ (product.variants ?? []);
  const many = variants.length >= 2;
  const tUnits = useTranslations("producer.offer.units");
  const unit = unitLabel(product.price_unit, { t, tUnits });
  return (
    <div data-testid="daily-limits">
      <DailyLimitField
        id={`limit-${key}`}
        label={many ? t("limit_total") : t("limit")}
        value={product.daily_limit}
        unit={unit}
        busy={busy}
        onSave={(limit) => save({ daily_limit: limit })}
      />
      {many && (
        <>
          <p className="text-xs text-fg-muted pt-1">{t("limit_by_variant")}</p>
          {variants.map((v) => (
            <DailyLimitField
              key={v.id}
              id={`limit-${key}-${v.id}`}
              label={v.name}
              value={v.daily_limit}
              unit={unit}
              busy={busy}
              onSave={(limit) => save({ variant_limits: [{ id: v.id, daily_limit: limit }] })}
            />
          ))}
        </>
      )}
    </div>
  );
}

/**
 * The products a draft opens (MEH-3752): the closed ones it names wait,
 * switched on, until `saveAll` saves each through the per-row route. One
 * that fails stays waiting with its Hebrew error.
 * @param {Record<string, unknown> | null} draft
 * @param {any[] | null} products
 * @param {(saved: any) => void} replace
 * @param {string} failedText
 */
function useDraftedProducts(draft, products, replace, failedText) {
  const [pending, setPending] = useState(/** @type {string[]} */ ([]));
  const [errors, setErrors] = useState(/** @type {Record<string, string>} */ ({}));
  const [busy, setBusy] = useState(false);
  const [applied, setApplied] = useState(/** @type {any} */ (null));
  // How many drafts brought products here: the card stays open after the
  // save (no snap shut under her hand) and opens again on the next draft.
  const [opens, setOpens] = useState(0);
  if (draft && products && draft !== applied) {
    setApplied(draft);
    const closed = new Set(products.filter((p) => !p.is_orderable).map((p) => String(p.id)));
    const next = draftProductIds(draft).filter((id) => closed.has(id));
    setPending(next);
    setErrors({});
    if (next.length) setOpens((n) => n + 1);
  }
  const drop = (/** @type {string} */ id) => setPending((old) => old.filter((x) => x !== id));
  const saveAll = async () => {
    setBusy(true);
    /** @type {Record<string, string>} */
    const failed = {};
    for (const id of pending) {
      try {
        // One at a time: the same route and checks as a tap on the switch.
        replace(await saveProductOrdering(products?.find((p) => String(p.id) === id), { is_orderable: true }));
      } catch (err) {
        failed[id] = detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || failedText;
      }
    }
    setErrors(failed);
    setPending(Object.keys(failed));
    setBusy(false);
  };
  return { pending, errors, busy, drop, saveAll, opens };
}

/**
 * MEH-4344: above the list — the search (from SEARCH_FROM products) and
 * «בחירת כמה» with its bar (two products or more: one needs no bulk).
 * @param {{ products: any[], pick: ReturnType<typeof useProductsSelection>, onSaved: (products: any[], ids: string[]) => void }} props
 */
function ProductsTools({ products, pick, onSaved }) {
  const t = useTranslations("dashboard.producer.orders.products");
  const tOrganize = useTranslations("settings.products.organize"); // «סיום», shared with the organize screen
  const many = products.length >= 2;
  if (!many) return null;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end justify-between gap-2">
        {products.length >= SEARCH_FROM ? (
          <SearchField
            size="sm"
            label={t("search_label")}
            placeholder={t("search_placeholder")}
            value={pick.query}
            onValueChange={pick.setQuery}
            className="min-w-0 flex-1"
            testId="order-products-search"
          />
        ) : <span />}
        <Button
          size="sm"
          variant={pick.selecting ? "primary" : "outlined"}
          aria-pressed={pick.selecting}
          onClick={() => pick.setMode(!pick.selecting)}
          data-testid="order-products-select-mode"
        >
          {pick.selecting ? tOrganize("done_cta") : t("select_many")}
        </Button>
      </div>
      {pick.selecting && (
        <ProductsBulkBar
          selected={pick.selectedShown}
          visible={pick.shown.map((p) => String(p.id))}
          onSelect={pick.setSelected}
          onSaved={onSaved}
        />
      )}
    </div>
  );
}

/**
 * @param {{ setUp?: boolean, initial?: any[] | null, onChange?: (products: any[]) => void, onError?: () => void, draft?: Record<string, unknown> | null }} props
 *   setUp: ordering is on with a window — the card then starts folded, but
 *   only once at least one product is open for ordering (otherwise this card
 *   is the next thing she has to do). `initial` skips the read (tests).
 */
export default function OrderProductsCard({ setUp = false, initial = null, onChange = undefined, onError = undefined, draft = null }) {
  const t = useTranslations("dashboard.producer.orders");
  const tHelp = useTranslations("dashboard.producer.orders.help");
  const [products, setProducts] = useState(/** @type {any[] | null} */ (initial));
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // Decided once, on the first list: flipping the first «פתוח להזמנה באתר»
  // must not snap the card shut under her hand.
  const [startFolded, setStartFolded] = useState(/** @type {boolean | null} */ (null));
  // Set while rendering (React's "adjust state on a prop change"), not in an
  // effect: it happens once, the first time the list is here.
  if (products && startFolded === null) setStartFolded(setUp && products.some((p) => p.is_orderable));
  useEffect(() => {
    if (initial) return undefined;
    let live = true;
    loadProductsOrdering()
      .then((rows) => live && setProducts(rows))
      .catch(() => {
        if (!live) return;
        setFailed(true);
        onError?.();
      });
    return () => {
      live = false;
    };
    // onError: the page passes a stable callback (useCallback).
  }, [initial, onError, attempt]);

  // MEH-3216: the page's «מה חסר» checklist counts the open products.
  useEffect(() => {
    if (products) onChange?.(products);
  }, [products, onChange]);
  const replace = (/** @type {any} */ saved) =>
    setProducts((old) => (old ?? []).map((p) => (p.id === saved.id ? saved : p)));
  const drafted = useDraftedProducts(draft, products, replace, t("actions.failed"));
  const pick = useProductsSelection(products);
  const details = useRef(/** @type {HTMLDetailsElement | null} */ (null));
  // A new draft reopens a card she folded since the last one.
  useEffect(() => {
    if (drafted.opens && details.current) details.current.open = true;
  }, [drafted.opens]);
  if (failed) {
    const retry = () => {
      setFailed(false);
      setAttempt((n) => n + 1);
    };
    return <ListLoadError inline message={t("load_error")} onRetry={retry} testId="order-products-load-error" />;
  }
  if (!products || products.length === 0) return null;
  const folded = startFolded === null ? setUp && products.some((p) => p.is_orderable) : startFolded;
  return (
    <Card as="details" ref={details} open={!folded || drafted.opens > 0} className="group space-y-3" id="order-products" data-testid="order-products">
      <summary className="flex items-center justify-between gap-3 cursor-pointer list-none min-h-touch focus-ring rounded-sm [&::-webkit-details-marker]:hidden">
        <Heading level={2} size={3}>{t("products.title")}</Heading>
        <CaretDown size={18} aria-hidden="true" className="text-fg-muted transition-transform group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <ProductsTools
        products={products}
        pick={pick}
        onSaved={(rows, ids) => {
          setProducts(rows);
          // A product a draft was about to open and the bar just changed:
          // the bar wins, «שמירה» must not undo it (MEH-4344 review).
          ids.forEach(drafted.drop);
        }}
      />
      <RowList>
        {pick.shown.map((product, index) => (
          <ProductRow
            key={product.id}
            product={product}
            onSaved={replace}
            products={products}
            help={index === 0 ? tHelp("product_ids") : undefined}
            pending={drafted.pending.includes(String(product.id))}
            onPending={(on) => !on && drafted.drop(String(product.id))}
            error={drafted.errors[String(product.id)] ?? null}
            select={pick.selecting && products.length >= 2 ? { on: pick.selected.includes(String(product.id)), toggle: () => pick.toggle(String(product.id)) } : null}
          />
        ))}
      </RowList>
      {pick.shown.length === 0 && (
        <p className="text-sm text-fg-muted" data-testid="order-products-search-empty">{t("products.search_empty")}</p>
      )}
      {drafted.pending.length > 0 && (
        <Button size="sm" onClick={drafted.saveAll} loading={drafted.busy} data-testid="order-products-save">
          {t("settings.save")}
        </Button>
      )}
    </Card>
  );
}
