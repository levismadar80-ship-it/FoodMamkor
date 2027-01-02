// @ts-check
"use client";

/**
 * Module:   admin/testimonials/page
 * Purpose:  The admin's queue of customer-praise screenshots: per business,
 *           each screenshot waiting, approve or reject. An approved one shows
 *           on the business page under «עליי» (MEH-4271). The second view,
 *           «מופיעים בדפים», lists the live ones so she can take one down.
 * Touches:  GET /admin/testimonials?status=pending|approved (read);
 *           PUT /admin/producers/{id}/testimonials/{tid} (write — the ONLY
 *           path that makes a screenshot public).
 * Does NOT: upload or delete (the owner does, TestimonialsCard.jsx), or touch
 *           reviews and the rating — a screenshot is never a review.
 * Related:  app/[locale]/admin/name-change-requests/page.js (the queue idiom
 *           this mirrors: drop a decided item, toast);
 *           backend/app/routers/testimonials.py (admin_router).
 * History:  MEH-4271 (creation, chunk 4).
 */

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import { AdminTestimonialQueueSchema } from "@/lib/api-responses-admin";
import { SkeletonList } from "@/components/Skeleton";
import AdminLoadError from "@/components/admin/AdminLoadError";
import ActionRow from "@/components/ui/ActionRow";
import { surfaceLook } from "@/components/ui/surface-look";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import Link from "@/components/ui/Link";
import PageTitle from "@/components/ui/PageTitle";
import { AdminPagedList } from "@/components/admin/AdminPaged";
import PillChoice from "@/components/ui/PillChoice";
import AdminEmpty from "@/components/admin/AdminEmpty";
import { optimizeCloudinary } from "@/lib/cloudinary"; // MEH-4190

/** @typedef {{ id: string, url: string }} QueueShot */
/** @typedef {{ producer_id: string, producer_name: string, items: QueueShot[] }} Row */
/** @typedef {"pending" | "approved"} View */

/** @param {{ shot: QueueShot, busy: boolean, live: boolean, onDecide: (status: "approved" | "rejected") => void }} props */
function ShotTile({ shot, busy, live, onDecide }) {
  const t = useTranslations("admin.testimonials");
  const tName = useTranslations("admin.name_change_requests");
  return (
    <li className="w-40 shrink-0 space-y-2" data-testid="testimonial-queue-shot">
      {/* The admin must read the screenshot at full size to see a name or a face. */}
      <Link href={shot.url} variant="muted" target="_blank" rel="noopener noreferrer" aria-label={t("open_full")} className="block rounded-md">
        {/* eslint-disable-next-line @next/next/no-img-element -- an admin preview Cloudinary already sized; next/image would resize it a second time */}
        <img src={optimizeCloudinary(shot.url, { width: 320 })} alt="" className={`${surfaceLook("white", "row")} w-40 h-56 object-contain`} />
      </Link>
      {live ? (
        <Button type="button" variant="outlined" size="sm" busy={busy} onClick={() => onDecide("rejected")} data-testid="testimonial-take-down">
          {t("take_down")}
        </Button>
      ) : (
        <ActionRow>
          <Button type="button" variant="primary" size="sm" busy={busy} onClick={() => onDecide("approved")} data-testid="testimonial-approve">
            {tName("approve")}
          </Button>
          <Button type="button" variant="outlined" size="sm" busy={busy} onClick={() => onDecide("rejected")} data-testid="testimonial-reject">
            {tName("reject")}
          </Button>
        </ActionRow>
      )}
    </li>
  );
}

export default function AdminTestimonialsPage() {
  const t = useTranslations("admin.testimonials");
  const tc = useTranslations("admin");
  const [view, setView] = useState(/** @type {View} */ ("pending"));
  const [rows, setRows] = useState(/** @type {Row[] | null} */ (null));
  const [busyId, setBusyId] = useState(/** @type {string | null} */ (null));
  const live = view === "approved";
  // The view whose read failed, and how many times the admin asked again.
  const [failedView, setFailedView] = useState(/** @type {View | null} */ (null));
  const [attempt, setAttempt] = useState(0);
  const loadFailed = failedView === view;

  useEffect(() => {
    let cancelled = false; // the other view's late answer is not this view's
    api
      .get("/admin/testimonials", { params: { status: view } })
      .then((r) => {
        const parsed = AdminTestimonialQueueSchema.safeParse(r.data); // rule 19
        if (!parsed.success) throw new Error("bad testimonial queue payload");
        if (!cancelled) setRows(/** @type {Row[]} */ (parsed.data));
      })
      .catch(() => {
        if (!cancelled) setFailedView(view);
      });
    return () => {
      cancelled = true;
    };
  }, [view, attempt]);

  /** @param {string} producerId @param {string} shotId @param {"approved" | "rejected"} status */
  const decide = async (producerId, shotId, status) => {
    setBusyId(shotId);
    try {
      await api.put(`/admin/producers/${producerId}/testimonials/${shotId}`, { status });
      // Drop the decided screenshot, and the business once nothing waits.
      setRows((prev) =>
        (prev || [])
          .map((r) => (r.producer_id === producerId ? { ...r, items: r.items.filter((s) => s.id !== shotId) } : r))
          .filter((r) => r.items.length > 0),
      );
      const toast = { approved: "approved_toast", rejected: live ? "taken_down_toast" : "rejected_toast" }[status];
      showToast.success(t(toast));
    } catch {
      showToast.error(t("update_error"));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6" dir="rtl">
      <div>
        <PageTitle kind="tool">{tc("layout.nav.testimonials")}</PageTitle>
        {rows && !live && <p className="text-muted text-sm mt-1">{t("subtitle", { count: rows.length })}</p>}
        <p className="text-sm mt-1">{t("hint")}</p>
      </div>
      <PillChoice
        label={t("view_label")}
        hideLabel
        value={view}
        onChange={(v) => {
          if (v === view) return; // nothing would load again
          setRows(null); // skeleton until the other view loads
          setFailedView(null);
          setView(/** @type {View} */ (v));
        }}
        testId="testimonial-view"
        options={[
          { value: "pending", label: t("view_pending") },
          { value: "approved", label: t("view_approved") },
        ]}
      />

      {loadFailed && (
        <AdminLoadError
          testId="testimonial-queue-error"
          message={t("load_error")}
          onRetry={() => {
            setFailedView(null);
            setAttempt((n) => n + 1);
          }}
        />
      )}
      {!rows && !loadFailed && <SkeletonList count={3} label={tc("common.loading_f")} />}
      {rows && rows.length === 0 && (
        <AdminEmpty testId="testimonial-queue-empty">
          {live ? t("empty_approved") : t("empty")}
        </AdminEmpty>
      )}

      <AdminPagedList rows={rows ?? []} resetKey={view} className="space-y-6">
        {(shown) =>
          shown.map((r) => (
            <Card as="section" padding="lg" key={r.producer_id} className="space-y-3" data-testid="testimonial-queue-row">
              <Link href={`/admin/producers/${r.producer_id}/edit`} className="tap-area font-semibold">
                {r.producer_name}
              </Link>
              <ul className="flex gap-4 overflow-x-auto pb-2">
                {r.items.map((s) => (
                  <ShotTile key={s.id} shot={s} busy={busyId === s.id} live={live} onDecide={(status) => decide(r.producer_id, s.id, status)} />
                ))}
              </ul>
            </Card>
          ))
        }
      </AdminPagedList>
    </div>
  );
}
