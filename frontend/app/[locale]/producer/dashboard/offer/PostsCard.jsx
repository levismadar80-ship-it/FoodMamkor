"use client";
// @ts-check

/**
 * Module:   producer/dashboard/offer/PostsCard
 * Purpose:  «עדכונים» — the owner writes a short update for her business page
 *           (text, an optional photo, how long it shows), sees the live ones
 *           and deletes one. Sits at the top of «עדכונים והטבות», above the
 *           offer (MEH-4569 option ג: one entry, like Google Business
 *           Profile's single «Add update» button).
 * Touches:  GET/POST /producers/me/posts, DELETE /producers/me/posts/{id},
 *           POST /upload/image (the photo, in the uploader's own folder).
 * Does NOT: edit a post (delete and write again, no PATCH by design — see
 *           backend/app/routers/producer_posts.py), moderate (the server does,
 *           a rejected text comes back as a 422 detail shown here), or render
 *           the public block (app/[locale]/producer/[id]/components/ProducerPosts.jsx).
 * Related:  ./page.js (renders it above OffersCard) · backend/app/limits.py
 *           MAX_LIVE_POSTS · backend/app/schemas/producer_posts.py
 *           POST_DURATION_DAYS.
 * History:  MEH-4569 (creation). MEH-4467 (who the alert reaches, and what it
 *           did, 30/12/2026; «מתי לפרסם?», the same day).
 */

import { useCallback, useEffect, useId, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Warning } from "@phosphor-icons/react";
import { Link } from "@/i18n/navigation";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import useImageUpload from "@/lib/image-upload";
import { formatDate } from "@/lib/format-date";
import { useIsraelToday } from "@/lib/use-israel-today";
import { addDays } from "@/lib/order-date";
import { israelWallClockToIso, parseNaiveUtc } from "@/lib/dates";
import Button from "@/components/ui/Button";
import DateTimeField from "@/components/ui/DateTimeField";
import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";
import PillChoice from "@/components/ui/PillChoice";
import Pressable from "@/components/ui/Pressable";
import Textarea from "@/components/ui/Textarea";
import { optimizeCloudinary } from "@/lib/cloudinary"; // MEH-4190
import SHARED from "@/lib/server-constants.json"; // MEH-4443
import { SkeletonRows } from "@/components/Skeleton";
import AlertReachLine from "@/components/producer/AlertReachLine";
import { invalidateApi } from "@/lib/use-api";

// The server's POST_MAX_CHARS (models/producer_posts.py) and MAX_LIVE_POSTS
// (limits.py), generated into server-constants.json (MEH-4443): the server
// enforces both; here they drive the counter and the full-list note.
const POST_MAX_CHARS = SHARED.post_max_chars;
const MAX_LIVE_POSTS = SHARED.max_live_posts;
// Mirrors POST_DURATION_DAYS: a closed list, so the form is three buttons and
// not a date picker (Sapir 10/12: «קל לכל בית עסק»).
const DURATIONS = /** @type {const} */ ([7, 30, 90]);
const DEFAULT_DAYS = 30;

/**
 * @typedef {{ id: string, body: string, image_url?: string | null, created_at: string, expires_at: string, publish_at?: string | null, alerted?: number | null, ordered_after?: number | null }} Post
 */

/**
 * «מתי לפרסם?»: now, or a day and an hour she chooses.
 * @param {{ later: boolean, setLater: (later: boolean) => void, at: string, setAt: (at: string) => void, missing: boolean, onTouched: () => void }} props
 */
function WhenToPublish({ later, setLater, at, setAt, missing, onTouched }) {
  const t = useTranslations("producer.posts");
  const today = useIsraelToday();
  return (
    <>
      <PillChoice
        label={t("when_label")}
        value={later ? "later" : "now"}
        options={[{ value: "now", label: t("when_now") }, { value: "later", label: t("when_later") }]}
        onChange={(v) => {
          setLater(v === "later");
          onTouched();
        }}
        testId="posts-when"
      />
      {later && (
        <div className="sm:max-w-md">
          <DateTimeField
            label={t("publish_at_label")}
            ariaLabel={t("publish_at_label")}
            value={at}
            onChange={(v) => {
              setAt(v);
              onTouched();
            }}
            required
            min={today}
            // The server counts to the minute, so its last day is only partly open.
            max={addDays(today, SHARED.post_max_ahead_days - 1)}
            helperText={t("publish_at_hint")}
            error={missing ? t("publish_at_missing") : undefined}
            testId="posts-publish-at"
          />
        </div>
      )}
    </>
  );
}

