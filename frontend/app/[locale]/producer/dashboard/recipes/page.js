// @ts-check
"use client";

/**
 * Producer dashboard — recipes tab (MEH-590 chunk 3/4).
 *
 * List view + inline "Add new" toggle mirroring
 * frontend/app/[locale]/producer/dashboard/group-buys/page.js:193-335.
 * Edit lives at recipes/[id]/edit/page.js to keep route shape predictable.
 *
 * Auth: producer-role guard via useAuth(); reads recipes from
 * GET /producers/me/recipes (returns all moderation states).
 *
 * RTL: logical properties only — see .claude/rules/rtl.md.
 */

import { useRouter } from "@/i18n/navigation";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { useAuth } from "@/lib/auth-context";
import { Bread, Plus } from "@phosphor-icons/react";
import EmptyState from "@/components/ui/EmptyState";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import { SkeletonList } from "@/components/Skeleton";
import ListFirstLoad from "@/components/ui/ListFirstLoad";
import RecipeForm from "@/components/RecipeForm";
import RecipeStatusBadge from "@/components/RecipeStatusBadge";
import ManageRowActions from "@/components/dashboard/ManageRowActions";
import TeamNote from "@/components/dashboard/TeamNote";
import NotLiveNote from "@/components/dashboard/NotLiveNote";
// MEH-999: shared back link — one owner for target + arrow direction.
import Button from "@/components/ui/Button";
import DashboardPage from "@/components/ui/DashboardPage";
import { useAdminList } from "@/lib/use-admin-list";
import { useUndoRows } from "@/lib/use-undo-rows";

export default function ProducerRecipesPage() {
  const t = useTranslations("recipes.dashboard");
  const tRow = useTranslations("dashboard.producer.manage_experiences"); // «עריכה» / «מחיקה», one key for the row actions
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [showForm, setShowForm] = useState(false);
  const isProducer = !authLoading && user?.role === "producer";

  useEffect(() => {
    if (authLoading) return;
    if (!user || user.role !== "producer") router.push("/login");
  }, [user, authLoading, router]);

  // MEH-4467: the list is a cached read (useAdminList), not a load() that an
  // effect calls; `reload` after a write. A failed first read says so with
  // «נסו שוב», never «עדיין אין מתכונים»; a failed re-read keeps the list.
  const list = useAdminList(isProducer ? "/producers/me/recipes" : null);
  const { shown, remove, flush } = useUndoRows(list.rows);
  /** @type {any[] | null} null = no answer yet (skeleton) */
  const items = list.data === undefined ? null : shown;
  const load = list.reload;

  // No question: «ביטול המחיקה» in the toast brings it back. `update`, not a
  // re-read: it also drops a read that left before the delete did.
  const handleDelete = (recipeId) =>
    remove({
      id: recipeId,
      url: `/producers/me/recipes/${recipeId}`,
      message: t("toast_deleted"),
      failed: t("toast_delete_error"),
      after: () => list.update((rows) => rows.filter((recipe) => recipe.id !== recipeId)),
    });

  if (authLoading || !user || user.role !== "producer") return null;

  return (
    <DashboardPage
      template="list"
      back={{ href: "/producer/dashboard/tools", label: t("back") }}
      title={t("heading")}
      action={
        /* MEH-1097 F14: hide the top toggle in the empty state — the
           EmptyState CTA is the single "publish" button there. It returns
           once recipes exist, or while the create form is open (rendering
           as "close"). MEH-1655: also hidden while loading. */
        items !== null && !(items.length === 0 && !showForm) ? (
          <Button onClick={() => setShowForm((v) => !v)} variant={showForm ? "secondary" : "primary"} size="sm" leadingIcon={showForm ? undefined : <Plus size={18} weight="bold" aria-hidden="true" />}>
            {showForm ? t("btn_close_form") : t("btn_open_form")}
          </Button>
        ) : null
      }
    >
      {/* MEH-1655: PageHeader keeps the title row at CTA height when the
          button unmounts. */}
      {/* MEH-999: entered from the Tools tab, so back goes to Tools. */}

      <NotLiveNote namespace="recipes.dashboard" testId="recipes-pending-note" />
      {showForm && (
        <div className="mb-8">
          <RecipeForm
            mode="create"
            beforeCreate={flush} // a recipe she just deleted still counts toward the 50 until it leaves
            emailUnverified={user?.email_verified === false}
            onSaved={() => {
              setShowForm(false);
              load();
            }}
            onCancel={() => setShowForm(false)}
          />
        </div>
      )}

      {items === null ? (
        <ListFirstLoad failed={Boolean(list.error) && !list.validating} onRetry={load} testId="manage-recipes-error">
          <SkeletonList count={4} label={t("loading")} className="py-4" />
        </ListFirstLoad>
      ) : items.length === 0 ? (
        // MEH-996: empty state and the open create form are mutually
        // exclusive — never mounted together (settings/page.jsx precedent).
        !showForm && (
          <EmptyState headingLevel={2}
            icon={Bread}
            title={t("empty_title")}
            description={t("empty_description")}
            ctaLabel={t("empty_cta")}
            ctaOnClick={() => setShowForm(true)}
            example={
              <div className="w-full max-w-xs text-start">
                <p className="text-xs text-fg-muted mb-1">{t("sample_label")}</p>
                <div className="border border-border rounded-md p-3 bg-surface-card flex items-center gap-3">
                  <div className="w-14 h-14 rounded-sm bg-green-50 flex items-center justify-center shrink-0">
                    <Bread size={24} className="text-fg-muted" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-text">{t("sample_title")}</p>
                    <p className="text-xs text-fg-muted">{t("sample_meta")}</p>
                  </div>
                </div>
              </div>
            }
          />
        )
      ) : (
        <div className="space-y-4">
          {items.map((r) => (
            <Card padding="lg"
              key={r.id}
              data-owner-row={r.id}
              tabIndex={-1}
              className="focus-ring scroll-mt-40"
            >
              <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 mb-3">
                <div className="flex-1 min-w-24">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Heading level={2} size={4} className="break-words">
                      <bdi>{r.title}</bdi>
                    </Heading>
                    <RecipeStatusBadge status={r.moderation_status} live={!user.producer_status || user.producer_status === "approved"} />
                  </div>
                  {r.description && (
                    <p className="text-xs text-fg-muted mt-0.5 line-clamp-2">
                      <bdi>{r.description}</bdi>
                    </p>
                  )}
                </div>
                {/* 29/12/2026: the same place as on «האירועים שלי» and «הסדנאות והחוויות שלי». */}
                <ManageRowActions
                  t={tRow}
                  title={r.title}
                  editHref={`/producer/dashboard/recipes/${r.id}/edit`}
                  onDelete={() => handleDelete(r.id)}
                />
              </div>

              {/* MEH-1165 item 3: expectation line under the pending badge so
                  the owner knows the typical review turnaround. */}
              {r.moderation_status === "pending" && (
                <p className="text-xs text-fg-muted mb-3" data-testid="recipe-pending-eta">
                  {t("pending_eta")}
                </p>
              )}
              {r.moderation_status === "needs_revision" && r.moderation_notes && (
                <TeamNote kind="changes" text={r.moderation_notes} className="mt-3" />
              )}
              {r.moderation_status === "rejected" && r.moderation_notes && (
                <TeamNote kind="rejected" text={r.moderation_notes} className="mt-3" />
              )}
            </Card>
          ))}
        </div>
      )}
    </DashboardPage>
  );
}
