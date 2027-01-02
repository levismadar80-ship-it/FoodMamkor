// @ts-check
"use client";

/**
 * Module:   OrderProgress
 * Purpose:  MEH-4119 — the order's steps on the buyer's order page
 *           (נשלחה · אושרה · מוכנה · נמסרה; a delivery has no מוכנה, and
 *           a parcel ends at יצאה לדרך), the
 *           current one marked. Wolt,
 *           Domino's and Shopify's order status page show the same row.
 * Does NOT: decide the step (lib/buyer-order.js progressStep) or show an
 *           order that ended without a hand-over (no bar; the headline says
 *           how it ended).
 * Related:  ./OrderStatusClient.jsx.
 * History:  MEH-4119 (creation, buyer journey research 01/12); MEH-4034
 *           (a delivery has three steps, 04/12/2026); MEH-4858 («בית העסק
 *           ראה את הבקשה» under «נשלחה» while it waits).
 */

import { Check } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";

import { PROGRESS_STEPS, progressStep, progressSteps } from "@/lib/buyer-order";
import { statusWord } from "@/lib/parcel"; // MEH-4467

/** The dot of a step, by its state. */
const DOT_CLASS = {
  done: "border-primary bg-primary text-white",
  current: "border-primary bg-surface",
  todo: "border-border bg-surface",
};
const DOT_MARK = {
  done: <Check size={14} weight="bold" />,
  current: <span className="h-2.5 w-2.5 rounded-full bg-primary" />,
  todo: null,
};

/** A step that is done stays «done» also when the order stands on it. */
const stepState = (/** @type {boolean} */ done, /** @type {boolean} */ current) => {
  if (done) return "done";
  return current ? "current" : "todo";
};

/** @param {{ status: string, fulfilment?: string, seen?: boolean, dotRef?: import("react").Ref<HTMLSpanElement> }} props
 *   dotRef: the current step's dot, where the page plays the flower of an order just sent.
 *   seen: the business's board showed it (MEH-4858). */
export default function OrderProgress({ status, fulfilment, seen = false, dotRef }) {
  const t = useTranslations("order_status.progress");
  // The three later steps read as «ההזמנות שלי» names the same statuses
  // (one string each, messages-hygiene); «נשלחה» is this bar's own.
  const tStatus = useTranslations("my_orders.status");
  const step = progressStep(status);
  if (step === null) return null;
  // MEH-4034: a delivery never shows «מוכנה», so it is not drawn as a step
  // the order passed without stopping.
  const steps = progressSteps(fulfilment);
  // Defensive fallback for a legacy delivery record in «ready»: it stays
  // on «אושרה». The server now refuses this transition for delivery.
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
        const state = stepState(done, current);
        return (
          <li
            key={key}
            className="relative flex flex-1 flex-col items-center gap-1 text-center"
            aria-current={current ? "step" : undefined}
            data-testid={`order-progress-${key}`}
            data-state={state}
          >
            {/* The line to the previous step, behind the dots. It fills from
                that step to this one when the order moves on while the page
                is open (lib/use-order-live.js); on load it is just there. */}
            {i > 0 && (
              <span
                aria-hidden="true"
                className="absolute top-3 end-1/2 h-0.5 w-full -translate-y-1/2 bg-border"
              >
                <span
                  className="block h-full origin-right ltr:origin-left bg-primary motion-safe:transition-transform motion-safe:duration-base motion-safe:ease-quart"
                  style={{ transform: `scaleX(${i <= at ? 1 : 0})` }}
                  data-testid={`order-progress-line-${key}`}
                />
              </span>
            )}
            <span
              ref={current ? dotRef : undefined}
              aria-hidden="true"
              className={`relative z-10 flex h-6 w-6 items-center justify-center rounded-full border-2 motion-safe:transition-colors motion-safe:duration-fast ${
                DOT_CLASS[state]
              }`}
            >
              {DOT_MARK[state]}
            </span>
            <span className={`text-compact ${current ? "font-semibold text-text" : done ? "text-text" : "text-fg-muted"}`}>
              {key === "sent" ? t("sent") : tStatus(statusWord({ status: key, fulfilment }))}
            </span>
            {key === "sent" && status === "pending" && seen && (
              <span className="text-xs text-fg-muted" data-testid="order-progress-seen">{t("seen")}</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
