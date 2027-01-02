"use client";
// @ts-check

/**
 * Module:   producer/dashboard/edit/cards/KashrutNoneSwitch
 * Purpose:  «בלי תעודת כשרות» — the owner says her business has no kashrut
 *           certificate. Saves on toggle (PUT /producers/me/kashrut-none).
 * Does NOT: show anything on the business page (Sapir 08/12: no tag). It
 *           feeds only the «בלי תעודת כשרות» filter and the AI apps' answer
 *           (backend services/kashrut_status.py). Not rendered while the
 *           business has a certificate or a request waiting (KashrutCard).
 * Related:  ../ReservistOwnedCard.jsx (the same switch shape),
 *           lib/use-instant-profile-save.js.
 * History:  MEH-4476 (creation).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { useInstantProfileSave } from "@/lib/use-instant-profile-save";
import InstantSaveStatus from "@/components/ui/InstantSaveStatus";
import { SwitchRow } from "@/components/ui/Switch";

export default function KashrutNoneSwitch({ profile, onSave = () => {} }) {
  const t = useTranslations("dashboard.producer.kashrut");
  const tChrome = useTranslations("dashboard.producer.pricing");
  // One string for the switch and the filter chip (messages-hygiene).
  const tAxis = useTranslations("filter_axes.no_kashrut_certificate");
  const [checked, setChecked] = useState(!!profile?.no_kashrut_certificate);
  const { saving, saved, errorMsg, save } = useInstantProfileSave(
    // Keep the page's copy of the profile in step with the derived flag.
    (payload) => onSave({ no_kashrut_certificate: payload.declared }),
    tChrome("save_error"),
    (payload) => api.put("/producers/me/kashrut-none", payload),
  );

  const toggle = async () => {
    if (saving) return;
    const next = !checked;
    setChecked(next);
    await save({ declared: next }, () => setChecked(!next));
  };

  return (
    <div data-testid="kashrut-none-row" className="space-y-2">
      <SwitchRow id="kashrut-none" label={tAxis("label")} sub={t("none_helper")} checked={checked} onClick={toggle} saving={saving} testId="kashrut-none-switch" />
      <InstantSaveStatus saved={saved} savedText={tChrome("saved")} errorMsg={errorMsg} />
    </div>
  );
}
