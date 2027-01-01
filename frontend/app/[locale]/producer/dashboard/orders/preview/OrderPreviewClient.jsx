// @ts-check
"use client";

/**
 * Module:   OrderPreviewClient
 * Purpose:  The owner's business page inside the dashboard, in preview mode,
 *           with her own order menu: she picks products and opens the order
 *           form to see what a buyer sees.
 * Does NOT: fetch the menu itself (lib/use-order-cart.js does, and switches to
 *           the owner's preview route under `ownerOrderMenu`) or decide
 *           what is inert (each consumer of usePreviewMode does).
 * Related:  dashboard/preview/PreviewClient.jsx (the same shell for a business
 *           not yet approved), components/public/OrderSheet.jsx
 * History:  MEH-3746 (creation); MEH-3763 a line under the banner when the
 *           form is missing a step (no product, no hours) or did not load;
 *           MEH-3776 the banner is ui/PreviewBanner.
 *           MEH-4882 (26/12): the form sends a practice order.
 *           MEH-4200 `manual` (the same page at /orders/new) moved out in
 *           MEH-3816: orders/new/ManualOrderClient.jsx is a compact form.
 *           MEH-4561 "no_place": pickup hours with no pickup point and no
 *           main address, so the server offers no pickup slot.
 */

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Info, Warning } from "@phosphor-icons/react";

import BackLink from "@/components/ui/BackLink";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import { Link } from "@/i18n/navigation";
import { useAuth } from "@/lib/auth-context";
import { loadOwnerMenuPreview } from "@/lib/order-cart";
import PreviewBanner from "@/components/ui/PreviewBanner";
import { PreviewModeProvider } from "@/lib/preview-mode";
import ProducerDetail from "@/app/[locale]/producer/[id]/ProducerDetail";

/**
 * MEH-3763: which step the order form still lacks, or null when a buyer can
 * order. "loading" until the read settles, so no line flashes. A second read
 * of the menu useOrderCart also loads (inside ProducerDetail), on purpose: the
 * cart does not report an empty or failed menu, and one cheap GET per visit
 * keeps this page from reaching into it. Waits for the owner's business id.
 * @param {string | undefined} producerId
 * @param {number} [attempt]  another number reads the menu again («נסו שוב»)
 * MEH-4561: pickup hours with nowhere to pick up from come before an empty
 * week, and show even beside delivery times: they are hours she set that
 * buyers cannot use.
 * @returns {{ step: "loading" | "failed" | "no_products" | "no_place" | "no_slots" | null, canSend: boolean }}
 *   canSend: the form has a product and a time, so an order can go out even
 *   with a step missing (pickup has no place, delivery works)
 */
export function useMissingStep(producerId, attempt = 0) {
  const [step, setStep] = useState(/** @type {"loading" | "failed" | "no_products" | "no_place" | "no_slots" | null} */ ("loading"));
  const [canSend, setCanSend] = useState(true);
  useEffect(() => {
    if (!producerId) return undefined;
    let live = true;
    loadOwnerMenuPreview().then((menu) => {
      if (!live) return;
      setCanSend(Boolean(menu?.products.length && menu.slots.length));
      if (!menu) setStep("failed");
      else if (menu.products.length === 0) setStep("no_products");
      else if (menu.pickup_needs_place) setStep("no_place");
      else if (menu.slots.length === 0) setStep("no_slots");
      else setStep(null);
    });
    return () => {
      live = false;
    };
  }, [producerId, attempt]);
  return { step, canSend };
}

/** @type {Record<"failed" | "no_products" | "no_place" | "no_slots", string>} */
const STEP_KEYS = {
  failed: "preview_load_failed",
  no_products: "preview_no_products",
  no_place: "preview_no_place",
  no_slots: "preview_no_slots",
};

/** What is missing, and the link that fixes it (a retry when the read failed).
 * @param {{ step: "failed" | "no_products" | "no_place" | "no_slots", onRetry?: () => void }} props  onRetry: shown for "failed" */
function MissingStepText({ step, onRetry }) {
  const tr = useTranslations("dashboard.producer.orders");
  const tError = useTranslations("error");
  return (
    <>
      {tr(STEP_KEYS[step])}{" "}
      {step === "failed" && onRetry && (
        <span className="block mt-2">
          <Button type="button" variant="outlined" size="sm" onClick={onRetry} data-testid="order-preview-retry">{tError("retry")}</Button>
        </span>
      )}
      {step !== "failed" && (
        // MEH-4561: the address is set with her places, not on the orders tab.
        <Link href={step === "no_place" ? "/producer/dashboard/edit#locations" : "/producer/dashboard/orders"} className="text-primary font-medium underline">
          {tr(step === "no_place" ? "preview_place_link" : "preview_fix_link")}
        </Link>
      )}
    </>
  );
}

/** @param {{ step: "failed" | "no_products" | "no_place" | "no_slots", className?: string, onRetry?: () => void }} props */
export function MissingStepLine({ step, className = "mx-4 mt-2", onRetry }) {
  const failed = step === "failed";
  const Icon = failed ? Warning : Info;
  // REUSES: components/ui/InlineMessage.jsx — the one in-page message look.
  return (
    <InlineMessage
      tone={failed ? "error" : "info"}
      variant="box"
      data-testid="order-preview-missing"
      data-step={step}
      className={`flex items-start gap-2 rounded-md px-4 py-3 text-start ${className}`}
    >
      <Icon size={18} aria-hidden="true" className="shrink-0 mt-0.5" />
      <span><MissingStepText step={step} onRetry={onRetry} /></span>
    </InlineMessage>
  );
}

export default function OrderPreviewClient() {
  const t = useTranslations("dashboard.producer.orders");
  const { user, loading } = useAuth();
  const producerId = user?.producer_id;
  const [attempt, setAttempt] = useState(0);
  const { step, canSend } = useMissingStep(producerId, attempt);
  // The dashboard layout owns the auth gate; this is only the window before
  // `user` arrives — no fetch for `/producers/undefined`.
  if (loading || !producerId) return null;

  return (
    <div className="max-w-6xl mx-auto" data-testid="order-preview" data-menu-step={step ?? "ready"}>
      <div className="px-4 pt-4">
        <BackLink href="/producer/dashboard/orders" label={t("day.back")} />
      </div>
      <PreviewBanner data-testid="order-preview-banner" className="mx-4 mt-3">
        {/* MEH-4882: with a step missing there is nothing to send yet. */}
        {t(canSend ? "practice_banner" : "preview_banner")}
        {/* MEH-4467: one band above the shop. A failed read stays an alert of
            its own; a missing step is the band's second line. */}
        {step && step !== "loading" && step !== "failed" && (
          <span className="block mt-1" data-testid="order-preview-missing" data-step={step}>
            <MissingStepText step={step} />
          </span>
        )}
      </PreviewBanner>
      {step === "failed" && <MissingStepLine step={step} onRetry={() => setAttempt((n) => n + 1)} />}
      <PreviewModeProvider ownerOrderMenu practiceOrder>
        {/* MEH-3777: «→ הזמנות» above is the way back; no second «→ חזרה». */}
        {/* key: «נסו שוב» reads the form itself again too, not only the line above. */}
        <ProducerDetail key={attempt} fetchPath={`/producers/${producerId}`} />
      </PreviewModeProvider>
    </div>
  );
}
