// @ts-check
"use client";

/**
 * Module:   ConnectedAiAppsCard
 * Purpose:  The «עוזרי AI מחוברים» card on /settings → security (MEH-2109).
 *           Lists the AI assistants (Claude, ChatGPT) connected to her account
 *           and lets her disconnect each one on Mehamakor itself. A business
 *           owner also switches, per app, whether it sees customer details.
 * Touches:  GET /oauth/connections (useUserApi, parsed with the generated
 *           schema) · PATCH and DELETE /oauth/connections/{id}.
 * Does NOT: decide whose connection it is — the server lists and deletes only
 *           her own rows (services/oauth_connections.py).
 * States:   loading (reserved height, no text) · load error · 0 → empty line
 *           + link to /mcp · 1 or many → one row each · a row closed / open
 *           (confirm) · after a disconnect → «{app} נותק» line
 *           · owner row: customer details off / on / save failed.
 * Copy:     approved word for word by Sapir, 08/12/2026.
 */

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import api from "@/lib/api";
import { useUserApi } from "@/lib/use-api";
import { OAuthConnectionsSchema } from "@/lib/api-responses";
import { formatDate } from "@/lib/format-date";
import { SkeletonBlock } from "@/components/Skeleton";
import ActionRow from "@/components/ui/ActionRow";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";
import Switch from "@/components/ui/Switch";
import ListLoadError from "@/components/ui/ListLoadError";
import { blockedRequestMessage, formErrorMessage } from "@/lib/errors";

const NOT_FOUND = 404;

/**
 * The row's own scope line: an owner row names her business, an admin row says
 * it is the admin account; a customer row has none (the card's body says it).
 * @param {{ audience: string, business_name?: string | null }} row
 * @param {(key: string, values?: Record<string, string>) => string} t
 */
function scopeLine(row, t) {
  if (row.business_name) return t("scope_owner", { business: row.business_name });
  if (row.audience === "admin") return t("scope_admin");
  return null;
}

/** @typedef {{ id: string, app_name: string, audience: string, business_name?: string | null, created_at: string, last_used_at?: string | null, customer_details?: boolean | null }} Connection */

/**
 * The owner's switch: may this app see her customers' names and notes. Only an
 * owner connection has it (customer_details is null on the others). It moves
 * once the server has saved it, so what it shows is what the app gets.
 * @param {{ row: Connection, onChanged: (row: Connection) => void, onEnded: () => void }} props
 */
function CustomerDetailsSwitch({ row, onChanged, onEnded }) {
  const t = useTranslations("settings.security.connected_apps");
  const tCommon = useTranslations("settings.security.common");
  const tError = useTranslations("error");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const labelId = `customer-details-${row.id}`;

  const toggle = async () => {
    if (saving) return;
    const next = !row.customer_details;
    setSaving(true);
    setError(null);
    try {
      await api.patch(`/oauth/connections/${row.id}`, { customer_details: next });
      onChanged({ ...row, customer_details: next });
    } catch (/** @type {any} */ err) {
      // 404 = the connection has ended meanwhile: read the list again.
      if (err?.response?.status === NOT_FOUND) onEnded();
      else setError(blockedRequestMessage(err, tError) || tCommon("error_retry"));
    }
    setSaving(false);
  };

  return (
    <div className="mt-3" data-testid="connected-app-customer-details">
      <div className="flex items-center justify-between gap-3">
        <span id={labelId} className="text-sm text-text">{t("customer_details")}</span>
        <Switch
          checked={Boolean(row.customer_details)}
          onClick={toggle}
          aria-disabled={saving}
          aria-labelledby={labelId}
          aria-describedby={`${labelId}-hint`}
        />
      </div>
      <p id={`${labelId}-hint`} className="mt-1 text-sm text-fg-muted">
        {t("customer_details_hint", { app: row.app_name })}
        <span className="block">{t("customer_details_after_off", { app: row.app_name })}</span>
      </p>
      {error && <InlineMessage size="xs" className="mt-2">{error}</InlineMessage>}
    </div>
  );
}

