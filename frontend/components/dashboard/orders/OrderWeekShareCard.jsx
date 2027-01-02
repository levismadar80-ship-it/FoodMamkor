// @ts-check
"use client";

/**
 * Module:   OrderWeekShareCard
 * Purpose:  «מה יש השבוע» in the «הזמנות» tab: a ready message with what can
 *           be ordered this week, the open days and the order link, with
 *           «שליחה בוואטסאפ» (she picks the chat, group or status) and
 *           «העתקת ההודעה».
 * Touches:  GET /producers/me/order-menu/preview (lib/order-cart.js), the
 *           same menu a buyer gets.
 * Does NOT: send anything itself, or keep a list of who got it. Does NOT
 *           render a message for an empty week: it says why instead.
 * Related:  lib/weekly-menu-share.js (the text), the orders page (the host,
 *           shown once ordering is set up)
 * History:  MEH-3931 (creation, 27/11/2026); MEH-4575 (the link says ?src=wa)
 */

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import Button from "@/components/ui/Button";
import Box from "@/components/ui/Box";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";
import ShareMessageActions from "@/components/ShareMessageActions";
import { loadOwnerMenuPreview } from "@/lib/order-cart";
import { SITE_URL } from "@/lib/env";
import { producerPath } from "@/lib/producer-path";
import { weekMenuText } from "@/lib/weekly-menu-share";

/**
 * @param {{ business: { name?: string | null, slug?: string | null, id?: string | null, kind?: string | null } | null, refresh?: number, now?: Date }} props
 *   business: GET /producers/me, for the name and the page link;
 *   refresh: changes when a product is switched, so the text is read again
 */
export default function OrderWeekShareCard({ business, refresh = 0, now }) {
  const t = useTranslations("dashboard.producer.orders.share");
  const tOrders = useTranslations("dashboard.producer.orders");
  const tUnit = useTranslations("price_unit");
  const locale = useLocale();
  const [menu, setMenu] = useState(/** @type {any} */ (null));
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    loadOwnerMenuPreview().then((m) => {
      if (!live) return;
      // readMenu answers null on a failed read: say so, not «nothing this week».
      setFailed(m === null);
      setMenu(m);
    });
    return () => {
      live = false;
    };
  }, [attempt, refresh]);

  const path = business ? producerPath(business) : null;
  if (!business?.name || !path) return null;
  const text = menu
    ? weekMenuText({ menu, name: business.name, url: `${SITE_URL}${path}?src=wa`, locale, t, tUnit, now })
    : null;
  return (
    <Card as="section"
      className="space-y-3"
      aria-labelledby="orders-week-share-title"
      data-testid="orders-week-share"
    >
      <Heading level={2} variant="sans" id="orders-week-share-title" className="!text-base">{t("title")}</Heading>
      <p className="text-sm text-fg-muted">{t("intro")}</p>
      {failed && (
        <div className="space-y-2">
          <InlineMessage tone="error">{t("load_error")}</InlineMessage>
          <Button variant="outlined" size="sm" onClick={() => setAttempt((n) => n + 1)} data-testid="week-share-retry">
            {tOrders("retry")}
          </Button>
        </div>
      )}
      {menu && !text && (
        <p className="text-sm text-fg-muted" data-testid="week-share-empty">{t("empty")}</p>
      )}
      {text && (
        <>
          <Box as="p" tone="cream" bare
            className="whitespace-pre-line [overflow-wrap:anywhere] p-3 text-sm text-text"
            data-testid="week-share-text"
          >
            {text}
          </Box>
          <ShareMessageActions text={text} testIdPrefix="week-share" />
        </>
      )}
    </Card>
  );
}
