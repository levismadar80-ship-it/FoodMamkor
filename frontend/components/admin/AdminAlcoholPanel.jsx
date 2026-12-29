// @ts-check
"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Wine } from "@phosphor-icons/react";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import ListLoadError from "@/components/ui/ListLoadError";
import Switch from "@/components/ui/Switch";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";
import { INERT_PRESENT } from "@/lib/inert-attr";
import { GetOrderSettingsAsAdminAdminProducersProducerIdOrderSettingsGetResponse as SettingsSchema } from "@/lib/generated/api.zod";

/**
 * Module:   AdminAlcoholPanel
 * Purpose:  Let the admin mark a business as licensed to sell alcohol, from
 *           its admin edit page. Without the mark no customer can order a
 *           product that contains alcohol from it (Sapir 14/11).
 * Touches:  GET /admin/producers/{id}/order-settings ·
 *           PUT /admin/producers/{id}/order-settings/alcohol (product_orders.py).
 * Does NOT: switch ordering on — that stays the owner's own choice
 *           (OrderSettingsCard.jsx); or show anything while on-site ordering
 *           is off (both routes answer 404 then, and the panel renders nothing).
 * History:  MEH-3524 (creation). The PUT had no caller since MEH-3218 — found
 *           by the unwired-route guard (MEH-3523). MEH-3872: the switch row's
 *           place is held while the settings load.
 */

/** @param {{ producerId: string }} props */
export default function AdminAlcoholPanel({ producerId }) {
  const t = useTranslations("admin.producers.alcohol");
  const [on, setOn] = useState(/** @type {boolean | null} */ (null));
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const [saved, setSaved] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    api
      .get(`/admin/producers/${producerId}/order-settings`)
      .then((r) => {
        if (!live) return;
        const parsed = SettingsSchema.safeParse(r.data) // rule 19;
        if (parsed.success) setOn(parsed.data.alcohol_licensed);
        else setLoadFailed(true);
      })
      .catch((err) => {
        if (!live) return;
        if (err?.response?.status === 404) setHidden(true);
        else setLoadFailed(true);
      });
    return () => { live = false; };
  }, [producerId, attempt]);

  const retry = () => {
    setLoadFailed(false);
    setAttempt((n) => n + 1);
  };

  if (hidden) return null;

  const toggle = async () => {
    const next = !on;
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const r = await api.put(`/admin/producers/${producerId}/order-settings/alcohol`, { alcohol_licensed: next });
      setOn(!!r.data?.alcohol_licensed);
      setSaved(true);
    } catch (err) {
      setError(detailToMessage(err?.response?.data?.detail) || t("error"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card as="section" padding="wide" data-testid="alcohol-panel" className="mb-6 max-w-4xl">
      <Heading level={2} size={3} tone="primary" className="mb-2 flex items-center gap-2">
        <Wine size={20} aria-hidden="true" /> {t("title")}
      </Heading>
      <p className="text-sm text-muted mb-4">{t("intro")}</p>
      {/* MEH-3872: until the settings answer, the switch row's place is held
          unseen, so its arrival does not push the panels below it down. */}
      {on === null && !loadFailed && (
        <div className="flex items-center gap-3 invisible" aria-hidden="true" inert={INERT_PRESENT} data-testid="alcohol-switch-pending">
          <Switch checked={false} disabled onClick={() => {}} aria-label={t("label")} />
          <span className="text-sm">{t("label")}</span>
        </div>
      )}
      {on !== null && (
        <div className="flex items-center gap-3">
          <Switch
            checked={on}
            onClick={toggle}
            disabled={busy}
            aria-labelledby="alcohol-label"
            data-testid="alcohol-switch"
          />
          <span id="alcohol-label" className="text-sm">{t("label")}</span>
        </div>
      )}
      {saved && <InlineMessage tone="success" className="mt-3" data-testid="alcohol-saved">{t("saved")}</InlineMessage>}
      {loadFailed && <ListLoadError inline message={t("load_error")} onRetry={retry} testId="alcohol-load-error" />}
      {error && <InlineMessage className="mt-3" data-testid="alcohol-error">{error}</InlineMessage>}
    </Card>
  );
}
