// @ts-check
"use client";

/**
 * Module:   OrderStyleQuestion
 * Purpose:  «איך מזמינים אצלכם?» above the order settings: three answers
 *           (fixed hours, by arrangement, delivery). A tap fills the settings
 *           card and the hand-over windows below; she saves each as usual.
 * Does NOT: save, or store the answer (no schema), or fill anything before
 *           she taps. The pressed answer is her tap, else the one the saved
 *           settings already match. A page not set up marks the answer her
 *           category suggests (lib/order-style.js) «מומלץ», filling nothing:
 *           auto-confirm must never turn on from a guess (review, MEH-4011).
 * Related:  lib/order-style.js · OrderSettingsCard.jsx / OrderWindowsCard.jsx
 *           (`style` prop) · app/[locale]/producer/dashboard/orders/page.js
 * History:  MEH-4011 (creation)
 */

import { useTranslations } from "next-intl";

import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import Heading from "@/components/ui/Heading";
import { ORDER_STYLES, ORDER_STYLE_IDS } from "@/lib/order-style";

/**
 * @param {{ picked: string | null, suggested?: string | null, onPick: (style: any) => void, filled: boolean }} props
 *   picked: the pressed answer · suggested: the answer marked «מומלץ» (only
 *   while nothing is picked) · onPick: gets a NEW style object per tap, so the
 *   cards apply a second tap on the same answer too · filled: she tapped one,
 *   so say what happened.
 */
export default function OrderStyleQuestion({ picked, suggested = null, onPick, filled }) {
  const t = useTranslations("dashboard.producer.orders.style");
  return (
    <section className="rounded-lg border border-border bg-surface p-4 space-y-3" data-testid="order-style">
      <Heading level={2} variant="sans" id="order-style-title" className="font-bold text-lg text-text">{t("title")}</Heading>
      <div role="group" aria-labelledby="order-style-title" className="grid gap-2 sm:grid-cols-3">
        {ORDER_STYLE_IDS.map((id) => (
          <Button
            key={id}
            variant={picked === id ? "primary" : "outlined"}
            aria-pressed={picked === id}
            onClick={() => onPick({ ...ORDER_STYLES[id] })}
            className="h-auto flex-col py-3 text-center"
            data-testid={`order-style-${id}`}
          >
            <span className="font-bold">{t(`${id}`)}</span>
            {!picked && suggested === id && (
              <span className="mx-auto" data-testid="order-style-suggested"><Badge variant="primary" size="sm">{t("suggested")}</Badge></span>
            )}
            <span className="text-xs font-normal">{t(`${id}_hint`)}</span>
          </Button>
        ))}
      </div>
      {/* Mounted always, so a screen reader announces the text when it appears. */}
      <p className="text-sm text-fg-muted empty:hidden" role="status">{filled ? t("filled") : ""}</p>
    </section>
  );
}
