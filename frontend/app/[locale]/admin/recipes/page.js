// @ts-check
"use client";

import { useState } from "react";
import { Bread } from "@phosphor-icons/react";
import { useTranslations, useLocale } from "next-intl";
import { formatEventDate } from "@/lib/format-date";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import { showToast } from "@/lib/toast";
import { SkeletonTable } from "@/components/Skeleton";
import { AdminPagedList } from "@/components/admin/AdminPaged";
import AdminFeedbackModal from "@/components/admin/AdminFeedbackModal";
import AdminLoadError from "@/components/admin/AdminLoadError";
import PageTitle from "@/components/ui/PageTitle";
import { useAdminList } from "@/lib/use-admin-list";
import Pressable from "@/components/ui/Pressable";
import Button from "@/components/ui/Button";

/**
 * Admin recipes moderation queue (MEH-997 seed fix).
 *
 * REUSES: app/[locale]/admin/experiences/page.js — 1:1 mirror of the
 * experiences queue, adjusted to the recipes 4-state machine
 * (pending / needs_revision / approved / rejected — producer_recipes
 * moderation_status, NOT the experiences `status` field) and to the
 * admin_recipes.py endpoints that shipped in MEH-589 without a UI.
 */

// Tab values map to admin.recipes.tabs.* keys AND directly to the
// backend's `moderation_status` query param regex.
const TAB_VALUES = ["pending", "needs_revision", "approved", "rejected", "all"];

function shortDate(iso, locale) {
  if (!iso) return "—";
  return formatEventDate(iso, locale, { day: "2-digit", month: "2-digit", year: "2-digit" });
}

