// @ts-check
"use client";

import React from "react";
import { Link } from "@/i18n/navigation";
import { useTranslations } from "next-intl";
import { CheckCircle, Cow, Medal, Seal, StarOfDavid, Warning, WarningCircle } from "@phosphor-icons/react";
import Pagination from "@/components/Pagination";
import AdminLoadError from "@/components/admin/AdminLoadError";
import StoryCardCanvas from "@/components/StoryCardCanvas";
import InfoTooltip from "@/components/InfoTooltip";
import AdminRowMenu from "@/components/admin/AdminRowMenu";
import TestBusinessTag from "@/components/admin/TestBusinessTag"; // MEH-2952
import AdminReviewChecklist from "./AdminReviewChecklist";
import AdminViewLink from "./AdminViewLink";
import { CopyClaimMessageButton, DraftOwnerBadge } from "./AdminDraftClaimActions";
import { DraftMissing } from "./AdminDraftMissing";
import { DraftLinkAge } from "./AdminDraftLinkAge";
import { DraftTwinNotice } from "./AdminDraftTwin";
import { SLA_STATUSES } from "./sla-statuses";
import { getProducerStatusLabel, getProducerStatusColor } from "@/lib/producer-status";
import { optimizeCloudinary } from "@/lib/cloudinary";
import { BADGE_CONFIG, isKashrutCurrent } from "@/lib/badges";
import { useBadgeCopy } from "@/lib/use-badge-copy";
import { formatDate } from "@/lib/format-date";
import ExternalLink from "@/components/ui/ExternalLink";
import Pressable from "@/components/ui/Pressable";
import { TABLE_HEAD, TABLE_HEAD_CELL, TABLE_ROW } from "@/components/ui/DataTable";

// Phosphor icon size used in trait tags + the action row.
const ICON_SIZE_SM = 16;
// Column count for the table — used by the empty-state and story-card
// sub-row's colSpan. MEH-509 PR3: bumped 6 → 7 (added Risk column).
// Seven columns on desktop; on a phone city/categories/tags/risk are hidden
// via `hidden lg:table-cell`.
//
// MEH-2070 (A-narrow): this is the approvals queue, the one admin surface a
// phone has to be able to finish work on, because manual approval is a LOCK.
// At 375 the seven-column table overflowed its `overflow-x-auto` far enough
// that the ACTIONS column sat at x = -168 — the approve/reject controls were
// off-screen on the inline axis, measured under MEH-2230, which fixed the
// kebab's vertical clamp and correctly left this for a layout decision.
//
// Four columns stay hidden on a phone: they are triage context (city,
// categories, tags, risk) and none of them is what the approve/reject decision
// is made on — that happens on the single-business screen. The three that stay
// are identity, state, and the control; since design pass 10/12 they are laid
// out as two lines per row (PHONE_ROW below), not three table columns. The
// detail rows are blocks there, so colSpan (7, for desktop) does not apply.
const TABLE_COLUMN_COUNT = 7;

// Design pass 10/12, item 3: below lg a row is two lines instead of three
// columns, so the actions no longer stack one per line beside a narrow name.
// Line 1: name (with its dot, tags, city) and the status badges; line 2: every
// action, side by side. The table, its sections and each row are blocks/flex
// there, so no column width is shared between rows (MEH-3818's sideways
// slides cannot happen). lg and up: the table is untouched.
const PHONE_ROW = "max-lg:flex max-lg:flex-wrap max-lg:items-start";
const PHONE_SUBROW = "max-lg:block [&>td]:max-lg:block";

// MEH-509 PR3: hardcoded score thresholds per spec. Constants here so a
// future tuning of the buckets only touches this file.
const RISK_LOW_MAX = 30;
const RISK_MED_MAX = 70;

function StatusBadge({ status }) {
  const t = useTranslations("admin");
  const label = getProducerStatusLabel(status, t);
  // MEH-4467: most rows are approved; a solid pill on each marks nothing, so the
  // usual state is text and every other state keeps its pill.
  if (status === "approved") return <span className="text-compact text-fg-muted">{label}</span>;
  const cls = getProducerStatusColor(status);
  return <span className={`text-compact px-2 py-1 rounded-full ${cls}`}>{label}</span>;
}

