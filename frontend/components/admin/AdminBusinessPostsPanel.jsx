// @ts-check
"use client";

/**
 * Module:   AdminBusinessPostsPanel
 * Purpose:  On a business's admin edit page: the updates the business wrote
 *           that are live now («עדכונים מבית העסק», MEH-4569), each with an
 *           admin delete, asked once.
 * Touches:  GET /admin/producers/{id}/posts · DELETE
 *           /admin/producers/{id}/posts/{post_id}.
 * Does NOT: write or edit an update (the owner writes them on «עדכונים
 *           והטבות»), or list ones that already ended (the server keeps
 *           those only until the retention purge and no page shows them).
 * Related:  app/[locale]/producer/dashboard/offer/PostsCard.jsx (the owner's
 *           side) · backend/app/routers/producer_posts.py.
 * History:  MEH-4569 (creation, chunk 4).
 *
 * States: loading · load error · 0 live (empty line) · 1 / many (one row
 * each, newest first) — each row closed, or asking «למחוק?».
 */

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import api from "@/lib/api";
import { useUserApi } from "@/lib/use-api";
import { formatDate } from "@/lib/format-date";
import { parseNaiveUtc } from "@/lib/dates";
import { showToast } from "@/lib/toast";
import ListLoadError from "@/components/ui/ListLoadError";
import { surfaceLook } from "@/components/ui/surface-look";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import { optimizeCloudinary } from "@/lib/cloudinary"; // MEH-4190
import { SkeletonRows } from "@/components/Skeleton";

/** @param {{ producerId: string }} props */
export default function AdminBusinessPostsPanel({ producerId }) {
  const t = useTranslations("admin.business_posts");
  const tCommon = useTranslations("admin.common");
  // The same words as the page and the owner's card, reused (messages-hygiene).
  const tPublic = useTranslations("producer.detail.posts");
  const tOwner = useTranslations("producer.posts");
  const locale = useLocale();
  const { data, error, isLoading, mutate } = useUserApi(`/admin/producers/${producerId}/posts`);
  const [confirmId, setConfirmId] = useState(/** @type {string | null} */ (null));
  const [deletingId, setDeletingId] = useState(/** @type {string | null} */ (null));
  const posts = Array.isArray(data) ? data : [];

  const remove = async (/** @type {string} */ id) => {
    setDeletingId(id);
    try {
      await api.delete(`/admin/producers/${producerId}/posts/${id}`);
      showToast.success(t("deleted"));
      setConfirmId(null);
      await mutate();
    } catch {
      showToast.error(t("delete_error"));
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <Card as="section" padding="wide" className="my-6" data-testid="admin-business-posts">
      {/* Design sweep 21/12: the front-page heading size (32px) sat beside
          the 18px headings of every other panel on this admin screen. */}
      <Heading level={2} size={3} variant="sans" className="mb-2 text-primary">{tPublic("heading")}</Heading>
      <p className="text-sm text-text-muted mb-4">{t("intro")}</p>

      {isLoading && <SkeletonRows count={2} className="divide-y divide-border" label={tCommon("loading")} />}
      {error && !data && (
        <ListLoadError inline message={tOwner("load_error")} onRetry={() => mutate()} testId="admin-business-posts-load-error" />
      )}
      {!isLoading && !error && posts.length === 0 && (
        <p className="text-sm" data-testid="admin-business-posts-empty">
          {t("empty")}
        </p>
      )}

      {posts.length > 0 && (
        <ul className="divide-y divide-border" data-testid="admin-business-posts-list">
          {posts.map((p) => (
            <li key={p.id} className="py-3 flex flex-wrap items-start gap-3" data-testid="admin-business-post">
              {p.image_url && (
                /* eslint-disable-next-line @next/next/no-img-element -- admin chrome, 48px */
                <img src={optimizeCloudinary(p.image_url, { width: 320 })} alt="" className={`${surfaceLook("line", "row")} w-12 h-12 object-cover shrink-0`} />
              )}
              <div className="min-w-0 flex-1 basis-60">
                <p className="text-sm whitespace-pre-line break-words">{p.body}</p>
                <p className="text-xs text-text-muted mt-1">
                  {t("dates", {
                    from: formatDate(parseNaiveUtc(p.created_at), locale, "dayMonth"),
                    to: formatDate(parseNaiveUtc(p.expires_at), locale, "dayMonth"),
                  })}
                </p>
              </div>
              <div className="flex gap-2 ms-auto">
                {confirmId === p.id ? (
                  <ActionRow>
                    <Button
                      type="button"
                      variant="danger"
                      size="sm"
                      loading={deletingId === p.id}
                      onClick={() => remove(p.id)}
                      data-testid="admin-business-post-delete-confirm"
                    >
                      {tOwner("delete_confirm_cta")}
                    </Button>
                    <Button type="button" variant="outlined" size="sm" onClick={() => setConfirmId(null)}>
                      {tCommon("cancel")}
                    </Button>
                  </ActionRow>
                ) : (
                  <Button
                    type="button"
                    variant="outlined"
                    size="sm"
                    onClick={() => setConfirmId(p.id)}
                    data-testid="admin-business-post-delete"
                  >
                    {tCommon("delete")}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
