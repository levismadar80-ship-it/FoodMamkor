// @ts-check
/**
 * Module:   rescue-share-text
 * Purpose:  the message «שיתוף פרטי האיסוף» sends for a reserved bag
 *           (MEH-3704): the code, when, where, and what to pay.
 * Related:  components/ui/ShareCodeButton.jsx (the button); an order's own
 *           text is in app/[locale]/order/[id]/OrderSharePickup.jsx.
 * History:  MEH-3704; MEH-4467 (moved out of the button).
 */

import { hyphenBeforeLatin } from "@/lib/latin-prefix";

/** What the friend says and pays, by how the bag is paid (RescueConfirmation's
 * price line). MEH-4467: it asked for the whole price also for a paid bag. */
const SAY = {
  paid_ahead: "share.line_say",
  pay_deposit: "share.line_say_rest",
  pay_ahead: "share.line_say_if_paid",
  pay_rest: "share.line_say_if_paid",
  pay: "share.line_say_pay",
};

/**
 * The message, one fact per line; a line with nothing to say is left out.
 * @param {{ code: string, business?: string | null, when?: string | null, address?: string | null, price?: string | null, pays?: keyof typeof SAY }} parts
 * @param {(key: string, values?: Record<string, string>) => string} t  the `rescue` namespace
 */
export function shareCodeText({ code, business, when, address, price, pays = "pay" }, t) {
  return [
    business ? hyphenBeforeLatin(t("share.line_code_at", { business, code })) : t("share.line_code", { code }),
    when,
    address,
    price ? t(SAY[pays], { price }) : t("share.line_say"),
  ]
    .filter(Boolean)
    .join("\n");
}
