// @ts-check
"use client";

/**
 * Module:   OrderWindowEditor
 * Purpose:  Weekly ORDER-acceptance window editor for the producer dashboard —
 *           7 day rows (א׳–ש׳), a per-day toggle plus open/close time inputs,
 *           and a "clear all" action that sends null. Opt-in: a business that
 *           never touches it stores NULL and its public page renders nothing.
 * Does NOT: edit opening_hours (store hours) — that is HoursEditor.jsx, a
 *           different column and a different meaning. It also does not derive
 *           "open now"; the public page owns that (MEH-1546).
 * Related:  frontend/lib/order-window-editor.js (serializer + close>open mirror),
 *           edit/HoursEditor.jsx (the row/save/dirty pattern this follows),
 *           backend/app/routers/producer_me.py (PUT /producers/me).
 * History:  MEH-1544 — chunk 2/3 of חלון הזמנות.
 */

import { useState, useEffect, useMemo } from "react";
import { useSeededDraft } from "@/lib/use-seeded-state";
import { useSeen } from "@/lib/use-seen";
import { useTranslations } from "next-intl";
import { Warning, CheckCircle, Plus, X } from "@phosphor-icons/react";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import { DAY_KEYS } from "@/lib/hours";
import {
  daysFromOrderWindow,
  serializeOrderWindow,
  orderDayIssues,
  nextOrderRange,
  canAddOrderRange,
} from "@/lib/order-window-editor";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import Checkbox from "@/components/ui/Checkbox";
import IconButton from "@/components/ui/IconButton";
import TimeOfDaySelect from "@/components/ui/TimeOfDaySelect";
import Pressable from "@/components/ui/Pressable";

