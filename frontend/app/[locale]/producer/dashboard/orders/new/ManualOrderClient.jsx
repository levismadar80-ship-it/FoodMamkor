// @ts-check
"use client";

/**
 * Module:   ManualOrderClient
 * Purpose:  «הוספת הזמנה»: the owner enters an order she took by phone,
 *           WhatsApp or at the stall. A compact working screen: the title, the
 *           products open for ordering (each with its «הוספה» stepper), a line
 *           that is not on the menu, and the order bar that opens the order
 *           sheet, which asks for the customer and the time and sends it to
 *           her own route, born confirmed.
 * Touches:  GET /producers/{id} (names, photos, prices, display order) and,
 *           through lib/use-order-cart.js under PreviewModeProvider
 *           manualOrder, GET /producers/me/order-menu/preview; the sheet posts
 *           to POST /producers/me/product-orders/manual(/quote).
 * Does NOT: show the public business page (gallery, about, reviews, map):
 *           MEH-3816 design sweep row 74 measured the product list ~2,000px
 *           down on a phone. Big sites (Shopify draft orders, Square POS,
 *           Toast phone orders) give the merchant a dedicated form: a product
 *           list with search, a custom item, one sticky primary action.
 *           Products not open for ordering are left out: they cannot be added.
 * States:   loading → nothing under the header; menu with 0 products → the
 *           missing-step line only (FreeLines still works); a failed menu read
 *           → the «failed» line and no FreeLines; 1 / many products
 *           → the list, search from SEARCH_FROM rows; a search that finds
 *           nothing → ProductSearchEmpty. The order bar shows from 1 pick.
 * Related:  ../preview/OrderPreviewClient.jsx (useMissingStep, MissingStepLine),
 *           app/[locale]/producer/[id]/components/ProducerSections.jsx (the
 *           buyer's product rows this mirrors, without the page around them)
 * History:  MEH-4200 (creation, as the business page); MEH-4518 (FreeLines);
 *           MEH-3816 (this compact screen).
 */

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";

import DashboardPage from "@/components/ui/DashboardPage";
import ProductThumb from "@/components/ui/ProductThumb";
import ProductPrice from "@/components/ProductPrice";
import RowOrderControl from "@/components/public/RowOrderControl";
import OrderBar from "@/components/public/OrderBar";
import { ProductSearchEmpty, ProductSearchField } from "@/components/public/ProductSearch";
import FreeLines from "@/components/dashboard/orders/FreeLines"; // MEH-4518
import { useAuth } from "@/lib/auth-context";
import api from "@/lib/api";
import { PreviewModeProvider } from "@/lib/preview-mode";
import { useOrderCart } from "@/lib/use-order-cart";
import useOrderSheetOpen from "@/lib/use-order-sheet-open";
import { clearFreeLines, useFreeLines } from "@/lib/manual-free-lines";
import { orderProducts } from "@/lib/product-display-order";
import { SEARCH_FROM, visibleProducts } from "@/lib/product-menu-filter";
import { WindowLoading, windowChunk } from "@/components/ui/window-chunk";
import { hasNumericPrice } from "@/lib/product-price";
import { variantNamesLine, variantsOf } from "@/lib/product-variants";
import { MissingStepLine, useMissingStep } from "../preview/OrderPreviewClient";

const OrderSheet = dynamic(windowChunk(() => import("@/components/public/OrderSheet"), "OrderSheet"), { ssr: false, loading: WindowLoading });
const ProductSheet = dynamic(windowChunk(() => import("@/components/public/ProductSheet"), "ProductSheet"), { ssr: false, loading: WindowLoading });

const NO_GROUPS = new Set();

/**
 * @param {{ producer: any, attempt: number }} props `attempt` goes up on «נסו שוב»
 */
