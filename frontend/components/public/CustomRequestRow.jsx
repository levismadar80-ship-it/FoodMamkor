// @ts-check
"use client";
/**
 * Module:   CustomRequestRow
 * Purpose:  «משהו שלא ברשימה?» after the business page's products: the way
 *           into a custom request (an event cake, a tray for 40), shown only
 *           when the business takes them (custom_request_lead_days set).
 * Does NOT: decide whether the business takes custom requests (the server
 *           sends custom_request_lead_days, product_order_custom.py) or hold
 *           the form (CustomRequestSheet.jsx, loaded when opened).
 * Related:  app/[locale]/producer/[id]/components/ProducerSections.jsx (where
 *           it sits: Sapir picked «שורה אחרי המוצרים», 07/12/2026).
 * History:  MEH-4389 step 2ד (creation; Etsy «Request a custom order» pattern);
 *           guest photo: a guest who went to sign in to attach a photo comes
 *           back to the form open, with what she wrote.
 */

import dynamic from "next/dynamic";
import { WindowLoading, windowChunk } from "@/components/ui/window-chunk";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import { fulfilmentsOffered } from "@/lib/order-sheet";
import { useOptionalAuth } from "@/lib/auth-context";
import { consumePendingAction } from "@/lib/pending-action";
import { CUSTOM_REQUEST_INTENT, customRequestKey } from "@/lib/custom-request";
import { keepDraft } from "@/lib/use-kept-draft";

const CustomRequestSheet = dynamic(windowChunk(() => import("@/components/public/CustomRequestSheet"), "CustomRequestSheet"), { ssr: false, loading: WindowLoading });

/**
 * @param {{ producer: any, menu?: any, hidden?: boolean }} props
 *   menu: the order menu when it was read, for the ways offered (pickup /
 *   delivery); hidden: the business's own page (it does not order from itself).
 */
export default function CustomRequestRow({ producer, menu = null, hidden = false }) {
  const t = useTranslations("producer.detail.custom_request");
  const [open, setOpen] = useState(false);
  const user = /** @type {any} */ (useOptionalAuth())?.user ?? null;
  const producerId = producer?.id;
  const leadDays = producer?.custom_request_lead_days;
  const shown = !hidden && leadDays !== null && leadDays !== undefined;
  // Back from the login a guest left for to attach a photo: reopen the form
  // with her draft. One-shot (lib/pending-action.js), so a re-mount can't.
  useEffect(() => {
    // Only where the row shows: a business that stopped taking requests keeps
    // the intent unread rather than dropping her draft unseen.
    if (!user || !producerId || !shown) return;
    const intent = consumePendingAction(CUSTOM_REQUEST_INTENT, producerId);
    if (!intent) return;
    // sessionStorage is outside React and is read only after sign-in is known,
    // so the form opens from here, once (the read is one-shot).
    keepDraft(customRequestKey(producerId), intent.data);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- see above
    setOpen(true);
    window.scrollTo({ top: intent.scrollY });
  }, [user, producerId, shown]);
  if (!shown) return null;
  // MEH-4293: a custom request is picked up or delivered, never a parcel.
  const all = menu ? fulfilmentsOffered(menu, false) : [];
  const offered = all.filter((way) => way !== "shipping");
  // A business that only ships has no way left for one, so the row is not offered.
  if (!offered.length && all.includes("shipping")) return null;
  const ways = offered.length ? offered : ["pickup"];
  return (
    <Card className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between" data-testid="custom-request-row">
      <div>
        <p className="font-semibold text-text">{t("row_title")}</p>
        <p className="text-sm text-fg-muted">{t("row_body")}</p>
      </div>
      <Button type="button" variant="outlined" onClick={() => setOpen(true)} data-testid="custom-request-open" className="shrink-0">
        {t("row_cta")}
      </Button>
      {open && <CustomRequestSheet producer={producer} leadDays={leadDays} ways={ways} onClose={() => setOpen(false)} />}
    </Card>
  );
}
