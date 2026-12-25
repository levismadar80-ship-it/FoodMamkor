"use client";
// @ts-check

/**
 * Module:   producer/dashboard/edit/cards/VideoCard
 * Purpose:  The business's one video (MEH-339): paste a YouTube, Instagram or
 *           Facebook link, see whether it waits for review, is live, was not
 *           approved, or stopped working, and remove it.
 * Touches:  GET / PUT / DELETE /producers/me/video. A new link waits for the
 *           admin; the approved one stays on the page meanwhile.
 * Does NOT: upload a file (no free host allows video, MEH-339 research), or
 *           show the video itself (the public page's VideoChip does).
 * History:  MEH-339 (creation, 04/12/2026).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { useUserApi } from "@/lib/use-api";
import { detailToMessage } from "@/lib/errors";
import { OwnerVideoSchema } from "@/lib/api-responses";
import FieldHelpLabel from "@/components/FieldHelpLabel";
import Input from "@/components/ui/Input";
import Button from "@/components/ui/Button";
import ActionRow from "@/components/ui/ActionRow";
import InlineMessage from "@/components/ui/InlineMessage";
import ListLoadError from "@/components/ui/ListLoadError";
import { useMissingFields } from "@/lib/use-missing-fields";

/** @param {any} data */
function parseVideo(data) {
  const parsed = OwnerVideoSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}

/** @param {{ video: any, label: string }} props */
function VideoLine({ video, label }) {
  return (
    <p className="text-sm">
      <span className="font-medium">{label}: </span>
      {/* eslint-disable-next-line design-system/no-html-anchor -- the owner's own video, outside the site, in a new tab */}
      <a
        href={video.url}
        target="_blank"
        rel="noopener noreferrer"
        dir="ltr"
        className="text-primary underline [overflow-wrap:anywhere]"
      >
        {video.url}
      </a>
    </p>
  );
}

export function VideoCard() {
  const t = useTranslations("dashboard.producer.video");
  const { data, mutate, error: loadError, isLoading } = useUserApi("/producers/me/video", { transform: parseVideo, view: "owner-video-card" });
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  // MEH-4251: removing takes an approved video off the page and a new one
  // needs review again, so it asks once more before it acts.
  const [confirmRemove, setConfirmRemove] = useState(false);
  const tMissing = useTranslations("forms.missing");
  const missing = useMissingFields([{ id: "video-link", problem: !url.trim() && tMissing("video_link") }]);

  /** @param {() => Promise<any>} call @param {string} okText */
  const run = async (call, okText) => {
    setError("");
    setSaved("");
    setConfirmRemove(false);
    setBusy(true);
    try {
      const res = await call();
      await mutate(parseVideo(res.data), { revalidate: false });
      setUrl("");
      setSaved(okText);
    } catch (error_) {
      setError(detailToMessage(error_?.response?.data?.detail) || t("save_error"));
    } finally {
      setBusy(false);
    }
  };

  const submit = (e) => {
    e.preventDefault();
    if (missing.stop()) return;
    run(() => api.put("/producers/me/video", { url: url.trim() }), t("sent"));
  };
  const remove = () => run(() => api.delete("/producers/me/video"), t("removed"));

  const live = data?.live ?? null;
  const pending = data?.pending ?? null;
  const broken = live && data?.status === "broken";

  return (
    <div className="space-y-2 pt-4 mt-4 border-t border-border" data-testid="video-card" id="video">
      <div className="flex items-baseline gap-2">
        <span className="text-sm font-medium">{t("label")}</span>
        <span className="text-xs text-fg-muted">{t("where")}</span>
      </div>

      {isLoading && <div className="h-5" aria-hidden="true" data-testid="video-loading" />}
      {loadError && <ListLoadError inline message={t("load_error")} onRetry={() => mutate()} testId="video-load-error" />}

      {live && !broken && <VideoLine video={live} label={t("live_label")} />}
      {broken && (
        <InlineMessage size="xs" variant="box" data-testid="video-broken" className="p-2 rounded-md">
          {t("broken")}
        </InlineMessage>
      )}
      {pending && (
        <div data-testid="video-pending">
          <VideoLine video={pending} label={t("pending_label")} />
          <p className="text-xs text-fg-muted">{live && !broken ? t("pending_hint_with_live") : t("pending_hint")}</p>
        </div>
      )}
      {data?.rejection_reason && !pending && (
        <InlineMessage size="xs" variant="box" data-testid="video-rejected" className="p-2 rounded-md">
          {t("rejected", { reason: data.rejection_reason })}
        </InlineMessage>
      )}

      <form noValidate onSubmit={submit} className="space-y-2">
        <FieldHelpLabel
          htmlFor="video-link"
          label={live || pending ? t("replace_label") : t("input_label")}
          help={t("help")}
          testId="video-help"
        />
        <Input
          id="video-link"
          error={missing.of("video-link")}
          type="url"
          inputMode="url"
          dir="ltr"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://www.instagram.com/reel/…"
          helperText={t("hint")}
          disabled={busy}
          data-testid="video-input"
        />
        {/* MEH-4606: one width for every action; the remove confirm is its own row under the line that asks. */}
        <ActionRow>
          <Button type="submit" size="sm" loading={busy} data-testid="video-submit">
            {t("submit")}
          </Button>
          {(live || pending) && !confirmRemove && (
            <Button variant="ghost" size="sm" onClick={() => setConfirmRemove(true)} disabled={busy} data-testid="video-remove">
              {t("remove")}
            </Button>
          )}
        </ActionRow>
        {confirmRemove && (
          <div className="space-y-2">
            <p className="text-xs">{live ? t("remove_confirm_live") : t("remove_confirm")}</p>
            <ActionRow>
              <Button variant="danger" size="sm" onClick={remove} loading={busy} data-testid="video-remove-confirm">
                {t("remove_yes")}
              </Button>
              <Button variant="outlined" size="sm" onClick={() => setConfirmRemove(false)} disabled={busy}>
                {t("remove_cancel")}
              </Button>
            </ActionRow>
          </div>
        )}
      </form>
      <p className="text-xs text-fg-muted">{t("rights")}</p>
      {error && <InlineMessage size="xs">{error}</InlineMessage>}
      {saved && (
        <InlineMessage tone="success" size="xs">
          {saved}
        </InlineMessage>
      )}
    </div>
  );
}
