"use client";
// @ts-check
/**
 * Module:   components/dashboard/UpdateShare
 * Purpose:  «שליחה בוואטסאפ» for one update: a filled button with a line right
 *           after it is published, a small link on each live one in the list.
 * Touches:  opens wa.me with no number: WhatsApp asks the owner which chat or
 *           group. Counts the tap (`update_share_tapped`), never the text.
 * Does NOT: send by itself, or know which group was picked.
 * Related:  app/[locale]/producer/dashboard/offer/PostsCard.jsx (the caller) ·
 *           lib/update-share.js (the message).
 * History:  30/12/2026, refs MEH-4467 (creation; Sapir picked both places).
 */

import { useId } from "react";
import { useTranslations } from "next-intl";
import { WhatsappLogo } from "@phosphor-icons/react";
import Button from "@/components/ui/Button";
import Pressable from "@/components/ui/Pressable";
import { trackEvent } from "@/lib/analytics";
import { updateText } from "@/lib/update-share";
import { getWhatsAppHref } from "@/lib/utils";

/**
 * @param {{
 *   body: string,
 *   page: { url: string } | null,  null: customers can't open the page yet
 *   takesOrders: boolean,
 *   place: "published" | "list",
 *   describedBy?: string,  id of the update's text, so the links differ by ear
 * }} props
 */
export default function UpdateShare({ body, page, takesOrders, place, describedBy }) {
  const t = useTranslations("producer.posts");
  const tShare = useTranslations("dashboard.producer.share_message");
  const tOrder = useTranslations("dashboard.producer.orders.share.message");
  const tDetails = useTranslations("story.canvas");
  const lineId = useId();
  if (!page) return null;

  const send = () => {
    trackEvent("update_share_tapped", { place });
    const text = updateText({ body, page, takesOrders, tOrder, tDetails });
    window.open(getWhatsAppHref("", text), "_blank", "noopener,noreferrer");
  };

  if (place === "list") {
    return (
      <Pressable
        type="button"
        onClick={send}
        aria-describedby={describedBy}
        className="inline-flex items-center gap-1.5 min-h-touch text-sm font-medium text-primary hover:text-primary-dark"
        data-testid="posts-item-share"
      >
        <WhatsappLogo size={18} aria-hidden="true" />
        {tShare("send")}
      </Pressable>
    );
  }
  return (
    <div className="space-y-2" data-testid="posts-share">
      <p id={lineId} className="text-sm text-text">{t("share_line")}</p>
      <Button size="sm" onClick={send} aria-describedby={lineId} leadingIcon={<WhatsappLogo size={18} aria-hidden="true" />} data-testid="posts-share-send">
        {tShare("send")}
      </Button>
    </div>
  );
}
