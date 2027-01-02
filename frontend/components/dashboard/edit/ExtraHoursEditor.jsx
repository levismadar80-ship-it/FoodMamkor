// @ts-check
"use client";

/**
 * Module:   ExtraHoursEditor
 * Purpose:  «שעות נוספות» in the hours card (MEH-4563, Google's «More hours»):
 *           a service with hours of its own beside the opening hours, such as
 *           a 24/7 self-service fridge. One row per service with «עריכה» and
 *           «מחיקה», and «הוסיפו שעות לשירות נוסף» under them.
 * Touches:  PUT `saveUrl` with `{ extra_hours }` (the whole list): the owner's
 *           /producers/me, or /admin/producers/{id} from the admin edit page.
 * Does NOT: add a location or a map pin (the card rules that out), or own the
 *           day rows (LocationHoursField.jsx, whose string is converted by
 *           lib/extra-hours.js to the stored order_window shape).
 * Related:  backend/app/schemas/schemas.py `_extra_hours_validator`;
 *           HoursCard.jsx (mounts it); AdminDeliveryPaymentPanel.jsx (admin).
 * History:  MEH-4563 (creation).
 */

import { AddButton } from "@/components/ui/ActionButton";
import Box from "@/components/ui/Box";
import { useEffect, useId, useState } from "react";
import { useTranslations } from "next-intl";
import { CheckCircle, Warning } from "@phosphor-icons/react";

import api from "@/lib/api";
import { rangePair } from "@/lib/bidi";
import { useMissingFields } from "@/lib/use-missing-fields";
import { useSeen } from "@/lib/use-seen";
import { detailToMessage } from "@/lib/errors";
import {
  EXTRA_HOURS_KINDS,
  extraHoursOf,
  extraHoursToString,
  stringToExtraHours,
} from "@/lib/extra-hours";
import { DAY_KEYS } from "@/lib/hours";
import { getOrderWindowRanges } from "@/lib/order-window-status";
import HoursText from "@/components/HoursText";
import Button from "@/components/ui/Button";
import Checkbox from "@/components/ui/Checkbox";
import InlineMessage from "@/components/ui/InlineMessage";
import Pressable from "@/components/ui/Pressable";
import Select from "@/components/ui/Select";
import LocationHoursField from "@/components/dashboard/edit/LocationHoursField";
import { uiNames } from "@/components/ui/UiNames";

const LINK_CLASS = "inline-flex items-center gap-1 min-h-touch min-w-touch md:min-h-8 md:min-w-8 text-sm font-medium text-primary text-link";

/**
 * The add / edit form of one service.
 * @param {{ initial: any, kinds: string[], saving: boolean, onSubmit: (item: any) => void, onCancel: () => void }} props
 */
// A kind whose select option reads differently from its row name (Sapir 10/12:
// «מקרר או עמדה בשירות עצמי»). Every other kind shows its row name.
const OWN_OPTION_LABEL = new Set(["self_service"]);

