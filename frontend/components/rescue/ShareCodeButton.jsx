// @ts-check
"use client";

/**
 * Module:   ShareCodeButton
 * Purpose:  «לשלוח לחבר שיאסוף» on a reserved bag (MEH-3704) and on a product
 *           order (MEH-4467, OrderSharePickup.jsx): the pickup code,
 *           the business, the day and window, the address and what to say at
 *           the counter, through the phone's share sheet, else WhatsApp.
 * Does NOT: move the reservation to another person. The code belongs to the
 *           order, not to a user, so whoever says it collects the bag; the
 *           server needs no change (card scope: no friend accounts).
 * Related:  components/rescue/RescueConfirmation.jsx (renders it);
 *           lib/share-link.js `tryNativeShare`; lib/utils.js `getWhatsAppHref`
 * History:  MEH-3704 (creation); MEH-4467 (product orders)
 */

import { useTranslations } from "next-intl";
import { ShareNetwork } from "@phosphor-icons/react";

import Button from "@/components/ui/Button";
import { tryNativeShare } from "@/lib/share-link";
import { getWhatsAppHref } from "@/lib/utils";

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
    business ? t("share.line_code_at", { business, code }) : t("share.line_code", { code }),
    when,
    address,
    price ? t(SAY[pays], { price }) : t("share.line_say"),
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * @param {{ text: string, size?: "sm" | "md", testId?: string }} props
 */
export default function ShareCodeButton({ text, size = "sm", testId = "rescue-share-code" }) {
  const t = useTranslations("rescue");
  const onClick = async () => {
    // The sheet where the phone has one; elsewhere WhatsApp with the text
    // ready, which is where a friend is usually asked in Israel.
    // A refused sheet ("unavailable") falls back too; a cancel is an answer.
    if ((await tryNativeShare({ text })) !== "unavailable") return;
    window.open(getWhatsAppHref("", text), "_blank", "noopener,noreferrer");
  };
  return (
    <Button
      variant="outlined"
      size={size}
      onClick={onClick}
      leadingIcon={<ShareNetwork aria-hidden="true" />}
      data-testid={testId}
    >
      {t("share.button")}
    </Button>
  );
}