function ManualOrderForm({ producer, attempt }) {
  const orderCart = useOrderCart(producer);
  // Read the menu again only when it is the menu that failed: a form that has
  // one keeps what she already picked.
  const { menu, reload } = orderCart;
  const readOn = useRef(attempt);
  useEffect(() => {
    if (readOn.current === attempt) return;
    readOn.current = attempt;
    if (!menu) reload();
  }, [attempt, menu, reload]);
  const free = useFreeLines(); // MEH-4518
  const [sheetOpen, setSheetOpen] = useOrderSheetOpen(orderCart.count);
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState(/** @type {string | null} */ (null));

  // The buyer's display order (MEH-3021 / MEH-3055), only what can be ordered.
  /** @type {Array<import("@/lib/product-display-order").OrderedProduct & { name?: string, price_min?: number | null, price_max?: number | null, price_unit?: string }>} */
  const all = orderProducts(producer.products || [], producer.product_groups || [])
    .filter((p) => orderCart.byId.has(String(p.id)));
  const showSearch = all.length >= SEARCH_FROM;
  const rows = visibleProducts(all, {
    active: null,
    popular: [],
    groupIds: NO_GROUPS,
    query: showSearch ? query : "",
    popularId: "",
    ungroupedId: "",
  });
  const openProduct = openId == null ? null : all.find((p) => String(p.id) === openId) ?? null;
  // Until the menu read ends, nothing: the list would land above «פריט שלא
  // בתפריט» and push it down (measured on the preview, 21/12).
  if (orderCart.pending) return null;

  return (
    <>
      {showSearch && <ProductSearchField query={query} onChange={setQuery} />}
      {showSearch && rows.length === 0 && query.trim() !== "" && (
        <ProductSearchEmpty query={query} onClear={() => setQuery("")} />
      )}
      {rows.length > 0 && (
        <ul className="border-t border-border" data-testid="manual-products">
          {rows.map((product) => {
            const orderable = orderCart.byId.get(String(product.id));
            if (!orderable) return null;
            return (
              <li key={product.id} className="flex flex-wrap items-center justify-end gap-3 py-2 min-h-[72px] border-b border-border" data-testid="manual-product">
                <ProductThumb src={product.image_url} name={product.name} px={56} className="w-14 h-14 max-w-[56px] max-h-[56px] rounded-md" />
                <div className="flex-1 basis-20 min-w-0">
                  <p className="font-medium text-text break-words">{product.name}</p>
                  {variantsOf(product).length > 0 && (
                    <p className="text-xs text-fg-muted mt-0.5">{variantNamesLine(product)}</p>
                  )}
                  {hasNumericPrice(product) && (
                    <p className="text-sm text-text font-medium mt-0.5"><ProductPrice product={product} /></p>
                  )}
                </div>
                <div className="shrink-0">
                  <RowOrderControl
                    orderable={orderable}
                    picks={orderCart.picks}
                    onChange={orderCart.change}
                    onChoose={() => setOpenId(String(product.id))}
                    producerId={producer.id}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {/* MEH-4518: a line not on the menu; once added, the order bar opens the sheet. */}
      {/* Only with a menu: without one the order bar never opens, so a typed line could not be sent. */}
      {orderCart.menu && (
        <div className="mt-4">
          <FreeLines lines={free} hint products={orderCart.menu.products} picks={orderCart.picks} onChange={orderCart.change} />
        </div>
      )}
      {/* Room for the order bar, so the last row is never under it. */}
      <div className="h-24" aria-hidden="true" />

      {openProduct && (
        <ProductSheet
          product={openProduct}
          producer={producer}
          onClose={() => setOpenId(null)}
          onPrev={undefined}
          onNext={undefined}
          listHasPhoto={all.some((p) => Boolean(p.image_url))}
          order={orderCart.menu ? {
            orderable: orderCart.byId.get(String(openProduct.id)) ?? null,
            picks: orderCart.picks,
            onChange: orderCart.change,
          } : null}
        />
      )}
      <OrderBar
        producer={producer}
        count={orderCart.count}
        totalAgorot={orderCart.totalAgorot}
        onOpen={() => setSheetOpen(true)}
      />
      {sheetOpen && orderCart.menu && orderCart.count > 0 && (
        <OrderSheet
          producer={producer}
          menu={orderCart.menu}
          picks={orderCart.picks}
          onStale={orderCart.reload}
          onChange={orderCart.change}
          onClose={() => setSheetOpen(false)}
        />
      )}
    </>
  );
}

export default function ManualOrderClient() {
  const t = useTranslations("dashboard.producer.orders");
  const { user, loading } = useAuth();
  const producerId = user?.producer_id;
  const [attempt, setAttempt] = useState(0);
  const { step } = useMissingStep(producerId, attempt);
  const [producer, setProducer] = useState(/** @type {any} */ (null));
  // The business read failed: the same «could not load» line as a failed menu.
  const [readFailed, setReadFailed] = useState(false);
  // MEH-4518: free lines belong to this visit: leaving the page (or signing
  // out) drops them, as a sent order does.
  useEffect(() => clearFreeLines, []);
  useEffect(() => {
    if (!producerId) return undefined;
    let live = true;
    api.get(`/producers/${producerId}`).then(
      (res) => { if (live) setProducer(res.data); },
      () => { if (live) setReadFailed(true); },
    );
    return () => {
      live = false;
    };
  }, [producerId, attempt]);
  // One tap reads both again: the page and the order menu.
  const retry = () => {
    setReadFailed(false);
    setAttempt((n) => n + 1);
  };
  // The dashboard layout owns the auth gate; this is only the window before
  // `user` arrives.
  if (loading || !producerId) return null;

  return (
    <DashboardPage
      template="form"
      data-testid="order-manual"
      data-menu-step={step ?? "ready"}
      back={{ href: "/producer/dashboard/orders", label: t("day.back") }}
      title={t("manual_add")}
      description={t("manual_banner")}
    >
      {readFailed && step !== "failed" ? (
        <MissingStepLine step="failed" className="mb-6" onRetry={retry} />
      ) : (
        step && step !== "loading" && <MissingStepLine step={step} className="mb-6" onRetry={retry} />
      )}
      {producer && (
        <PreviewModeProvider ownerOrderMenu manualOrder>
          <ManualOrderForm attempt={attempt} producer={producer} />
        </PreviewModeProvider>
      )}
    </DashboardPage>
  );
}
