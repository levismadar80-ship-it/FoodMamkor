// @ts-check
"use client";

import Dialog from "@/components/ui/Dialog";
import { Suspense } from "react";
import { useTranslations } from "next-intl";
import AdminProducersToolbar from "./AdminProducersToolbar";
import AdminProducersTable from "./AdminProducersTable";
import QueueSlaSummary from "./QueueSlaSummary";
import ProducerDecisionModal from "./ProducerDecisionModal";
import SlugConfirmDialog from "./SlugConfirmDialog";
import DeleteProducerDialog from "./DeleteProducerDialog";
import { useAdminProducers } from "./use-admin-producers";
import { useReviewChecklist } from "./use-review-checklist";
import { approveConfirmMessage } from "@/lib/admin-review-checklist";
import { SkeletonTable } from "@/components/Skeleton";
import Button from "@/components/ui/Button";
import PageTitle from "@/components/ui/PageTitle";
import Pressable from "@/components/ui/Pressable";

function SuspenseFallback() {
  const t = useTranslations("admin");
  return <SkeletonTable rows={6} cols={5} label={t("common.loading")} />;
}

export default function ProducersPageWrapper() {
  return (
    <Suspense fallback={<SuspenseFallback />}>
      <ProducersAdminPage />
    </Suspense>
  );
}

function ProducersListHeader({ count }) {
  const t = useTranslations("admin");
  return (
    <div className="flex items-center justify-between">
      <PageTitle kind="tool">{t("producers.list.title")}</PageTitle>
      <span className="text-sm text-muted">{t("producers.list.records_count", { count })}</span>
    </div>
  );
}

// MEH-1396: soft approve-confirm — shown when the admin clicks "אשר" with
// review-checklist items still unticked. REUSES the DeleteConfirmDialog markup
// (MEH-1023/MEH-1027 dialog contract); affirmative button is primary (not
// destructive) since this confirms an approval. Escape cancels.
function ApproveConfirmDialog({ approveConfirm, onConfirm, onCancel }) {
  const t = useTranslations("admin.producers.review.approve_confirm");
  if (!approveConfirm) return null;
  return (
    <Dialog
      labelledBy="approve-confirm-title"
      size="sm"
      onClose={onCancel}
      className="space-y-4"
    >
        <p id="approve-confirm-title" className="font-medium text-base">
          {approveConfirmMessage(t, approveConfirm.count)}
        </p>
        <div className="flex gap-3 justify-start">
          <Button
            onClick={onConfirm}
            variant="primary" size="sm"
          >
            {t("confirm")}
          </Button>
          <Pressable data-autofocus
            onClick={onCancel}
            className="min-h-touch md:min-h-0 px-4 py-2 rounded-full text-sm border border-border text-muted hover:bg-background-alt transition"
          >
            {t("cancel")}
          </Pressable>
        </div>
    </Dialog>
  );
}

function ProducersAdminPage() {
  const h = useAdminProducers();
  // MEH-1396: session-local checklist + soft approve gate. `attemptApprove`
  // replaces the raw approve on the row button; `quickApprove` (the real
  // request) is what it ultimately calls once the checklist is clear/confirmed.
  const checklist = useReviewChecklist(h.quickApprove);

  // MEH-3818: one skeleton until the list answered — the same one the Suspense
  // boundary shows — so the page appears once, with its rows.
  if (!h.firstLoadDone) return <SuspenseFallback />;

  return (
    <div className="space-y-5">
      <ProducersListHeader count={h.visible.length} />

      {/* MEH-2138 chunk E: how many are waiting and how old the oldest is.
          `h.visible` — the full filtered set — NOT `h.pagedVisible`: pagination
          here is client-side, so the whole set is in hand, and counting one
          page while reading as a queue-wide claim is the wrong number stated
          confidently. */}
      <QueueSlaSummary rows={h.visible} />

      <AdminProducersToolbar
        producerSearch={h.producerSearch}
        setProducerSearch={h.setProducerSearch}
        producerStatus={h.producerStatus}
        setProducerStatus={h.setProducerStatus}
        incompleteOnly={h.incompleteOnly}
        setIncompleteOnly={h.setIncompleteOnly}
        incompleteCount={h.incompleteCount}
        reviewDueOnly={h.reviewDueOnly}
        setReviewDueOnly={h.setReviewDueOnly}
        staleOnly={h.staleOnly}
        setStaleOnly={h.setStaleOnly}
        onSearch={h.loadAllProducers}
        onExport={h.exportExcel}
      />

      <AdminProducersTable
        rows={h.pagedVisible}
        loadError={h.loadError}
        onRetryLoad={() => h.loadAllProducers()}
        incompleteOnly={h.incompleteOnly}
        storyCardOpenId={h.storyCardOpenId}
        onSetStoryCardOpenId={h.setStoryCardOpenId}
        onQuickApprove={checklist.attemptApprove}
        onRequestChanges={h.openRequestChanges}
        onReject={h.openReject}
        onToggleStatus={h.toggleStatus}
        onDeleteProducer={h.deleteProducer}
        onUploadStoryCard={h.handleStoryCardUpload}
        onGooglePlaceLinked={h.handleGooglePlaceLinked}
        isBusy={h.isBusy}
        checklist={checklist}
        page={h.safePage}
        totalPages={h.totalPages}
        perPage={h.perPage}
        onPageChange={h.setPage}
        onPerPageChange={h.handlePerPageChange}
        visibleCount={h.visible.length}
      />

      {/* MEH-2209: ONE decision composer. The reason the admin picks decides
          the outcome — a fixable reason sends a completion request and leaves
          the business in the queue, a terminal one rejects. Replaces the
          MEH-1011 request-changes modal and the MEH-226 reject modal, which
          between them routed all five reasons to /reject. */}
      <ProducerDecisionModal
        producer={h.decisionProducer}
        presets={h.presets}
        presetsError={h.presetsError}
        onRetryPresets={h.retryPresets}
        value={h.value}
        setValue={h.setValue}
        freeText={h.freeText}
        setFreeText={h.setFreeText}
        focusGroup={h.focusGroup}
        confirming={h.confirming}
        onRequestConfirm={h.requestDecisionConfirm}
        onCancelConfirm={h.cancelDecisionConfirm}
        onClose={h.closeDecision}
        onSubmit={h.submitDecision}
        submitting={
          h.decisionProducer
            ? h.isBusy(`request-changes:${h.decisionProducer.id}`) ||
              h.isBusy(`reject:${h.decisionProducer.id}`)
            : false
        }
      />

      {/* MEH-1027 Chunk B: context-rich delete confirm (was native confirm()). */}
      <DeleteProducerDialog
        key={h.confirmDelete?.id ?? "none"}
        confirmDelete={h.confirmDelete}
        deleting={h.confirmDelete ? h.isBusy(`delete:${h.confirmDelete.id}`) : false}
        onConfirm={h.confirmDeleteProducer}
        onCancel={h.closeDeleteConfirm}
      />

      {/* MEH-3914: confirm the English address of a business that has none. */}
      <SlugConfirmDialog
        slugPrompt={h.slugPrompt}
        busy={h.slugPrompt ? h.isBusy(`approve:${h.slugPrompt.producer.id}`) : false}
        onConfirm={(slug) => h.quickApprove(h.slugPrompt.producer, slug)}
        onCancel={h.closeSlugPrompt}
      />

      {/* MEH-1396: soft review-checklist confirm on approve with unticked items. */}
      <ApproveConfirmDialog
        approveConfirm={checklist.approveConfirm}
        onConfirm={checklist.confirmApprove}
        onCancel={checklist.cancelApprove}
      />
    </div>
  );
}
