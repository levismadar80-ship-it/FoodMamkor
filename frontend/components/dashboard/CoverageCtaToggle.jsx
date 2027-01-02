// @ts-check
"use client";

/**
 * Module:   CoverageCtaToggle
 * Purpose:  The owner's on/off for the public «לא מגיעים אליך?» CTA on her
 *           page. Saves immediately (one field, no form), like the alert
 *           switches in AlertPrefsPanel.
 * Touches:  PUT /producers/me { coverage_cta_enabled } — the column since
 *           MEH-1677; CoverageRequestCta.jsx shows the button only on true.
 * Does NOT: decide where the CTA shows — CoverageRequestCta owns that. The
 *           switch only renders when the owner's page CAN show the CTA, read
 *           from the same gate (lib/delivery-coverage.js coverageCtaReachable).
 * History:  MEH-1676 (creation; copy approved 03/11, Sapir's delegation;
 *           03/11 ערב: 44×44 hit area + hidden where the CTA never renders).
 */
import { useState } from "react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import { coverageCtaReachable } from "@/lib/delivery-coverage";
import { SwitchRow } from "@/components/ui/Switch";

export default function CoverageCtaToggle({ producer, onSaved }) {
  const t = useTranslations("dashboard.producer.coverage_cta");
  const tErr = useTranslations("dashboard.producer.contact_channels");
  // Off until the owner turns it on (Sapir 31/12/2026), as on the public page.
  const [on, setOn] = useState(producer?.coverage_cta_enabled === true);
  const [saving, setSaving] = useState(false);

  const toggle = async () => {
    const next = !on;
    setOn(next);
    setSaving(true);
    try {
      await api.put("/producers/me", { coverage_cta_enabled: next });
      onSaved?.({ coverage_cta_enabled: next });
    } catch {
      setOn(!next);
      showToast.error(tErr("save_error"));
    } finally {
      setSaving(false);
    }
  };

  // An owner whose page never renders the CTA (no delivery, nationwide with no
  // exclusions, no named areas, or no WhatsApp phone) gets no switch: turning
  // it on or off would change nothing she can see. After the hooks above, so
  // the hook order is the same on every render.
  if (!coverageCtaReachable(producer)) return null;

  return (
    <SwitchRow id="coverage-cta" label={t("label")} sub={t("helper")} checked={on} onClick={toggle} saving={saving} testId="coverage-cta-switch" rowTestId="coverage-cta-toggle" className="py-3" />
  );
}
