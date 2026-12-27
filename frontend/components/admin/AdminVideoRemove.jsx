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

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import { useFocusWhenLost } from "@/lib/use-focus-when-lost";
import VideoLine from "@/components/VideoLine";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";

/** @param {{ producerId: string | null, video?: { url: string } | null }} props */
export default function AdminVideoRemove({ producerId, video = null }) {
  const t = useTranslations("admin.producers.video");
  // The owner's card says the same three button names (AdminLogoField shares its
  // strings the same way).
  const tCard = useTranslations("dashboard.producer.video");
  const [step, setStep] = useState(/** @type {"idle" | "confirm" | "removed"} */ ("idle"));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const box = useRef(/** @type {HTMLDivElement | null} */ (null));
  const focusNext = useFocusWhenLost(box);

  /** @param {"idle" | "confirm" | "removed"} next @param {string} focus */
  const go = (next, focus) => {
    focusNext(focus);
    setStep(next);
  };

  if (!video || !producerId) return null;

  const remove = async () => {
    setBusy(true);
    setError("");
    try {
      await api.delete(`/admin/producers/${producerId}/video`);
      go("removed", "done");
    } catch (error_) {
      setError(detailToMessage(error_?.response?.data?.detail) || t("error"));
      go("idle", "open");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div ref={box} className="mt-4 pt-4 border-t border-border space-y-2" data-testid="admin-video-remove">
      {step !== "removed" && <VideoLine video={video} label={t("label")} />}
      {step === "idle" && (
        <Button type="button" variant="outlined" size="sm" onClick={() => { setError(""); go("confirm", "cancel"); }} data-focus="open" data-testid="admin-video-remove-open">
          {tCard("remove")}
        </Button>
      )}
      {step === "confirm" && (
        <div className="space-y-2">
          <p className="text-sm">{t("confirm")}</p>
          <ActionRow>
            <Button type="button" variant="danger" size="sm" onClick={remove} busy={busy} data-testid="admin-video-remove-yes">
              {tCard("remove_yes")}
            </Button>
            <Button type="button" variant="outlined" size="sm" onClick={() => go("idle", "open")} disabled={busy} data-focus="cancel">
              {tCard("remove_cancel")}
            </Button>
          </ActionRow>
        </div>
      )}
      {error && <InlineMessage data-testid="admin-video-remove-error">{error}</InlineMessage>}
      {step === "removed" && (
        <InlineMessage tone="success" tabIndex={-1} data-focus="done" data-testid="admin-video-removed">{t("removed")}</InlineMessage>
      )}
    </div>
  );
}
