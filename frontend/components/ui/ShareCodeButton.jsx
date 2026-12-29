// @ts-check
"use client";

/**
 * Module:   ShareCodeButton
 * Purpose:  «שיתוף פרטי האיסוף» on a reserved bag (MEH-3704) and on a product
 *           order (MEH-4467): sends the text its page wrote (the pickup code,
 *           when, where and what to pay) through the phone's share sheet,
 *           else WhatsApp.
 * Does NOT: move the reservation to another person. The code belongs to the
 *           order, not to a user, so whoever says it collects the bag; the
 *           server needs no change (card scope: no friend accounts).
 * Related:  components/rescue/RescueConfirmation.jsx with
 *           lib/rescue-share-text.js; app/[locale]/order/[id]/OrderSharePickup.jsx;
 *           lib/share-link.js `tryNativeShare`; lib/utils.js `getWhatsAppHref`
 * History:  MEH-3704 (creation); MEH-4467 (moved here from rescue/ for orders)
 */

import { useTranslations } from "next-intl";
import { ShareNetwork } from "@phosphor-icons/react";

import Button from "@/components/ui/Button";
import { tryNativeShare } from "@/lib/share-link";
import { getWhatsAppHref } from "@/lib/utils";

/**
 * `text` may be a function: it is then written at the tap, not when the page was drawn.
 * @param {{ text: string | (() => string), size?: "sm" | "md", testId?: string }} props
 */
export default function ShareCodeButton({ text, size = "sm", testId = "rescue-share-code" }) {
  const t = useTranslations("rescue");
  const onClick = async () => {
    const words = typeof text === "function" ? text() : text;
    // The sheet where the phone has one; elsewhere WhatsApp with the text
    // ready, which is where a friend is usually asked in Israel.
    // A refused sheet ("unavailable") falls back too; a cancel is an answer.
    if ((await tryNativeShare({ text: words })) !== "unavailable") return;
    window.open(getWhatsAppHref("", words), "_blank", "noopener,noreferrer");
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
