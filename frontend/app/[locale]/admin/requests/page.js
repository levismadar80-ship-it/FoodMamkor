// @ts-check
"use client";

/**
 * Module:   admin/requests/page
 * Purpose:  «פניות»: everything a person wrote to us and waits for an answer
 *           by hand — the contact form, wrong details, a reported review, a
 *           request for a new claim link, WhatsApp messages to the site's
 *           number. She answers by mail or WhatsApp and marks «נענה».
 * Touches:  GET /admin/requests?state=waiting|answered (read);
 *           POST /admin/requests/answered (the mark, and taking it back).
 * Does NOT: send an answer, or list the queues with a decision of their own
 *           (reports, certificates: admin/queues.js).
 * Related:  backend/app/services/request_inbox.py · admin_waiting.py (the
 *           morning mail counts the same rows) · admin/testimonials/page.js
 *           (the same two-view queue).
 * History:  MEH-4467 (creation, Sapir 29/12/2026).
 */

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import api from "@/lib/api";
import { AdminRequestsSchema } from "@/lib/api-responses-admin";
import { formatDate } from "@/lib/format-date";
import { offerUndo } from "@/lib/offer-undo";
import { showToast } from "@/lib/toast";
import { useAdminList } from "@/lib/use-admin-list";
import { getWhatsAppChatHref } from "@/lib/utils";
import { SkeletonList } from "@/components/Skeleton";
import AdminEmpty from "@/components/admin/AdminEmpty";
import AdminLoadError from "@/components/admin/AdminLoadError";
import { AdminPagedList } from "@/components/admin/AdminPaged";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import ExternalLink from "@/components/ui/ExternalLink";
import Heading from "@/components/ui/Heading";
import Link from "@/components/ui/Link";
import PageTitle from "@/components/ui/PageTitle";
import PillChoice from "@/components/ui/PillChoice";
import { buttonLook } from "@/components/ui/button-look";
import { uiNames } from "@/components/ui/UiNames";

/** @typedef {import("zod/mini").infer<typeof AdminRequestsSchema>[number]} Item */
/** @typedef {"waiting" | "answered"} View */

const REPORTS = new Set(["wrong_info", "review_report"]);
// What the webhook stores for a photo, a recording or a file.
const NOT_TEXT = /^\[\w+\]$/;

/** @param {Item} item */
function replyHref(item) {
  if (item.phone) return getWhatsAppChatHref(item.phone);
  // "?" and "&" are legal in an address, and in a mailto they would add a bcc.
  return item.email ? `mailto:${encodeURIComponent(item.email).replaceAll("%40", "@")}` : null;
}

/** @param {{ item: Item, busy: boolean, onMark: () => void }} props */
function RequestCard({ item, busy, onMark }) {
  const t = useTranslations("admin.requests");
  const locale = useLocale();
  const href = replyHref(item);
  const who = item.name || (item.phone ? `+${item.phone}` : "");
  const lines = item.source === "new_link" ? [t("new_link_text")] : (item.text ?? "").split("\n");
  return (
    <Card as="section" padding="lg" className="space-y-3" data-testid="request-row">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <Heading level={2} size={4}>{t(`source.${item.source}`)}</Heading>
        <span className="text-xs text-fg-muted">{formatDate(item.sent_at, locale, "dateTime")}</span>
      </div>
      {who && (
        <p className="text-sm text-text [overflow-wrap:anywhere]">
          <bdi>{who}</bdi>
          {item.email && <> · <bdi>{item.email}</bdi></>}
        </p>
      )}
      {item.producer_id && (
        <Link href={`/admin/producers/${item.producer_id}/edit`} className="tap-area inline-block text-sm font-semibold">
          {item.producer_name}
        </Link>
      )}
      {(item.order_problems ?? 0) > 1 && (
        <p className="text-sm text-text" data-testid="request-order-problems">{t("order_problems", { count: item.order_problems ?? 0 })}</p>
      )}
      {!item.producer_id && !who && <p className="text-sm text-fg-muted">{t("business_gone")}</p>}
      <div className="space-y-1 text-base text-text [overflow-wrap:anywhere]" data-testid="request-text">
        {lines.map((line, i) =>
          NOT_TEXT.test(line) ? (
            <p key={i} className="text-sm text-fg-muted">{t("not_text")}</p>
          ) : (
            <p key={i} className="min-h-4"><bdi>{line}</bdi></p>
          ),
        )}
      </div>
      {REPORTS.has(item.source) && <p className="text-sm text-fg-muted">{t("reply_in_mail")}</p>}
      <ActionRow>
        {href && !item.answered_at && (
          <ExternalLink href={href} newTab={Boolean(item.phone)} className={buttonLook("primary", "sm")} data-testid="request-reply">
            {t(item.phone ? "reply_whatsapp" : "reply_mail")}
          </ExternalLink>
        )}
        <Button type="button" variant="outlined" size="sm" busy={busy} onClick={onMark} data-testid="request-mark">
          {t(item.answered_at ? "unmark" : "mark")}
        </Button>
      </ActionRow>
    </Card>
  );
}

