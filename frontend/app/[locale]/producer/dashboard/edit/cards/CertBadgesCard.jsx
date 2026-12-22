// @ts-check
"use client";

/**
 * Module:   producer/dashboard/edit/cards/CertBadgesCard
 * Purpose:  The owner sends an organic certificate, an olive-oil lab test or
 *           an Olive Board approval, and sees where each one stands.
 * Does NOT: handle kashrut (KashrutCard.jsx), or show the photo to customers:
 *           the public certificate proxy serves kashrut codes only.
 * Related:  BadgeRequestForm.jsx (form + list read) ·
 *           backend/app/services/cert_badges.py (what the page shows).
 * History:  MEH-4159 chunk B (creation). Chunk A shipped the badges with no
 *           way for an owner to ask for one.
 */

import { useLocale, useTranslations } from "next-intl";
import { formatDate } from "@/lib/format-date";
import useIsraelToday from "@/lib/use-israel-today";
import { CERT_CODES, useBadgeCodeLabel } from "@/lib/use-badge-code-label";
import BadgeRequestForm, { BadgeRequestRow, hasNewerRequest, useBadgeRequests } from "./BadgeRequestForm";

/** @typedef {import("./BadgeRequestForm").BadgeRequest} BadgeRequest */

/** The badge is live through its expiry day, Israel time (cert_badges.py).
 * @param {BadgeRequest} r
 * @param {string} today */
const isLive = (r, today) => r.status === "approved" && Boolean(r.expires_on) && String(r.expires_on) >= today;

/**
 * The rows worth showing: the newest request of each badge, plus a badge that
 * is live while its renewal waits (or was refused).
 * @param {BadgeRequest[]} requests
 * @param {string} today
 */
function currentRows(requests, today) {
  const live = requests.filter((r) => isLive(r, today));
  return requests.filter((r) =>
    isLive(r, today) ? !hasNewerRequest(live, r) : !hasNewerRequest(requests, r),
  );
}

/**
 * @param {{ reportDirty?: (key: string, dirty: boolean) => void }} props
 */
export function CertBadgesCard({ reportDirty = () => {} }) {
  const t = useTranslations("dashboard.producer.certificates");
  const tShared = useTranslations("dashboard.producer.kashrut");
  const locale = useLocale();
  const today = useIsraelToday();
  const labelOf = useBadgeCodeLabel();
  const { requests, reload } = useBadgeRequests(CERT_CODES);

  /** @param {BadgeRequest} r @returns {{ status: string, tone: "good" | "bad" }} */
  const statusOf = (r) => {
    if (isLive(r, today)) return { status: t("status_live", { date: formatDate(r.expires_on, locale) }), tone: "good" };
    if (r.status === "approved") return { status: t("status_expired", { date: formatDate(r.expires_on, locale) }), tone: "bad" };
    if (r.status === "revoked") return { status: tShared("status_revoked"), tone: "bad" };
    if (r.status === "rejected") return { status: tShared("status_rejected"), tone: "bad" };
    return { status: tShared("status_pending"), tone: "good" };
  };

  const rows = currentRows(requests, today);
  return (
    <div className="space-y-4">
      <p className="text-xs text-fg-muted">{t("intro")}</p>
      {rows.length > 0 && (
        <ul className="space-y-1.5" data-testid="certificates-requests">
          {rows.map((r) => (
            <BadgeRequestRow
              key={r.id}
              label={labelOf(r.badge_code)}
              {...statusOf(r)}
              note={r.status === "rejected" || r.status === "revoked" ? r.notes : null}
            />
          ))}
        </ul>
      )}
      <BadgeRequestForm
        idPrefix="certificates"
        codes={CERT_CODES}
        text={{
          select: t("select_label"),
          placeholder: t("select_placeholder"),
          success: t("success"),
          photoHint: t("photo_hint"),
        }}
        needsPhoto
        reportDirty={reportDirty}
        onSent={reload}
      />
    </div>
  );
}
