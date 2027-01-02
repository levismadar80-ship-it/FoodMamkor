// @ts-check
"use client";

/**
 * Module:   AdminVideoRemove
 * Purpose:  On the admin producer form, under the photos: the video that is on
 *           the business's page now, and a button that takes it down at once.
 * Touches:  DELETE /admin/producers/{id}/video. It also deletes a link that
 *           waits for review (backend/app/routers/producer_video.py), and
 *           sends the business no message; the confirm line says both.
 * Does NOT: add or replace a video (the owner sends the link), or approve one
 *           (/admin/videos). Renders nothing when the page shows no video.
 * Related:  components/admin/ProducerForm.jsx ·
 *           app/[locale]/producer/dashboard/edit/cards/VideoCard.jsx (the
 *           owner's card)
 * History:  MEH-4856 (creation: the route had no screen, so an approved video
 *           could be taken down only by its owner).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import { useAskFirst } from "@/components/ui/use-ask-first";
import VideoLine from "@/components/VideoLine";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";

/** @param {{ producerId: string | null, video?: { url: string } | null }} props */
export default function AdminVideoRemove({ producerId, video = null }) {
  const t = useTranslations("admin.producers.video");
  // The owner's card says the same button names (AdminLogoField shares its
  // strings the same way).
  const tCard = useTranslations("dashboard.producer.video");
  const { ask, question } = useAskFirst();
  const [removed, setRemoved] = useState(false);
  const [error, setError] = useState("");

  if (!video || !producerId) return null;

  const remove = async () => {
    try {
      await api.delete(`/admin/producers/${producerId}/video`);
      setRemoved(true);
    } catch (error_) {
      setError(detailToMessage(error_?.response?.data?.detail) || t("error"));
    }
  };
  const askRemove = () => {
    setError("");
    ask({ title: t("confirm_title"), body: t("confirm"), confirm: tCard("remove_yes"), run: remove });
  };

  return (
    <section className="mt-4 pt-4 border-t border-border space-y-2" data-testid="admin-video-remove">
      {removed ? (
        <InlineMessage tone="success" data-testid="admin-video-removed">{t("removed")}</InlineMessage>
      ) : (
        <>
          <VideoLine video={video} label={t("label")} />
          <Button type="button" variant="outlined" size="sm" onClick={askRemove} data-testid="admin-video-remove-open">
            {tCard("remove")}
          </Button>
        </>
      )}
      {error && <InlineMessage data-testid="admin-video-remove-error">{error}</InlineMessage>}
      {question}
    </section>
  );
}
