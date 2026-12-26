"use client";
// @ts-check

/**
 * Module:   producer/dashboard/edit/cards/KashrutCard
 * Purpose:  Kashrut certificate requests: approved badges, own requests, request form.
 * Does NOT: approve a certificate: that is the admin kashrut screen; or
 *           handle organic / olive-oil certificates (CertBadgesCard.jsx).
 * Related:  ../cards.jsx (re-exports this, so existing imports keep working);
 *           ../page.js (renders the cards); BadgeRequestForm.jsx (the form).
 * History:  MEH-3152 — moved VERBATIM out of edit/cards.jsx (2,618 lines) into
 *           its own file; the per-change history is in the comments below.
 */

import { useTranslations } from "next-intl";
import InlineMessage from "@/components/ui/InlineMessage";
import KashrutBadgeStrip from "@/components/KashrutBadgeStrip";
import { KASHRUT_CODES, useBadgeCodeLabel } from "@/lib/use-badge-code-label";
import { hasLiveKashrutBadge, kashrutLapsed } from "@/lib/kashrut-lapsed";
import BadgeRequestForm, { BadgeRequestRow, hasNewerRequest, useBadgeRequests } from "./BadgeRequestForm";
import KashrutKitchenField from "./KashrutKitchenField"; // MEH-4379
import KashrutNoneSwitch from "./KashrutNoneSwitch"; // MEH-4476

// ============================================================
// MEH-1167: producer-facing kashrut-request card — closes the verified-only
// supply gap (MEH-986 removed free-text kosher from every consumer surface, so
// this request flow is the ONLY way a business appears as kosher). Backend POST
// lived since MEH-51 with zero callers (MEH-1392 audit F0); this card + the new
// GET /producers/me/kashrut-requests + POST /upload/kashrut-cert wire it up.
// Three zones: approved badges (reuse KashrutBadgeStrip), own pending/rejected
// requests with status chips, and the request form. Self-fetches its request
// list (not on the /producers/me profile). v1 is image-only (PDF = non-goal).
// REUSES: edit/cards.jsx OwnerStoryCard (upload + persistent-success contract),
// LicenseCard (MEH-1270 role="status" success), components/KashrutBadgeStrip.
// ============================================================

// MEH-4467: a badatz is named in «מי משגיח» (SupervisorCard.jsx), not asked for
// here as a bare «בד״ץ». Badges already given keep their label above.
const REQUESTABLE_CODES = KASHRUT_CODES.filter((code) => code !== "badatz");

