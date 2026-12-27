// @ts-check
"use client";

/**
 * Module:   SpecialHoursEditor
 * Purpose:  Per-date overrides ABOVE the weekly order window — "ערב ראש השנה
 *           09:00–13:00", "כיפור: סגור" — for the producer dashboard. A list
 *           of date rows (date · closed/open · ranges · note) plus suggestion
 *           chips built from lib/holidays.js that ADD rows and never apply
 *           anything on their own (Sapir's ruling ב). Opt-in: a business that
 *           never touches it stores NULL and its public page shows nothing.
 * Does NOT: edit the weekly window (OrderWindowEditor.jsx) or store hours
 *           (HoursCard / LocationHoursField) — the override is order-axis only (ruling א).
 *           Mounted as a section of the «שעות» card (HoursCard.jsx, MEH-3790).
 *           It does not derive "open now"; the public page owns that
 *           (lib/order-window-status.js). Past dates are not editable here: they are
 *           dropped on load and therefore on the next save (ruling ג).
 * Related:  frontend/lib/special-hours.js (rows ⇄ payload, issues, chips),
 *           edit/OrderWindowEditor.jsx (the row/save/dirty pattern this
 *           follows and whose range copy it reuses),
 *           backend/app/routers/producer_me.py (PUT /producers/me).
 * History:  MEH-2264 (MEH-1889 chunk B) — creation.
 */

import { useState, useEffect, useMemo } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Warning, CheckCircle, Plus, X } from "@phosphor-icons/react";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import { israelToday } from "@/lib/israel-date";
import { warnClosedDayOrders } from "@/lib/closed-day-orders"; // MEH-3770
import { nextOrderRange } from "@/lib/order-window-editor";
import {
  MAX_SPECIAL_DATES,
  MAX_SPECIAL_NOTE_LENGTH,
  addHolidayRows,
  emptySpecialRow,
  holidayChips,
  rowsFromSpecialHours,
  serializeSpecialHours,
  specialHoursIssues,
  canAddSpecialRange,
} from "@/lib/special-hours";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import Input from "@/components/ui/Input";
import DateField from "@/components/ui/DateField";
import Checkbox from "@/components/ui/Checkbox";
import IconButton from "@/components/ui/IconButton";
import TimeOfDaySelect from "@/components/ui/TimeOfDaySelect";
import { useMountMoment } from "@/lib/use-client-store";
import { useSeededDraft } from "@/lib/use-seeded-state";
import { useSeen } from "@/lib/use-seen";
import Pressable from "@/components/ui/Pressable";