// MEH-3475: `saveUrl` — the admin edit page mounts this against
// PUT /admin/producers/{id}.
/** @param {{ profile?: any, onSave?: any, reportDirty?: (key: string, dirty: boolean) => void, saveUrl?: string }} props */
export default function OrderWindowEditor({
  profile,
  onSave,
  reportDirty = () => {},
  saveUrl = "/producers/me",
}) {
  const t = useTranslations("dashboard.producer.order_window");
  const tDays = useTranslations("opening_hours.weekdays");
  const seed = profile?.order_window ?? null;
  const seen = useSeen(profile, seed); // MEH-3625

  const seedDays = useMemo(() => daysFromOrderWindow(seed), [seed]);
  // Compare serialized payloads, not row arrays — two different row models can
  // mean the same stored value (a closed row's times are ignored).
  const seedPayload = useMemo(() => JSON.stringify(serializeOrderWindow(seedDays)), [seedDays]);
  // Re-seed when the parent profile changes under us (another card's save
  // patched it). Keyed on the stored value, so an unrelated re-render can't
  // clobber in-progress edits. MEH-4467: nor can the answer to a save wipe
  // what she typed while it was on its way.
  const [days, setDays, markSent] = useSeededDraft(seed, {
    make: () => daysFromOrderWindow(seed),
    toKey: (d) => JSON.stringify(d),
  });
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(/** @type {string | false} */ (false));
  const [errorMsg, setErrorMsg] = useState(null);

  const current = serializeOrderWindow(days);
  const dirty = JSON.stringify(current) !== seedPayload;
  const issues = orderDayIssues(days);
  const issueByDay = new Map(issues.map((issue) => [issue.index, issue.reason]));
  const isEmpty = current === null;

  useEffect(() => {
    reportDirty("orderWindow", dirty);
    return () => reportDirty("orderWindow", false);
  }, [dirty, reportDirty]);

  const touch = () => {
    setSaved(false);
    setErrorMsg(null);
  };

  const patchDay = (i, patch) => {
    setDays((prev) => prev.map((d, idx) => (idx === i ? { ...d, ...patch } : d)));
    touch();
  };

  // MEH-1869: range-level edits. Each returns a new ranges array rather than
  // mutating, so the serialize/dirty comparison above still sees a new value.
  const patchRange = (i, rangeIdx, patch) => {
    setDays((prev) =>
      prev.map((d, idx) =>
        idx === i
          ? {
              ...d,
              ranges: d.ranges.map((r, ri) => (ri === rangeIdx ? { ...r, ...patch } : r)),
            }
          : d,
      ),
    );
    touch();
  };

  const addRange = (i) => {
    setDays((prev) =>
      prev.map((d, idx) =>
        idx === i && canAddOrderRange(d)
          ? { ...d, ranges: [...d.ranges, nextOrderRange(d.ranges[d.ranges.length - 1])] }
          : d,
      ),
    );
    touch();
  };

  // The last range is never removable — a day that is open must keep one range.
  // Closing the day is what the checkbox is for, and leaving a rangeless open
  // row would serialize to a day key the backend rejects.
  const removeRange = (i, rangeIdx) => {
    setDays((prev) =>
      prev.map((d, idx) =>
        idx === i && d.ranges.length > 1
          ? { ...d, ranges: d.ranges.filter((_, ri) => ri !== rangeIdx) }
          : d,
      ),
    );
    touch();
  };

  // "נקי הכל" — closes all 7 rows, which serializes to null (the clear body).
  // Times are left untouched so a re-toggle restores them.
  const clearAll = () => {
    setDays((prev) => prev.map((d) => ({ ...d, open: false })));
    setSaved(false);
    setErrorMsg(null);
  };

  // MEH-1344 precedent (HoursEditor): explicit way back from an edit.
  const revertChanges = () => {
    setDays(daysFromOrderWindow(seed));
    setSaved(false);
    setErrorMsg(null);
  };

  const handleSave = async () => {
    if (issues.length > 0) {
      // Name the actual problem: the row already says "overlap" or
      // "close before open", and a fixed top-level string would contradict it.
      setErrorMsg(t(issues[0].reason));
      return;
    }
    setSaving(true);
    setSaved(false);
    setErrorMsg(null);
    try {
      const payload = { order_window: current };
      markSent(days);
      onSave(seen.saved(payload, await api.put(saveUrl, seen.add(payload))));
      // MEH-1270 pattern: keep the ✓ until the next edit.
      // MEH-4467: «נשמר» is said about what was sent; an edit after it hides it.
      setSaved(JSON.stringify(current));
    } catch (err) {
      markSent(null);
      setErrorMsg(detailToMessage(err?.response?.data?.detail) || t("save_error"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <p className="text-xs text-fg-muted mb-4">{t("subtitle")}</p>

      {/* Honest empty state (ADR-014 voice) — states the consequence, no
          pressure to fill it in. Shown whenever nothing is currently set. */}
      {isEmpty && (
        <p
          className="mb-4 text-xs text-fg-muted"
          data-testid="order-window-empty"
        >
          {t("empty_state")}
        </p>
      )}

      <div className="[container:hours/inline-size] space-y-2.5">
        {DAY_KEYS.map((key, i) => {
          const day = days[i];
          const issueReason = issueByDay.get(i);
          return (
            <div key={key} className="flex flex-wrap items-start gap-x-3 gap-y-1">
              <Checkbox
                className="flex items-center gap-2 text-sm w-28 shrink-0"
                checked={day.open}
                onChange={(e) => patchDay(i, { open: e.target.checked })}
                aria-label={`${tDays(key)}: ${t("toggle_label")}`}
              >
                <span>{tDays(key)}</span>
              </Checkbox>

              {day.open ? (
                // MEH-1869: a day holds up to MAX_ORDER_RANGES_PER_DAY ranges
                // (lunch break, Friday morning + מוצ"ש), stacked vertically.
                <div className="flex flex-col gap-1.5">
                  {day.ranges.map((range, rangeIdx) => (
                    // Index key: rows are positional, carry no identity, and
                    // cannot be reordered (ranges stay sorted by construction).
                    <div key={rangeIdx} className="flex items-center gap-2">
                      {/* Time range is inherently LTR numeric (HH:MM–HH:MM);
                          dir="ltr" keeps the two inputs in reading order on the
                          RTL page. rtl-ok */}
                      <div className="flex [@container_hours_(max-width:12rem)]:flex-wrap items-center gap-2" dir="ltr">
                        <TimeOfDaySelect
                          value={range.from}
                          onChange={(v) => patchRange(i, rangeIdx, { from: v })}
                          ariaLabel={`${tDays(key)} ${t("from_label")} ${rangeIdx + 1}`}
                        />
                        <span aria-hidden="true" className="text-fg-muted">–</span>
                        <TimeOfDaySelect
                          value={range.to}
                          onChange={(v) => patchRange(i, rangeIdx, { to: v })}
                          ariaLabel={`${tDays(key)} ${t("to_label")} ${rangeIdx + 1}`}
                        />
                      </div>
                      {day.ranges.length > 1 && (
                        <IconButton
                          onClick={() => removeRange(i, rangeIdx)}
                          label={`${tDays(key)}: ${t("remove_range")}`}
                          data-testid={`order-window-remove-${i}-${rangeIdx}`}
                          className="text-fg-muted hover:text-danger-600 transition p-1"
                        >
                          <X size={14} aria-hidden="true" />
                        </IconButton>
                      )}
                    </div>
                  ))}

                  {canAddOrderRange(day) && (
                    <Pressable
                      type="button"
                      onClick={() => addRange(i)}
                      data-testid={`order-window-add-range-${i}`}
                      className="inline-flex min-h-touch items-center gap-1 self-start text-xs font-medium text-primary transition hover:text-primary-dark md:min-h-8"
                    >
                      <Plus size={12} weight="bold" aria-hidden="true" />
                      {t("add_range")}
                    </Pressable>
                  )}
                </div>
              ) : (
                <span className="text-xs text-fg-muted min-h-[34px] flex items-center">
                  {t("toggle_closed")}
                </span>
              )}

              {issueReason && (
                <InlineMessage as="span" size="xs" className="w-full">
                  {t(issueReason)}
                </InlineMessage>
              )}
            </div>
          );
        })}
      </div>

      {errorMsg && (
        <InlineMessage size="xs" className="mt-4 flex items-center gap-1.5">
          <Warning size={16} weight="fill" aria-hidden="true" className="shrink-0" />
          {errorMsg}
        </InlineMessage>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <ActionRow className="w-full sm:w-auto">
          <Button
            onClick={handleSave}
            disabled={saving || !dirty}
            variant="primary" size="sm"
          >
            {saving ? t("saving") : t("save_cta")}
          </Button>
          {dirty && (
            <Button
              type="button"
              onClick={revertChanges}
              busy={saving}
              data-testid="order-window-revert"
              variant="outlined" size="sm"
            >
              {t("revert_cta")}
            </Button>
          )}
        </ActionRow>
        {!isEmpty && (
          <Pressable
            type="button"
            onClick={clearAll}
            busy={saving}
            data-testid="order-window-clear"
            className="min-h-touch min-w-touch md:min-h-8 md:min-w-8 text-xs font-medium text-primary underline underline-offset-2 hover:text-primary-dark transition disabled:opacity-50"
          >
            {t("clear_cta")}
          </Pressable>
        )}
      </div>

      {/* MEH-1270 persistent success confirmation (single live region). */}
      {saved === JSON.stringify(current) && !errorMsg && (
        <p
          className="mt-3 flex items-center gap-1.5 text-xs text-primary"
          role="status"
          data-testid="order-window-save-success"
        >
          <CheckCircle size={16} weight="fill" aria-hidden="true" className="shrink-0" />
          {t("save_success")}
        </p>
      )}
    </div>
  );
}
