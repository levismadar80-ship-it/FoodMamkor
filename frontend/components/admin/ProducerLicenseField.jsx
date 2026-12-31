// @ts-check
"use client";

/**
 * Module:   ProducerLicenseField
 * Purpose:  The licence rows of the admin's business form: number, expiry and
 *           the link to the Ministry of Health registry.
 * Touches:  nothing; it reads the form it is given and calls `update`.
 * Does NOT: save, or refuse a number that looks wrong (it only warns).
 * Related:  components/admin/ProducerForm.jsx (the only caller).
 * History:  MEH-530 (creation) · MEH-4467 (a file of its own).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowSquareOut } from "@phosphor-icons/react";
import { HEALTH_MINISTRY_FOOD_REGISTRY_URL } from "@/lib/official-registries";
import Input from "@/components/ui/Input";
import DateField from "@/components/ui/DateField";
import { hasLicenseFormatWarning, requiresProducerLicense } from "@/lib/license-required-categories";
import FORM_SHARED from "@/lib/server-form-constants.json";
import ExternalLink from "@/components/ui/ExternalLink";
import Pressable from "@/components/ui/Pressable";

/**
 * MEH-530: license-number input with the same required/optional branching
 * the public register form uses.
 *
 * Required path → renders directly with "(חובה)" suffix.
 * Optional path → collapsed behind a "יש לי רישיון יצרן ↓" toggle.
 *
 * Format check is inline + non-blocking — backend deliberately doesn't
 * enforce the regex (manual-approval flow per MEH-530 spec).
 */
export default function ProducerLicenseField({ form, categories, update }) {
  const t = useTranslations("admin");
  const [optionalExpanded, setOptionalExpanded] = useState(false);
  const required = requiresProducerLicense(categories, form.category_ids);
  const warning = hasLicenseFormatWarning(form.producer_license_number);

  // Auto-expand the optional path if a value is already present (edit flow)
  // so the admin sees what's persisted rather than a blank toggle.
  //
  // MEH-2072 added `license_expires_at` to the disjunction deliberately. The
  // two fields are independently nullable, so a producer can carry an expiry
  // date with no number (imported row, or a number cleared afterwards). Gating
  // the reveal on the number alone would render that date invisible while it
  // still drove the 30-day reminder list — a value affecting the admin's queue
  // that she cannot see or correct from the form that owns it.
  const showField =
    required ||
    optionalExpanded ||
    !!form.producer_license_number ||
    !!form.license_expires_at;

  if (!showField) {
    return (
      <div className="pt-4 border-t border-border mt-4">
        <Pressable
          type="button"
          onClick={() => setOptionalExpanded(true)}
          className="tap-area text-xs text-primary underline hover:text-primary-dark"
        >
          {t("producers.form.fields.license_optional_toggle")}
        </Pressable>
      </div>
    );
  }

  return (
    <div className="pt-4 border-t border-border mt-4">
      <label
        htmlFor="admin-producer-license"
        className="block text-sm text-muted mb-1"
      >
        {t("producers.form.fields.license_label")}
        {required ? t("producers.form.fields.license_required_suffix") : ""}
      </label>
      {required && (
        <p className="text-xs text-fg-muted mb-2">
          {t("producers.form.fields.license_required_hint")}
        </p>
      )}
      {/* label-less Input — the htmlFor label + hint above keep their
          layout (Input's own label slot would move the hint below). */}
      <Input
        id="admin-producer-license"
        value={form.producer_license_number}
        onChange={(e) => update("producer_license_number", e.target.value)}
        maxLength={FORM_SHARED.field_max.ProducerAdminCreate.producer_license_number}
        inputMode="numeric"
        dir="ltr"
      />
      {warning && (
        <p role="status" className="text-xs text-warning-800 mt-1">
          {t("producers.form.fields.license_format_warning")}
        </p>
      )}
      {/* MEH-2072: the licence's expiry, captured from the same document as
          the number above — which is why it renders here rather than in its
          own section. Optional: a business whose document the admin has not
          seen yet stays empty, and empty means "not captured", never
          "no expiry". No `min` (unlike vacation_until): a past date is
          legitimate input when the licence has already lapsed. */}
      <div className="mt-3">
        <DateField
          size="md"
          id="admin-producer-license-expires"
          label={t("producers.form.fields.license_expires_at")}
          value={form.license_expires_at}
          onChange={(v) => update("license_expires_at", v)}
        />
        <p className="text-xs text-fg-muted mt-1">
          {t("producers.form.fields.license_expires_at_hint")}
        </p>
      </div>
      {/* MEH-1271: manual cross-check against the Ministry of Health food
          manufacturers registry (by business name / license number). */}
      <ExternalLink
        href={HEALTH_MINISTRY_FOOD_REGISTRY_URL}
        newTab
        className="tap-area inline-flex items-center gap-1 text-xs text-primary hover:underline mt-2"
      >
        <ArrowSquareOut size={14} weight="bold" aria-hidden="true" />
        {t("producers.form.fields.license_registry_link")}
      </ExternalLink>
    </div>
  );
}
