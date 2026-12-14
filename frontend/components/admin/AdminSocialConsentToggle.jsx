// @ts-check
"use client";

/**
 * Module:   AdminSocialConsentToggle
 * Purpose:  Record a business's «כן» on WhatsApp to a post about it on
 *           Mehamakor's Instagram and Facebook (MEH-3326, parent MEH-3324).
 *           Sapir ticks it only after the business wrote yes; the server
 *           stamps source «whatsapp_admin» and the time.
 * Touches:  PUT /admin/producers/{id}/social-consent with `{ on }`. Off also
 *           cancels a post still waiting in the queue.
 * Does NOT: Override an owner's own consent date when it is already on.
 */

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import { formatDate } from "@/lib/format-date";
import Switch from "@/components/ui/Switch";
import { AdminSetSocialConsentAdminProducersProducerIdSocialConsentPutResponse as Saved } from "@/lib/generated/api.zod";

/** @param {{ producerId: string, consentAt?: string | null, source?: string | null }} props */
export default function AdminSocialConsentToggle({ producerId, consentAt = null, source = null }) {
  const t = useTranslations("admin.producers.social_consent");
  const tAdmin = useTranslations("admin");
  const locale = useLocale();
  const [state, setState] = useState({ at: consentAt, source });
  const [saving, setSaving] = useState(false);
  const on = Boolean(state.at);

  const onChange = async () => {
    setSaving(true);
    try {
      const response = await api.put(`/admin/producers/${producerId}/social-consent`, { on: !on });
      const saved = Saved.parse(response.data);
      setState({ at: saved.at ?? null, source: saved.source ?? null });
      showToast.success(tAdmin("common.saved"));
    } catch {
      showToast.error(tAdmin("common.error_generic"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mb-6" data-testid="admin-social-consent">
      <div className="flex items-center gap-2">
        <Switch
          checked={on}
          disabled={saving}
          onClick={onChange}
          aria-labelledby="admin-social-consent-label"
          aria-describedby="admin-social-consent-hint"
          data-testid="admin-social-consent-toggle"
        />
        <span id="admin-social-consent-label" className="text-sm font-medium">
          {t("label")}
        </span>
      </div>
      <p id="admin-social-consent-hint" className="mt-1 text-xs text-fg-muted">
        {on
          ? t("given", { date: formatDate(state.at, locale), source: t(`source.${state.source ?? "whatsapp_admin"}`) })
          : t("hint")}
      </p>
    </div>
  );
}
