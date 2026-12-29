// @ts-check
"use client";

/**
 * Module:   AdminBusinessFaqsPanel
 * Purpose:  On a business's admin edit page: the questions and answers the
 *           business wrote (MEH-3506), each with an admin delete, asked once.
 * Touches:  GET /admin/producers/{id}/faqs · DELETE
 *           /admin/producers/{id}/faqs/{faq_id}.
 * Does NOT: write or edit an answer: they are the business's own words.
 * Related:  app/[locale]/producer/dashboard/edit/cards/FaqCard.jsx (the
 *           owner's side) · backend/app/routers/producer_faqs.py ·
 *           AdminBusinessPostsPanel.jsx (the same panel for the updates).
 * History:  MEH-3506 (creation).
 *
 * States: loading · load error · 0 (empty line) · 1 / many (one row each) —
 * each row closed, or asking «למחוק?».
 */

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { SkeletonRows } from "@/components/Skeleton";
import api from "@/lib/api";
import { useUserApi } from "@/lib/use-api";
import { showToast } from "@/lib/toast";
import { useFocusWhenLost } from "@/lib/use-focus-when-lost";
import ListLoadError from "@/components/ui/ListLoadError";
import ActionRow from "@/components/ui/ActionRow";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import Heading from "@/components/ui/Heading";
import RowList from "@/components/ui/RowList";

/**
 * @param {{ faq: { id: string, question: string, answer: string }, producerId: string, onDeleted: () => void }} props
 */
function FaqAdminRow({ faq, producerId, onDeleted }) {
  const t = useTranslations("admin.business_faqs");
  const tCommon = useTranslations("admin.common");
  // The owner's own words for the same action, reused (messages-hygiene).
  const tOwner = useTranslations("dashboard.producer.faq");
  const [asking, setAsking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const rowRef = useRef(/** @type {HTMLLIElement | null} */ (null));
  const focusNext = useFocusWhenLost(rowRef);
  const ask = (/** @type {boolean} */ on) => {
    setAsking(on);
    focusNext(on ? "cancel" : "delete");
  };

  const remove = async () => {
    setDeleting(true);
    try {
      await api.delete(`/admin/producers/${producerId}/faqs/${faq.id}`);
      showToast.success(t("deleted"));
      onDeleted();
    } catch (error) {
      // Gone already (the owner deleted it meanwhile): the row is stale, reload.
      if (/** @type {any} */ (error)?.response?.status === 404) onDeleted();
      else {
        showToast.error(tOwner("delete_error"));
        setDeleting(false);
      }
    }
  };

  return (
    <li ref={rowRef} className="py-3 flex flex-wrap items-start gap-3" data-testid="admin-business-faq">
      <div className="min-w-0 flex-1 basis-60">
        <p className="text-sm font-medium break-words">{faq.question}</p>
        <p className="text-sm text-text-muted whitespace-pre-line break-words">{faq.answer}</p>
      </div>
      {asking ? (
        <ActionRow className="ms-auto">
          <Button variant="danger" size="sm" loading={deleting} onClick={remove} data-testid="admin-business-faq-delete-confirm">
            {tOwner("delete_confirm_cta")}
          </Button>
          <Button variant="outlined" size="sm" disabled={deleting} onClick={() => ask(false)} data-focus="cancel">
            {tCommon("cancel")}
          </Button>
        </ActionRow>
      ) : (
        <Button variant="outlined" size="sm" className="ms-auto" onClick={() => ask(true)} data-focus="delete" data-testid="admin-business-faq-delete">
          {tCommon("delete")}
        </Button>
      )}
    </li>
  );
}

/** @param {{ producerId: string }} props */
export default function AdminBusinessFaqsPanel({ producerId }) {
  const t = useTranslations("admin.business_faqs");
  const tCommon = useTranslations("admin.common");
  const { data, error, isLoading, mutate } = useUserApi(`/admin/producers/${producerId}/faqs`);
  const faqs = Array.isArray(data) ? data : [];
  const panelRef = useRef(/** @type {HTMLElement | null} */ (null));
  const focusNext = useFocusWhenLost(panelRef);
  const onDeleted = () => {
    focusNext("heading");
    mutate();
  };

  return (
    <Card as="section" padding="wide" ref={panelRef} className="my-6" data-testid="admin-business-faqs">
      <Heading level={2} size={3} tabIndex={-1} data-focus="heading" variant="sans" tone="primary" className="mb-2">{t("heading")}</Heading>
      <p className="text-sm text-text-muted mb-4">{t("intro")}</p>
      {isLoading && <SkeletonRows count={2} className="divide-y divide-border" label={tCommon("loading")} />}
      {error && !data && (
        <ListLoadError inline message={t("load_error")} onRetry={() => mutate()} testId="admin-business-faqs-load-error" />
      )}
      {!isLoading && !error && faqs.length === 0 && (
        <p className="text-sm" data-testid="admin-business-faqs-empty">{t("empty")}</p>
      )}
      {faqs.length > 0 && (
        <RowList>
          {faqs.map((faq) => (
            <FaqAdminRow key={faq.id} faq={faq} producerId={producerId} onDeleted={onDeleted} />
          ))}
        </RowList>
      )}
    </Card>
  );
}
