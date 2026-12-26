// @ts-check
"use client";

import Dialog from "@/components/ui/Dialog";
import { useEffect, useRef, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import AdminReviewPhotos from "@/components/admin/AdminReviewPhotos"; // MEH-3034
import { formatEventDate } from "@/lib/format-date";
import { Eye, EyeSlash, Star, Trash } from "@phosphor-icons/react";
import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import InfoTooltip from "@/components/InfoTooltip";
import AdminLoadError from "@/components/admin/AdminLoadError";
import AdminPaged, { PagedRange } from "@/components/admin/AdminPaged";
import { useAdminList } from "@/lib/use-admin-list";
import { usePaged } from "@/lib/use-paged";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import AdminReviewReply from "@/components/admin/AdminReviewReply";
import Checkbox from "@/components/ui/Checkbox";
import PageTitle from "@/components/ui/PageTitle";
import Select from "@/components/ui/Select";
import Pressable from "@/components/ui/Pressable";
import { SkeletonTable } from "@/components/Skeleton";

/**
 * Admin moderation page for producer reviews (MEH-10).
 *
 * Backend endpoints:
 *   GET    /admin/reviews         — list all, newest first
 *   DELETE /reviews/:id           — reuses owner-or-admin handler
 *   PUT    /admin/reviews/:id/clear-reply — MEH-3259, via AdminReviewReply.
 *   PUT    /admin/reviews/:id/hide · /unhide — MEH-2360 buttons for the
 *          sticky hide from MEH-2348; the row flips in place, no reload.
 *          MEH-2381: a hidden row the author edited since carries
 *          `edited_after_hidden_at` → a tag, plus "keep hidden" (PUT /hide
 *          on the hidden row), which clears the tag without publishing.
 *
 * Filters: star filter (1–5) + free-text search over producer name,
 * user name, title, body + "only AI-flagged" (MEH-2349, client-side over
 * `ai_moderation_status`; the list endpoint already returns every row).
 * Delete is guarded by a modal confirm dialog (MEH-1040 — replaced the
 * native browser confirm, mirroring the MEH-1023 pattern); after deletion
 * the row is optimistically removed and the producer's avg_rating +
 * reviews_count are recomputed server-side by the existing handler.
 */
/**
 * MEH-1902: the review body was `line-clamp-3` with no way to read the rest.
 * Phase 0 confirmed the full text was reachable from nowhere on this page —
 * no row click, no `title` attribute, and the only dialog here is the delete
 * confirm, which renders the user and producer names and never the body. An
 * admin moderating a long review was deciding on a third of it.
 *
 * The affordance is measured, not assumed: only a body that ACTUALLY overflows
 * three lines gets a toggle, so short reviews keep the clean row they have now.
 * Measurement happens while clamped — once expanded, `scrollHeight` collapses
 * to `clientHeight` and would read as "no overflow", which is why the effect
 * bails when expanded and `overflows` stays latched.
 *
 * Known limit, stated rather than hidden: if the measurement is unavailable
 * (an element with no layout — jsdom, `display:none`), `overflows` stays false
 * and NO toggle renders. That degrades to today's behaviour rather than to a
 * broken control, but it is the "guard that consults its own subject" shape
 * from .claude/rules/testing.md, so the spec asserts the visible case directly
 * by stubbing the two metrics.
 */
function ReviewBody({ text, rowId, t }) {
  const bodyRef = useRef(null);
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const bodyId = `review-body-${rowId}`;

  useEffect(() => {
    const el = bodyRef.current;
    // Only meaningful while the clamp is on — see the note above.
    if (!el || expanded) return;
    setOverflows(el.scrollHeight > el.clientHeight);
  }, [text, expanded]);

  return (
    <>
      <div
        ref={bodyRef}
        id={bodyId}
        data-testid="review-body"
        className={`text-muted text-xs whitespace-pre-line${expanded ? "" : " line-clamp-3"}`}
      >
        {text}
      </div>
      {overflows && (
        <Pressable
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          aria-controls={bodyId}
          data-testid="review-body-toggle"
          className="mt-1 text-xs text-fg-muted underline underline-offset-2 hover:text-text transition-colors rounded focus-visible:ring-2 focus-visible:ring-primary"
        >
          {expanded ? t("reviews.collapse") : t("reviews.expand")}
        </Pressable>
      )}
    </>
  );
}

export default function AdminReviewsPage() {
  const t = useTranslations("admin");
  // MEH-848: shared generic error copy (collapsed from admin.reviews.delete_error).
  const tError = useTranslations("error");
  const locale = useLocale();
  // MEH-4467: the queue is a cached read (useAdminList), not a load() that an
  // effect calls; `update` for a row a write changed, `reload` after a write
  // whose answer is not the row. A retry after a failed read shows the
  // loading row again, as before.
  const list = useAdminList("/admin/reviews");
  const reviews = list.rows;
  const setReviews = list.update;
  const loading = list.loading || (Boolean(list.error) && list.validating);
  const [search, setSearch] = useState("");
  const [starFilter, setStarFilter] = useState("all");
  // MEH-2349: a FLAGGED review publishes like an approved one, so this filter
  // is how an admin finds the ones the AI asked a human to read.
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  // MEH-2360: ids of rows whose hide/unhide request is in flight. A Set, not
  // one id: with two rows pending, the first to settle must not re-enable the
  // second (its click-time `is_hidden` would then pick the wrong endpoint).
  const [togglingIds, setTogglingIds] = useState(() => new Set());
  // MEH-1040: full review row while a delete awaits confirmation; null otherwise.
  // Replaces the native browser confirm — the last admin surface with that pattern.
  const [confirmDelete, setConfirmDelete] = useState(null);
  // MEH-2096: an empty list on failure rendered the same "no reviews" row as a
  // genuinely empty moderation queue.
  const loadError = Boolean(list.error);
  const load = list.reload;

  // MEH-1040: open the confirm dialog; the DELETE call only fires from
  // confirmRemove. REUSES: frontend/app/[locale]/admin/content/page.js:116
  // (MEH-1023 Ch.B category-delete dialog — same lifecycle + a11y contract).
  const handleDelete = (review) => setConfirmDelete(review);

  const deleting = confirmDelete !== null && deletingId === confirmDelete.id;

  const confirmRemove = async () => {
    const review = confirmDelete;
    setDeletingId(review.id);
    try {
      await api.delete(`/reviews/${review.id}`);
      setReviews((prev) => prev.filter((r) => r.id !== review.id));
      showToast.success(t("reviews.deleted_toast"));
      setConfirmDelete(null); // close only on success
    } catch {
      // Keep the dialog open on failure so the admin can retry or cancel.
      showToast.error(tError("generic"));
    } finally {
      setDeletingId(null);
    }
  };

  // MEH-2360: the row only flips after the server confirms, so a failed
  // request leaves the admin looking at the real state. A 404 means the review
  // was deleted elsewhere (another tab, or its author): drop the row and show
  // the backend's message instead of the generic error.
  // `hide` is explicit, not !is_hidden: MEH-2381's "keep hidden" sends a
  // hide for a row that is already hidden, with `seen` = the edit it showed.
  /**
   * @param {{ id: number | string }} review
   * @param {{ hide: boolean, seen?: string | null }} change
   * @returns {Promise<boolean>} whether the toggle went through
   */
  const setHidden = async (review, { hide, seen }) => {
    // MEH-2389: the button is aria-disabled, not disabled, while in flight —
    // a disabled button drops keyboard focus to <body>. So the guard is here.
    if (togglingIds.has(review.id)) return false;
    setTogglingIds((prev) => new Set(prev).add(review.id));
    try {
      // MEH-4467: an unhide always says what it saw, "no edit" included, so a
      // text edited after this page loaded is not published unread.
      const query = seen || !hide ? `?seen=${encodeURIComponent(seen ?? "")}` : "";
      await api.put(`/admin/reviews/${review.id}/${hide ? "hide" : "unhide"}${query}`);
      // MEH-2381: both endpoints clear edited_after_hidden_at server-side.
      setReviews((prev) =>
        prev.map((item) =>
          item.id === review.id
            ? { ...item, is_hidden: hide, edited_after_hidden_at: null }
            : item,
        ),
      );
      showToast.success(t(hide ? "reviews.hidden_toast" : "reviews.unhidden_toast"));
      return true;
    } catch (err) {
      // "Deleted elsewhere" = the handler's own 404, identified by its `code`
      // (reviews.py _ADMIN_REVIEW_NOT_FOUND, MEH-2389). A route-miss or proxy
      // 404, a 429 or a 5xx carries no such code, so all of those get the
      // generic copy and keep the row.
      const detail = err?.response?.data?.detail;
      const gone = err?.response?.status === 404 && detail?.code === "review_not_found";
      if (gone) {
        setReviews((prev) => prev.filter((item) => item.id !== review.id));
        setConfirmDelete((open) => (open?.id === review.id ? null : open));
      }
      // MEH-2381: the author edited again after this page loaded — reload so
      // the admin reads the new text before clearing the tag, and say why.
      const changed = detail?.code === "review_changed";
      if (changed) load();
      showToast.error((gone || changed) && detail.message ? detail.message : tError("generic"));
      return false;
    } finally {
      setTogglingIds((prev) => {
        const next = new Set(prev);
        next.delete(review.id);
        return next;
      });
    }
  };

  // MEH-2381: "keep hidden" removes itself on success, so focus moves to the
  // row's unhide button (already rendered) instead of dropping to <body>
  // (cf. MEH-2389).
  const keepHidden = async (review) => {
    if (!(await setHidden(review, { hide: true, seen: review.edited_after_hidden_at }))) return;
    const toggle = /** @type {HTMLElement | null} */ (document.querySelector(`[data-toggle-for="${review.id}"]`));
    toggle?.focus();
  };

  const filtered = reviews.filter((r) => {
    if (starFilter !== "all" && r.stars !== Number(starFilter)) return false;
    // MEH-3259: a flagged owner reply counts too.
    if (
      flaggedOnly &&
      r.ai_moderation_status !== "FLAGGED" &&
      r.reply_ai_moderation_status !== "FLAGGED"
    ) return false;
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      (r.producer_name || "").toLowerCase().includes(q) ||
      (r.user_name || "").toLowerCase().includes(q) ||
      (r.user_email || "").toLowerCase().includes(q) ||
      (r.title || "").toLowerCase().includes(q) ||
      (r.body || "").toLowerCase().includes(q)
    );
  });
  const paging = usePaged(filtered, `${starFilter}|${flaggedOnly}|${search}`);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <PageTitle kind="tool">
          {t("reviews.title")}
          <InfoTooltip
            content={t("reviews.tooltip")}
            label={t("reviews.tooltip_label")}
            position="bottom"
          />
        </PageTitle>
        <span className="text-sm text-muted" aria-live="polite" data-testid="reviews-count">
          {!loading && !loadError && (paging.totalPages > 1 ? (
            <PagedRange paging={paging} />
          ) : (
            t("reviews.count", { filtered: filtered.length, total: reviews.length })
          ))}
        </span>
      </div>

      <div className="flex flex-col md:flex-row gap-3">
        <Input inline size="md"
          placeholder={t("reviews.search_placeholder")}
          aria-label={t("reviews.search_placeholder")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="flex-1"
        />
        <Select inline size="sm"
          value={starFilter}
          onChange={(e) => setStarFilter(e.target.value)}
          aria-label={t("reviews.filter_aria")}
        >
          <option value="all">{t("reviews.all_ratings")}</option>
          {/* MEH-1472: ⭐ emoji → ★ typographic star (U+2605) — the repo's
              rating glyph (ProducerCard/MapProducerCard); SVG can't live in
              an <option>. */}
          <option value="1">★ 1</option>
          <option value="2">★ 2</option>
          <option value="3">★ 3</option>
          <option value="4">★ 4</option>
          <option value="5">★ 5</option>
        </Select>
        <Checkbox
          className="inline-flex items-center gap-2 text-sm text-muted whitespace-nowrap"
          checked={flaggedOnly}
          onChange={(e) => setFlaggedOnly(e.target.checked)}
          data-testid="review-ai-flag-filter"
        >
          {t("reviews.ai_flagged_only")}
        </Checkbox>
      </div>

      <AdminPaged
        paging={paging}
        showRange={false}
        className="bg-surface border border-border rounded-md overflow-hidden"
      >
        <div className="overflow-x-auto">
          {/* MEH-2426: one card per row below md (globals.css .table-stack). */}
          <table className="table-stack--compact w-full text-sm">
            <thead className="bg-background">
              <tr>
                <th className="text-start px-4 py-3 font-medium text-muted">{t("reviews.columns.producer")}</th>
                <th className="text-start px-4 py-3 font-medium text-muted">{t("reviews.columns.user")}</th>
                <th className="text-start px-4 py-3 font-medium text-muted">{t("reviews.columns.rating")}</th>
                <th className="text-start px-4 py-3 font-medium text-muted">{t("reviews.columns.content")}</th>
                <th className="text-start px-4 py-3 font-medium text-muted">{t("reviews.columns.date")}</th>
                <th className="text-start px-4 py-3 font-medium text-muted">{t("reviews.columns.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={6} className="py-2">
                    <SkeletonTable rowsOnly rows={5} cols={6} label={t("reviews.loading")} />
                  </td>
                </tr>
              )}
              {!loading && loadError && (
                <tr>
                  <td colSpan={6} className="py-6">
                    <AdminLoadError onRetry={load} testId="admin-reviews-load-error" />
                  </td>
                </tr>
              )}
              {!loading && !loadError && filtered.length === 0 && (
                <tr>
                  <td colSpan={6} className="text-center py-8 text-muted">
                    {t("reviews.empty")}
                  </td>
                </tr>
              )}
              {!loading &&
                paging.rows.map((r) => (
                  <tr key={r.id} className="border-t align-top">
                    <td className="px-4 py-3 font-medium" data-cell="primary">{r.producer_name || "—"}</td>
                    <td className="px-4 py-3 text-muted" data-label={t("reviews.columns.user")} data-line="full">
                      {/* A phone: name and email on one line, a long address whole on its own. */}
                      <div className="max-md:flex max-md:flex-wrap max-md:items-baseline max-md:gap-x-2">
                        <div className="min-w-0 [overflow-wrap:anywhere]">{r.user_name || "—"}</div>
                        {r.user_email && (
                          <div dir="ltr" className="min-w-0 text-xs text-muted text-end [overflow-wrap:anywhere]">
                            {r.user_email}
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3" data-label={t("reviews.columns.rating")} data-line="first">
                      <span
                        className="inline-flex items-center gap-1"
                        aria-label={t("reviews.stars_aria", { stars: r.stars })}
                      >
                        <Star size={14} weight="fill" className="text-warning-500" />
                        {r.stars}
                      </span>
                    </td>
                    <td className="px-4 py-3 md:max-w-md" data-label={t("reviews.columns.content")} data-line="full">
                      {r.is_hidden && (
                        <span
                          data-testid="review-hidden-tag"
                          className="inline-block mb-1 me-1 px-2 py-0.5 rounded-full text-xs bg-surface border border-border text-fg-muted"
                        >
                          {t("reviews.hidden")}
                        </span>
                      )}
                      {r.is_hidden && r.edited_after_hidden_at && (
                        <span
                          data-testid="review-edited-after-hidden-tag"
                          className="inline-block mb-1 me-1 px-2 py-0.5 rounded-full text-xs bg-accent/10 border border-accent/30 text-gold-deep"
                        >
                          {t("reviews.edited_after_hidden")}
                        </span>
                      )}
                      {/* MEH-3258: a conflict review is left out of the public
                          list and the rating; the admin still sees why. */}
                      {r.conflict && (
                        <span
                          data-testid="review-conflict-tag"
                          className="inline-block mb-1 me-1 px-2 py-0.5 rounded-full text-xs bg-surface border border-border text-fg-muted"
                        >
                          {t(r.conflict === "owner" ? "reviews.conflict_owner" : "reviews.conflict_competitor")}
                        </span>
                      )}
                      {r.ai_moderation_status === "FLAGGED" && (
                        <span
                          data-testid="review-ai-flag"
                          className="inline-block mb-1 px-2 py-0.5 rounded-full text-xs bg-warning-100 text-warning-800"
                        >
                          {t("reviews.ai_flagged")}
                        </span>
                      )}
                      {r.title && (
                        <div className="font-medium">{r.title}</div>
                      )}
                      {r.body && <ReviewBody text={r.body} rowId={r.id} t={t} />}
                      <AdminReviewPhotos
                        key={(r.photos || []).map((p) => p.id).join(",")}
                        photos={r.photos}
                      />
                      {!r.title && !r.body && !r.reply && !r.photos?.length && (
                        <span className="text-muted opacity-60">—</span>
                      )}
                      <AdminReviewReply
                        review={r}
                        onRemoved={(id) =>
                          setReviews((prev) =>
                            prev.map((item) =>
                              item.id === id
                                ? { ...item, reply: null, reply_at: null, reply_ai_moderation_status: null }
                                : item,
                            ),
                          )
                        }
                      />
                    </td>
                    <td className="px-4 py-3 text-muted text-xs" data-label={t("reviews.columns.date")} data-line="first">
                      {r.created_at
                        ? formatEventDate(r.created_at, locale, { day: "numeric", month: "numeric", year: "numeric" })
                        : "—"}
                    </td>
                    <td className="px-4 py-3" data-cell="actions" data-line="full">
                      <div className="flex flex-wrap md:flex-col items-start gap-2">
                        <Pressable
                          type="button"
                          data-toggle-for={r.id}
                          onClick={() => setHidden(r, { hide: !r.is_hidden, seen: r.is_hidden ? r.edited_after_hidden_at : null })}
                          aria-disabled={togglingIds.has(r.id)}
                          data-testid={r.is_hidden ? "review-unhide" : "review-hide"}
                          className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-lg text-fg-muted hover:bg-surface aria-disabled:opacity-50 aria-disabled:cursor-not-allowed focus-visible:ring-2 focus-visible:ring-primary min-h-touch md:min-h-8"
                          aria-label={t(r.is_hidden ? "reviews.unhide_aria" : "reviews.hide_aria", {
                            user: r.user_name || t("reviews.default_user"),
                          })}
                        >
                          {r.is_hidden ? <Eye size={14} /> : <EyeSlash size={14} />}
                          {t(r.is_hidden ? "reviews.unhide" : "reviews.hide")}
                        </Pressable>
                        {r.is_hidden && r.edited_after_hidden_at && (
                          <Pressable
                            type="button"
                            onClick={() => keepHidden(r)}
                            aria-disabled={togglingIds.has(r.id)}
                            data-testid="review-keep-hidden"
                            className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-lg text-fg-muted hover:bg-surface aria-disabled:opacity-50 aria-disabled:cursor-not-allowed focus-visible:ring-2 focus-visible:ring-primary min-h-touch md:min-h-8"
                          >
                            <EyeSlash size={14} />
                            {t("reviews.keep_hidden")}
                          </Pressable>
                        )}
                        <Pressable
                          type="button"
                          onClick={() => handleDelete(r)}
                          disabled={deletingId === r.id}
                          className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-lg text-danger-600 hover:bg-danger-50 disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-danger-400/40 min-h-touch md:min-h-8"
                          aria-label={t("reviews.delete_aria", { user: r.user_name || t("reviews.default_user") })}
                        >
                          <Trash size={14} />
                          {deletingId === r.id ? t("reviews.deleting") : t("reviews.delete")}
                        </Pressable>
                      </div>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </AdminPaged>

      {/* Confirmation modal — mirrors content/page.js category-delete dialog (MEH-1023 Ch.B) */}
      {confirmDelete && (
        <Dialog
          labelledBy="review-delete-title"
          size="sm"
          dismissible={!deleting}
          onClose={() => setConfirmDelete(null)}
          className="space-y-4"
        >
            <p id="review-delete-title" className="font-medium text-base">
              {t("reviews.confirm_delete", {
                user: confirmDelete.user_name || t("reviews.default_user"),
                producer: confirmDelete.producer_name || t("reviews.default_producer"),
              })}
            </p>
            <div className="flex gap-3 justify-start">
              <Button
                disabled={deleting}
                onClick={confirmRemove}
                variant="danger" size="sm"
              >
                {deleting ? t("reviews.deleting") : t("reviews.delete")}
              </Button>
              <Pressable data-autofocus
                disabled={deleting}
                onClick={() => setConfirmDelete(null)}
                className="min-h-touch md:min-h-0 px-4 py-2 rounded-full text-sm border border-border text-muted hover:bg-background-alt transition disabled:opacity-50"
              >
                {t("common.cancel")}
              </Pressable>
            </div>
        </Dialog>
      )}
    </div>
  );
}
