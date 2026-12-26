// @ts-check
"use client";

import { Link } from "@/i18n/navigation";
import { useTranslations } from "next-intl";
import { DownloadSimple, Star, Warning } from "@phosphor-icons/react";
import Button, { buttonLook } from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import Pressable from "@/components/ui/Pressable";

// Phosphor icon size used in this toolbar.
const ICON_SIZE_SM = 16;

function SearchInput({ value, onChange, onSearch }) {
  const t = useTranslations("admin");
  return (
    <Input inline size="md"
      placeholder={t("producers.toolbar.search_placeholder")}
      aria-label={t("producers.toolbar.search_placeholder")}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => e.key === "Enter" && onSearch()}
      className="flex-1 md:min-w-64"
    />
  );
}

function StatusSelect({ value, onChange }) {
  const t = useTranslations("admin");
  return (
    <Select inline size="sm"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={t("producers.table.columns.status")}
    >
      <option value="all">{t("producers.toolbar.all_statuses")}</option>
      <option value="approved">{t("producers.toolbar.active")}</option>
      <option value="pending">{t("producers.toolbar.pending")}</option>
      <option value="inactive">{t("producers.toolbar.suspended")}</option>
      <option value="rejected">{t("producers.toolbar.rejected")}</option>
      {/* MEH-2466: the backend has taken `?status=draft` since MEH-2100 (the
          "all"-without-param default deliberately hides drafts from the
          queue); without this option an owner-claim draft (MEH-2322) was
          reachable only by its edit URL. */}
      <option value="draft">{t("producers.toolbar.drafts")}</option>
    </Select>
  );
}

function IncompleteToggle({ active, count, onToggle }) {
  const t = useTranslations("admin");
  const cls = active
    ? "bg-warning-100 border-warning-400 text-warning-800"
    : "bg-surface border-border text-muted hover:border-warning-400";
  return (
    <Pressable
      onClick={() => onToggle((v) => !v)}
      className={`min-h-touch md:min-h-0 px-4 py-2 rounded-md text-sm border whitespace-nowrap transition ${cls}`}
      title={t("producers.toolbar.incomplete_title")}
    >
      <Warning size={ICON_SIZE_SM} weight="fill" className="inline align-[-2px]" aria-hidden="true" /> {active ? t("producers.toolbar.show_all") : t("producers.toolbar.incomplete_label")}
      {/* Drawn at 0 too: a badge that comes and goes changes the button's width,
          the toolbar wraps to a second line or back, and the table jumps 56px. */}
      <span className={`me-2 inline-flex items-center justify-center min-w-[1.5rem] h-5 px-1.5 rounded-full text-compact font-bold ${count > 0 ? "bg-warning-200 text-warning-900" : "bg-background-alt text-fg-muted"}`}>
        {count}
      </span>
    </Pressable>
  );
}

// MEH-2274 (MEH-1494 chunk B): the annual-review queue. Same shape as
// IncompleteToggle above on purpose — but it is a SERVER filter, not a
// client-side narrowing of the fetched list, because `recommended_at` is
// admin-only and never reaches the list payload. It therefore carries no
// count badge: the count IS the length of the filtered result, and showing a
// number beside a toggle that changes what is fetched would read as "N more
// exist elsewhere", which is not what it would mean.
function ReviewDueToggle({ active, onToggle }) {
  const t = useTranslations("admin");
  const cls = active
    ? "bg-warning-100 border-warning-400 text-warning-900"
    : "bg-surface border-border text-muted hover:border-warning-400";
  return (
    <Pressable
      onClick={() => onToggle((v) => !v)}
      className={`min-h-touch md:min-h-0 px-4 py-2 rounded-md text-sm border whitespace-nowrap transition ${cls}`}
      title={t("producers.toolbar.review_due_title")}
      aria-pressed={active}
    >
      <Star size={ICON_SIZE_SM} weight="fill" className="inline align-[-2px]" aria-hidden="true" />{" "}
      {active ? t("producers.toolbar.show_all") : t("producers.toolbar.review_due_label")}
    </Pressable>
  );
}

