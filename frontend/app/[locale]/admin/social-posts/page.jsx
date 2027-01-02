// @ts-check
"use client";

/**
 * Admin: «פוסטים לרשתות» — MEH-3327.
 *
 * The posts queued for Mehamakor's own Instagram and Facebook, one per newly
 * approved business that agreed (12:00 Israel time, one a day). Sapir
 * approves a queued post here (Sapir 16/12) and the site publishes it at its
 * slot through Meta, and after it a story that tags the business (MEH-4467,
 * components/admin/PostStory.jsx); a post sent by hand is recorded with «סימון: עלה».
 * Reads GET /admin/social-posts?view=open|done; writes
 * POST /admin/social-posts/{id}/approve and /outcome. Table shape:
 * whatsapp-failures/page.jsx.
 */

import { serverTextLimit } from "@/lib/server-text-limit";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import api, { UPLOAD_TIMEOUT_MS } from "@/lib/api";
import { errorMessage } from "@/lib/errors";
import { showToast } from "@/lib/toast";
import { Link } from "@/i18n/navigation";
import { SkeletonList } from "@/components/Skeleton";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import ExternalLink from "@/components/ui/ExternalLink";
import Input from "@/components/ui/Input";
import PageTitle from "@/components/ui/PageTitle";
import AdminStamp from "@/components/admin/AdminStamp";
import AdminLoadError from "@/components/admin/AdminLoadError";
import { AdminPagedList } from "@/components/admin/AdminPaged";
import PillTabs, { pillPanelId, pillTabId } from "@/components/ui/PillTabs";
import Select from "@/components/ui/Select";
import SHARED from "@/lib/server-form-constants.json";
import { optimizeCloudinary } from "@/lib/cloudinary"; // MEH-4190
import DataTable from "@/components/ui/DataTable";
import StatePill from "@/components/ui/StatePill";
import AdminEmpty from "@/components/admin/AdminEmpty";
import PostStory, { usePostStory } from "@/components/admin/PostStory";
import { uiNames } from "@/components/ui/UiNames";

const TABS = "social-posts";

/** @type {Record<string, string>} */
const STATUS_TONE = {
  queued: "warning",
  published: "success",
  failed: "error",
};

/** @param {{ row: any, onDone: (row: any) => void }} props */
function OutcomeForm({ row, onDone }) {
  const t = useTranslations("admin");
  const tError = useTranslations("error");
  const [kind, setKind] = useState(/** @type {null | "published" | "failed"} */ (null));
  const [via, setVia] = useState("metricool");
  const [postUrl, setPostUrl] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const send = async (/** @type {object} */ body) => {
    setBusy(true);
    try {
      const r = await api.post(`/admin/social-posts/${row.id}/outcome`, body);
      showToast.success(t("common.saved_check"));
      onDone(r.data);
    } catch (err) {
      // The server's own words: a refused link or «כבר לא בתור» say why,
      // and a retry would not help. A 409 also takes the row off the list.
      showToast.error(errorMessage(err, tError));
      if (err?.response?.status === 409) onDone(row);
    } finally {
      setBusy(false);
    }
  };

  if (kind === null) {
    return (
      <ActionRow>
        <Button type="button" variant="secondary" size="sm" onClick={() => setKind("published")}>
          {t("social_posts.actions.published")}
        </Button>
        <Button type="button" variant="secondary" size="sm" onClick={() => setKind("failed")}>
          {t("social_posts.actions.failed")}
        </Button>
        <Button
          type="button"
          variant="outlined"
          size="sm"
          busy={busy}
          onClick={() => send({ status: "skipped" })}
        >
          {t("social_posts.actions.skipped")}
        </Button>
      </ActionRow>
    );
  }

  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        send(
          kind === "published"
            ? { status: "published", via, post_url: postUrl.trim() || null }
            : { status: "failed", error: error.trim() },
        );
      }}
    >
      {kind === "published" ? (
        <>
          <Select size="sm" label={t("social_posts.fields.via")} value={via} onChange={(e) => setVia(e.target.value)}>
            <option value="metricool">{t("social_posts.via.metricool")}</option>
            <option value="meta">{t("social_posts.via.meta")}</option>
          </Select>
          <Input
            size="sm"
            label={t("social_posts.fields.post_url")}
            dir="ltr"
            type="url"
            inputMode="url"
            placeholder="https://www.instagram.com/p/…"
            value={postUrl}
            onChange={(e) => setPostUrl(e.target.value)}
          />
        </>
      ) : (
        <Input
          size="sm"
          label={t("social_posts.fields.error")}
          required
          {...serverTextLimit(SHARED.field_max.SocialPostOutcomeIn.error)}
          value={error}
          onChange={(e) => setError(e.target.value)}
        />
      )}
      <ActionRow>
        <Button type="submit" variant="primary" size="sm" loading={busy} disabled={busy}>
          {t("common.save")}
        </Button>
        <Button type="button" variant="outlined" size="sm" onClick={() => setKind(null)}>
          {t("common.cancel")}
        </Button>
      </ActionRow>
    </form>
  );
}

