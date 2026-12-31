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

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Plus } from "@phosphor-icons/react";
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
  dropUnknownPasskey,
  forgetPasskeyDevice,
  passkeyPromptClosed,
  readPasskeyDevice,
  rememberPasskeyDevice,
} from "@/lib/owner-passkey";
import { useHydrated, useStoredValue } from "@/lib/use-client-store";
import { IdentityProof } from "@/components/IdentityReauth";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import InlineMessage from "@/components/ui/InlineMessage";
import ListLoadError from "@/components/ui/ListLoadError";
import SectionHeading from "@/components/ui/SectionHeading";
import Notice from "@/components/ui/Notice";

const NOT_FOR_THIS_ACCOUNT = [403, 404];
/** The server keeps a ticket 5 minutes; a little less, so the device never makes a passkey for a dead one. */
const TICKET_MS = 4.5 * 60_000;

/**
 * Focus follows what the person did: the control she used leaves the screen
 * when a form opens or closes (as in the password card above it).
 * @param {unknown} step - changes when the screen does
 */
function useFocusOnStep(step) {
  const ref = useRef(/** @type {any} */ (null));
  const shown = useRef(step);
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    ref.current?.querySelector("input, button")?.focus();
  }, [step]);
  return ref;
}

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

/** @param {{ row: Device, method: Method | undefined, onOpen: () => void, onRemoved: (row: Device) => void, onGone: () => void }} props */
function DeviceRow({ row, method, onOpen, onRemoved, onGone }) {
  const t = useTranslations("settings.security.owner_passkey");
  const tApps = useTranslations("settings.security.connected_apps");
  const tError = useTranslations("error");
  const tCommon = useTranslations("settings.security.common");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const name = row.name || t("unnamed");
  const added = t("added_on", { date: formatDate(row.created_at, locale) });
  const step = useFocusOnStep(open);

  /** @param {object} proof */
  const remove = async (proof) => {
    setBusy(true);
    setError(null);
    try {
      const { data } = await api.post(`/auth/owner-passkey/${row.id}/delete`, proof);
      // Every other device was signed out with it; this one goes on, unless
      // she signed out while it was on its way: then the new session ends too.
      // eslint-disable-next-line no-restricted-syntax -- after a tap, and nothing on screen depends on it
      if (localStorage.getItem("token")) localStorage.setItem("token", data.access_token);
      else api.post("/auth/logout").catch(() => { /* she had signed out already: a failed logout leaves only a server row that expires */ });
      onRemoved(row);
    } catch (err) {
      // Removed already, from another device: the list says what is left.
      if (/** @type {any} */ (err)?.response?.status === 404) return onGone();
      setError(formErrorMessage(err, tError, tCommon("error_retry")));
      setBusy(false);
    }
  };

  return (
    <li ref={step} className="py-4 first:pt-0" data-testid="owner-passkey-row">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="font-medium text-text break-words"><bdi>{name}</bdi></p>
          <p className="text-sm text-fg-muted">
            {added}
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
            aria-label={t("remove_aria", { name, added })}
            onClick={() => {
              onOpen();
              setOpen(true);
            }}
          >
            {t("remove")}
          </Button>
        )}
      </div>
      {open && method && (
        <Notice tone="warning" className="mt-3">
          <div className="space-y-3">
          <p className="text-sm text-text font-medium">{t("remove_prompt", { name })}</p>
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
        </Notice>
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
  // What the server asks the device to sign, once the proof was accepted, and when.
  const [ceremony, setCeremony] = useState(/** @type {any} */ (null));

  const step = useFocusOnStep(ceremony ? (busy && "device") || "ready" : open);

  const close = () => {
    setOpen(false);
    setBusy(false);
    setError(null);
    setCeremony(null);
  };

  /** @param {any} asked */
  const create = async (asked) => {
    if (Date.now() - asked.at > TICKET_MS) {
      setCeremony(null);
      setError(t("add_failed"));
      return;
    }
    setBusy(true);
    setError(null);
    let credential;
    try {
      credential = await createPasskey(asked.options);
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
      // The device made one and the server refused it: it must not offer it on /login.
      if (credential && /** @type {any} */ (err)?.response?.status < 500) dropUnknownPasskey(asked.options.rp?.id, credential.id);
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
      const asked = { ...data, at: Date.now() };
      setCeremony(asked);
      if ("password" in proof) await create(asked);
      else setBusy(false);
    } catch (err) {
      setBusy(false);
      setError(formErrorMessage(err, tError, t("add_failed")));
    }
  };

  let body;
  if (!open) {
    body = (
      <Button
        variant="outlined"
        size="sm"
        aria-expanded={false}
        leadingIcon={<Plus size={16} aria-hidden="true" />} data-testid="owner-passkey-add"
        onClick={() => {
          onOpen();
          setOpen(true);
        }}
      >
        {t("add")}
      </Button>
    );
  } else if (ceremony) {
    // The device's window closed, or a Google / Apple popup came first: the
    // device wants a tap of its own.
    body = (
      <div className="space-y-3" data-testid="owner-passkey-ready">
        <p id="owner-passkey-ready-text" className="text-sm text-fg-muted">{t("ready")}</p>
        {error && <InlineMessage size="xs">{error}</InlineMessage>}
        <ActionRow>
          <Button size="sm" loading={busy} aria-describedby="owner-passkey-ready-text" onClick={() => create(ceremony)}>{t("ready_cta")}</Button>
          <Button variant="outlined" size="sm" disabled={busy} onClick={close}>{tCommon("cancel")}</Button>
        </ActionRow>
      </div>
    );
  } else {
    body = (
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
  return <div ref={step}>{body}</div>;
}

export default function OwnerPasskeyCard() {
  const t = useTranslations("settings.security.owner_passkey");
  const tError = useTranslations("error");
  const hydrated = useHydrated();
  const { data, error, mutate } = useOwnerPasskeys();
  const [note, setNote] = useState(/** @type {string | null} */ (null));
  const cardRef = useRef(/** @type {HTMLElement | null} */ (null));
  // A failed read is told only where a device was added: to anyone else this is
  // not yet a thing they have, or the server has it switched off.
  const remembered = useStoredValue(readPasskeyDevice, null);
  const rows = /** @type {Device[]} */ (data?.passkeys ?? []);
  const failed = Boolean(error && remembered) && !NOT_FOR_THIS_ACCOUNT.includes(/** @type {any} */ (error)?.response?.status);
  if (data ? !data.enabled && rows.length === 0 : !failed) return null;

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
    // Her row left with the button she pressed.
    /** @type {HTMLElement | null | undefined} */ (cardRef.current?.querySelector("[data-testid=owner-passkey-add]"))?.focus();
  };

  return (
    <Card as="section" padding="xl" ref={cardRef} data-testid="owner-passkey-card">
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
            <DeviceRow
              key={row.id}
              row={row}
              method={method}
              onOpen={() => setNote(null)}
              onRemoved={onRemoved}
              onGone={() => mutate()}
            />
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
              mutate(); // added in another tab, or its answer was lost on the way
              setNote(t("already_here"));
            }}
            onOpen={() => setNote(null)}
          />
        </div>
      )}
    </Card>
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