// Exported for isolation tests (EditTabKashrutCard.test.jsx) — see CategoriesCard.
export function KashrutCard({ profile, reportDirty = () => {}, onSave = () => {} }) {
  const t = useTranslations("dashboard.producer.kashrut");
  const tCert = useTranslations("dashboard.producer.certificates");
  const labelOf = useBadgeCodeLabel();
  // MEH-4159: kashrut codes only; the same list also carries certificates.
  const { requests, loaded: requestsLoaded, reload } = useBadgeRequests(KASHRUT_CODES);

  const approvedBadges = profile?.kashrut_badges || [];
  // MEH-2572: past its date the badge is off the page, though it stays in the list.
  const lapsed = kashrutLapsed(profile);
  const hasPending = requests.some((r) => r.status === "pending");
  // MEH-2518: a revoked badge stays in the list with its reason, like a
  // rejected request — the owner should see why it left the page.
  // A rejected/revoked row is history once a newer request for the same badge
  // exists (a re-request or renewal) — showing «התג הוסר» beside the re-approved
  // badge would contradict it.
  const openRequests = requests.filter(
    (r) =>
      r.status === "pending" ||
      ((r.status === "rejected" || r.status === "revoked") && !hasNewerRequest(requests, r)),
  );
  const isEmpty = approvedBadges.length === 0 && openRequests.length === 0;
  // MEH-2405: an approved badge is tappable on the public page only when a
  // certificate is servable for it (MEH-1672). Approved or pending with a
  // photo counts as covered — pending already shows its own chip below.
  const missingCert = requestsLoaded
    ? approvedBadges.filter(
        (code) =>
          !requests.some(
            (r) =>
              r.badge_code === code &&
              r.cert_url &&
              (r.status === "approved" || r.status === "pending"),
          ),
      )
    : [];

  return (
    <div className="space-y-4">
      {/* Chrome + heading live in the EditAccordionCard header (MEH-1116). */}
      {!lapsed && <p className="text-xs text-fg-muted">{t("intro")}</p>}

      {/* MEH-2572: first in the card, in place of the intro that asks whether
          there is a certificate. */}
      {lapsed && (
        <InlineMessage tone="info" variant="box" className="rounded-lg p-3" data-testid="kashrut-lapsed">
          {t("lapsed")}
          {requestsLoaded && ` ${t(hasPending ? "lapsed_pending" : "lapsed_next")}`}
        </InlineMessage>
      )}

      {/* MEH-1439: the owner filled the free-text kosher field but has no
          verified certificate — free-text drives NO public "כשר" filter
          appearance (MEH-986, verified-only). Explain why + point at the cert. */}
      {profile?.kosher?.trim() && !profile?.kashrut_verified_at && (
        <p data-testid="kashrut-filter-hint" className="text-xs text-fg-muted">
          {t("filter_hint")}
        </p>
      )}

      {/* MEH-4476: «בלי תעודת כשרות» — only while there is no certificate and
          no request waiting; the server refuses to store it beside a current
          one and clears it when a request is sent. */}
      {requestsLoaded &&
        !hasLiveKashrutBadge(profile) &&
        !hasPending && (
          <KashrutNoneSwitch profile={profile} onSave={onSave} />
        )}

      {/* MEH-4379: dairy / meat / parve. Saves on change, so it never adds to
          the card's unsaved-work flag. */}
      <KashrutKitchenField profile={profile} onSave={onSave} />

      {/* Zone 1 — approved badges (reuse the public strip + its expiry gate). */}
      {approvedBadges.length > 0 && !lapsed && (
        <div className="space-y-1.5">
          <span className="text-sm font-medium block">{t("approved_heading")}</span>
          <KashrutBadgeStrip
            badges={approvedBadges}
            verified_at={profile?.kashrut_verified_at}
            expires_at={profile?.kashrut_expires_at}
          />
          {missingCert.map((code) => (
            <p key={code} data-testid="kashrut-missing-cert" className="text-xs text-fg-muted">
              {t("missing_cert", { badge: labelOf(code) })}
            </p>
          ))}
        </div>
      )}

      {/* Zone 2 — own requests with status chips. */}
      {openRequests.length > 0 && (
        <ul className="space-y-1.5" data-testid="kashrut-requests">
          {openRequests.map((r) => {
            const closed = r.status === "rejected" || r.status === "revoked";
            return (
              <BadgeRequestRow
                key={r.id}
                label={labelOf(r.badge_code)}
                status={t(`status_${r.status}`)}
                tone={closed ? "error" : r.status === "pending" ? "warning" : "success"}
                note={closed ? r.notes : null}
              />
            );
          })}
        </ul>
      )}

      {isEmpty && <p className="text-xs text-fg-muted">{t("empty")}</p>}

      {/* Zone 3 — request form. */}
      <BadgeRequestForm
        idPrefix="kashrut"
        codes={REQUESTABLE_CODES}
        text={{ select: t("select_label"), placeholder: t("select_placeholder"), success: t("success"), photoHint: tCert("photo_hint") }}
        needsPhoto
        reportDirty={reportDirty}
        onSent={() => {
          reload();
          // MEH-4476: the server clears «בלי תעודת כשרות» on a request; keep the
          // page's copy in step, so the switch does not come back «on» if the
          // request is later rejected.
          onSave({ no_kashrut_certificate: false });
        }}
      />
    </div>
  );
}