export default function AdminRequestsPage() {
  const t = useTranslations("admin.requests");
  const tc = useTranslations("admin");
  const tCommon = useTranslations("common");
  const tError = useTranslations("error");
  const [view, setView] = useState(/** @type {View} */ ("waiting"));
  const [busyId, setBusyId] = useState(/** @type {string | null} */ (null));
  const list = useAdminList("/admin/requests", { params: { state: view } });

  const parsed = list.data === undefined ? null : AdminRequestsSchema.safeParse(list.data);
  const rows = parsed?.success ? parsed.data : [];
  const failed = Boolean(list.error) || parsed?.success === false;
  const retrying = failed && list.validating && rows.length === 0;
  const loading = list.loading || retrying;

  /** @param {Item} item @param {boolean} answered */
  const save = (item, answered) =>
    api.post("/admin/requests/answered", { source: item.source, ids: item.ids, answered });

  /** @param {Item} item */
  const mark = async (item) => {
    const answered = !item.answered_at;
    setBusyId(item.ids[0]);
    try {
      await save(item, answered);
      await list.reload();
      offerUndo({
        id: `request-${item.ids[0]}`,
        message: t(answered ? "marked_toast" : "unmarked_toast"),
        label: tCommon("undo"),
        failed: t("update_error"),
        retry: tError("retry"),
        undo: async () => {
          await save(item, !answered);
          await list.reload();
        },
      });
    } catch {
      showToast.error(t("update_error"));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6" dir="rtl">
      <div>
        <PageTitle kind="tool">{tc("layout.nav.requests")}</PageTitle>
        <p className="mt-1 text-sm text-fg-muted">{uiNames(t("hint"))}</p>
      </div>
      <PillChoice
        label={tc("testimonials.view_label")}
        hideLabel
        value={view}
        onChange={(/** @type {string} */ v) => setView(/** @type {View} */ (v))}
        testId="request-view"
        options={[
          { value: "waiting", label: t("view_waiting") },
          { value: "answered", label: t("view_answered") },
        ]}
      />

      {failed && !retrying && (
        <AdminLoadError testId="requests-error" message={t("load_error")} onRetry={list.reload} />
      )}
      {loading && <SkeletonList count={3} label={tc("common.loading_f")} />}
      {!loading && !failed && rows.length === 0 && (
        <AdminEmpty testId="requests-empty">{t(view === "waiting" ? "empty" : "empty_answered")}</AdminEmpty>
      )}

      <AdminPagedList rows={rows} resetKey={view} className="space-y-4">
        {(shown) =>
          shown.map((item) => (
            <RequestCard key={item.ids[0]} item={item} busy={busyId === item.ids[0]} onMark={() => mark(item)} />
          ))
        }
      </AdminPagedList>
    </div>
  );
}