// MEH-1011 Chunk 2: "ממתין להשלמה" trail badge — shown when the admin has sent
// a request-changes (requested_changes ≠ null). Status stays pending; this
// flags that the producer owes a fix. The date is wrapped dir="ltr" so the
// RTL page doesn't flip its segments (bidi-isolate); full feedback in title.
export function AwaitingCompletionBadge({ producer }) {
  const t = useTranslations("admin");
  if (!producer.requested_changes) return null;
  const date = producer.changes_requested_at
    ? formatDate(producer.changes_requested_at, "he")
    : null;
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full bg-warning-100 text-warning-800 px-2 py-0.5 text-compact font-medium"
      title={producer.requested_changes}
    >
      {t("producers.table.awaiting_completion")}
      {date && <span dir="ltr" className="tabular-nums">{date}</span>}
    </span>
  );
}

// MEH-2210 chunk C: "שליחה חוזרת #n" — a business that came back from
// `rejected` through the owner's resubmit CTA. Shown only while it is in the
// queue again (status pending) and only when it actually resubmitted
// (resubmission_count > 0 — the count is history, so an approved business
// that once resubmitted does NOT wear it). The PRIOR rejection reason is kept
// on the row by chunk A (approve is what clears it), so the title carries it
// — the admin sees what she asked for last time without opening the card.
// Ordering of the queue is untouched: this is a badge, not a sort key.
export function ResubmissionBadge({ producer }) {
  const t = useTranslations("admin");
  const count = producer.resubmission_count ?? 0;
  if (count <= 0 || producer.status !== "pending") return null;
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full bg-gold-on-dark/30 text-gold-deep px-2 py-0.5 text-compact font-medium"
      title={producer.rejection_reason || undefined}
      data-testid="resubmission-badge"
      data-count={count}
    >
      {t("producers.table.resubmission_badge", { n: count })}
    </span>
  );
}

// MEH-2110: business-days-waiting badge. The count is computed SERVER-side
// (routers/admin.py via utils/clock.business_days_waiting) — this component
// only colours it, so the badge and the queue's sort order can never disagree
// about how old a row is.
//
// MEH-2161: `SLA_STATUSES` moved to ./sla-statuses, which now carries the full
// "which rows get SLA colours" rationale. It is imported rather than declared
// because `QueueSlaSummary` asks the SAME question and had to copy it.

