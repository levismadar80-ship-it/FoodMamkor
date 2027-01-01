// @ts-check
"use client";

/**
 * Module:   GroupBuyOutsideCounts
 * Purpose:  On the owner's group-buy card: how many people joined off the site
 *           (WhatsApp, phone) and, in a group with a units cap, how many units
 *           they took. Both count toward the goal and the free places.
 * Does NOT: email anyone or move the status itself — the settings route does
 *           (backend/app/routers/group_buy_capacity.py::_settle_goal). It only
 *           asks first when the number would cross the goal, because then
 *           everyone who joined on the site gets an email.
 * Related:  components/dashboard/SignupCountField.jsx ·
 *           lib/group-buy-progress.js::groupBuyJoined
 * History:  MEH-4802 (creation) · MEH-4821 (the field says what it counts; the
 *           line above all the cards went).
 */

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import SignupCountField from "@/components/dashboard/SignupCountField";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import { groupBuyGoalReached } from "@/lib/group-buy-progress";
import { showToast } from "@/lib/toast";
import SHARED from "@/lib/server-form-constants.json";

// The server's own ceilings (GroupBuySettingsUpdate), for a group with no cap.
const PEOPLE_MAX = SHARED.field_range.GroupBuySettingsUpdate.outside_participants.max;
const UNITS_MAX = SHARED.field_range.GroupBuySettingsUpdate.outside_units.max;

/** @param {number | null | undefined} cap @param {number | null | undefined} taken */
const freePlaces = (cap, taken) => Math.max(0, Number(cap) - (taken ?? 0));

/**
 * What a new number does to the goal: "reach", "drop" or null.
 * @param {any} gb @param {number} outside
 */
function goalChange(gb, outside) {
  const reached = groupBuyGoalReached((gb.commits_count ?? 0) + outside, gb.min_participants);
  if (gb.status === "open" && reached) return "reach";
  if (gb.status === "funded" && !reached) return "drop";
  return null;
}

/** @param {{ kind: string, emails: boolean, onAnswer: (yes: boolean) => void, fieldId: string }} props `emails`: someone joined on the site */
function GoalDialog({ kind, emails, onAnswer, fieldId }) {
  const t = useTranslations("group_buys.dashboard");
  return (
    <Dialog
      labelledBy="group-buy-outside-title"
      size="sm"
      onClose={() => onAnswer(false)}
      fallbackFocus={() => document.getElementById(fieldId)}
      testId="group-buy-outside-dialog"
      className="space-y-3"
    >
      <p id="group-buy-outside-title" className="font-medium text-base text-text">{t(`outside.${kind}_title`)}</p>
      <p className="text-sm text-fg-muted">{t(`outside.${kind}_body`)}{emails && ` ${t("outside.email_note")}`}</p>
      <ActionRow className="pt-1">
        <Button size="sm" onClick={() => onAnswer(true)} data-testid="group-buy-outside-confirm">
          {t("outside.confirm")}
        </Button>
        <Button size="sm" variant="outlined" data-autofocus onClick={() => onAnswer(false)}>
          {t("actions.back")}
        </Button>
      </ActionRow>
    </Dialog>
  );
}

/** @param {{ gb: any, onSaved: () => Promise<void> | void }} props */
export default function GroupBuyOutsideCounts({ gb, onSaved }) {
  const t = useTranslations("group_buys.dashboard");
  const [asking, setAsking] = useState(/** @type {string | null} */ (null));
  const answer = useRef(/** @type {(yes: boolean) => void} */ (() => {}));

  /** @param {string} kind @returns {Promise<boolean>} */
  const ask = (kind) =>
    new Promise((resolve) => {
      answer.current = (yes) => {
        setAsking(null);
        resolve(yes);
      };
      setAsking(kind);
    });

  /** @param {"outside_participants" | "outside_units"} field @param {number} n @returns {Promise<void>} */
  const save = async (field, n) => {
    const change = field === "outside_participants" ? goalChange(gb, n) : null;
    // The field puts the stored number back when this rejects.
    if (change && !(await ask(change))) throw new Error("not confirmed");
    try {
      await api.patch(`/group-buys/${gb.id}/settings`, { [field]: n });
      await onSaved(); // reloads the row: the field shows the stored number
    } catch (error) {
      showToast.error(detailToMessage(/** @type {any} */ (error).response?.data?.detail) || t("settings.failed"));
      throw error;
    }
  };

  const hintId = `outside-hint-${gb.id}`;
  const row = "flex-wrap justify-between sm:justify-start";
  const rowLabel = "font-medium max-sm:flex-1 max-sm:basis-24";
  return (
    <div className="mt-4 pt-4 border-t border-border space-y-2" data-testid="group-buy-outside-counts">
      <SignupCountField
        id={`outside-people-${gb.id}`}
        label={t("outside.people_label")}
        value={gb.outside_participants ?? 0}
        max={gb.max_participants == null ? PEOPLE_MAX : freePlaces(gb.max_participants, gb.commits_count)}
        cap={gb.max_participants ?? undefined}
        onSave={(n) => save("outside_participants", n)}
        describedBy={hintId}
        className={row}
        labelClassName={rowLabel}
        data-testid="group-buy-outside-people"
      />
      <p id={hintId} className="text-xs text-fg-muted">{t("outside.hint", { count: gb.commits_count ?? 0 })}</p>
      {/* A cap removed later leaves the number stored, so it stays editable. */}
      {(gb.max_units != null || gb.outside_units > 0) && (
        <SignupCountField
          id={`outside-units-${gb.id}`}
          label={t("outside.units_label")}
          value={gb.outside_units ?? 0}
          max={gb.max_units == null ? UNITS_MAX : freePlaces(gb.max_units, gb.units_total)}
          cap={gb.max_units ?? undefined}
          onSave={(n) => save("outside_units", n)}
          className={row}
          labelClassName={rowLabel}
          data-testid="group-buy-outside-units"
        />
      )}
      {asking && <GoalDialog fieldId={`outside-people-${gb.id}`} kind={asking} emails={gb.commits_count > 0} onAnswer={(yes) => answer.current(yes)} />}
    </div>
  );
}