/** @param {{ row: any, onApproved: (row: any) => void }} props */
function ApprovePost({ row, onApproved }) {
  const t = useTranslations("admin");
  const tError = useTranslations("error");
  const [busy, setBusy] = useState(false);
  const story = usePostStory(row);
  if (row.approved_at) {
    return (
      <>
        <p
          className={`text-xs font-medium ${row.publisher_on ? "text-green-700" : "text-danger-800"}`}
          data-testid="social-post-approved"
        >
          {uiNames(t(row.publisher_on ? "social_posts.approved" : "social_posts.approved_off"))}
        </p>
        <PostStory row={row} story={story} />
      </>
    );
  }
  return (
    <>
      <PostStory row={row} story={story} />
      <ActionRow data-testid="social-post-actions">
        <Button
          type="button"
          variant="primary"
          size="sm"
          busy={busy}
          disabled={story.status === "drawing"}
          onClick={async () => {
            setBusy(true);
            try {
              const r = await api.post(
                `/admin/social-posts/${row.id}/approve`,
                { story_image: story.image },
                { timeout: UPLOAD_TIMEOUT_MS }, // the story's picture is over 1 MB
              );
              showToast.success(t("common.saved_check"));
              onApproved(r.data);
            } catch (err) {
              showToast.error(errorMessage(err, tError));
            } finally {
              setBusy(false);
            }
          }}
        >
          {t("social_posts.actions.approve")}
        </Button>
        {(story.image || story.status === "drawing") && (
          <Button type="button" variant="outlined" size="sm" busy={busy} disabled={!story.image} onClick={story.next}>
            {t("social_posts.story.other_design")}
          </Button>
        )}
      </ActionRow>
    </>
  );
}