function ExtraHoursForm({ initial, kinds, saving, onSubmit, onCancel }) {
  const t = useTranslations("producer.extra_hours");
  const tHours = useTranslations("producer.detail.hours");
  const tSave = useTranslations("dashboard.producer.order_window");
  const tCancel = useTranslations("recipes.form");
  const [kind, setKind] = useState(initial.kind);
  const [alwaysOpen, setAlwaysOpen] = useState(initial.always_open);
  const [hoursText, setHoursText] = useState(() => extraHoursToString(initial.hours));
  const [valid, setValid] = useState(true);
  const hours = alwaysOpen ? null : stringToExtraHours(hoursText);
  const tMissing = useTranslations("forms.missing");
  const daysId = useId();
  // The day rows mark their own wrong hours; the press adds one line under
  // them and moves the focus there.
  const missing = useMissingFields([
    { id: daysId, problem: !alwaysOpen && (valid ? hours === null && t("no_days") : tMissing("hours_fix")) },
  ]);
  const gap = missing.of(daysId);

  return (
    <Box className="space-y-3 p-3" data-testid="extra-hours-form">
      <Select label={t("kind_label")} value={kind} onChange={(e) => setKind(e.target.value)}>
        {kinds.map((k) => (
          <option key={k} value={k}>
            {OWN_OPTION_LABEL.has(k) ? t(`kind_options.${k}`) : t(`kinds.${k}`)}
          </option>
        ))}
      </Select>
      <p className="text-sm font-medium text-text">{tHours("heading")}</p>
      <Checkbox
        className="flex items-center gap-2 text-sm"
        checked={alwaysOpen}
        onChange={(e) => {
          setAlwaysOpen(e.target.checked);
          // The day rows remount when shown again and report afresh.
          setValid(true);
        }}
        data-testid="extra-hours-always-open"
      >
        <span>{t("always_open")}</span>
      </Checkbox>
      {!alwaysOpen && (
        <div id={daysId} tabIndex={-1} role="group" aria-label={tHours("heading")} aria-describedby={gap ? `${daysId}-error` : undefined} className="space-y-3 focus:outline-none">
          <LocationHoursField value={hoursText} onChange={setHoursText} onValidityChange={setValid} kind="extra" />
          {gap && <InlineMessage id={`${daysId}-error`} size="xs" data-testid="extra-hours-missing">{gap}</InlineMessage>}
          {!gap && hours === null && (
            <p className="text-xs text-fg-muted" data-testid="extra-hours-no-days">
              {t("no_days")}
            </p>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="primary"
          size="sm"
          disabled={saving}
          onClick={() => {
            if (!missing.stop()) onSubmit({ kind, always_open: alwaysOpen, hours });
          }}
          data-testid="extra-hours-save"
        >
          {saving ? tSave("saving") : tSave("save_cta")}
        </Button>
        <Pressable type="button" onClick={onCancel} disabled={saving} className={LINK_CLASS}>
          {tCancel("cancel")}
        </Pressable>
      </div>
    </Box>
  );
}

/**
 * A service's week as short text: «ראשון–חמישי 08:00–16:00 · שישי 08:00–14:00».
 * @param {any} hours
 * @param {(key: string) => string} tDays - the opening_hours.weekdays translator
 */
function weekText(hours, tDays) {
  return getOrderWindowRanges(hours)
    .map((row) => {
      const days =
        row.fromDay === row.toDay
          ? tDays(DAY_KEYS[row.fromDay])
          : `${tDays(DAY_KEYS[row.fromDay])}–${tDays(DAY_KEYS[row.toDay])}`;
      return `${days} ${row.ranges.map((r) => rangePair(r.open, r.close).join("–")).join(", ")}`;
    })
    .join(" · ");
}

/**
 * One saved service: its name, then «פתוח 24 שעות, כל השבוע» or its days.
 * @param {{ item: any, busy: boolean, onEdit: () => void, onDelete: () => void }} props
 */
function ExtraHoursRow({ item, busy, onEdit, onDelete }) {
  const t = useTranslations("producer.extra_hours");
  const tRow = useTranslations("dashboard.producer.manage_events");
  const tDays = useTranslations("opening_hours.weekdays");
  return (
    <div className="rounded-md bg-primary/5 px-3 py-2.5" data-testid="extra-hours-row" data-kind={item.kind}>
      <p className="text-sm font-semibold text-text">{t(`kinds.${item.kind}`)}</p>
      <p className="text-xs text-fg-muted">
        {item.always_open ? t("always_open") : <HoursText text={weekText(item.hours, tDays)} />}
      </p>
      <div className="mt-1.5 flex gap-4">
        <Pressable type="button" onClick={onEdit} busy={busy} className={LINK_CLASS} data-testid="extra-hours-edit">
          {tRow("action_edit")}
        </Pressable>
        <Pressable type="button" onClick={onDelete} busy={busy} className={LINK_CLASS} data-testid="extra-hours-delete">
          {tRow("action_delete")}
        </Pressable>
      </div>
    </div>
  );
}

/**
 * The closed card's summary part: «מקרר 24/7» for a 24/7 service, the
 * service's name otherwise. Empty list → null.
 * @param {any} profile
 * @param {(key: string) => string} t - the producer.extra_hours translator
 */
export function extraHoursSummary(profile, t) {
  const items = extraHoursOf(profile);
  if (items.length === 0) return null;
  return items
    .map((item) => (item.always_open ? t(`summary_always_open.${item.kind}`) : t(`kinds.${item.kind}`)))
    .join(" · ");
}

/** @param {{ profile: any, onSave: (patch: object) => void, saveUrl?: string, reportDirty?: (key: string, dirty: boolean) => void }} props */
export default function ExtraHoursEditor({ profile, onSave, saveUrl = "/producers/me", reportDirty = () => {} }) {
  const t = useTranslations("producer.extra_hours");
  const tSave = useTranslations("dashboard.producer.order_window");
  const items = extraHoursOf(profile);
  const seen = useSeen(profile, profile?.extra_hours); // MEH-3625
  // null = no form; -1 = adding; n = editing row n.
  const [editing, setEditing] = useState(/** @type {number|null} */ (null));
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState(/** @type {string|null} */ (null));

  // An open form is unsaved work: the owner's banner and the admin's list of
  // unsaved sections name it (key "extraHours").
  useEffect(() => {
    reportDirty("extraHours", editing !== null);
    return () => reportDirty("extraHours", false);
  }, [editing, reportDirty]);

  const usedKinds = items.map((i) => i.kind);
  const freeKinds = EXTRA_HOURS_KINDS.filter((k) => !usedKinds.includes(k));

  /** @param {any[]} next */
  const persist = async (next) => {
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const payload = { extra_hours: next.length ? next : null };
      onSave(seen.saved(payload, await api.put(saveUrl, seen.add(payload))));
      setEditing(null);
      setSaved(true);
    } catch (err) {
      setError(detailToMessage(err?.response?.data?.detail) || tSave("save_error"));
    } finally {
      setSaving(false);
    }
  };

  const formFor = (/** @type {number} */ index) => {
    const initial = index === -1 ? { kind: freeKinds[0], always_open: true, hours: null } : items[index];
    const kinds = index === -1 ? freeKinds : [initial.kind, ...freeKinds];
    return (
      <ExtraHoursForm
        key={index}
        initial={initial}
        kinds={kinds}
        saving={saving}
        onCancel={() => setEditing(null)}
        onSubmit={(item) =>
          persist(index === -1 ? [...items, item] : items.map((old, i) => (i === index ? item : old)))
        }
      />
    );
  };

  return (
    <div className="space-y-2" data-testid="extra-hours">
      {items.map((item, i) =>
        editing === i ? (
          formFor(i)
        ) : (
          <ExtraHoursRow
            key={item.kind}
            item={item}
            busy={saving || editing !== null}
            onEdit={() => {
              setSaved(false);
              setEditing(i);
            }}
            onDelete={() => persist(items.filter((_, j) => j !== i))}
          />
        ),
      )}
      {editing === -1 && formFor(-1)}
      {editing === null && freeKinds.length > 0 && (
        <AddButton
          size="small"
          onClick={() => {
            setSaved(false);
            setEditing(-1);
          }}
          data-testid="extra-hours-add"
        >
          {t("add_link")}
        </AddButton>
      )}
      {error && (
        <InlineMessage size="xs" className="flex items-center gap-1.5">
          <Warning size={16} weight="fill" aria-hidden="true" className="shrink-0" />
          {uiNames(error)}
        </InlineMessage>
      )}
      {saved && !error && (
        <p className="flex items-center gap-1.5 text-xs text-primary" role="status" data-testid="extra-hours-saved">
          <CheckCircle size={16} weight="fill" aria-hidden="true" className="shrink-0" />
          {t("save_success")}
        </p>
      )}
    </div>
  );
}