/** @param {{ profile?: any, onSave?: any, reportDirty?: (key: string, dirty: boolean) => void }} props */
export default function SpecialHoursEditor({ profile, onSave, reportDirty = () => {} }) {
  const t = useTranslations("dashboard.producer.special_hours");
  const tClosed = useTranslations("dashboard.producer.closed_day_orders");
  const locale = useLocale();
  const tHoliday = useTranslations("holidays");
  // Range mechanics and the save/revert buttons REUSE the order-window copy —
  // same nouns, same verbs, and one place to fix them.
  const tRange = useTranslations("dashboard.producer.order_window");
  const seed = profile?.special_hours ?? null;
  const seen = useSeen(profile, seed); // MEH-3625

  // "Today" is read once per mount, after mount: the editor is client-only
  // (the dashboard fetches the profile in the browser), and a stable value
  // keeps every derived list below consistent for the life of the form.
  // MEH-4467: the mount moment (null on the server), not an effect.
  const mountMoment = useMountMoment();
  const today = mountMoment ? israelToday(mountMoment) : null;

  const seedRows = useMemo(
    () => (today ? rowsFromSpecialHours(seed, today) : []),
    [seed, today],
  );
  const seedPayload = useMemo(() => JSON.stringify(serializeSpecialHours(seedRows)), [seedRows]);
  // Re-seed when the stored value (or the clock) changes under us — during
  // render, not in an effect (MEH-4467). seedRows is memoised on [seed, today].
  // Typed loosely, as the old useState([]) was: new rows (addRow) carry no asUsual.
  // MEH-4467: the answer to a save never wipes what she typed while it was on its way.
  const [rows, setRows, , send] = useSeededDraft(seedRows, {
    make: () => /** @type {any[]} */ (seedRows),
    toKey: (r) => JSON.stringify(r),
  });
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(/** @type {string | false} */ (false));
  const [errorMsg, setErrorMsg] = useState(null);

  const current = serializeSpecialHours(rows);
  // MEH-4467: by date, not by row order: the stored rows come back sorted.
  const currentKey = JSON.stringify(Object.entries(current ?? {}).sort(([a], [b]) => a.localeCompare(b)));
  const dirty = JSON.stringify(current) !== seedPayload;
  const issues = today ? specialHoursIssues(rows, today) : [];
  const issueByRow = new Map(issues.map((issue) => [issue.index, issue.reason]));
  // MEH-2741: the chip label (and the note it prefills) is the holiday's name
  // in the reader's locale — lib/holidays.js holds dates, not words.
  const chips = (today ? holidayChips(rows, today) : []).map((chip) => ({
    ...chip,
    name: tHoliday(`${chip.key}.name`),
  }));
  const isEmpty = rows.length === 0;
  // Saving is gated on the clock having been read, EXPLICITLY. Before mount
  // `issues` is [] only because there is no `today` to validate against — not
  // because the rows are valid — so an empty issues list must never be what
  // lets a save through. (Pre-mount `dirty` also happens to be false, but that
  // is a coincidence of the seed, not the guard.)
  const canSave = today !== null && dirty && !saving;

  useEffect(() => {
    reportDirty("specialHours", dirty);
    return () => reportDirty("specialHours", false);
  }, [dirty, reportDirty]);

  const touch = () => {
    setSaved(false);
    setErrorMsg(null);
  };

  const patchRow = (i, patch) => {
    setRows((prev) => prev.map((row, idx) => (idx === i ? { ...row, ...patch } : row)));
    touch();
  };

  const patchRange = (i, rangeIdx, patch) => {
    setRows((prev) =>
      prev.map((row, idx) =>
        idx === i
          ? {
              ...row,
              ranges: row.ranges.map((r, ri) => (ri === rangeIdx ? { ...r, ...patch } : r)),
            }
          : row,
      ),
    );
    touch();
  };

  const addRange = (i) => {
    setRows((prev) =>
      prev.map((row, idx) =>
        idx === i && canAddSpecialRange(row)
          ? { ...row, ranges: [...row.ranges, nextOrderRange(row.ranges[row.ranges.length - 1])] }
          : row,
      ),
    );
    touch();
  };

  const removeRange = (i, rangeIdx) => {
    setRows((prev) =>
      prev.map((row, idx) =>
        idx === i && row.ranges.length > 1
          ? { ...row, ranges: row.ranges.filter((_, ri) => ri !== rangeIdx) }
          : row,
      ),
    );
    touch();
  };

  const addRow = () => {
    if (rows.length >= MAX_SPECIAL_DATES) return;
    setRows((prev) => [...prev, emptySpecialRow()]);
    touch();
  };

  const removeRow = (i) => {
    setRows((prev) => prev.filter((_, idx) => idx !== i));
    touch();
  };

  const applyChip = (chip) => {
    if (chip.added) return;
    setRows((prev) => addHolidayRows(prev, chip).slice(0, MAX_SPECIAL_DATES));
    touch();
  };

  const revertChanges = () => {
    setRows(seedRows);
    setSaved(false);
    setErrorMsg(null);
  };

  const handleSave = async () => {
    if (!canSave) return;
    if (issues.length > 0) {
      setErrorMsg(issues[0].reason === "invalid_date" ? t("invalid_date") : tRange(issues[0].reason));
      return;
    }
    setSaving(true);
    setSaved(false);
    setErrorMsg(null);
    try {
      const payload = { special_hours: current };
      onSave(seen.saved(payload, await send(rows, () => api.put("/producers/me", seen.add(payload)))));
      // MEH-4467: «נשמר» is said about what was sent; an edit after it hides it.
      setSaved(currentKey);
      // MEH-3770: orders she already accepted on a date she just closed.
      // Only dates newly closed in this save, from today on: a note edit does
      // not re-warn about a date she closed (and saw the warning for) before.
      const isClosed = (entry) => Array.isArray(entry?.ranges) && entry.ranges.length === 0;
      const wasClosed = serializeSpecialHours(seedRows) || {};
      const closedDates = Object.entries(current || {})
        .filter(([day, entry]) => isClosed(entry) && day >= today && !isClosed(wasClosed[day]))
        .map(([day]) => day);
      if (closedDates.length > 0) warnClosedDayOrders({ dates: closedDates }, { t: tClosed, locale });
    } catch (error) {
      setErrorMsg(detailToMessage(error?.response?.data?.detail) || tRange("save_error"));
    } finally {
      setSaving(false);
    }
  };

  const reasonText = (reason) => (reason === "invalid_date" ? t("invalid_date") : tRange(reason));

  return (
    <div data-testid="special-hours-editor">
      {/* Honest empty state (ADR-014 voice, feminine like its OrderWindowEditor
          sibling) — the consequence, and the two ways in. */}
      {isEmpty && (
        <p className="mb-4 text-xs text-fg-muted" data-testid="special-hours-empty">
          {t("empty_state")}
        </p>
      )}

      {/* Suggestion chips (ruling ב): each ADDS closed rows for the holiday's
          dates, note prefilled. A chip whose dates are all present is shown
          taken, so the owner sees what she already covered. */}
      {chips.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2" data-testid="special-hours-chips">
          <span className="text-xs text-fg-muted">{t("chips_label")}</span>
          {chips.map((chip) => (
            <Pressable
              key={chip.key}
              type="button"
              onClick={() => applyChip(chip)}
              busy={saving} disabled={chip.added}
              aria-pressed={chip.added}
              data-testid={`special-hours-chip-${chip.key}`}
              className="inline-flex min-h-touch items-center rounded-full border border-border px-3 py-1 text-xs text-text transition hover:border-primary md:min-h-8 disabled:cursor-default disabled:border-primary/40 disabled:bg-primary/10 disabled:text-primary-dark"
            >
              {chip.name}
            </Pressable>
          ))}
        </div>
      )}

      <div className="[container:hours/inline-size] space-y-3">
        {rows.map((row, i) => {
          const issueReason = issueByRow.get(i);
          return (
            <div
              key={row.id}
              className="rounded-md border border-border p-3"
              data-testid="special-hours-row"
              data-date={row.date || undefined}
            >
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <DateField
                  size="xs"
                  block={false}
                  value={row.date}
                  min={today ?? undefined}
                  onChange={(v) => patchRow(i, { date: v })}
                  ariaLabel={t("date_label")}
                  testId={`special-hours-date-${i}`}
                  className="numeric"
                />
                <Checkbox
                  className="flex items-center gap-2 text-sm"
                  checked={row.closed}
                  onChange={(e) => patchRow(i, { closed: e.target.checked })}
                  data-testid={`special-hours-closed-${i}`}
                >
                  <span>{t("closed_toggle")}</span>
                </Checkbox>
                <IconButton
                  onClick={() => removeRow(i)}
                  label={`${row.date || t("date_label")}: ${t("remove_date")}`}
                  data-testid={`special-hours-remove-${i}`}
                  className="ms-auto text-fg-muted hover:text-error transition p-1"
                >
                  <X size={14} aria-hidden="true" />
                </IconButton>
              </div>

              {!row.closed && (
                <div className="mt-2 flex flex-col gap-1.5">
                  {row.ranges.map((range, rangeIdx) => (
                    <div key={rangeIdx} className="flex items-center gap-2">
                      {/* Time range is inherently LTR numeric (HH:MM–HH:MM). rtl-ok */}
                      <div className="flex [@container_hours_(max-width:12rem)]:flex-wrap items-center gap-2" dir="ltr">
                        <TimeOfDaySelect
                          value={range.from}
                          onChange={(v) => patchRange(i, rangeIdx, { from: v })}
                          ariaLabel={`${row.date} ${tRange("from_label")} ${rangeIdx + 1}`}
                        />
                        <span aria-hidden="true" className="text-fg-muted">–</span>
                        <TimeOfDaySelect
                          value={range.to}
                          onChange={(v) => patchRange(i, rangeIdx, { to: v })}
                          ariaLabel={`${row.date} ${tRange("to_label")} ${rangeIdx + 1}`}
                        />
                      </div>
                      {row.ranges.length > 1 && (
                        <IconButton
                          onClick={() => removeRange(i, rangeIdx)}
                          label={`${row.date}: ${tRange("remove_range")}`}
                          data-testid={`special-hours-remove-range-${i}-${rangeIdx}`}
                          className="text-fg-muted hover:text-error transition p-1"
                        >
                          <X size={14} aria-hidden="true" />
                        </IconButton>
                      )}
                    </div>
                  ))}
                  {canAddSpecialRange(row) && (
                    <Pressable
                      type="button"
                      onClick={() => addRange(i)}
                      data-testid={`special-hours-add-range-${i}`}
                      className="inline-flex min-h-touch items-center gap-1 self-start text-xs font-medium text-primary transition hover:text-primary-dark md:min-h-8"
                    >
                      <Plus size={12} weight="bold" aria-hidden="true" />
                      {tRange("add_range")}
                    </Pressable>
                  )}
                </div>
              )}

              <Input inline size="xs"
                type="text"
                value={row.note}
                maxLength={MAX_SPECIAL_NOTE_LENGTH}
                onChange={(e) => patchRow(i, { note: e.target.value })}
                aria-label={t("note_label")}
                placeholder={t("note_placeholder")}
                data-testid={`special-hours-note-${i}`}
                className="mt-2 w-full"
              />

              {issueReason && (
                <InlineMessage as="span" size="xs" className="mt-1 block">
                  {reasonText(issueReason)}
                </InlineMessage>
              )}
            </div>
          );
        })}
      </div>

      {rows.length < MAX_SPECIAL_DATES && (
        <Pressable
          type="button"
          onClick={addRow}
          data-testid="special-hours-add-date"
          className="tap-area mt-3 inline-flex items-center gap-1 text-xs font-medium text-primary hover:text-primary-dark transition"
        >
          <Plus size={12} weight="bold" aria-hidden="true" />
          {t("add_date")}
        </Pressable>
      )}

      {errorMsg && (
        <InlineMessage size="xs" className="mt-4 flex items-center gap-1.5">
          <Warning size={16} weight="fill" aria-hidden="true" className="shrink-0" />
          {errorMsg}
        </InlineMessage>
      )}

      <ActionRow className="mt-4">
        <Button
          onClick={handleSave}
          disabled={!canSave}
          data-testid="special-hours-save"
          variant="primary" size="sm"
        >
          {saving ? tRange("saving") : tRange("save_cta")}
        </Button>
        {dirty && (
          <Button
            type="button"
            onClick={revertChanges}
            busy={saving}
            data-testid="special-hours-revert"
            variant="outlined" size="sm"
          >
            {tRange("revert_cta")}
          </Button>
        )}
      </ActionRow>

      {saved === currentKey && !errorMsg && (
        <p
          className="mt-3 flex items-center gap-1.5 text-xs text-primary"
          role="status"
          data-testid="special-hours-save-success"
        >
          <CheckCircle size={16} weight="fill" aria-hidden="true" className="shrink-0" />
          {t("save_success")}
        </p>
      )}
    </div>
  );
}
