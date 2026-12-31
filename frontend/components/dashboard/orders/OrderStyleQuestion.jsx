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
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import Pressable from "@/components/ui/Pressable";
import { ORDER_STYLES, ORDER_STYLE_IDS } from "@/lib/order-style";
import { uiNames } from "@/components/ui/UiNames";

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
    <Card as="section" className="pb-1 space-y-1" data-testid="order-style">
      <Heading level={2} variant="sans" id="order-style-title" className="font-bold text-lg text-text">{t("title")}</Heading>
      {/* MEH-4467: a list of answers with a radio mark, not three big
          outlined pills (at 390 the three stacked to ~290px). Still buttons
          with aria-pressed, not role="radio": a tap FILLS the cards below and
          a second tap on the same answer fills them again, so it is an action,
          not a form value. The round mark is decoration (aria-hidden). */}
      <div role="group" aria-labelledby="order-style-title" className="divide-y divide-border">
        {ORDER_STYLE_IDS.map((id) => {
          const on = picked === id;
          return (
            <Pressable
              key={id}
              type="button"
              aria-pressed={on}
              onClick={() => onPick({ ...ORDER_STYLES[id] })}
              className="flex w-full items-start gap-3 py-3 text-start min-h-touch focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
              data-testid={`order-style-${id}`}
            >
              <span
                aria-hidden="true"
                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${on ? "border-primary" : "border-fg-muted"}`}
              >
                {on ? <span className="h-2.5 w-2.5 rounded-full bg-primary" /> : null}
              </span>
              <span className="flex flex-col gap-0.5">
                <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-text">
                  {t(`${id}`)}
                  {!picked && suggested === id && (
                    <span data-testid="order-style-suggested"><Badge variant="primary" size="sm">{t("suggested")}</Badge></span>
                  )}
                </span>
                <span className="text-xs text-fg-muted">{uiNames(t(`${id}_hint`))}</span>
              </span>
            </Pressable>
          );
        })}
      </div>
      {/* Mounted always, so a screen reader announces the text when it appears. */}
      <p className="text-sm text-fg-muted empty:hidden" role="status">{filled ? t("filled") : ""}</p>
    </Card>
  );
}