export default function AdminSocialPostsPage() {
  const t = useTranslations("admin");
  const [view, setView] = useState(/** @type {"open" | "done"} */ ("open"));
  const [rows, setRows] = useState(/** @type {any[]} */ ([]));
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0); // «נסו שוב» reads the same tab again

  useEffect(() => {
    let live = true;
    api
      .get("/admin/social-posts", { params: { view } })
      .then((res) => {
        if (!live) return;
        setRows(res.data);
        setLoadFailed(false);
      })
      .catch(() => live && setLoadFailed(true))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [view, attempt]);

  const pickView = (/** @type {string} */ next) => {
    if (next === view) return;
    setLoading(true);
    setView(next === "done" ? "done" : "open");
  };

  const onDone = (/** @type {any} */ updated) =>
    setRows((prev) => prev.filter((r) => r.id !== updated.id));
  const onApproved = (/** @type {any} */ updated) =>
    setRows((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));

  return (
    <div className="space-y-6" dir="rtl">
      <div>
        <PageTitle kind="tool">{t("layout.nav.social_posts")}</PageTitle>
        <p className="text-muted text-sm mt-1">{t("social_posts.subtitle")}</p>
      </div>

      <PillTabs
        label={t("layout.nav.social_posts")}
        idPrefix={TABS}
        tabs={[
          { value: "open", label: t("social_posts.tabs.open") },
          { value: "done", label: t("social_posts.tabs.done") },
        ]}
        value={view}
        onChange={pickView}
      />

      <div role="tabpanel" id={pillPanelId(TABS, view)} aria-labelledby={pillTabId(TABS, view)}>
        {loading && <SkeletonList count={3} label={t("common.loading_f")} />}
        {!loading && loadFailed && (
          <AdminLoadError
            testId="social-posts-load-error"
            message={t("social_posts.load_error")}
            onRetry={() => {
              setLoading(true);
              setAttempt((n) => n + 1);
            }}
          />
        )}
        {!loading && !loadFailed && rows.length === 0 && (
          <AdminEmpty>
            {t(`social_posts.empty_${view}`)}
          </AdminEmpty>
        )}
        {!loading && !loadFailed && rows.length > 0 && (
          <AdminPagedList rows={rows} resetKey={view}>
            {(shown) => (
              <DataTable
                columns={[
                  t("social_posts.columns.photo"),
                  t("social_posts.columns.business"),
                  t("social_posts.columns.when"),
                  t("social_posts.columns.caption"),
                  t("social_posts.columns.collab"),
                  t("social_posts.columns.status"),
                ]}
              >
                  <tbody>
                    {shown.map((row) => (
                      <tr key={row.id} className="align-top" data-testid="social-post-row">
                        <td className="px-5 py-3">
                          <ExternalLink href={row.image_url} newTab aria-label={t("social_posts.columns.photo")}>
                            {/* eslint-disable-next-line @next/next/no-img-element -- admin thumbnail of a Cloudinary-cropped URL */}
                            <img src={optimizeCloudinary(row.image_url, { width: 320 })} alt="" width={64} height={80} className="rounded object-cover" loading="lazy" />
                          </ExternalLink>
                        </td>
                        <td className="px-5 py-3" data-label={t("social_posts.columns.business")}>
                          {row.producer_id ? (
                            <Link className="tap-area text-primary text-link" href={`/admin/producers/${row.producer_id}/edit`}>
                              {row.producer_name}
                            </Link>
                          ) : (
                            <span className="text-fg-muted">{t("social_posts.deleted_business")}</span>
                          )}
                        </td>
                        <td className="px-5 py-3 text-xs text-fg-muted" data-label={t("social_posts.columns.when")}>
                          <AdminStamp value={row.published_at || row.scheduled_for} />
                        </td>
                        <td className="px-5 py-3 text-xs whitespace-pre-line" data-label={t("social_posts.columns.caption")}>
                          {row.caption}
                        </td>
                        <td className="px-5 py-3 text-xs" data-label={t("social_posts.columns.collab")}>
                          {row.collaborator ? (
                            <span dir="ltr">@{row.collaborator}</span>
                          ) : (
                            <span className="text-fg-muted">{t("social_posts.no_collab")}</span>
                          )}
                        </td>
                        <td className="px-5 py-3 space-y-2" data-label={t("social_posts.columns.status")}>
                          <StatePill inList tone={STATUS_TONE[row.status]}>{t(`social_posts.status.${row.status}`)}</StatePill>
                          {row.status === "published" && row.post_url && (
                            <ExternalLink className="tap-area block text-xs text-primary text-link" href={row.post_url} newTab>
                              {t("social_posts.view_post")}
                            </ExternalLink>
                          )}
                          {row.story_published_at && (
                            <p className="text-xs text-fg-muted">{t("social_posts.story.published")}</p>
                          )}
                          {row.status !== "queued" && row.error && (
                            <p className="text-xs text-fg-muted whitespace-pre-line">{row.error}</p>
                          )}
                          {row.status === "queued" && <ApprovePost row={row} onApproved={onApproved} />}
                          {row.status === "queued" && (
                            <div className="pt-3">
                              <OutcomeForm row={row} onDone={onDone} />
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
              </DataTable>
            )}
          </AdminPagedList>
        )}
      </div>
    </div>
  );
}
