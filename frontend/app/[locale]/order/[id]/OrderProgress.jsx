// @ts-check
"use client";

/**
 * Module:   OrderProgress
 * Purpose:  MEH-4119 — the order's steps on the buyer's order page
 *           (נשלחה · אושרה · מוכנה · נמסרה; a delivery has no מוכנה), the
 *           current one marked. Wolt,
 *           Domino's and Shopify's order status page show the same row.
 * Does NOT: decide the step (lib/buyer-order.js progressStep) or show an
 *           order that ended without a hand-over (no bar; the headline says
 *           how it ended).
 * Related:  ./OrderStatusClient.jsx.
 * History:  MEH-4119 (creation, buyer journey research 01/12); MEH-4034
 *           (a delivery has three steps, 04/12/2026).
 */

import { Check } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";

import { PROGRESS_STEPS, progressStep, progressSteps } from "@/lib/buyer-order";

/** @param {{ status: string, fulfilment?: string }} props */
export default function OrderProgress({ status, fulfilment }) {
  const t = useTranslations("order_status.progress");
  // The three later steps read as «ההזמנות שלי» names the same statuses
  // (one string each, messages-hygiene); «נשלחה» is this bar's own.
  const tStatus = useTranslations("my_orders.status");
  const step = progressStep(status);
  if (step === null) return null;
  // MEH-4034: a delivery never shows «מוכנה», so it is not drawn as a step
  // the order passed without stopping.
  const steps = progressSteps(fulfilment);
  // A delivery set to «ready» anyway (the API allows it; only the dashboard
  // hides the button) stays on «אושרה», its last step before the hand-over.
  const key = PROGRESS_STEPS[step];
  const at = steps.includes(key) ? steps.indexOf(key) : steps.indexOf("confirmed");
  // role="list": Tailwind removes list-style, and Safari then drops the list
  // from VoiceOver.
  return (
    // eslint-disable-next-line jsx-a11y/no-redundant-roles -- Safari/VoiceOver drops an unstyled list's role (above)
    <ol role="list" className="flex items-start" aria-label={t("label")} data-testid="order-progress" data-step={at}>
      {steps.map((key, i) => {
        const done = i < at || (i === at && key === "handed");
        const current = i === at;
        return (
          <li
            key={key}
            className="relative flex flex-1 flex-col items-center gap-1 text-center"
            aria-current={current ? "step" : undefined}
            data-testid={`order-progress-${key}`}
            data-state={done ? "done" : current ? "current" : "todo"}
          >
            {/* The line to the previous step, behind the dots. */}
            {i > 0 && (
              <span
                aria-hidden="true"
                className={`absolute top-3 end-1/2 h-0.5 w-full -translate-y-1/2 ${i <= at ? "bg-primary" : "bg-border"}`}
              />
            )}
            <span
              aria-hidden="true"
              className={`relative z-10 flex h-6 w-6 items-center justify-center rounded-full border-2 ${
                done ? "border-primary bg-primary text-white" : current ? "border-primary bg-surface" : "border-border bg-surface"
              }`}
            >
              {done ? <Check size={14} weight="bold" /> : current ? <span className="h-2.5 w-2.5 rounded-full bg-primary" /> : null}
            </span>
            <span className={`text-xs ${current ? "font-semibold text-text" : done ? "text-text" : "text-fg-muted"}`}>
              {key === "sent" ? t("sent") : tStatus(key)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