/** @param {{ row: Connection, onGone: (row: Connection) => void, onChanged: (row: Connection) => void, onEnded: () => void }} props */
function ConnectionRow({ row, onGone, onChanged, onEnded }) {
  const t = useTranslations("settings.security.connected_apps");
  const tCommon = useTranslations("settings.security.common");
  const tError = useTranslations("error");
  const locale = useLocale();
  const [confirming, setConfirming] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));

  const disconnect = async () => {
    setLoading(true);
    setError(null);
    try {
      await api.delete(`/oauth/connections/${row.id}`);
      onGone(row);
    } catch (/** @type {any} */ err) {
      // 404 = already gone (disconnected from the assistant, or another tab).
      if (err?.response?.status === NOT_FOUND) onGone(row);
      else {
        setError(blockedRequestMessage(err, tError) || tCommon("error_retry"));
        setLoading(false);
      }
    }
  };

  const connected = t("connected_on", { date: formatDate(row.created_at, locale) });
  const used = row.last_used_at
    ? t("last_used", { date: formatDate(row.last_used_at, locale) })
    : t("never_used");
  // What a customer connection can do is said once, in the card's body; only an
  // owner connection, which does something else, gets a line of its own.
  const scope = scopeLine(row, t);

  return (
    <li className="py-4 first:pt-0 last:pb-0" data-testid="connected-app-row">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium text-text break-words">{row.app_name}</p>
          {scope && <p className="text-sm text-fg-muted">{scope}</p>}
          <p className="text-xs text-fg-muted mt-1">
            {connected} · {used}
          </p>
        </div>
        {!confirming && (
          <Button variant="outlined" size="sm" className="shrink-0" onClick={() => setConfirming(true)}>
            {t("disconnect")}
          </Button>
        )}
      </div>
      {typeof row.customer_details === "boolean" && (
        <CustomerDetailsSwitch row={row} onChanged={onChanged} onEnded={onEnded} />
      )}
      {confirming && (
        <div className="mt-3 rounded-md bg-warning-50 border border-warning-200 p-4 space-y-3">
          <p className="text-sm text-warning-800 font-medium">
            {t("confirm_prompt", { app: row.app_name })}
          </p>
          <ActionRow>
            <Button variant="danger" size="sm" onClick={disconnect} loading={loading}>
              {t("confirm_submit")}
            </Button>
            <Button variant="outlined" size="sm" onClick={() => setConfirming(false)} disabled={loading}>
              {tCommon("cancel")}
            </Button>
          </ActionRow>
          {error && <InlineMessage size="xs">{error}</InlineMessage>}
        </div>
      )}
    </li>
  );
}

/** The list's one read: the page asks too, so it knows when the card has its final height. */
export function useConnectedApps() {
  return useUserApi("/oauth/connections", {
    view: "parsed",
    transform: (/** @type {unknown} */ raw) => OAuthConnectionsSchema.parse(raw),
  });
}

export default function ConnectedAiAppsCard() {
  const t = useTranslations("settings.security.connected_apps");
  const tError = useTranslations("error");
  const { data, error, mutate } = useConnectedApps();
  const rows = /** @type {Connection[] | undefined} */ (data);
  const failed = Boolean(error);
  const [gone, setGone] = useState(/** @type {string | null} */ (null));

  /** @param {Connection} row */
  const onGone = (row) => {
    mutate((prev) => (prev || []).filter((/** @type {Connection} */ r) => r.id !== row.id), { revalidate: false });
    setGone(row.app_name);
  };

  /** @param {Connection} row */
  const onChanged = (row) => {
    mutate((prev) => (prev || []).map((/** @type {Connection} */ r) => (r.id === row.id ? row : r)), { revalidate: false });
  };

  return (
    <Card as="section" padding="xl" data-testid="connected-apps-card">
      <Heading level={2} size={3} variant="sans" className="mb-1">
        {t("heading")}
      </Heading>
      <p className="text-sm text-fg-muted mb-4">{t("body")}</p>

      {gone && (
        <InlineMessage tone="success" className="mb-3">
          {t("disconnected", { app: gone })}
        </InlineMessage>
      )}

      {failed && (
        <ListLoadError
          message={formErrorMessage(error, tError, t("load_failed"))}
          onRetry={() => mutate()}
          testId="connected-apps-failed"
          className="py-2"
          align="start"
        />
      )}

      {!failed && rows === undefined && (
        <SkeletonBlock watch className="h-16 rounded-md" />
      )}

      {rows && rows.length === 0 && (
        <p className="text-sm text-fg-muted" data-testid="connected-apps-empty">
          {t("empty")}{" "}
          <Link href="/mcp" className="text-primary underline underline-offset-[5px]">
            {t("empty_link")}
          </Link>
        </p>
      )}

      {rows && rows.length > 0 && (
        <ul className="divide-y divide-border">
          {rows.map((row) => (
            <ConnectionRow key={row.id} row={row} onGone={onGone} onChanged={onChanged} onEnded={() => mutate()} />
          ))}
        </ul>
      )}
    </Card>
  );
}
