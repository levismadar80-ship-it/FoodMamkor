// @ts-check
"use client";

/**
 * Admin: «פוסטים לרשתות» — MEH-3327.
 *
 * The posts queued for Mehamakor's own Instagram and Facebook, one per newly
 * approved business that agreed (12:00 Israel time, one a day). Sapir
 * approves a queued post here (Sapir 16/12) and the site publishes it at its
 * slot through Meta; a post sent by hand is recorded with «סימון: עלה».
 * Reads GET /admin/social-posts?view=open|done; writes
 * POST /admin/social-posts/{id}/approve and /outcome. Table shape:
 * whatsapp-failures/page.jsx.
 */

import { serverTextLimit } from "@/lib/server-text-limit";
import { useEffect, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { formatEventDate } from "@/lib/format-date";
import api from "@/lib/api";
import { errorMessage } from "@/lib/errors";
import { showToast } from "@/lib/toast";
import { Link } from "@/i18n/navigation";
import { SkeletonList } from "@/components/Skeleton";
import Button from "@/components/ui/Button";
import ExternalLink from "@/components/ui/ExternalLink";
import Input from "@/components/ui/Input";
import PageTitle from "@/components/ui/PageTitle";
import AdminLoadError from "@/components/admin/AdminLoadError";
import { AdminPagedList } from "@/components/admin/AdminPaged";
import PillTabs, { pillPanelId, pillTabId } from "@/components/ui/PillTabs";
import Select from "@/components/ui/Select";
import SHARED from "@/lib/server-constants.json";
import { optimizeCloudinary } from "@/lib/cloudinary"; // MEH-4190

const TABS = "social-posts";

const STATUS_COLORS = {
  queued: "bg-warning-100 text-warning-800",
  published: "bg-green-100 text-green-700",
  failed: "bg-danger-100 text-danger-800",
};

/** @type {Intl.DateTimeFormatOptions} */
const WHEN = { day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" };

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
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={() => setKind("published")}>
          {t("social_posts.actions.published")}
        </Button>
        <Button type="button" variant="secondary" size="sm" onClick={() => setKind("failed")}>
          {t("social_posts.actions.failed")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => send({ status: "skipped" })}
        >
          {t("social_posts.actions.skipped")}
        </Button>
      </div>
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
      <div className="flex gap-2">
        <Button type="submit" variant="primary" size="sm" loading={busy} disabled={busy}>
          {t("common.save")}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setKind(null)}>
          {t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}

/** @param {{ row: any, onApproved: (row: any) => void }} props */
function ApproveButton({ row, onApproved }) {
  const t = useTranslations("admin");
  const tError = useTranslations("error");
  const [busy, setBusy] = useState(false);
  if (row.approved_at) {
    return (
      <p
        className={`text-xs font-medium ${row.publisher_on ? "text-green-700" : "text-danger-800"}`}
        data-testid="social-post-approved"
      >
        {t(row.publisher_on ? "social_posts.approved" : "social_posts.approved_off")}
      </p>
    );
  }
  return (
    <Button
      type="button"
      variant="primary"
      size="sm"
      loading={busy}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const r = await api.post(`/admin/social-posts/${row.id}/approve`);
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
  );
}

export default function AdminSocialPostsPage() {
  const t = useTranslations("admin");
  const locale = useLocale();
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
          <div className="bg-surface border border-border rounded-md p-8 text-center text-fg-muted">
            {t(`social_posts.empty_${view}`)}
          </div>
        )}
        {!loading && !loadFailed && rows.length > 0 && (
          <AdminPagedList rows={rows} resetKey={view}>
            {(shown) => (
              <div className="bg-surface border border-border rounded-md overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-background text-fg-muted text-xs">
                      <th className="px-5 py-2 text-start font-medium">{t("social_posts.columns.photo")}</th>
                      <th className="px-5 py-2 text-start font-medium">{t("social_posts.columns.business")}</th>
                      <th className="px-5 py-2 text-start font-medium">{t("social_posts.columns.when")}</th>
                      <th className="px-5 py-2 text-start font-medium">{t("social_posts.columns.caption")}</th>
                      <th className="px-5 py-2 text-start font-medium">{t("social_posts.columns.collab")}</th>
                      <th className="px-5 py-2 text-start font-medium">{t("social_posts.columns.status")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((row) => (
                      <tr key={row.id} className="border-t border-border align-top" data-testid="social-post-row">
                        <td className="px-5 py-3">
                          <ExternalLink href={row.image_url} newTab aria-label={t("social_posts.columns.photo")}>
                            {/* eslint-disable-next-line @next/next/no-img-element -- admin thumbnail of a Cloudinary-cropped URL */}
                            <img src={optimizeCloudinary(row.image_url, { width: 320 })} alt="" width={64} height={80} className="rounded object-cover" loading="lazy" />
                          </ExternalLink>
                        </td>
                        <td className="px-5 py-3" data-label={t("social_posts.columns.business")}>
                          {row.producer_id ? (
                            <Link className="tap-area text-primary underline" href={`/admin/producers/${row.producer_id}/edit`}>
                              {row.producer_name}
                            </Link>
                          ) : (
                            <span className="text-fg-muted">{t("social_posts.deleted_business")}</span>
                          )}
                        </td>
                        <td className="px-5 py-3 text-xs text-fg-muted" data-label={t("social_posts.columns.when")}>
                          {formatEventDate(row.published_at || row.scheduled_for, locale, WHEN)}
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
                          <span
                            className={`inline-block whitespace-nowrap text-xs font-medium px-2 py-0.5 rounded-full ${
                              STATUS_COLORS[row.status] || "bg-background-alt text-fg-muted"
                            }`}
                          >
                            {t(`social_posts.status.${row.status}`)}
                          </span>
                          {row.status === "published" && row.post_url && (
                            <ExternalLink className="tap-area block text-xs text-primary underline" href={row.post_url} newTab>
                              {t("social_posts.view_post")}
                            </ExternalLink>
                          )}
                          {row.status !== "queued" && row.error && (
                            <p className="text-xs text-fg-muted">{row.error}</p>
                          )}
                          {row.status === "queued" && <ApproveButton row={row} onApproved={onApproved} />}
                          {row.status === "queued" && <OutcomeForm row={row} onDone={onDone} />}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </AdminPagedList>
        )}
      </div>
    </div>
  );
}