export function WaitingBadge({ producer }) {
  const t = useTranslations("admin");
  const p = producer || {};
  const isQueued = SLA_STATUSES.includes(p.status);
  const isDraft = p.status === "draft";
  if (!isQueued && !isDraft) return null;

  const days = p.business_days_waiting ?? 0;
  // 0–1 neutral · 2 amber · >=3 red. Thresholds live here and in
  // __tests__/AdminQueueWaitingBadge.test.jsx, which pins each boundary.
  let cls = "bg-background-alt text-fg-muted";
  if (isQueued && days >= 3) cls = "bg-danger-100 text-danger-800";
  else if (isQueued && days === 2) cls = "bg-warning-100 text-warning-800";

  // The tooltip names WHICH timestamp it is showing rather than presenting a
  // creation date as if it were a submission — a pre-MEH-2100 row and every
  // draft have no stamp, and silently substituting one would misreport when
  // the clock started.
  //
  // MEH-2872: the same order the server counts from (routers/admin.py
  // _attach_aging, MEH-2869) — a draft from created_at; otherwise the latest
  // resubmission, then the first submission, then created_at — so the date in
  // the tooltip is always the moment the badge's number counts from.
  const source = isDraft
    ? "created"
    : p.resubmitted_at
      ? "resubmitted"
      : p.submitted_for_review_at
        ? "submitted"
        : "created";
  const stamp = {
    resubmitted: p.resubmitted_at,
    submitted: p.submitted_for_review_at,
    created: p.created_at,
  }[source];
  const when = stamp ? formatDate(stamp, "he", "dateTime") : null;
  const title = when ? t(`producers.table.waiting_tooltip_${source}`, { when }) : undefined;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-compact font-medium ${cls}`}
      data-testid="waiting-badge"
      data-days={days}
      title={title}
    >
      {t("producers.table.waiting_badge", { days })}
    </span>
  );
}

// MEH-509 PR3: Anthropic-Haiku-backed risk score badge.
// score=null → nothing: a pill on every unscored row said nothing (24/12).
// score ≤ 30 → green "סיכון נמוך", 31-70 → yellow "סיכון בינוני", >70 → red "סיכון גבוה".
// Tooltip surfaces the full reasoning when present.
function RiskBadge({ score, reasoning }) {
  const t = useTranslations("admin");
  if (typeof score !== "number") return null;
  let cls = "bg-danger-100 text-danger-700";
  let label = t("producers.table.risk.high");
  if (score <= RISK_LOW_MAX) {
    cls = "bg-primary/20 text-primary-dark";
    label = t("producers.table.risk.low");
  } else if (score <= RISK_MED_MAX) {
    cls = "bg-warning-100 text-warning-800";
    label = t("producers.table.risk.medium");
  }
  const display = `${label} (${score})`;
  return (
    <span
      // MEH-3816: one line — a wrapped «אין מידע» split the pill into two clipped blobs.
      className={`inline-block whitespace-nowrap text-compact px-2 py-1 rounded-full ${cls}`}
      title={reasoning || t("producers.table.risk.no_reasoning")}
    >
      {display}
    </span>
  );
}

// Three shapes, not one dot in three colours: the state must read without colour
// (WCAG 1.4.1) and no coloured dot stands beside a name (Sapir 29/12).
export function CompletenessBadge({ missing, priority }) {
  const t = useTranslations("admin");
  // MEH-2760: `missing` holds field slugs; the words are the owner dashboard's.
  const tField = useTranslations("dashboard.producer.completeness.fields");
  const fields = missing.map((slug) => tField(slug)).join(", ");
  if (priority === "red") {
    return (
      <span
        title={t("producers.table.completeness.missing_title", { fields })}
        className="inline-flex items-center leading-none cursor-help"
        role="img"
        aria-label={t("producers.table.completeness.missing_critical_aria")}
      >
        <WarningCircle size={ICON_SIZE_SM} weight="fill" className="text-danger-500" aria-hidden="true" />
      </span>
    );
  }
  if (priority === "yellow") {
    return (
      <span
        title={t("producers.table.completeness.missing_title", { fields })}
        className="inline-flex items-center leading-none cursor-help"
        role="img"
        aria-label={t("producers.table.completeness.missing_aria")}
      >
        <Warning size={ICON_SIZE_SM} weight="fill" className="text-warning-700" aria-hidden="true" />
      </span>
    );
  }
  return (
    <span
      title={t("producers.table.completeness.complete_title")}
      className="inline-flex items-center leading-none cursor-help opacity-60"
      role="img"
      aria-label={t("producers.table.completeness.complete_aria")}
    >
      <CheckCircle size={ICON_SIZE_SM} weight="fill" className="text-primary" aria-hidden="true" />
    </span>
  );
}

// MEH-2521: the admin ✡ follows VERIFIED kashrut — the same predicate the
// public kosher badge uses (lib/badges.js, case "kosher": MEH-986 + MEH-1260
// expiry) — never the free-text `producer.kosher` string, which no public
// surface renders. Same predicate as the public strip (lib/badges.js).
export function ProducerTags({ producer }) {
  const t = useTranslations("admin");
  const kosherBadge = useBadgeCopy()(BADGE_CONFIG.kosher);
  return (
    <div className="flex gap-2 flex-wrap">
      {/* MEH-2459: an organizer (markets / events, sells nothing) stays in the
          queue so the admin can approve it, but it is not a business — no
          license, no products, never «מאומת». The chip says so up front. */}
      {producer.kind === "organizer" && (
        <span
          title={t("producers.table.tags.organizer_title")}
          aria-label={t("producers.table.tags.organizer_title")}
          className="inline-flex items-center rounded-full bg-primary/10 text-primary-dark px-1.5 py-0.5 text-compact font-medium"
        >
          {t("producers.table.tags.organizer")}
        </span>
      )}
      {producer.verification_tier === "verified" && <span title={t("producers.table.tags.verified")}><Seal size={ICON_SIZE_SM} weight="fill" className="text-primary" aria-hidden="true" /></span>}
      {producer.grass_fed && <span title={t("producers.table.tags.grass_fed")}><Cow size={ICON_SIZE_SM} className="text-primary" aria-hidden="true" /></span>}
      {/* MEH-2699: owner-declared reservist claim, visible to the admin. */}
      {producer.reservist_owned && <span data-testid="admin-tag-reservist" title={t("producers.table.tags.reservist_owned")}><Medal size={ICON_SIZE_SM} className="text-primary" aria-hidden="true" /></span>}
      {/* MEH-2521: the organic (Leaf), delivery (Truck) and pickup (Package)
          tags are gone — each read a column no public surface shows any more
          (MEH-1259 organic; delivery is derived from delivery areas; pickup
          from ProducerLocation rows, MEH-2046/2060). */}
      {isKashrutCurrent(producer) && (
        <span data-testid="admin-tag-kashrut" title={kosherBadge.label}>
          <StarOfDavid size={ICON_SIZE_SM} className="text-primary" aria-hidden="true" />
        </span>
      )}
      {/* MEH-971 chunk 3: license-pending flag — license-required category with
          no license number. Unmissable text badge so the admin verifies before
          approving (the chunk-4 guard blocks approval without an override). */}
      {producer.license_pending && (
        <span
          title={t("producers.table.tags.license_pending_title")}
          aria-label={t("producers.table.tags.license_pending_title")}
          className="inline-flex items-center rounded-full bg-warning-100 text-warning-800 px-1.5 py-0.5 text-compact font-medium"
        >
          {t("producers.table.tags.license_pending")}
        </span>
      )}
      {/* MEH-1421 (MEH-1388 chunk 4a): read-only dedup signal — likely-duplicate
          producer (shared name/city). Signal only; approval is never blocked. */}
      {(producer._dup?.name || producer._dup?.city || producer._dup?.phone) && (
        <span
          title={t(dedupTitleKey(producer._dup))}
          aria-label={t("producers.table.tags.dedup")}
          className="inline-flex items-center gap-0.5 rounded-full bg-warning-100 text-warning-800 px-1.5 py-0.5 text-compact font-medium"
        >
          <Warning size={ICON_SIZE_SM} weight="fill" aria-hidden="true" />
          {t("producers.table.tags.dedup")}
        </span>
      )}
    </div>
  );
}

// MEH-3408: a shared phone is the strongest sign, so its title wins; the
// name/city titles keep their MEH-1421 order below it.
function dedupTitleKey(dup) {
  if (dup.phone) return "producers.table.tags.dedup_phone_title";
  if (dup.name && dup.city) return "producers.table.tags.dedup_both_title";
  return dup.name ? "producers.table.tags.dedup_name_title" : "producers.table.tags.dedup_city_title";
}

// MEH-1471: read-only self-reported attribution ("מאיפה שמעת עלינו?"). Admin-only
// (ProducerAdminOut). Renders the Hebrew option label, "אחר: <text>" for the
// free-text case, and "—" for producers who registered before the field existed.
// Option labels come from the auth namespace (single source of the Hebrew copy)
// so the strings aren't duplicated in the admin namespace.
function ReferralSource({ producer }) {
  const t = useTranslations("admin");
  const tOpt = useTranslations(
    "auth.register.producer.fields.referral_source.options",
  );
  const key = producer.referral_source;
  // MEH-4451: no answer → no line. «מאיפה שמעו: —» on every empty row was
  // noise (25 of them on one staging page).
  if (!key) return null;
  let value = tOpt(key);
  if (key === "other") {
    const other = (producer.referral_source_other || "").trim();
    if (other) value = `${tOpt("other")}: ${other}`;
  }
  return (
    <div className="text-xs text-muted mt-0.5">
      {t("producers.table.referral.label")}: {value}
    </div>
  );
}

export function ProducerActions({ producer, isStoryOpen, onQuickApprove, onRequestChanges, onReject, onToggleStatus, onDeleteProducer, onToggleStoryCard, onReload, isBusy }) {
  const t = useTranslations("admin");
  const p = producer;
  // UIS Pattern A (MEH-228): disable the in-flight action's button. `isBusy`
  // may be undefined if a caller doesn't pass it — default to never-busy.
  const busy = isBusy || (() => false);
  const isPending = p.status === "pending";
  return (
    // MEH-2587 (40px) → MEH-4482 (44px): below lg the actions are plain 16px-tall text links in a narrow
    // column — hard to hit with a thumb. Give each a 40px-tall row there (same
    // target height `.table-stack` gives the other admin tables' actions).
    // MEH-3816 (#42): from lg up each action is 32px tall, the desktop floor in
    // DESIGN.md «Interactive sizing minimums»; it was a bare 16px text line.
    <div className="flex gap-3 flex-wrap max-lg:gap-y-0 max-lg:*:min-h-touch max-lg:*:min-w-touch max-lg:*:justify-center max-lg:*:inline-flex max-lg:*:items-center lg:*:min-h-8 lg:*:inline-flex lg:*:items-center">
      {/* MEH-745 surfaced approve for two waiting states, `pending` and
          `pending_whatsapp`; the second was removed in MEH-2124, leaving one.
          MEH-1011 Chunk 2: pass the full producer so the approve-422 handler
          can open request-changes prefilled with the gate-matched chip. */}
      {isPending && (
        <Pressable onClick={() => onQuickApprove(p)} busy={busy(`approve:${p.id}`)} className="text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current text-xs font-medium disabled:opacity-50 disabled:cursor-not-allowed disabled:no-underline">
          {t("producers.table.actions.approve_short")}
        </Pressable>
      )}
      {/* MEH-1011 Chunk 2: non-terminal "please complete" request — pending only. */}
      {isPending && (
        <Pressable onClick={() => onRequestChanges(p)} busy={busy(`request-changes:${p.id}`)} className="text-accent underline decoration-[1.5px] underline-offset-[5px] decoration-accent/35 hover:decoration-current text-xs font-medium disabled:opacity-50 disabled:cursor-not-allowed disabled:no-underline">
          {t("producers.table.actions.request_changes")}
        </Pressable>
      )}
      <Link href={`/admin/producers/${p.id}/edit`} className="inline-flex items-center justify-center min-w-8 text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current text-xs">
        {t("common.edit")}
        <span className="sr-only">: {p.name}</span>
      </Link>
      <AdminViewLink producer={p} />
      {/* MEH-1027 Chunk A: secondary + destructive actions live in the kebab
          (MEH-1023 pattern) — same guards, same handlers, same busy keys as
          the inline buttons they replace; only the trigger location moved.
          Story-card behavior is unchanged (reposition only). MEH-2509 removed
          the ambassador item (it duplicated «בחירת העורכות»). */}
      <AdminRowMenu
        ariaLabel={`${t("producers.table.actions.menu_aria")}: ${p.name}`}
        items={[
          ...(p.status === "approved" || p.status === "inactive"
            ? [{
                key: "status",
                label: p.status === "approved" ? t("producers.table.actions.suspend") : t("producers.table.actions.activate"),
                disabled: busy(`status:${p.id}`),
                onSelect: () => onToggleStatus(p),
              }]
            : []),
          ...(p.status === "approved" && p.slug
            ? [{
                key: "story",
                label: t("producers.table.actions.story_card"),
                onSelect: () => onToggleStoryCard(p.id),
              }]
            : []),
          // MEH-3026: the «אשרי בלי רישיון» item is gone — a plain approve no
          // longer 422s on a missing licence number.
          // MEH-226: reject is terminal and emails the business owner, so it
          // lives in the kebab with tone="danger" (MEH-1023 destructive-action
          // convention) rather than in the always-visible strip beside
          // approve. Pending-only — the same guard as approve and
          // request-changes above; the backend has no status guard on reject,
          // so this is a UI affordance, not the enforcement.
          ...(isPending
            ? [{
                key: "reject",
                label: t("producers.table.actions.reject"),
                tone: /** @type {"danger"} */ ("danger"),
                disabled: busy(`reject:${p.id}`),
                onSelect: () => onReject(p),
              }]
            : []),
          {
            key: "delete",
            label: t("common.delete"),
            tone: /** @type {"danger"} */ ("danger"),
            disabled: busy(`delete:${p.id}`),
            onSelect: () => onDeleteProducer(p.id, p.name),
          },
        ]}
      />
      {/* MEH-2495: ownerless drafts only — mint a claim link and copy the
          ready message in one click. Last, on its own line (basis-full), so
          the manual-copy box it may open sits under the row's actions. */}
      <CopyClaimMessageButton producer={p} onStale={onReload} onMinted={onReload} />
    </div>
  );
}

// MEH-1232: pending-approval photo preview. Statuses whose gallery the admin
// must eyeball BEFORE approving (photo-quality gate at manual approval — the
// MEH-799 gate only checks images is non-empty, not that they render).
//
// MEH-2161: this is NOT `SLA_STATUSES` and must not be merged into it, even
// though both read `["pending"]` today. They answer different questions — "is
// this row waiting on us" versus "must a human look at its photos before
// approving" — and the values match by coincidence, not by definition. Merging
// them would mean a future change to the photo-review policy silently moved the
// SLA clock. Two owners for one fact is a smell; one owner for two facts is
// worse, because the coupling is invisible at both call sites.
const PENDING_PHOTO_STATUSES = ["pending"];
// Max thumbnails before collapsing the rest into a "+N" indicator.
const PENDING_THUMB_MAX = 4;
// Rendered thumbnail box (px). Small on purpose — the admin judges quality at a
// glance; clicking opens the full original in a new tab.
const PENDING_THUMB_PX = 72;
// Cloudinary delivery width for the thumbnail (2× the box for retina crispness).
const PENDING_THUMB_CLOUDINARY_W = 160;

// MEH-1232: single gallery thumbnail. Renders through optimizeCloudinary at a
// small width; a load error (broken/404 URL like the MEH-1222 "https://bread.jpg",
// or a CSP-blocked host) swaps to a red ⚠ marker so the admin sees at a glance
// that an image is broken. The anchor opens the ORIGINAL (untransformed) URL in
// a new tab. Uses <img> (not next/image) to match the existing admin gallery
// pattern (ProducerForm.jsx:617) and to let onError fire on any bad host.
function PendingPhotoThumb({ url, index, producerName, t }) {
  const [broken, setBroken] = React.useState(false);
  const alt = t("producers.table.photo_preview.thumb_alt", { index: index + 1, name: producerName });
  return (
    <ExternalLink
      href={url}
      newTab
      title={alt}
      className="relative block shrink-0 rounded-sm overflow-hidden border border-border bg-background focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      style={{ width: PENDING_THUMB_PX, height: PENDING_THUMB_PX }}
    >
      {broken ? (
        <span
          role="img"
          aria-label={t("producers.table.photo_preview.broken")}
          title={t("producers.table.photo_preview.broken")}
          className="flex h-full w-full items-center justify-center bg-danger-50 text-danger-600"
        >
          <Warning size={24} weight="fill" aria-hidden="true" />
        </span>
      ) : (
        // raw img: the URL is producer-submitted and may be ANY host (the
        // MEH-1222 "https://bread.jpg" case). next/image rejects hosts absent
        // from remotePatterns instead of firing onError, which is exactly the
        // broken-image signal this admin thumb exists to show.
        // eslint-disable-next-line @next/next/no-img-element -- an admin thumbnail Cloudinary already sized; next/image would resize it a second time
        <img
          src={optimizeCloudinary(url, { width: PENDING_THUMB_CLOUDINARY_W })}
          alt={alt}
          onError={() => setBroken(true)}
          className="h-full w-full object-cover"
        />
      )}
    </ExternalLink>
  );
}

// MEH-1232: horizontal strip of up to PENDING_THUMB_MAX thumbnails + a "+N"
// overflow box. Rendered as an always-visible sub-row for pending producers so
// the photos are in front of the admin at approval time (no extra click).
function PendingPhotoStrip({ producer }) {
  const t = useTranslations("admin");
  const images = producer.images || [];
  const shown = images.slice(0, PENDING_THUMB_MAX);
  const extra = images.length - shown.length;
  return (
    <div className="flex items-center gap-2 pt-1">
      <span className="text-xs text-muted me-1">{t("producers.table.photo_preview.label")}</span>
      {shown.map((url, i) => (
        <PendingPhotoThumb key={`${url}-${i}`} url={url} index={i} producerName={producer.name} t={t} />
      ))}
      {extra > 0 && (
        <span
          className="inline-flex shrink-0 items-center justify-center rounded-sm border border-border bg-background text-xs font-medium text-muted"
          style={{ width: PENDING_THUMB_PX, height: PENDING_THUMB_PX }}
          title={t("producers.table.photo_preview.more_alt", { count: extra })}
          aria-label={t("producers.table.photo_preview.more_alt", { count: extra })}
        >
          +{extra}
        </span>
      )}
    </div>
  );
}

function AdminProducersRow({ producer, isStoryOpen, handlers, checklist }) {
  const p = producer;
  const { missing, priority } = p._completeness;
  // MEH-1232: pending rows carry a photo-preview sub-row iff they have images.
  const showPhotoPreview =
    PENDING_PHOTO_STATUSES.includes(p.status) && (p.images?.length || 0) > 0;
  // MEH-1396: the same pending statuses carry the pre-approval review checklist
  // (soft aid before "אשר"), independent of whether images exist.
  const showReviewChecklist =
    !!checklist && PENDING_PHOTO_STATUSES.includes(p.status);
  return (
    <React.Fragment>
      <tr className={`${TABLE_ROW} ${PHONE_ROW}`}>
        <td className="px-4 py-3 font-medium max-lg:flex-1 max-lg:min-w-0">
          <div className="flex items-center gap-2">
            <CompletenessBadge missing={missing} priority={priority} />
            <span>{p.name}</span>
          </div>
          {/* Below lg the city column is hidden; its value rides under the name. */}
          {p.city && <div className="lg:hidden text-xs font-normal text-muted mt-0.5">{p.city}</div>}
          {/* MEH-2952 chunk 4: in the name cell, not the lg-only tags cell,
              so a phone sees that this «approved» row is off the site. */}
          <TestBusinessTag producerId={p.id} />
          <ReferralSource producer={p} />
        </td>
        <td className="hidden lg:table-cell px-4 py-3 text-muted">{p.city || "—"}</td>
        <td className="hidden lg:table-cell px-4 py-3 text-xs">{p.categories?.map((c) => c.name).join(", ") || "—"}</td>
        <td className="hidden lg:table-cell px-4 py-3 text-xs"><ProducerTags producer={p} /></td>
        <td className="px-4 py-3 max-lg:shrink-0 max-lg:max-w-[50%]">
          <div className="flex flex-col items-start gap-1">
            <StatusBadge status={p.status} />
            {/* MEH-2495: drafts only — has the owner claimed it yet? */}
            <DraftOwnerBadge producer={p} />
            {/* MEH-3409: claimed drafts — what the owner still has to fill in. */}
            <DraftMissing producer={p} />
            {/* MEH-2496: ownerless drafts — when the latest link went out. */}
            <DraftLinkAge producer={p} />
            {/* MEH-3865: an ownerless draft and an owner's own page look like one business. */}
            <DraftTwinNotice producer={p} onMerged={handlers.onReload} />
            <AwaitingCompletionBadge producer={p} />
            <ResubmissionBadge producer={p} />
            <WaitingBadge producer={p} />
          </div>
        </td>
        <td className="hidden lg:table-cell px-4 py-3"><RiskBadge score={p.risk_score} reasoning={p.risk_reasoning} /></td>
        <td className="px-4 py-3 max-lg:basis-full max-lg:pt-0 max-lg:pb-2">
          <ProducerActions producer={p} isStoryOpen={isStoryOpen} {...handlers} />
        </td>
      </tr>
      {showPhotoPreview && (
        <tr className={PHONE_SUBROW}>
          <td colSpan={TABLE_COLUMN_COUNT} className="px-6 pt-0 pb-4 bg-background/30">
            <PendingPhotoStrip producer={p} />
          </td>
        </tr>
      )}
      {showReviewChecklist && (
        <tr className={PHONE_SUBROW}>
          <td colSpan={TABLE_COLUMN_COUNT} className="px-6 pt-0 pb-4 bg-background/30">
            <AdminReviewChecklist
              open={checklist.openId === p.id}
              onToggleOpen={() => checklist.toggleOpen(p.id)}
              checkedIds={checklist.checked[p.id]}
              onToggleItem={(itemId) => checklist.toggleItem(p.id, itemId)}
              items={checklist.items}
              itemsError={checklist.itemsError}
              onReloadItems={checklist.reloadItems}
              checksRead={checklist.checksRead[p.id]}
              onReloadChecks={() => checklist.loadChecks(p.id)}
              saving={!!checklist.saving[p.id]}
              /* MEH-1399 chunk 4: the evidence dossier reads this row's own
                 ProducerAdminOut fields — no extra fetch. */
              producer={p}
              onGooglePlaceLinked={(placeId) => handlers.onGooglePlaceLinked?.(p.id, placeId)}
            />
          </td>
        </tr>
      )}
      {isStoryOpen && (
        <tr className={PHONE_SUBROW}>
          <td colSpan={TABLE_COLUMN_COUNT} className="px-6 pb-5 bg-background/60">
            <StoryCardCanvas
              producer={p}
              onUploaded={(url) => handlers.onUploadStoryCard(p.id, url)}
              onClose={() => handlers.onToggleStoryCard(p.id)}
            />
          </td>
        </tr>
      )}
    </React.Fragment>
  );
}

function TableHead() {
  const t = useTranslations("admin");
  // MEH-2126: the legend documents what each status VALUE means, so it has to
  // match the values the backend can actually emit. It previously listed
  // `suspended`, which admin.py emits zero times, and omitted `draft`, which
  // is where every new registration starts (MEH-2100) — the legend defined a
  // status that does not exist while leaving out the most common one. Read in
  // machine order now: draft -> pending -> approved/rejected/inactive.
  const statusTooltip = (
    <>
      {t("producers.table.status_tooltip_draft")}
      <br />
      {t("producers.table.status_tooltip_pending")}
      <br />
      {t("producers.table.status_tooltip_approved")}
      <br />
      {t("producers.table.status_tooltip_rejected")}
      <br />
      {t("producers.table.status_tooltip_inactive")}
    </>
  );
  return (
    <thead className={`${TABLE_HEAD} max-lg:block`}>
      <tr className={PHONE_ROW}>
        {/* MEH-3818: below lg the name column takes all the width the other two
            leave, and they keep their own content's width. Shared out by the
            browser instead, a search that swapped the rows re-divided it and
            slid every cell sideways (CLS 0.14 on a phone, MEH-3809 guard). */}
        <th scope="col" className={`${TABLE_HEAD_CELL} max-lg:flex-1`}>{t("producers.table.columns.name")}</th>
        <th scope="col" className={`hidden lg:table-cell ${TABLE_HEAD_CELL}`}>{t("producers.table.columns.city")}</th>
        <th scope="col" className={`hidden lg:table-cell ${TABLE_HEAD_CELL}`}>{t("producers.table.columns.categories")}</th>
        <th scope="col" className={`hidden lg:table-cell ${TABLE_HEAD_CELL}`}>{t("producers.table.columns.tags")}</th>
        {/* MEH-3818: no wrap. On a phone the label and its (i) broke onto two
            lines whenever the rows below narrowed the column, so a search
            result moved the whole table 20px (CLS 0.17, MEH-3809 guard). */}
        <th scope="col" className={`${TABLE_HEAD_CELL} whitespace-nowrap max-lg:shrink-0`}>
          {t("producers.table.columns.status")}
          <InfoTooltip content={statusTooltip} label={t("producers.table.status_tooltip_label")} position="bottom" />
        </th>
        <th scope="col" className={`hidden lg:table-cell ${TABLE_HEAD_CELL}`}>{t("producers.table.columns.risk")}</th>
        {/* Below lg the actions are the second line of each row, under its name. */}
        <th scope="col" className={`hidden lg:table-cell ${TABLE_HEAD_CELL}`}>{t("producers.table.columns.actions")}</th>
      </tr>
    </thead>
  );
}

function EmptyRow({ incompleteOnly }) {
  const t = useTranslations("admin");
  return (
    <tr className={PHONE_SUBROW}>
      <td colSpan={TABLE_COLUMN_COUNT} className="text-center py-8 text-muted">
        {incompleteOnly ? t("producers.table.all_complete") : t("producers.table.empty")}
      </td>
    </tr>
  );
}

export default function AdminProducersTable({
  rows, incompleteOnly, storyCardOpenId, onSetStoryCardOpenId, loadError, reading = false, onRetryLoad,
  onQuickApprove, onRequestChanges, onReject, onToggleStatus, onDeleteProducer,
  onUploadStoryCard, onGooglePlaceLinked, isBusy, checklist,
  page, totalPages, perPage, onPageChange, onPerPageChange, visibleCount,
}) {
  const onToggleStoryCard = (id) =>
    onSetStoryCardOpenId((prev) => (prev === id ? null : id));
  const handlers = {
    onQuickApprove, onRequestChanges, onReject, onToggleStatus, onDeleteProducer,
    onUploadStoryCard, onToggleStoryCard, onGooglePlaceLinked, isBusy,
    // MEH-2495: a claim-link 409 means the row is stale — reload the list.
    onReload: onRetryLoad,
  };
  return (
    <div className="bg-surface border border-border rounded-md overflow-hidden">
      <div className="overflow-x-auto">
        <table className="table-keep w-full text-sm max-lg:block">
          <TableHead />
          {/* MEH-3818: a new set of rows (a search, a filter, another page) is
              a new list, drawn in place of the old one. Keyed by its ids, a
              row the search kept was moved from far down the old list to the
              top, which the browser counts as a layout shift (CLS 0.13 on a
              phone, MEH-3809 guard). The same rows re-read (after an approve)
              keep their key and their open menus. */}
          <tbody key={rows.map((p) => p.id).join(",")} aria-busy={reading} className={`max-lg:block ${reading ? "opacity-60 transition-opacity" : ""}`}>
            {/* MEH-2096: a failed fetch must never reuse EmptyRow — "no
                businesses awaiting approval" is the one message that must be
                true, because manual approval has no automatic fallback. */}
            {loadError && (
              <tr className={PHONE_SUBROW}>
                <td colSpan={TABLE_COLUMN_COUNT} className="py-6">
                  <AdminLoadError onRetry={onRetryLoad} testId="admin-producers-load-error" />
                </td>
              </tr>
            )}
            {!loadError && rows.length === 0 && <EmptyRow incompleteOnly={incompleteOnly} />}
            {rows.map((p) => (
              <AdminProducersRow
                key={p.id}
                producer={p}
                isStoryOpen={storyCardOpenId === p.id}
                handlers={handlers}
                checklist={checklist}
              />
            ))}
          </tbody>
        </table>
      </div>
      {/* MEH-23 — numbered pagination + per-page selector. */}
      {visibleCount > perPage && (
        <div className="px-4 py-3 border-t border-border">
          <Pagination
            page={page} totalPages={totalPages} onChange={onPageChange}
            perPage={perPage} onPerPageChange={onPerPageChange}
          />
        </div>
      )}
    </div>
  );
}
