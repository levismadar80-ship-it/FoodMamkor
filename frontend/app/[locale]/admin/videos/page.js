// @ts-check
"use client";

/**
 * Module:   admin/videos/page
 * Purpose:  The videos sent before 30/12/2026, when a new link stopped waiting
 *           for approval (Sapir). MEH-339: each business's waiting link beside
 *           the one on its page now, a player to check it plays, a short
 *           checklist, approve or reject with a reason.
 * Touches:  GET /admin/videos/pending; POST /admin/producers/{id}/video/approve
 *           and /reject. A YouTube video plays here from youtube-nocookie;
 *           Instagram and Facebook open in a new tab.
 * Does NOT: set a video directly (the owner sends the link), or check liveness
 *           (phase 2, not built).
 * Related:  app/[locale]/admin/name-change-requests/page.js (the queue idiom),
 *           backend/app/routers/producer_video.py.
 * History:  MEH-339 (creation, 04/12/2026).
 */

import { surfaceLook } from "@/components/ui/surface-look";
import { serverTextLimit } from "@/lib/server-text-limit";
import { useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { formatEventDate } from "@/lib/format-date";
import api from "@/lib/api";
import { useUserApi } from "@/lib/use-api";
import { PendingVideosSchema } from "@/lib/api-responses-admin";
import { showToast } from "@/lib/toast";
import { detailToMessage } from "@/lib/errors";
import { SkeletonList } from "@/components/Skeleton";
import ActionRow from "@/components/ui/ActionRow";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import Textarea from "@/components/ui/Textarea";
import { youtubeEmbedSrc } from "@/components/VideoChip";
import AdminLoadError from "@/components/admin/AdminLoadError";
import PageTitle from "@/components/ui/PageTitle";
import { AdminPagedList } from "@/components/admin/AdminPaged";
import SHARED from "@/lib/server-form-constants.json";
import AdminEmpty from "@/components/admin/AdminEmpty";
import { NEW_WINDOW_ID } from "@/components/ui/NewWindowHint";

/** @param {any} data */
function parseQueue(data) {
  const parsed = PendingVideosSchema.safeParse(data);
  return parsed.success ? parsed.data : [];
}

/** @param {{ video: any, title: string }} props */
function VideoPreview({ video, title }) {
  if (video.plays_in_page) {
    return (
      <div className={`aspect-video w-full max-w-md overflow-hidden ${surfaceLook("ink", "row")}`}>
        <iframe
          src={youtubeEmbedSrc(video.id, { autoplay: false })}
          title={title}
          className="w-full h-full"
          loading="lazy"
          referrerPolicy="strict-origin-when-cross-origin"
          allow="encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
        />
      </div>
    );
  }
  return (
    // eslint-disable-next-line design-system/no-html-anchor -- the business's Instagram / Facebook video, outside the site
    <a href={video.url} target="_blank" aria-describedby={NEW_WINDOW_ID} rel="noopener noreferrer" dir="ltr" className="inline-flex items-center min-h-touch text-primary text-link [overflow-wrap:anywhere] text-sm">
      {video.url}
    </a>
  );
}

/** @param {{ row: any, onDone: (id: string) => void }} props */
function VideoRow({ row, onDone }) {
  const t = useTranslations("admin.videos");
  const locale = useLocale();
  const [reason, setReason] = useState("");
  const [reasonMissing, setReasonMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const reasonId = `video-reject-reason-${row.producer_id}`;

  /** @param {"approve" | "reject"} action */
  const act = async (action) => {
    // The server takes three characters or more (VideoRejectIn.reason).
    if (action === "reject" && reason.trim().length < 3) {
      setReasonMissing(true);
      document.getElementById(reasonId)?.focus();
      return;
    }
    setBusy(true);
    try {
      // MEH-4251: name the video that was reviewed; the server answers 409
      // if the business swapped the link meanwhile.
      const reviewed = { provider: row.pending.provider, id: row.pending.id };
      await (action === "approve"
        ? api.post(`/admin/producers/${row.producer_id}/video/approve`, reviewed)
        : api.post(`/admin/producers/${row.producer_id}/video/reject`, { ...reviewed, reason: reason.trim() }));
      showToast.success(action === "approve" ? t("approved_toast") : t("rejected_toast"));
      onDone(row.producer_id);
    } catch (error_) {
      showToast.error(detailToMessage(error_?.response?.data?.detail) || t("update_error"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card padding="lg" className="space-y-4" data-testid="video-queue-row">
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <p className="font-bold">{row.producer_name}</p>
        {row.pending_at && <span className="text-xs text-fg-muted">{formatEventDate(row.pending_at, locale)}</span>}
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-1">
          <p className="text-sm font-semibold text-fg-muted">{t("new_label")}</p>
          <VideoPreview video={row.pending} title={t("player_title", { name: row.producer_name })} />
        </div>
        <div className="space-y-1">
          <p className="text-sm font-semibold text-fg-muted">{t("live_label")}</p>
          {row.live ? (
            // eslint-disable-next-line design-system/no-html-anchor -- the video on the page now, outside the site
            <a href={row.live.url} target="_blank" aria-describedby={NEW_WINDOW_ID} rel="noopener noreferrer" dir="ltr" className="inline-flex items-center min-h-touch text-primary text-link [overflow-wrap:anywhere] text-sm">
              {row.live.url}
            </a>
          ) : (
            <p className="text-sm text-fg-muted">{t("no_live")}</p>
          )}
        </div>
      </div>
      <Textarea
        id={reasonId}
        label={t("reason_label")}
        value={reason}
        onChange={(e) => {
          setReason(e.target.value);
          setReasonMissing(false);
        }}
        error={reasonMissing ? t("reason_missing") : undefined}
        rows={2}
        {...serverTextLimit(SHARED.field_max.VideoRejectIn.reason)}
      />
      <ActionRow>
        <Button size="sm" onClick={() => act("approve")} busy={busy} data-testid="video-approve">
          {t("approve")}
        </Button>
        <Button
          size="sm"
          variant="outlined"
          onClick={() => act("reject")}
          busy={busy}
          data-testid="video-reject"
        >
          {t("reject")}
        </Button>
      </ActionRow>
    </Card>
  );
}

export default function AdminVideosPage() {
  const t = useTranslations("admin.videos");
  const tc = useTranslations("admin");
  const { data, isLoading, error, mutate } = useUserApi("/admin/videos/pending", { transform: parseQueue, view: "admin-video-queue" });
  const rows = data ?? [];

  if (isLoading) return <SkeletonList count={3} label={tc("common.loading_f")} />;

  return (
    <div className="space-y-6">
      <div>
        <PageTitle kind="tool">{t("title")}</PageTitle>
        {!error && <p className="text-muted text-sm mt-1">{t("subtitle", { count: rows.length })}</p>}
      </div>
      {error && (
        <AdminLoadError testId="admin-videos-load-error" message={t("load_error")} onRetry={() => mutate()} />
      )}
      {!error && rows.length === 0 && (
        <AdminEmpty testId="video-queue-empty">
          {t("empty")}
        </AdminEmpty>
      )}
      {rows.length > 0 && (
        <ul className="text-sm list-disc ps-5 space-y-0.5" data-testid="video-checklist">
          <li>{t("check_owner")}</li>
          <li>{t("check_people")}</li>
          <li>{t("check_plays")}</li>
        </ul>
      )}
      <AdminPagedList rows={rows} className="space-y-6">
        {(shown) =>
          shown.map((row) => (
            <VideoRow
              key={row.producer_id}
              row={row}
              onDone={(id) => mutate(rows.filter((r) => r.producer_id !== id), { revalidate: false })}
            />
          ))
        }
      </AdminPagedList>
    </div>
  );
}
