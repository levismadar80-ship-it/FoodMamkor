// @ts-check
"use client";

/**
 * Module:   OrderStyleQuestion
 * Purpose:  «איך מזמינים אצלכם?» above the order settings: three answers
 *           (fixed hours, by arrangement, delivery). A tap fills the settings
 *           card and the hand-over windows below; she saves each as usual.
 * Does NOT: save, or store the answer (no schema). The highlighted answer is
 *           the one the saved settings already match, else the one her
 *           category suggests (lib/order-style.js) until she taps one.
 * Related:  lib/order-style.js · OrderSettingsCard.jsx / OrderWindowsCard.jsx
 *           (`style` prop) · app/[locale]/producer/dashboard/orders/page.js
 * History:  MEH-4011 (creation)
 */

import { useTranslations } from "next-intl";

import Button from "@/components/ui/Button";
import Heading from "@/components/ui/Heading";
import { ORDER_STYLES, ORDER_STYLE_IDS } from "@/lib/order-style";

/**
 * @param {{ picked: string | null, onPick: (style: any) => void, filled: boolean }} props
 *   picked: the highlighted answer · onPick: gets a NEW style object per tap,
 *   so the cards apply a second tap on the same answer too · filled: she
 *   tapped one, so say what happened.
 */
export default function OrderStyleQuestion({ picked, onPick, filled }) {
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
            <span className="text-xs font-normal">{t(`${id}_hint`)}</span>
          </Button>
        ))}
      </div>
      {filled && <p className="text-sm text-fg-muted" role="status">{t("filled")}</p>}
    </section>
  );
}