/** @param {{ approved: boolean, reportDirty?: (key: string, dirty: boolean) => void }} props */
export function PostsCard({ approved, reportDirty = () => {} }) {
  const t = useTranslations("producer.posts");
  // Shared words reused, not copied (messages-hygiene guard).
  const tDash = useTranslations("dashboard.producer");
  const tCancel = useTranslations("experiences.new");
  const locale = useLocale();
  const bodyId = useId();
  const [posts, setPosts] = useState(/** @type {Post[] | null} */ (null));
  const [loadError, setLoadError] = useState(false);
  const [body, setBody] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [days, setDays] = useState(DEFAULT_DAYS);
  const [publishing, setPublishing] = useState(false);
  // MEH-4467: "" is at once; a time she chose waits there, also when she goes
  // back to «עכשיו» and changes her mind again.
  const [later, setLater] = useState(false);
  const [publishAt, setPublishAt] = useState("");
  const [timeMissing, setTimeMissing] = useState(false);
  const [published, setPublished] = useState(/** @type {Post | null} */ (null));
  const [error, setError] = useState("");
  const [confirmId, setConfirmId] = useState(/** @type {string | null} */ (null));
  const [deletingId, setDeletingId] = useState(/** @type {string | null} */ (null));

  const load = useCallback(() => {
    setLoadError(false);
    api
      .get("/producers/me/posts")
      .then((r) => setPosts(Array.isArray(r.data) ? r.data : []))
      .catch(() => setLoadError(true));
  }, []);
  // The state updates happen after the network request resolves, not during render.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- async API load updates the posts and error states on completion
  useEffect(load, [load]);

  // A written but unpublished update counts as an unsaved edit (the page's
  // useUnsavedGuard asks before leaving).
  const dirty = body.trim() !== "" || imageUrl !== "";
  useEffect(() => {
    reportDirty("posts", dirty);
    return () => reportDirty("posts", false);
  }, [dirty, reportDirty]);

  // MEH-4467: the alerts go out after the answer, so a count read right away is
  // the one from before them. The line leaves with the published text and is
  // read again when the next update is started.
  const reachShown = !published || dirty;
  useEffect(() => {
    if (published) invalidateApi("/producers/me/alert-reach");
  }, [published]);

  const when = (/** @type {string} */ at) => formatDate(parseNaiveUtc(at), locale, "dateTime");
  const waiting = (posts || []).filter((p) => p.publish_at);
  const live = (posts || []).filter((p) => !p.publish_at);
  const full = (posts?.length ?? 0) >= MAX_LIVE_POSTS;
  const length = body.trim().length;
  const tooLong = length > POST_MAX_CHARS;

  const { uploading, pick } = useImageUpload({ words: { failed: t("upload_error") }, onError: (m) => setError(m ?? "") });
  const upload = (/** @type {any} */ e) => pick(e, setImageUrl);

  const publish = async () => {
    if (!length || tooLong || full) return;
    setPublished(null);
    if (later && !publishAt) {
      setError("");
      setTimeMissing(true);
      return;
    }
    setError("");
    setPublishing(true);
    try {
      const r = await api.post("/producers/me/posts", {
        body: body.trim(),
        image_url: imageUrl || null,
        days,
        ...(later && { publish_at: israelWallClockToIso(publishAt) }),
      });
      setPosts((list) => [r.data, ...(list || [])]);
      setBody("");
      setImageUrl("");
      setDays(DEFAULT_DAYS);
      setLater(false);
      setPublishAt("");
      setPublished(r.data);
    } catch (error_) {
      setError(detailToMessage(/** @type {any} */ (error_)?.response?.data?.detail) || t("publish_error"));
    } finally {
      setPublishing(false);
    }
  };

  const remove = async (/** @type {string} */ id) => {
    setError("");
    setPublished(null);
    setDeletingId(id);
    try {
      await api.delete(`/producers/me/posts/${id}`);
      setPosts((list) => (list || []).filter((p) => p.id !== id));
      setConfirmId(null);
    } catch (error_) {
      setError(detailToMessage(/** @type {any} */ (error_)?.response?.data?.detail) || t("delete_error"));
    } finally {
      setDeletingId(null);
    }
  };

  const item = (/** @type {Post} */ post) => (
    <li key={post.id} className="py-3 flex flex-wrap gap-3" data-testid="posts-item">
      {post.image_url && (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img src={optimizeCloudinary(post.image_url, { width: 320 })} alt="" className="w-12 h-12 rounded-md object-cover border border-border shrink-0" />
      )}
      <div className="min-w-0 flex-1 basis-32">
        <p className="text-sm whitespace-pre-line break-words">{post.body}</p>
        {post.publish_at && (
          <p className="text-xs font-medium text-text mt-1" data-testid="posts-item-waiting">
            {t("goes_up", { date: when(post.publish_at) })}
          </p>
        )}
        <p className="text-xs text-fg-muted mt-1">
          {t(post.publish_at ? "will_show_until" : "shown_until", { date: formatDate(parseNaiveUtc(post.expires_at), locale, "dayMonth") })}
        </p>
        {(post.alerted ?? 0) > 0 && (
          <p className="text-xs text-fg-muted mt-1" data-testid="posts-item-alerted">
            {t("alerted", { count: post.alerted ?? 0 })}
            {(post.ordered_after ?? 0) > 0 && ` ${t("ordered_after", { count: post.ordered_after ?? 0 })}`}
          </p>
        )}
      </div>
      <div className="ms-auto flex flex-col items-end gap-1">
        {confirmId === post.id ? (
          <>
            <Button
              variant="danger"
              size="sm"
              onClick={() => remove(post.id)}
              loading={deletingId === post.id}
              data-testid="posts-delete-confirm"
            >
              {t("delete_confirm_cta")}
            </Button>
            <Pressable
              type="button"
              onClick={() => setConfirmId(null)}
              className="text-xs text-fg-muted underline min-h-touch min-w-touch"
            >
              {tCancel("cancel")}
            </Pressable>
          </>
        ) : (
          <Pressable
            type="button"
            onClick={() => setConfirmId(post.id)}
            className="text-xs text-fg-muted hover:text-text underline min-h-touch min-w-touch"
            data-testid="posts-delete"
          >
            {tDash("manage_events.action_delete")}
          </Pressable>
        )}
      </div>
    </li>
  );

  return (
    <div className="space-y-4" data-testid="posts-card">
      <div>
        <Heading level={2} size={3} className="mb-1">{t("card_title")}</Heading>
        <p className="text-sm text-fg-muted">{t("intro")}</p>
        {!approved && (
          <p className="text-xs text-fg-muted mt-1" data-testid="posts-not-approved">
            {t("not_approved_note")}
          </p>
        )}
      </div>

      {full ? (
        <InlineMessage tone="info" data-testid="posts-full">
          {t("cap_reached", { max: MAX_LIVE_POSTS })}
        </InlineMessage>
      ) : (
        <div className="space-y-3">
          <div>
            <label htmlFor={bodyId} className="text-sm font-medium block mb-1.5">
              {t("body_label")}
            </label>
            <Textarea
              id={bodyId}
              rows={3}
              value={body}
              onChange={(e) => {
                setBody(e.target.value);
                setPublished(null);
              }}
              placeholder={t("body_placeholder")}
              data-testid="posts-body"
            />
            <p
              className={`text-xs mt-1 ${tooLong ? "text-error" : "text-fg-muted"}`}
              aria-live="polite"
              data-testid="posts-counter"
            >
              {t("counter", { count: length, max: POST_MAX_CHARS })}
            </p>
          </div>

          {/* The optional photo: upload saves nothing until «פרסום». */}
          <div className="flex items-center gap-3">
            {imageUrl && (
              /* raw img: an owner-uploaded preview that may be the local
                 /placeholder-image.png fallback; authenticated chrome, 64px. */
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={optimizeCloudinary(imageUrl, { width: 320 })}
                alt=""
                className="w-16 h-16 rounded-md object-cover border border-border"
                data-testid="posts-image-preview"
              />
            )}
            <label className="inline-flex items-center min-h-touch text-sm font-medium text-primary hover:text-primary-dark cursor-pointer transition">
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={upload}
                disabled={uploading || publishing}
                data-testid="posts-image-input"
              />
              <span aria-live="polite">
                {uploading ? tDash("images.uploading") : imageUrl ? tDash("owner_story.photo_replace_cta") : t("image_cta")}
              </span>
            </label>
            {imageUrl && !uploading && (
              <Pressable
                type="button"
                onClick={() => setImageUrl("")}
                className="text-xs text-fg-muted hover:text-text underline"
                data-testid="posts-image-remove"
              >
                {tDash("images.remove_aria")}
              </Pressable>
            )}
          </div>

          <PillChoice
            label={t("days_label")}
            value={String(days)}
            options={DURATIONS.map((d) => ({ value: String(d), label: t(`days_${d}`) }))}
            onChange={(v) => setDays(Number(v))}
            testId="posts-days"
          />

          <WhenToPublish later={later} setLater={setLater} at={publishAt} setAt={setPublishAt} missing={timeMissing}
            onTouched={() => {
              setTimeMissing(false);
              setError("");
            }} />

          {/* The vacation switch shows on the dashboard only once the business is
              approved, so the hint waits for approval too. */}
          {approved && (
            <p className="text-xs text-fg-muted" data-testid="posts-closed-hint">
              {t.rich("closed_hint", {
                hours: (chunks) => (
                  <Link href="/producer/dashboard/edit#special-hours" className="text-primary underline">
                    {chunks}
                  </Link>
                ),
                vacation: (chunks) => (
                  <Link href="/producer/dashboard#availability" className="text-primary underline">
                    {chunks}
                  </Link>
                ),
              })}
            </p>
          )}

          {/* Before approval nobody is alerted, and the note above says so. */}
          {approved && reachShown && !later && <AlertReachLine kind="post" />}

          <div className="flex items-center gap-3">
            <Button
              size="sm"
              onClick={publish}
              loading={publishing}
              disabled={!length || tooLong || uploading}
              data-testid="posts-publish"
            >
              {t(later ? "schedule_cta" : "publish_cta")}
            </Button>
          </div>
        </div>
      )}

      {/* Outside the full/not-full branch: the post that fills the list still
          gets its confirmation. */}
      {published && (
        <InlineMessage tone="success" size="xs" data-testid="posts-published">
          {published.publish_at ? t("scheduled", { date: when(published.publish_at) }) : t("published")}
        </InlineMessage>
      )}

      {error && (
        <InlineMessage size="xs" className="flex items-start gap-1.5" data-testid="posts-error">
          <Warning size={16} weight="fill" aria-hidden="true" className="shrink-0 mt-px" />
          {error}
        </InlineMessage>
      )}

      <div className="pt-2 border-t border-border">
        {(live.length > 0 || waiting.length === 0) && (
          <Heading level={3} size={4} className="mb-2">{t("list_heading")}</Heading>
        )}
        {loadError && (
          <div className="flex items-center gap-3" data-testid="posts-load-error">
            <p className="text-sm text-fg-muted">{t("load_error")}</p>
            <Button variant="outlined" size="sm" onClick={load}>
              {tDash("section_errors.retry_cta")}
            </Button>
          </div>
        )}
        {!loadError && posts === null && <SkeletonRows count={2} lines={2} label={t("loading")} />}
        {!loadError && posts?.length === 0 && (
          <p className="text-sm text-fg-muted" data-testid="posts-empty">
            {t("empty")}
          </p>
        )}
        {!loadError && live.length > 0 && (
          <ul className="divide-y divide-border" data-testid="posts-list">{live.map(item)}</ul>
        )}
        {/* MEH-4467: apart from the live ones, or a waiting update reads as one
            that customers already see. */}
        {!loadError && waiting.length > 0 && (
          <div className={live.length > 0 ? "pt-3 border-t border-border" : ""}>
            <Heading level={3} size={4} className="mb-2">{t("scheduled_heading")}</Heading>
            <ul className="divide-y divide-border" data-testid="posts-waiting-list">{waiting.map(item)}</ul>
          </div>
        )}
      </div>
    </div>
  );
}
