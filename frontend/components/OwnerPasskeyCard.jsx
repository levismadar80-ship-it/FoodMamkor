// @ts-check
"use client";

/**
 * Module:   OwnerPasskeyCard
 * Purpose:  The «כניסה בלי סיסמה» card on /settings → security, for a business
 *           owner (MEH-4467): the devices she signs in from with a fingerprint,
 *           a face or the screen lock, and adding or removing one.
 * Touches:  GET /auth/owner-passkey (useUserApi) · POST /register/options and
 *           /register/verify · POST /{id}/delete · the device's own window
 *           (lib/webauthn.js) · what this browser remembers
 *           (lib/owner-passkey.js).
 * Does NOT: sign in (components/PasskeyLoginButton.jsx), decide who may (the
 *           server does), or serve an admin: that is a second step after the
 *           password (admin/settings/PasskeySettings.jsx).
 * States:   not on the server yet and no device → nothing · load error · 0 / 1
 *           / many devices · adding: closed / proof / after Google or Apple one
 *           more tap (the popup used up the first) · removing: closed / proof ·
 *           a browser that cannot · an account with no way to prove itself.
 * History:  MEH-4467 (creation; mockup approved by Sapir 24/12/2026).
 */

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import api from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useUserApi } from "@/lib/use-api";
import { OwnerPasskeysSchema } from "@/lib/api-responses";
import { formErrorMessage } from "@/lib/errors";
import { formatDate } from "@/lib/format-date";
import { createPasskey, passkeysSupported } from "@/lib/webauthn";
import {
  deviceName,
  forgetPasskeyDevice,
  passkeyPromptClosed,
  rememberPasskeyDevice,
} from "@/lib/owner-passkey";
import { useHydrated } from "@/lib/use-client-store";
import { IdentityProof } from "@/components/IdentityReauth";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import ListLoadError from "@/components/ui/ListLoadError";
import SectionHeading from "@/components/ui/SectionHeading";

const NOT_FOR_THIS_ACCOUNT = [403, 404];

/** @typedef {{ id: string, name: string | null, created_at: string, last_used_at: string | null }} Device */
/** @typedef {"password" | "google" | "apple"} Method */

/**
 * The list, asked for by the page too, so the tab opens with an answer.
 * @param {{ enabled?: boolean }} [options]
 */
export function useOwnerPasskeys({ enabled = true } = {}) {
  const { user } = useAuth();
  return useUserApi("/auth/owner-passkey", {
    enabled: enabled && user?.role === "producer",
    view: "parsed",
    transform: (/** @type {unknown} */ raw) => OwnerPasskeysSchema.parse(raw),
  });
}

/** @param {{ row: Device, method: Method | undefined, onRemoved: (row: Device) => void }} props */
function DeviceRow({ row, method, onRemoved }) {
  const t = useTranslations("settings.security.owner_passkey");
  const tApps = useTranslations("settings.security.connected_apps");
  const tError = useTranslations("error");
  const tCommon = useTranslations("settings.security.common");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const name = row.name || t("unnamed");

  /** @param {object} proof */
  const remove = async (proof) => {
    setBusy(true);
    setError(null);
    try {
      const { data } = await api.post(`/auth/owner-passkey/${row.id}/delete`, proof);
      // Every other device was signed out with it; this one goes on.
      localStorage.setItem("token", data.access_token);
      onRemoved(row);
    } catch (err) {
      setError(formErrorMessage(err, tError, tCommon("error_retry")));
      setBusy(false);
    }
  };

  return (
    <li className="py-4 first:pt-0" data-testid="owner-passkey-row">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="font-medium text-text break-words"><bdi>{name}</bdi></p>
          <p className="text-sm text-fg-muted">
            {t("added_on", { date: formatDate(row.created_at, locale) })}
            {" · "}
            {row.last_used_at
              ? tApps("last_used", { date: formatDate(row.last_used_at, locale) })
              : tApps("never_used")}
          </p>
        </div>
        {!open && method && (
          <Button
            variant="text"
            size="sm"
            className="shrink-0"
            aria-label={t("remove_aria", { name })}
            onClick={() => setOpen(true)}
          >
            {t("remove")}
          </Button>
        )}
      </div>
      {open && method && (
        <div className="mt-3 rounded-md bg-warning-50 border border-warning-200 p-4 space-y-3">
          <p className="text-sm text-warning-800 font-medium">{t("remove_prompt", { name })}</p>
          <IdentityProof
            id={`owner-passkey-remove-${row.id}`}
            method={method}
            onProof={remove}
            onCancel={() => {
              setOpen(false);
              setError(null);
            }}
            onError={setError}
            submitLabel={t("remove_submit")}
            danger
            busy={busy}
            error={error}
          />
        </div>
      )}
    </li>
  );
}

