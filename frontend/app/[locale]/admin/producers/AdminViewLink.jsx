// @ts-check
"use client";

/**
 * Module:   AdminViewLink
 * Purpose:  «צפייה» on an admin list row, only where it opens a page: the public
 *           page of an approved business, or a preview link minted on the spot
 *           for a draft with no owner. Other rows have no page to show.
 * Touches:  POST /admin/producers/{id}/preview-link (drafts only).
 * Does NOT: decide who may see a preview; the server does (409 otherwise).
 * History:  MEH-4467 (the link opened a 404 on a business not yet approved).
 */
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import { ProducerClaimLinkSchema } from "@/lib/api-responses";
import { showToast } from "@/lib/toast";
import Pressable from "@/components/ui/Pressable";

const LOOK = "text-muted hover:text-primary text-xs";

/** @param {{ producer: { id: string, slug?: string | null, status?: string, has_owner?: boolean | null } }} props */
export default function AdminViewLink({ producer }) {
  const t = useTranslations("admin.common");
  const tDraft = useTranslations("admin.producers.draft_preview");

  const openPreview = async () => {
    // Opened during the tap: a tab opened after the request is blocked.
    const tab = window.open("", "_blank");
    try {
      const r = await api.post(`/admin/producers/${producer.id}/preview-link`);
      const parsed = ProducerClaimLinkSchema.safeParse(r.data);
      if (!parsed.success) throw new Error("bad link");
      if (tab) {
        tab.opener = null;
        tab.location.href = parsed.data.url;
      } else window.location.assign(parsed.data.url);
    } catch (err) {
      tab?.close();
      showToast.error(detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || tDraft("error"));
    }
  };

  if (producer.status === "approved" && producer.slug) {
    return (
      <Link href={`/${producer.slug}`} target="_blank" className={LOOK}>
        {t("view")}
      </Link>
    );
  }
  if (producer.status === "draft" && producer.has_owner === false) {
    return (
      <Pressable onClick={openPreview} className={LOOK}>
        {t("view")}
      </Pressable>
    );
  }
  return null;
}
