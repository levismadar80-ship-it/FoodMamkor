// @ts-check
"use client";

/**
 * Module:   DeliveryAskTown
 * Purpose:  What stands under a short town list (fewer than seven towns), where
 *           no city check is on show: «העיר שלכם לא ברשימה?», which gives its
 *           place to the check, and the WhatsApp updates pill. The check's «no»
 *           brings the waitlist and «לבקש משלוח» (MEH-2618, MEH-1675), its
 *           «yes» carries the pill (MEH-2626), so the pill hides while it is open.
 * Does NOT: decide when the list is short — lib/delivery-coverage.js does; or
 *           mount the check — DeliveryBlock owns it and passes it in.
 * Related:  components/DeliveryBlock.jsx (mount), components/DeliveryChecker.jsx
 * History:  MEH-2627 (creation; Sapir 31/12)
 */
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useTranslations } from "next-intl";
import WhatsAppUpdatesPill, { whatsappUpdatesHref } from "@/components/WhatsAppUpdatesPill";
import Pressable from "@/components/ui/Pressable";
import { isDeliveryCheckerUsable } from "@/lib/delivery-coverage";

/** @param {{ producer: any, areas: any[], excluded?: any[], children: any }} props `children`: the check */
export default function DeliveryAskTown({ producer, areas, excluded = [], children }) {
  const t = useTranslations("group_buys.delivery");
  const [open, setOpen] = useState(false);
  const checkRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const askable = isDeliveryCheckerUsable({ offersDelivery: !!producer?.offers_delivery, nationwide: false, excluded, areas });

  // The pressed line is gone once the check opens, so focus moves to its field,
  // inside the press itself: iOS opens the keyboard only then.
  const openCheck = () => {
    flushSync(() => setOpen(true));
    checkRef.current?.querySelector("input")?.focus();
  };

  if (askable && open) {
    return <div ref={checkRef}>{children}</div>;
  }
  return (
    <>
      {/* No caret: one above the pill's arrow looked untidy (Sapir 31/12). */}
      {askable && (
        <div className="mb-2">
          <Pressable
            onClick={openCheck}
            data-testid="delivery-ask"
            className="inline-flex min-h-touch items-center rounded text-start text-sm text-fg-muted underline underline-offset-4 hover:text-primary transition focus-ring"
          >
            {t("not_in_list")}
          </Pressable>
        </div>
      )}
      {whatsappUpdatesHref(producer) && (
        <div className="mb-4">
          <WhatsAppUpdatesPill producer={producer} />
        </div>
      )}
    </>
  );
}
