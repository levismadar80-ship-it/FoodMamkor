// @ts-check
"use client";

/**
 * Module:   OpeningDateField
 * Purpose:  «נפתח בקרוב» on the dashboard availability card: a business that
 *           has not opened yet sets its opening date; until that day its page
 *           and card say «נפתח ב־…» and it takes no site orders (MEH-4571).
 * Touches:  PUT /producers/me with `{ opening_date }` only.
 * Does NOT: decide the state (lib/availability.js isOpeningSoon, backend
 *           product_order_menu.opening_soon); pause a business (the switch
 *           above it, availability_state).
 * Why a link first: almost every business is already open, so it sees one
 *           quiet link and no field (Sapir 10/12: easy, and only where it is
 *           relevant). A saved future date shows the field at once.
 * History:  MEH-4571 (creation).
 */
import { useState } from "react";
import InlineMessage from "@/components/ui/InlineMessage";
import { useTranslations } from "next-intl";
import { X } from "@phosphor-icons/react";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import { withSeen } from "@/lib/use-seen";
import { offerUndo } from "@/lib/offer-undo";
import { showToast } from "@/lib/toast";
import { isOpeningSoon } from "@/lib/availability";
import { israelToday } from "@/lib/israel-date";
import { useNow } from "@/lib/use-israel-today";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import DateField from "@/components/ui/DateField";
import Pressable from "@/components/ui/Pressable";
import { uiNames } from "@/components/ui/UiNames";

/**
 * @param {{ openingDate?: string | null, onSaved?: (value: string | null) => void }} props
 */
export default function OpeningDateField({ openingDate = null, onSaved }) {
  const t = useTranslations("dashboard.producer.availability");
  const tCommon = useTranslations("common");
  const tError = useTranslations("error");
  const today = israelToday(useNow());
  const soon = isOpeningSoon({ opening_date: openingDate }, today);
  const [open, setOpen] = useState(soon);
  const [value, setValue] = useState(soon ? openingDate || "" : "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  /** «ביטול» on a removed date. @param {string | null} before */
  const putBack = async (before) => {
    await api.put("/producers/me", withSeen({ opening_date: before }, { opening_date: null }));
    onSaved?.(before);
    setValue(before || "");
    setOpen(true);
  };

  /** @param {string | null} next */
  const save = async (next) => {
    if (next !== null && !next) {
      setError(t("opening_date_required"));
      return;
    }
    setError("");
    setBusy(true);
    try {
      await api.put("/producers/me", withSeen({ opening_date: next }, { opening_date: openingDate }));
      onSaved?.(next);
      if (next) showToast.success(t("opening_date_saved"));
      else {
        setValue("");
        setOpen(false);
        offerUndo({
          message: t("opening_date_removed"),
          label: tCommon("undo"),
          failed: t("opening_date_error"),
          retry: tError("retry"),
          undo: () => putBack(openingDate),
        });
      }
    } catch (err) {
      showToast.error(detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || t("opening_date_error"));
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <Pressable
        type="button"
        onClick={() => setOpen(true)}
        className="mt-4 block min-h-touch text-sm text-primary underline underline-offset-2"
      >
        {t("opening_date_reveal")}
      </Pressable>
    );
  }
  return (
    <div className="mt-4" data-testid="opening-date-field">
      <div className="flex items-center gap-3 flex-wrap">
        <label htmlFor="opening-date" className="text-sm text-fg-muted whitespace-nowrap">
          {t("opening_date_label")}
        </label>
        <DateField
          size="sm"
          block={false}
          id="opening-date"
          value={value}
          // Israel's today, as the vacation field (MEH-1983).
          min={today}
          onChange={(v) => { setValue(v); setError(""); }}
          invalid={Boolean(error)}
          describedBy={error ? "opening-date-error" : "opening-date-hint"}
        />
        {soon && (
          <IconButton
            onClick={() => save(null)}
            busy={busy}
            className="text-fg-muted hover:text-danger-600 transition inline-flex"
            label={t("opening_date_remove")}
          >
            <X size={14} weight="bold" aria-hidden="true" />
          </IconButton>
        )}
        <Button type="button" onClick={() => save(value)} busy={busy} variant="primary" size="sm">
          {t("vacation_confirm")}
        </Button>
      </div>
      <p id="opening-date-hint" className="mt-2 text-xs text-fg-muted">
        {t("opening_date_hint")}
      </p>
      {error && (
        <InlineMessage id="opening-date-error" className="mt-2">
          {uiNames(error)}
        </InlineMessage>
      )}
    </div>
  );
}
