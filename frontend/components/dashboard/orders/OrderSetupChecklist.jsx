// @ts-check
"use client";

/**
 * Module:   OrderSetupChecklist
 * Purpose:  «מה חסר כדי לקבל הזמנות» — the four things a business needs
 *           before customers can order, each with a ✓ once done, at the top of
 *           the «הזמנות» tab. Copy approved word for word by Sapir 19/11.
 * Does NOT: save anything or read the server. The page hands it the state it
 *           already loaded; the cards below it are where each step is done.
 *           Renders nothing while the products are unknown, and nothing when
 *           everything was already done on arrival (0 steps left). When the
 *           last step is done here, it says «הכל מוכן» instead.
 * Related:  app/[locale]/producer/dashboard/orders/page.js · lib/product-orders.js isSetUp
 * History:  MEH-3216 (creation; the business was not told what is missing);
 *           MEH-3745 (rows look like links: green text + caret)
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import { CaretLeft, CheckCircle, Circle } from "@phosphor-icons/react";
import { Link } from "@/i18n/navigation";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";

const EDIT_HREF = "/producer/dashboard/edit";

/**
 * The steps, in the order the cards ask for them.
 * @param {{ settings: any, windowsCount: number, orderableCount: number, hasProducts?: boolean }} state
 *   hasProducts false: the products card is not on this page (it renders
 *   nothing with 0 products), so the step links to «עריכה», where products are added.
 */
export function setupSteps({
  settings,
  windowsCount,
  orderableCount,
  hasProducts = true,
}) {
  return [
    {
      key: "business_id",
      done: Boolean(settings?.business_id_number),
      href: "#order-settings",
    },
    // MEH-4012: a day-only business needs no window (lib/product-orders isSetUp).
    { key: "windows", done: windowsCount > 0 || settings?.time_mode === "day", href: "#order-windows" },
    {
      key: "product",
      done: orderableCount > 0,
      href: hasProducts ? "#order-products" : EDIT_HREF,
    },
    {
      key: "enabled",
      done: Boolean(settings?.enabled),
      href: "#order-settings",
    },
  ];
}

/**
 * A step's card can start folded (the page folds them once set up). A hash
 * jump does not open a closed <details>, so open it before the jump.
 * @param {string} href
 */
function openCard(href) {
  if (!href.startsWith("#")) return;
  const card = document.getElementById(href.slice(1));
  if (card instanceof HTMLDetailsElement) card.open = true;
}

/** @param {{ settings: any, windowsCount: number, orderableCount: number | null, hasProducts?: boolean, onGo?: (href: string) => void }} props */
export default function OrderSetupChecklist({
  settings,
  windowsCount,
  orderableCount,
  hasProducts = true,
  // MEH-4375: the page shows the tab a step's card is in, before the jump.
  onGo,
}) {
  const t = useTranslations("dashboard.producer.orders.checklist");
  // The same done / to-do words the profile checklist reads to a screen reader.
  const tDone = useTranslations("dashboard.producer.completeness");
  const [sawMissing, setSawMissing] = useState(false);
  const steps = setupSteps({
    settings,
    windowsCount,
    orderableCount: orderableCount ?? 0,
    hasProducts,
  });
  const known = orderableCount !== null;
  const missing = known && steps.some((step) => !step.done);
  // Remembered while rendering, not in an effect (React's "adjust state on a
  // prop change"): once a step was missing here, finishing it says «הכל מוכן».
  if (missing && !sawMissing) setSawMissing(true);
  if (!known) return null;
  if (!missing) {
    if (!sawMissing) return null;
    return (
      <Card as="p" tone="highlight"
        role="status"
        data-testid="order-setup-done"
        className="flex items-center gap-2 text-text"
      >
        <CheckCircle
          size={20}
          weight="fill"
          aria-hidden="true"
          className="shrink-0 text-primary"
        />
        {t("done")}
      </Card>
    );
  }
  return (
    <Card as="section" tone="highlight"
      aria-labelledby="order-setup-title"
      data-testid="order-setup"
      className="space-y-2"
    >
      <Heading level={2} size={3} id="order-setup-title">
        {t("title")}
      </Heading>
      <ul className="space-y-1">
        {steps.map((step) => {
          // A step on this page is an in-page jump; «עריכה» is another page.
          const Go = /** @type {any} */ (
            step.href.startsWith("#") ? "a" : Link
          );
          return (
            <li
              key={step.key}
              data-testid={`order-setup-${step.key}`}
              data-done={step.done}
            >
              <Go
                href={step.href}
                onClick={() => {
                  onGo?.(step.href);
                  openCard(step.href);
                }}
                className="flex items-center gap-2 min-h-touch text-text focus-ring rounded-sm"
              >
                {step.done ? (
                  <CheckCircle
                    size={20}
                    weight="fill"
                    aria-hidden="true"
                    className="shrink-0 text-primary"
                  />
                ) : (
                  <Circle
                    size={20}
                    aria-hidden="true"
                    className="shrink-0 text-fg-muted"
                  />
                )}
                <span className={step.done ? "text-fg-muted" : "text-primary font-medium"}>
                  {t(step.key)}
                </span>
                <span className="sr-only">
                  {tDone(step.done ? "checklist_done" : "checklist_todo")}
                </span>
                {/* MEH-3745: a row read as a radio button, not a link (Sapir
                    23/11, phone). The caret at the end says "this opens". */}
                <CaretLeft
                  size={16}
                  aria-hidden="true"
                  data-testid="row-caret"
                  className={`ms-auto shrink-0 ltr:rotate-180 ${step.done ? "text-fg-muted" : "text-primary"}`}
                />
              </Go>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
