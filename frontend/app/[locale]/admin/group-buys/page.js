// @ts-check
"use client";

import { useState } from "react";
import { Link } from "@/i18n/navigation";
import { useTranslations, useLocale } from "next-intl";
import { UsersThree } from "@phosphor-icons/react";
import { formatGroupBuyDeadline } from "@/lib/group-buy-deadline";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import { showToast } from "@/lib/toast";
// MEH-1140: canonical shekel format ("35₪") — one owner in lib/utils.
import { formatPrice } from "@/lib/utils";
import { SkeletonList } from "@/components/Skeleton";
import { groupBuyJoined } from "@/lib/group-buy-progress"; // MEH-4802
import { ADMIN_NEXT_STATUSES } from "@/lib/group-buy-transitions";
import BackLink from "@/components/ui/BackLink";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import StruckPrice from "@/components/ui/StruckPrice";
import AdminLoadError from "@/components/admin/AdminLoadError";
import PageTitle from "@/components/ui/PageTitle";
import { AdminPagedList } from "@/components/admin/AdminPaged";
import { useAskFirst } from "@/components/ui/use-ask-first";
import { useAdminList } from "@/lib/use-admin-list";
import Pressable from "@/components/ui/Pressable";
import { buttonLook } from "@/components/ui/Button";
import StatePill from "@/components/ui/StatePill";

// Status class map; labels resolved via t() in render
const STATUS_TONE = {
  open: "info",
  funded: "success",
  cancelled: "neutral",
  fulfilled: "success",
};

// One message at a time: a success takes the place of the error before it.
const STATUS_TOAST = "admin-group-buy-status";

const STATUS_OPTIONS = ["open", "funded", "cancelled", "fulfilled"];