export default function AdminRecipesPage() {
  const t = useTranslations("admin");
  const locale = useLocale();
  const [tab, setTab] = useState("pending");
  // MEH-4467: the queue is a cached read (useAdminList), not a load() that
  // an effect calls; `reload` after a write.
  const list = useAdminList("/admin/recipes", { params: { moderation_status: tab } });
  const { rows } = list;
  // «נסו שוב» shows the loading rows; rows already on screen stay when a
  // later read fails, with the error above them.
  const loading = list.loading || (Boolean(list.error) && list.validating && rows.length === 0);
  const error = list.error
    ? detailToMessage(list.error.response?.data?.detail) || t("recipes.error_loading")
    : "";

  // Modal state for request-changes / reject
  const [modalRecipe, setModalRecipe] = useState(null);
  const [modalAction, setModalAction] = useState(null); // "changes" | "reject"
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);

  const load = list.reload;

  const approve = async (recipe) => {
    setBusy(true);
    try {
      await api.post(`/admin/recipes/${recipe.id}/approve`);
      showToast.success(t("recipes.approve_toast"), { icon: <Bread size={18} /> });
      load();
    } catch (e) {
      showToast.error(detailToMessage(e.response?.data?.detail) || t("recipes.approve_error"));
    } finally {
      setBusy(false);
    }
  };

  const openModal = (recipe, action) => {
    setModalRecipe(recipe);
    setModalAction(action);
    setFeedback("");
  };

  const closeModal = () => {
    setModalRecipe(null);
    setModalAction(null);
    setFeedback("");
  };

  const submitModal = async () => {
    if (!modalRecipe || !modalAction) return;
    if (!feedback.trim()) {
      showToast.error(t("recipes.validate_feedback"));
      return;
    }
    setBusy(true);
    try {
      const endpoint =
        modalAction === "changes" ? "request-changes" : "reject";
      await api.post(`/admin/recipes/${modalRecipe.id}/${endpoint}`, {
        feedback: feedback.trim(),
      });
      showToast.success(
        modalAction === "changes" ? t("recipes.changes_toast") : t("recipes.reject_toast"),
      );
      closeModal();
      load();
    } catch (e) {
      showToast.error(detailToMessage(e.response?.data?.detail) || t("recipes.submit_error"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <PageTitle kind="tool" data-testid="admin-recipes-title">
            {t("recipes.title")}
          </PageTitle>
          <p className="text-fg-muted text-sm mt-1">
            {t("recipes.subtitle")}
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 overflow-x-auto">
        {TAB_VALUES.map((value) => (
          <Pressable
            key={value}
            data-testid={`admin-recipes-tab-${value}`}
            onClick={() => setTab(value)}
            className={`min-h-touch md:min-h-0 px-4 py-2 rounded-full text-sm whitespace-nowrap transition ${
              tab === value
                ? "bg-primary text-white"
                : "bg-surface border border-border text-text hover:bg-green-50"
            }`}
          >
            {t(`recipes.tabs.${value}`)}
          </Pressable>
        ))}
      </div>

      {list.error && !loading && (
        <AdminLoadError testId="admin-recipes-load-error" message={error} onRetry={() => load()} />
      )}

      {loading ? (
        <SkeletonTable rows={5} cols={5} label={t("common.loading_f")} />
      ) : rows.length === 0 ? (
        !list.error && (
          <div
            data-testid="admin-recipes-empty"
            className="bg-surface border border-border rounded-lg p-8 text-center text-fg-muted"
          >
            {t("recipes.empty")}
          </div>
        )
      ) : (
        // overflow-x-auto (never -hidden) keeps the actions reachable between
        // md and lg; below md the table is one card per row (MEH-2426,
        // globals.css .table-stack), so nothing scrolls sideways on a phone.
        <AdminPagedList rows={rows} resetKey={tab}>
          {(shown) => (
            <div className="bg-surface border border-border rounded-lg overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-green-50 text-fg-muted text-xs">
                  <tr>
                    <th className="text-start p-3 font-medium">{t("recipes.columns.title")}</th>
                    <th className="text-start p-3 font-medium">{t("recipes.columns.created")}</th>
                    <th className="text-start p-3 font-medium">{t("recipes.columns.published")}</th>
                    <th className="text-start p-3 font-medium">{t("recipes.columns.status")}</th>
                    <th className="text-start p-3 font-medium">{t("recipes.columns.actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((recipe) => (
                    <RecipeRow
                      key={recipe.id}
                      recipe={recipe}
                      busy={busy}
                      t={t}
                      locale={locale}
                      onApprove={approve}
                      onChanges={(row) => openModal(row, "changes")}
                      onReject={(row) => openModal(row, "reject")}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </AdminPagedList>
      )}

      {/* Feedback modal — MEH-3623: shared with the other admin queue */}
      {modalRecipe && (
        <AdminFeedbackModal
          ns="recipes"
          t={t}
          action={modalAction}
          itemLine={`"${modalRecipe.title}"`}
          feedback={feedback}
          onFeedback={setFeedback}
          busy={busy}
          onClose={closeModal}
          onSubmit={submitModal}
          testId="admin-recipes-feedback-modal"
        />
      )}
    </div>
  );
}

// moderation_status → badge tone. Mirrors the RecipeStatusBadge palette
// on the producer dashboard (pending=gray, needs_revision=yellow,
// approved=green, rejected=red).
const STATUS_BADGE = {
  pending: "bg-background-alt text-fg-muted",
  needs_revision: "bg-warning-100 text-warning-800",
  approved: "bg-green-50 text-primary",
  rejected: "bg-danger-50 text-danger-700",
};

function RecipeRow({ recipe, busy, t, locale, onApprove, onChanges, onReject }) {
  const [expanded, setExpanded] = useState(false);
  const status = recipe.moderation_status;

  return (
    <>
      <tr
        data-testid="admin-recipes-row"
        className="border-t border-border hover:bg-green-50/30"
      >
        <td className="p-3">
          <Pressable
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="min-h-touch md:min-h-8 font-medium text-text hover:text-primary text-start"
          >
            {recipe.title}
          </Pressable>
        </td>
        <td className="p-3 text-fg-muted" data-label={t("recipes.columns.created")}>{shortDate(recipe.created_at, locale)}</td>
        <td className="p-3 text-fg-muted" data-label={t("recipes.columns.published")}>
          {recipe.published ? t("recipes.published_yes") : t("recipes.published_no")}
        </td>
        <td className="p-3" data-label={t("recipes.columns.status")}>
          <span className={`text-xs px-2 py-1 rounded-full ${STATUS_BADGE[status] || STATUS_BADGE.pending}`}>
            {t(`recipes.status_labels.${status}`)}
          </span>
        </td>
        <td className="p-3" data-cell="actions">
          <div className="flex gap-1 flex-wrap">
            {status !== "approved" && (
              <Button variant="primary" size="sm"
                onClick={() => onApprove(recipe)}
                disabled={busy}
              >
                {t("recipes.actions.approve")}
              </Button>
            )}
            {status !== "needs_revision" && (
              <Pressable
                onClick={() => onChanges(recipe)}
                disabled={busy}
                className="bg-accent text-white px-3 py-1 rounded-full text-xs hover:opacity-90 disabled:opacity-50"
              >
                {t("recipes.actions.changes")}
              </Pressable>
            )}
            {status !== "rejected" && (
              <Button variant="danger" size="sm"
                onClick={() => onReject(recipe)}
                disabled={busy}
              >
                {t("recipes.actions.reject")}
              </Button>
            )}
          </div>
        </td>
      </tr>
      {expanded && (
        <tr className="bg-green-50/20 border-t border-border">
          <td colSpan={5} className="p-4">
            <div className="text-sm space-y-2 text-text">
              {recipe.description && (
                <p className="whitespace-pre-wrap">{recipe.description}</p>
              )}
              <p>
                <span className="font-medium">{t("recipes.ingredients_label")}</span>
              </p>
              <p className="whitespace-pre-wrap text-fg-muted">{recipe.ingredients}</p>
              <p>
                <span className="font-medium">{t("recipes.instructions_label")}</span>
              </p>
              <p className="whitespace-pre-wrap text-fg-muted">{recipe.instructions}</p>
              {recipe.moderation_notes && (
                <div className="mt-3 bg-surface border border-border rounded-md p-3">
                  <p className="font-medium text-xs mb-1">
                    {t("recipes.notes_label")}
                  </p>
                  <p className="text-xs text-fg-muted">{recipe.moderation_notes}</p>
                </div>
              )}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