/** @param {{ method: Method, onAdded: (row: Device) => void, onAlreadyHere: () => void, onOpen: () => void }} props */
function AddDevice({ method, onAdded, onAlreadyHere, onOpen }) {
  const t = useTranslations("settings.security.owner_passkey");
  const tError = useTranslations("error");
  const tCommon = useTranslations("settings.security.common");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  // What the server asks the device to sign, once the proof was accepted.
  const [ceremony, setCeremony] = useState(/** @type {any} */ (null));

  const close = () => {
    setOpen(false);
    setBusy(false);
    setError(null);
    setCeremony(null);
  };

  /** @param {any} asked */
  const create = async (asked) => {
    setBusy(true);
    setError(null);
    try {
      const credential = await createPasskey(asked.options);
      const { data } = await api.post("/auth/owner-passkey/register/verify", {
        ticket: asked.ticket,
        credential,
        name: deviceName(),
      });
      close();
      onAdded(data);
    } catch (err) {
      // The device refuses a second passkey for an account it already has.
      if (/** @type {any} */ (err)?.name === "InvalidStateError") {
        close();
        onAlreadyHere();
        return;
      }
      setBusy(false);
      if (passkeyPromptClosed(err)) return;
      setCeremony(null);
      setError(formErrorMessage(err, tError, t("add_failed")));
    }
  };

  /** @param {object} proof */
  const prove = async (proof) => {
    setBusy(true);
    setError(null);
    try {
      const { data } = await api.post("/auth/owner-passkey/register/options", proof);
      setCeremony(data);
      if ("password" in proof) await create(data);
      else setBusy(false);
    } catch (err) {
      setBusy(false);
      setError(formErrorMessage(err, tError, t("add_failed")));
    }
  };

  if (!open) {
    return (
      <Button
        variant="outlined"
        size="sm"
        aria-expanded={false}
        data-testid="owner-passkey-add"
        onClick={() => {
          onOpen();
          setOpen(true);
        }}
      >
        {t("add")}
      </Button>
    );
  }
  // The device's window closed, or a Google / Apple popup came first: the
  // device wants a tap of its own.
  if (ceremony) {
    return (
      <div className="space-y-3" data-testid="owner-passkey-ready">
        <p className="text-sm text-fg-muted">{t("ready")}</p>
        {error && <InlineMessage size="xs">{error}</InlineMessage>}
        <div className="flex gap-2">
          <Button size="sm" loading={busy} onClick={() => create(ceremony)}>{t("ready_cta")}</Button>
          <Button variant="ghost" size="sm" disabled={busy} onClick={close}>{tCommon("cancel")}</Button>
        </div>
      </div>
    );
  }
  return (
    <IdentityProof
      id="owner-passkey-proof"
      method={method}
      onProof={prove}
      onCancel={close}
      onError={setError}
      submitLabel={t("proof_submit")}
      busy={busy}
      error={error}
    />
  );
}

export default function OwnerPasskeyCard() {
  const t = useTranslations("settings.security.owner_passkey");
  const tError = useTranslations("error");
  const hydrated = useHydrated();
  const { data, error, mutate } = useOwnerPasskeys();
  const [note, setNote] = useState(/** @type {string | null} */ (null));
  const hidden = NOT_FOR_THIS_ACCOUNT.includes(/** @type {any} */ (error)?.response?.status);
  const rows = /** @type {Device[]} */ (data?.passkeys ?? []);
  if (hidden || (!data && !error) || (data && !data.enabled && rows.length === 0)) return null;

  const method = /** @type {Method | undefined} */ (data?.proofs[0]);
  /** @param {(prev: Device[]) => Device[]} change */
  const setRows = (change) =>
    mutate((/** @type {any} */ prev) => ({ ...prev, passkeys: change(prev?.passkeys ?? []) }), { revalidate: false });

  /** @param {Device} row */
  const onAdded = (row) => {
    rememberPasskeyDevice("added");
    setRows((prev) => [...prev, row]);
    setNote(t("added_note"));
  };
  /** @param {Device} row */
  const onRemoved = (row) => {
    if (rows.length === 1) forgetPasskeyDevice();
    setRows((prev) => prev.filter((r) => r.id !== row.id));
    setNote(t("removed_note", { name: row.name || t("unnamed") }));
  };

  return (
    <section className="bg-surface border border-border rounded-lg p-6" data-testid="owner-passkey-card">
      <SectionHeading size="tool" className="mb-1">{t("heading")}</SectionHeading>
      <p className="text-sm text-fg-muted">{t("body")}</p>
      {/* Always mounted, so a screen reader announces the text when it lands. */}
      <div aria-live="polite">
        {note && <InlineMessage tone="success" className="mt-3">{note}</InlineMessage>}
      </div>

      {error && !data && (
        <ListLoadError
          message={formErrorMessage(error, tError, t("load_failed"))}
          onRetry={() => mutate()}
          testId="owner-passkey-failed"
          className="pt-4"
        />
      )}

      {rows.length > 0 && (
        <ul className="mt-4 divide-y divide-border">
          {rows.map((row) => (
            <DeviceRow key={row.id} row={row} method={method} onRemoved={onRemoved} />
          ))}
        </ul>
      )}

      {data?.enabled && (
        <div className="mt-4">
          <AddArea
            supported={!hydrated || passkeysSupported()}
            method={method}
            onAdded={onAdded}
            onAlreadyHere={() => {
              rememberPasskeyDevice("added");
              setNote(t("already_here"));
            }}
            onOpen={() => setNote(null)}
          />
        </div>
      )}
    </section>
  );
}

/** @param {{ supported: boolean, method: Method | undefined } & Omit<Parameters<typeof AddDevice>[0], "method">} props */
function AddArea({ supported, method, ...rest }) {
  const t = useTranslations("settings.security.owner_passkey");
  if (!supported) return <p className="text-sm text-fg-muted" data-testid="owner-passkey-unsupported">{t("unsupported")}</p>;
  if (!method) {
    return (
      <p className="text-sm text-fg-muted" data-testid="owner-passkey-no-proof">
        {t("no_proof")}{" "}
        <Link href="/forgot-password" className="text-primary underline underline-offset-[5px]">{t("no_proof_cta")}</Link>
      </p>
    );
  }
  return <AddDevice method={method} {...rest} />;
}