export default function AdminGroupBuysPage() {
  const t = useTranslations("admin");
  const tAsk = useTranslations("ask_first");
  const tActions = useTranslations("group_buys.dashboard.actions");
  const { ask, question } = useAskFirst();
  const locale = useLocale();
  const [statusFilter, setStatusFilter] = useState("");
  const [updating, setUpdating] = useState(null);
  // MEH-4467: the list is a cached read (useAdminList), not a load() that an
  // effect calls. keepPreviousData: a filter change keeps the rows on screen
  // until the new answer arrives, as the effect version did.
  const list = useAdminList("/admin/group-buys", {
    params: statusFilter ? { status: statusFilter } : {},
    keepPreviousData: true,
  });
  /** @type {any[] | null} null = no answer yet (skeleton) */
  const items = list.data === undefined || (list.error && list.validating) ? null : list.rows;
  // The rows are not kept under the error: keepPreviousData may hold another
  // filter's rows. «נסו שוב» shows the loading rows.
  const loadErrorText = list.error && !list.validating
    ? detailToMessage(list.error.response?.data?.detail) || t("group_buys.load_error")
    : "";
  const load = list.reload;

  const updateStatus = async (gb, newStatus) => {
    setUpdating(gb.id);
    try {
      // expected_status: the state this screen showed. If the group moved in
      // the meantime (a join funded it, the business cancelled it), the
      // server answers 409 instead of overwriting it blind (MEH-2866).
      await api.patch(`/admin/group-buys/${gb.id}/status`, null, {
        params: { status: newStatus, expected_status: gb.status },
      });
      showToast.success(t("producers.toast_status_updated"), { id: STATUS_TOAST });
      await load();
    } catch (err) {
      // A toast: the box at the top of the page was off screen for a far row.
      showToast.error(detailToMessage(err.response?.data?.detail) || t("group_buys.update_error"), { id: STATUS_TOAST });
      // The row on screen is stale: show what the server has now.
      if (err.response?.status === 409) await load();
    } finally {
      setUpdating(null);
    }
  };

  // Cancelling mails everyone who joined, and a cancelled group cannot reopen.
  const askToMove = (gb, status) => {
    if (status !== "cancelled") { updateStatus(gb, status); return; }
    ask({ title: tAsk("group_buy.title", { title: gb.title }), body: tAsk("group_buy.body"), confirm: tActions("cancel"), run: () => updateStatus(gb, status) });
  };

  const statusLabel = (s) => {
    if (STATUS_OPTIONS.includes(s)) return t(`group_buys.status.${s}`);
    return s;
  };

  return (
    <div>
      {question}
      <div className="flex items-center justify-between mb-6">
        <div>
          <BackLink href="/admin" label={t("common.back_to_dashboard")} />
          <PageTitle kind="tool" className="mt-1">
            {t("group_buys.title")}
          </PageTitle>
        </div>
      </div>

      {/* Status filter */}
      <div className="flex gap-2 mb-6 flex-wrap">
        <Pressable
          onClick={() => setStatusFilter("")}
          className={`min-h-touch md:min-h-8 px-4 py-1.5 rounded-full text-sm border transition ${
            !statusFilter ? "bg-primary text-white border-primary" : "bg-surface text-fg-muted border-border"
          }`}
        >
          {t("group_buys.all")}
        </Pressable>
        {STATUS_OPTIONS.map((s) => (
          <Pressable
            key={s}
            onClick={() => setStatusFilter(s)}
            className={`min-h-touch md:min-h-8 px-4 py-1.5 rounded-full text-sm border transition ${
              statusFilter === s ? "bg-primary text-white border-primary" : "bg-surface text-fg-muted border-border"
            }`}
          >
            {statusLabel(s)}
          </Pressable>
        ))}
      </div>

      {loadErrorText ? (
        <AdminLoadError testId="admin-group-buys-load-error" message={loadErrorText} onRetry={() => list.reload()} />
      ) : items === null ? (
        <SkeletonList count={4} label={t("common.loading_f")} />
      ) : items.length === 0 ? (
        <div className="text-center py-16 text-fg-muted">
          <UsersThree size={32} className="text-fg-muted mx-auto mb-3" aria-hidden="true" />
          <p>{t("group_buys.empty")}</p>
        </div>
      ) : (
        <AdminPagedList rows={items} resetKey={statusFilter}>
          {(shown) => (
            // Dimmed while a filter is read, as the users table is.
            <div aria-busy={list.validating} className={`space-y-4 ${list.validating ? "opacity-60 transition-opacity" : ""}`}>
              {shown.map((gb) => {
                return (
                  <Card padding="lg" key={gb.id}>
                    <div className="flex items-start justify-between gap-3 mb-2">
                      <div className="min-w-0">
                        <Heading level={2} size={4}>{gb.title}</Heading>
                        <p className="text-xs text-fg-muted">{[gb.producer_name, gb.city].filter(Boolean).join(" · ")}</p>
                      </div>
                      <StatePill inList tone={STATUS_TONE[gb.status]}>{statusLabel(gb.status)}</StatePill>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm mb-3">
                      <span className="inline-flex items-center gap-2">
                        <span className="font-bold text-text">{formatPrice(gb.price_per_unit_group)}</span>
                        <StruckPrice decorative={false}>{formatPrice(gb.price_per_unit_regular)}</StruckPrice>
                      </span>
                      <span className="text-fg-muted">
                        {/* Design sweep 21/12: «3 / 0 · 100%» had no words, and a
                            minimum of 0 made the percent meaningless; with no minimum the
                            «of N needed» part is left out. */}
                        {t("group_buys.joined", { count: groupBuyJoined(gb), min: gb.min_participants || 0 })}
                      </span>
                      <span className="text-fg-muted text-xs">
                        {t("group_buys.until", { date: formatGroupBuyDeadline(gb.deadline, locale) })}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      {(ADMIN_NEXT_STATUSES[gb.status] || []).length > 0 && (
                        <span className="text-xs text-fg-muted me-2">{t("group_buys.change_status")}</span>
                      )}
                      {(ADMIN_NEXT_STATUSES[gb.status] || []).map((opt) => (
                        <Pressable
                          key={opt}
                          data-testid={`gb-move-${opt}`}
                          onClick={() => askToMove(gb, opt)}
                          aria-label={`${statusLabel(opt)}: ${gb.title}`}
                          busy={updating === gb.id}
                          // Design sweep 21/12: drawn as a button, not a status chip,
                          // so it reads as an action next to the status badge.
                          className={`${buttonLook("outlined", "sm")} md:min-h-8 disabled:opacity-50`}
                        >
                          {statusLabel(opt)}
                        </Pressable>
                      ))}
                      <Link
                        href={`/group-buys/${gb.id}?preview=1`}
                        aria-label={`${t("group_buys.view_page")}: ${gb.title}`}
                        target="_blank"
                        className="tap-area text-xs text-primary hover:underline ms-auto"
                      >
                        {t("group_buys.view_page")}
                      </Link>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </AdminPagedList>
      )}
    </div>
  );
}
