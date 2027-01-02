// @ts-check
"use client";

/**
 * Module:   WhatsAppGreetingCard
 * Purpose:  MEH-4573 — «מענה אוטומטי בוואטסאפ» in the «הודעות» part of the
 *           orders tab: a ready greeting with the order link, to paste into
 *           WhatsApp Business, and the three steps to set it.
 * Touches:  nothing on the server: the name and link come from GET
 *           /producers/me, which the page already read.
 * Does NOT: set anything in WhatsApp (no API reaches a phone's WhatsApp
 *           Business settings); it is copy and paste. Does NOT show before
 *           ordering is set up: the link would open a page that takes none.
 * Related:  lib/whatsapp-greeting.js (the text), components/ShareMessageActions.jsx
 *           (copy), components/dashboard/orders/OrderWeekShareCard.jsx (the
 *           same business prop)
 * History:  MEH-4573 (creation, 10/12/2026)
 */

import { useId, useState } from "react";
import { useTranslations } from "next-intl";

import ShareMessageActions from "@/components/ShareMessageActions";
import ShowMore from "@/components/ui/ShowMore";
import Box from "@/components/ui/Box";
import Card from "@/components/ui/Card";
import { SITE_URL } from "@/lib/env";
import { producerPath } from "@/lib/producer-path";
import { greetingText } from "@/lib/whatsapp-greeting";
import { uiNames } from "@/components/ui/UiNames";

const STEPS = ["step_open", "step_paste", "step_away"];

/** @param {{ business: { name?: string | null, slug?: string | null, id?: string | null, kind?: string | null } | null }} props */
export default function WhatsAppGreetingCard({ business }) {
  const t = useTranslations("dashboard.producer.orders.wa_greeting");
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const path = business ? producerPath(business) : null;
  if (!business?.name || !path) return null;
  const text = greetingText({ name: business.name, pageUrl: `${SITE_URL}${path}`, t });
  return (
    <Card as="section" data-testid="wa-greeting">
      <ShowMore size="inline" label={t("title")} expanded={open} onClick={() => setOpen(!open)} aria-controls={panelId} />
      <div id={panelId} className="pt-2 space-y-3" hidden={!open}>
        {open && (
          <>
            <p className="text-sm text-fg-muted">{t("intro")}</p>
            <Box as="p" tone="cream" bare
              className="whitespace-pre-line [overflow-wrap:anywhere] p-3 text-sm text-text"
              data-testid="wa-greeting-text"
            >
              {text}
            </Box>
            <ShareMessageActions text={text} testIdPrefix="wa-greeting" copyOnly />
            <ol className="list-decimal space-y-1 ps-5 text-sm text-text" data-testid="wa-greeting-steps">
              {STEPS.map((key) => (
                <li key={key}>{uiNames(t(key))}</li>
              ))}
            </ol>
            <p className="text-xs text-fg-muted">{t("when_sent")}</p>
          </>
        )}
      </div>
    </Card>
  );
}
