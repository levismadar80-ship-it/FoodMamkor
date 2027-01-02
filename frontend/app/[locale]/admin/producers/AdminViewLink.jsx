// @ts-check
"use client";

/**
 * Module:   AdminViewLink
 * Purpose:  «צפייה» on an admin list row, only where it opens a page: the public
 *           page of an approved business (a hidden test business: by id, for
 *           an admin only), or a preview link minted on the spot
 *           for a draft with no owner. Other rows have no page to show.
 * Touches:  POST /admin/producers/{id}/preview-link (drafts only).
 * Does NOT: decide who may see a preview; the server does (409 otherwise).
 * History:  MEH-4467 (the link opened a 404 on a business not yet approved).
 */
import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import { producerPath } from "@/lib/producer-path";
import { ProducerClaimLinkSchema } from "@/lib/api-responses-admin";
import { showToast } from "@/lib/toast";
import { useTestBusinessIds } from "@/lib/use-test-business-ids";
import Pressable from "@/components/ui/Pressable";
import { NEW_WINDOW_ID } from "@/components/ui/NewWindowHint";

const LOOK = "inline-flex items-center justify-center min-w-8 text-muted hover:text-primary text-xs";

/** @param {Window | null} tab @param {string} url */
function show(tab, url) {
  if (!tab) return globalThis.location.assign(url);
  tab.opener = null;
  tab.location.href = url;
}

/** @param {{ producer: { id: string, name?: string, slug?: string | null, status?: string, has_owner?: boolean | null } }} props */
export default function AdminViewLink({ producer }) {
  const tCommon = useTranslations("admin.common");
  const tDraft = useTranslations("admin.producers.draft_preview");

  // One link per row and visit: each mint counts against the hourly limit.
  const minted = useRef("");
  // A second press would open a second tab and mint a second link.
  const [busy, setBusy] = useState(false);
  // Until the list of hidden businesses is read, the address by id: it opens
  // for both kinds, and a hidden one has no page at its short address.
  const testIds = useTestBusinessIds();
  const byId = !testIds || testIds.has(String(producer.id));

  const words = <>{tCommon("view")}<span className="sr-only">: {producer.name}</span></>;

  const openPreview = async () => {
    // Opened during the tap: a tab opened after the request is blocked.
    const tab = globalThis.open("", "_blank");
    setBusy(true);
    try {
      if (minted.current) {
        show(tab, minted.current);
        return;
      }
      const response = await api.post(`/admin/producers/${producer.id}/preview-link`);
      const parsed = ProducerClaimLinkSchema.safeParse(response.data);
      if (!parsed.success) throw new Error("bad link");
      minted.current = parsed.data.url;
      show(tab, parsed.data.url);
    } catch (error) {
      tab?.close();
      showToast.error(detailToMessage(/** @type {any} */ (error)?.response?.data?.detail) || tDraft("error"));
    } finally {
      setBusy(false);
    }
  };

  if (producer.status === "approved" && producer.slug) {
    return (
      <Link href={byId ? `${producerPath({ id: producer.id })}?preview=1` : producerPath({ slug: producer.slug })} target="_blank" aria-describedby={NEW_WINDOW_ID} className={LOOK}>
        {words}
      </Link>
    );
  }
  if (producer.status === "draft" && producer.has_owner === false) {
    return (
      <Pressable busy={busy} onClick={openPreview} className={LOOK}>
        {words}
      </Pressable>
    );
  }
  return null;
}