// Page freshness: live pages the owner has not confirmed for 60 days. A
// SERVER filter, same reason as ReviewDueToggle: last_confirmed_at is
// admin-only and the clause needs the clock.
function StaleToggle({ active, onToggle }) {
  const t = useTranslations("admin");
  const cls = active
    ? "bg-warning-100 border-warning-400 text-warning-900"
    : "bg-surface border-border text-muted hover:border-warning-400";
  return (
    <Pressable
      onClick={() => onToggle((v) => !v)}
      className={`min-h-touch md:min-h-0 px-4 py-2 rounded-md text-sm border whitespace-nowrap transition ${cls}`}
      aria-pressed={active}
      data-testid="admin-freshness-stale-toggle"
    >
      {active ? t("producers.toolbar.show_all") : t("producers.toolbar.freshness_stale_label")}
    </Pressable>
  );
}

function ToolbarActions({ onExport }) {
  const t = useTranslations("admin");
  return (
    <>
      {/* MEH-4467: not a chip. The chips before it choose what the table shows; this downloads a file. */}
      <Button onClick={onExport} variant="text" size="sm" leadingIcon={<DownloadSimple size={ICON_SIZE_SM} aria-hidden="true" />}>
        {t("producers.toolbar.export")}
      </Button>
      <Link
        href="/admin/producers/new"
        className={`${buttonLook("primary", "sm")} whitespace-nowrap`}
      >
        {t("producers.toolbar.new_producer")}
      </Link>
    </>
  );
}

// Toolbar for the admin producers page.
// MEH-2516: the Excel/CSV import button is gone — import published rows
// with no licence, photo or declaration; businesses arrive through the
// owner-claim link (MEH-2321) instead.
export default function AdminProducersToolbar({
  producerSearch, setProducerSearch,
  producerStatus, setProducerStatus,
  incompleteOnly, setIncompleteOnly, incompleteCount,
  reviewDueOnly, setReviewDueOnly,
  staleOnly, setStaleOnly,
  onSearch, onExport,
}) {
  const t = useTranslations("admin");
  return (
    // MEH-3917: md:flex-wrap — with the admin sidebar open, the one-line row
    // was 1437 px wide at 1280 and pushed «ייצוא» and «+ בית עסק חדש» off the
    // page; now the chips and actions drop to a second line instead.
    // Design pass 10/12, item 3: «חפש» comes right after its field in the DOM,
    // so on a phone they share one row and the status select takes the next
    // (one bar less above the list). Placed by source order, not by CSS, so
    // the screen, Tab and a screen reader agree (MEH-2747); on desktop the row
    // reads field, «חפש», status.
    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 md:flex md:flex-row md:flex-wrap">
      <SearchInput value={producerSearch} onChange={setProducerSearch} onSearch={onSearch} />
      <Button onClick={() => onSearch()} variant="primary" size="sm">
        {t("common.search")}
      </Button>
      <div className="max-md:col-span-2 max-md:[&>select]:w-full md:contents">
        <StatusSelect value={producerStatus} onChange={setProducerStatus} />
      </div>
      {/* MEH-3076: on a phone the three filters and the two actions wrap in
          rows of chips instead of stacking five full-width bars above the
          table. `md:contents` drops the wrapper from md up, so the desktop
          row is unchanged. */}
      <div className="flex flex-wrap gap-2 max-md:col-span-2 md:contents" data-testid="admin-producers-toolbar-chips">
        <IncompleteToggle active={incompleteOnly} count={incompleteCount} onToggle={setIncompleteOnly} />
        <ReviewDueToggle active={reviewDueOnly} onToggle={setReviewDueOnly} />
        <StaleToggle active={staleOnly} onToggle={setStaleOnly} />
        <ToolbarActions onExport={onExport} />
      </div>
    </div>
  );
}
