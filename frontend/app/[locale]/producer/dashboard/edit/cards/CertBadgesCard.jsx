// @ts-check
"use client";

/**
 * Module:   producer/dashboard/edit/cards/CertBadgesCard
 * Purpose:  The owner sends an organic certificate, an olive-oil lab test or
 *           an Olive Board approval, and sees where each one stands.
 *           «מי משגיח» (MEH-4467) is the same card for supervising bodies.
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
import { CERT_CODES, SUPERVISOR_REQUEST_CODES, useBadgeCodeLabel } from "@/lib/use-badge-code-label";
import BadgeRequestForm, { BadgeRequestRow, hasNewerRequest, isSameBadge, useBadgeRequests } from "./BadgeRequestForm";

/** @typedef {import("./BadgeRequestForm").BadgeRequest} BadgeRequest */

/** The badge is live through its expiry day, Israel time (cert_badges.py).
 * @param {BadgeRequest} r
 * @param {string} today */
const isLiveRequest = (r, today) => r.status === "approved" && Boolean(r.expires_on) && String(r.expires_on) >= today;

/**
 * The rows worth showing: every waiting request (the server refuses a second
 * one), the newest request of each badge, and a badge that is live while its
 * renewal waits or was refused. Of two live approvals the page follows the one
 * that ends last (cert_badges.py), so that is the date shown.
 * @param {BadgeRequest[]} requests
 * @param {string} today
 */
function currentRows(requests, today) {
  const live = requests.filter((r) => isLiveRequest(r, today));
  /** @param {BadgeRequest} r */
  const endsLast = (r) => {
    const sameBadge = live.filter((o) => isSameBadge(o, r));
    return sameBadge.reduce((a, b) => (String(b.expires_on) > String(a.expires_on) ? b : a)).id === r.id;
  };
  return requests.filter((r) => {
    if (r.status === "pending") return true;
    return isLiveRequest(r, today) ? endsLast(r) : !hasNewerRequest(requests, r);
  });
}

/** @typedef {{ reportDirty?: (key: string, dirty: boolean) => void }} CardProps */

/** @param {CardProps} props */
export function CertBadgesCard({ reportDirty }) {
  const t = useTranslations("dashboard.producer.certificates");
  /** The page shows one olive-oil badge, the lab test when both are live.
   * @type {LiveNote} */
  const liveNote = (r, liveCodes) =>
    r.badge_code === "olive-oil-board" && liveCodes.includes("olive-oil-lab") ? t("board_covered") : null;
  return <DatedRequestsCard idPrefix="certificates" codes={CERT_CODES} t={t} liveNote={liveNote} reportDirty={reportDirty} />;
}

/**
 * MEH-4467 «מי משגיח»: the body that supervises, with a rabbinate certificate
 * or without one (components/KashrutSupervision.jsx says which).
 * @param {CardProps} props
 */
export function SupervisorCard({ reportDirty }) {
  const t = useTranslations("dashboard.producer.supervisors");
  return (
    <DatedRequestsCard
      idPrefix="supervisors"
      codes={SUPERVISOR_REQUEST_CODES}
      t={t}
      moreText={{ nameLabel: t("name_label"), nameHint: t("name_hint") }}
      reportDirty={reportDirty}
    />
  );
}

/** @typedef {(r: BadgeRequest, liveCodes: string[]) => string | null} LiveNote */

/**
 * @param {CardProps & {
 *   idPrefix: string, codes: string[], t: (k: string, v?: Record<string, string>) => string,
 *   liveNote?: LiveNote, moreText?: { nameLabel: string, nameHint: string },
 * }} props
 */
function DatedRequestsCard({ idPrefix, codes, t, liveNote = () => null, moreText, reportDirty = () => {} }) {
  const tShared = useTranslations("dashboard.producer.kashrut");
  const tCert = useTranslations("dashboard.producer.certificates");
  const locale = useLocale();
  const today = useIsraelToday();
  const labelOf = useBadgeCodeLabel();
  const { requests, reload } = useBadgeRequests(codes);

  /** @param {BadgeRequest} r @returns {{ status: string, tone: import("@/components/ui/StatePill").StatusTone }} */
  const statusOf = (r) => {
    if (isLiveRequest(r, today)) return { status: t("status_live", { date: formatDate(r.expires_on, locale) }), tone: "success" };
    if (r.status === "approved") return { status: tCert("status_expired", { date: formatDate(r.expires_on, locale) }), tone: "error" };
    if (r.status === "revoked") return { status: tShared("status_revoked"), tone: "error" };
    if (r.status === "rejected") return { status: tShared("status_rejected"), tone: "error" };
    return { status: tShared("status_pending"), tone: "warning" };
  };

  const rows = currentRows(requests, today);
  const liveCodes = rows.filter((r) => isLiveRequest(r, today)).map((r) => r.badge_code);
  /** @param {BadgeRequest} r */
  const noteOf = (r) => {
    if (r.status === "rejected" || r.status === "revoked") return r.notes;
    return isLiveRequest(r, today) ? liveNote(r, liveCodes) : null;
  };
  return (
    <div className="space-y-4">
      <p className="text-xs text-fg-muted">{t("intro")}</p>
      {rows.length > 0 && (
        <ul className="space-y-1.5" data-testid={`${idPrefix}-requests`}>
          {rows.map((r) => (
            <BadgeRequestRow
              key={r.id}
              label={labelOf(r.badge_code, r.supervisor_name)}
              {...statusOf(r)}
              note={noteOf(r)}
            />
          ))}
        </ul>
      )}
      <BadgeRequestForm
        idPrefix={idPrefix}
        codes={codes}
        text={{
          select: t("select_label"),
          placeholder: t("select_placeholder"),
          success: tCert("success"),
          photoHint: tCert("photo_hint"),
          ...moreText,
        }}
        needsPhoto
        reportDirty={reportDirty}
        onSent={reload}
      />
    </div>
  );
}
