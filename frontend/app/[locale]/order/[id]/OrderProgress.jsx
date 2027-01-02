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
 *           ראה את הבקשה» under «נשלחה» while it waits); 27/12 a picture
 *           in each step's circle instead of a dot or a check, as Crumbl's
 *           order page draws its steps (Sapir's OK).
 */

import { surfaceLook } from "@/components/ui/surface-look";
import { HandHeart, HouseLine, PaperPlaneTilt, ShoppingBagOpen, ThumbsUp } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";

import { PROGRESS_STEPS, progressStep, progressSteps } from "@/lib/buyer-order";
import { statusWord } from "@/lib/parcel"; // MEH-4467

/** The circle of a step, by its state: done and current are filled, and the
 *  current one also gets a ring, so it reads as «here» without a check mark. */
const DOT_CLASS = {
  done: surfaceLook("solid", "round", "strong"),
  current: `ring-4 ring-primary/20 ${surfaceLook("solid", "round", "strong")}`,
  todo: `text-fg-muted ${surfaceLook("white", "round")}`,
};

const ICONS = { PaperPlaneTilt, ThumbsUp, ShoppingBagOpen, HouseLine, HandHeart };

/**
 * Each step's picture, by name: sent; the business said yes (a thumb, not a
 * pot or a shop: a farm does not cook and a home kitchen is no shop,
 * business-type check 27/12); waiting in its bag; and in her hands (a
 * delivery or a parcel: at her door).
 * @param {string} key
 * @param {string | undefined} fulfilment
 * @returns {keyof typeof ICONS}
 */
function stepIcon(key, fulfilment) {
  if (key === "sent") return "PaperPlaneTilt";
  if (key === "confirmed") return "ThumbsUp";
  if (key === "ready") return "ShoppingBagOpen";
  return fulfilment === "delivery" || fulfilment === "shipping" ? "HouseLine" : "HandHeart";
}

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
        const icon = stepIcon(key, fulfilment);
        const Icon = ICONS[icon];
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
                className="absolute top-4 end-1/2 h-0.5 w-full -translate-y-1/2 bg-border"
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
              className={`relative z-10 flex h-8 w-8 items-center justify-center motion-safe:transition-colors motion-safe:duration-fast ${
                DOT_CLASS[state]
              }`}
              data-testid={`order-progress-icon-${key}`}
              data-icon={icon}
            >
              {/* The plane points the way the steps run: left in Hebrew, as in
                  BusinessChatPrompt. On a wrapper, since the sent flower pops
                  the svg's own transform (lib/save-bloom.js). */}
              <span className={icon === "PaperPlaneTilt" ? "flex rtl:-scale-x-100" : "flex"}>
                <Icon size={16} weight={state === "todo" ? "regular" : "fill"} />
              </span>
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
